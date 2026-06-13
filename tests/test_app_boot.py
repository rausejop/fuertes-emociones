"""Tests de arranque del esqueleto M0: servidor FastAPI, UI estática y ciclo de vida.

Trazabilidad: REQ-NF-03 (arranque estable en escritorio), REQ-F-10 (UI servida).
"""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from src.main import start_server_in_thread, wait_until_started
from src.server import CURRENT_MILESTONE, create_app


def test_health_endpoint() -> None:
    """El endpoint /health responde ok e identifica el hito activo.

    Trazabilidad: REQ-NF-03.
    """
    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["milestone"] == CURRENT_MILESTONE


def test_index_served() -> None:
    """La raíz sirve la página HTML del frontend.

    Trazabilidad: REQ-F-10.
    """
    client = TestClient(create_app())
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    assert "Fuertes Emociones" in response.text


def test_song_scoped_analysis_and_stems(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """El análisis y las pistas se sirven por canción (sin rutas globales).

    Trazabilidad: REQ-F-01, REQ-F-03, specs.txt §10.
    """
    from src.core import library

    monkeypatch.setattr(library, "LIBRARY_DIR", tmp_path)
    song = library.create_song(
        "https://example.invalid/cancion", title="Demo", start_processing=False
    )
    directory = library.song_dir(song["id"])
    (directory / "analysis.jsonld").write_text('{"@context": {}, "@graph": []}', encoding="utf-8")
    (directory / "stems").mkdir()
    (directory / "stems" / "vocals.wav").write_bytes(b"RIFFfake")

    client = TestClient(create_app())
    assert client.get(f"/api/songs/{song['id']}/analysis").status_code == 200
    assert client.get(f"/api/songs/{song['id']}/stems/vocals.wav").status_code == 200
    assert client.get(f"/api/songs/{song['id']}/stems/hack.wav").status_code == 404
    assert client.get("/api/songs/no-existe/analysis").status_code == 404


def test_server_boot_and_shutdown() -> None:
    """El servidor real arranca en un hilo, responde por HTTP y se apaga limpio.

    Trazabilidad: REQ-NF-03.
    """
    port = 8901  # puerto distinto al de producción para no colisionar
    server, thread = start_server_in_thread("127.0.0.1", port)
    try:
        assert wait_until_started(server), "el servidor no arrancó dentro del tiempo límite"
        response = httpx.get(f"http://127.0.0.1:{port}/health", timeout=5.0)
        assert response.status_code == 200
        assert response.json()["status"] == "ok"
    finally:
        server.should_exit = True
        thread.join(timeout=5)
    assert not thread.is_alive(), "el hilo del servidor no terminó tras la señal de apagado"
