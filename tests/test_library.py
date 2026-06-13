"""Tests de la biblioteca de canciones: CRUD en disco y API REST.

Trazabilidad: REQ-F-10 (crear/actualizar/borrar la lista de canciones),
REQ-F-01 (estructura por directorio de canción).
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from src.core import library
from src.server import create_app


@pytest.fixture(autouse=True)
def isolated_library(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(library, "LIBRARY_DIR", tmp_path)
    return tmp_path


def test_create_list_update_delete_roundtrip() -> None:
    """CRUD completo de canciones sobre el disco.

    Trazabilidad: REQ-F-10.
    """
    song = library.create_song("https://e.invalid/v?x=Abc123", title="Mi Canción", start_processing=False)
    assert song["id"] == "mi-cancion"
    assert song["status"] == "pendiente"
    assert song["inConcert"] is True
    assert (library.song_dir(song["id"]) / "song.json").exists()

    duplicate = library.create_song("https://e.invalid/otro", title="Mi Canción", start_processing=False)
    assert duplicate["id"] == "mi-cancion-2"  # ids únicos

    assert [s["id"] for s in library.list_songs()] == ["mi-cancion", "mi-cancion-2"]

    updated = library.update_song("mi-cancion", {"title": "Renombrada", "inConcert": False, "status": "hack"})
    assert updated["title"] == "Renombrada"
    assert updated["inConcert"] is False
    assert updated["status"] == "pendiente"  # el estado no es editable desde fuera

    library.delete_song("mi-cancion-2")
    assert [s["id"] for s in library.list_songs()] == ["mi-cancion"]
    with pytest.raises(library.SongLibraryError):
        library.delete_song("mi-cancion-2")


def test_empty_url_rejected() -> None:
    """Una URL vacía se rechaza con error controlado.

    Trazabilidad: REQ-F-10, specs.txt §10.
    """
    with pytest.raises(library.SongLibraryError):
        library.create_song("   ", start_processing=False)


def test_corrupt_song_json_is_skipped_not_crash(isolated_library: Path) -> None:
    """Un song.json vacío/corrupto no tumba la lista; se ignora esa canción.

    Reproduce la carrera lectura-mientras-se-escribe que devolvía HTTP 500.

    Trazabilidad: REQ-F-10, specs.txt §10 (manejo explícito de fallos).
    """
    good = library.create_song("https://e.invalid/v", title="Buena", start_processing=False)
    # Canción con song.json corrupto (medio escribir / vacío).
    broken_dir = isolated_library / "rota"
    broken_dir.mkdir()
    (broken_dir / "song.json").write_text("", encoding="utf-8")

    assert library.load_song("rota") is None  # tolerante, no lanza
    listed = [s["id"] for s in library.list_songs()]
    assert listed == [good["id"]]  # la buena aparece, la rota se ignora


def test_concurrent_save_and_list_no_errors(isolated_library: Path) -> None:
    """Escrituras y lecturas concurrentes no lanzan (carrera del 500 en Windows).

    Trazabilidad: REQ-F-10, specs.txt §10.
    """
    import threading

    song = library.create_song("https://e.invalid/v", title="Carrera", start_processing=False)
    song_id = song["id"]
    errors: list[str] = []

    def writer() -> None:
        for i in range(60):
            try:
                meta = library.load_song(song_id)
                assert meta is not None
                meta["progress"] = i
                meta["updatedAt"] = library._now()
                library.save_song(meta)
            except Exception as exc:  # noqa: BLE001 - el test registra cualquier fallo
                errors.append(repr(exc))

    def reader() -> None:
        for _ in range(120):
            try:
                library.list_songs()
            except Exception as exc:  # noqa: BLE001
                errors.append(repr(exc))

    threads = [threading.Thread(target=writer) for _ in range(2)]
    threads += [threading.Thread(target=reader) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert library.load_song(song_id) is not None
    assert not list(library.song_dir(song_id).glob("*.tmp"))


def test_save_song_is_atomic(isolated_library: Path) -> None:
    """save_song no deja ficheros temporales y escribe JSON válido.

    Trazabilidad: REQ-F-10.
    """
    song = library.create_song("https://e.invalid/v", title="Atómica", start_processing=False)
    directory = library.song_dir(song["id"])
    assert (directory / "song.json").exists()
    assert not list(directory.glob("*.tmp"))  # sin temporales colgando
    library.load_song(song["id"])  # relee sin error


def test_songs_api_crud(monkeypatch: pytest.MonkeyPatch) -> None:
    """La API REST expone el CRUD de canciones para el menú de Preparación.

    Trazabilidad: REQ-F-10.
    """
    # El POST de la API lanza el procesado: lo anulamos para el test.
    monkeypatch.setattr(library, "process_song", lambda song_id: None)
    client = TestClient(create_app())

    response = client.post("/api/songs", json={"url": "https://e.invalid/v", "title": "Nueva"})
    assert response.status_code == 201
    song_id = response.json()["id"]

    songs = client.get("/api/songs").json()["songs"]
    assert [s["id"] for s in songs] == [song_id]

    response = client.patch(f"/api/songs/{song_id}", json={"inConcert": False})
    assert response.status_code == 200
    assert response.json()["inConcert"] is False

    assert client.post("/api/songs", json={"url": ""}).status_code == 422
    assert client.patch("/api/songs/no-existe", json={}).status_code == 404
    assert client.delete(f"/api/songs/{song_id}").status_code == 204
    assert client.get("/api/songs").json()["songs"] == []
