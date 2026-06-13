"""Tests de edición y persistencia de la letra (lyrics_store + API).

Trazabilidad: REQ-F-02 (letras), REQ-F-10 (edición CRUD persistente).
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from src.core import library, lyrics_store
from src.server import create_app


@pytest.fixture(autouse=True)
def isolated_library(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(library, "LIBRARY_DIR", tmp_path)
    return tmp_path


def _make_song_with_lyrics(song_id: str = "cancion") -> None:
    directory = library.song_dir(song_id)
    directory.mkdir(parents=True, exist_ok=True)
    document = {
        "@context": {"fe": "https://example/fe#"},
        "@graph": [
            {"@id": "fe:track/vocals", "@type": "fe:AudioTrack", "fe:instrument": "vocals"},
            {
                "@id": "fe:lyric/00000",
                "@type": "fe:LyricLine",
                "fe:track": {"@id": "fe:track/vocals"},
                "fe:startS": 1.0,
                "fe:endS": 3.0,
                "fe:text": "linea uno",
                "fe:words": [{"t": 1.0, "d": 0.5, "w": "linea"}],
            },
            {
                "@id": "fe:lyric/00001",
                "@type": "fe:LyricLine",
                "fe:track": {"@id": "fe:track/vocals"},
                "fe:startS": 3.0,
                "fe:endS": 5.0,
                "fe:text": "linea dos",
                "fe:words": [],
            },
        ],
    }
    (directory / "analysis.jsonld").write_text(json.dumps(document), encoding="utf-8")


def test_save_lines_preserves_timings_and_writes_disk() -> None:
    """Editar el texto conserva los tiempos y graba corrected.txt + analysis.

    Trazabilidad: REQ-F-02, REQ-F-10.
    """
    _make_song_with_lyrics()
    saved = lyrics_store.save_lines("cancion", ["LINEA UNO corregida", "linea dos"])
    assert saved == 2

    document = json.loads((library.song_dir("cancion") / "analysis.jsonld").read_text("utf-8"))
    lyrics = [n for n in document["@graph"] if n["@type"] == "fe:LyricLine"]
    assert [n["fe:text"] for n in lyrics] == ["LINEA UNO corregida", "linea dos"]
    # Tiempos intactos (mismo nº de líneas).
    assert lyrics[0]["fe:startS"] == 1.0 and lyrics[0]["fe:endS"] == 3.0
    # La línea cambiada pierde las palabras (sin sincronía falsa); la igual las conserva.
    assert lyrics[0]["fe:words"] == []
    # corrected.txt se escribió.
    corrected = (library.song_dir("cancion") / "lyrics" / "corrected.txt").read_text("utf-8")
    assert "LINEA UNO corregida" in corrected


def test_save_lines_redistributes_when_count_changes() -> None:
    """Si cambia el nº de líneas, reparte el rango temporal vocal.

    Trazabilidad: REQ-F-02.
    """
    _make_song_with_lyrics()
    lyrics_store.save_lines("cancion", ["a", "b", "c"])
    document = json.loads((library.song_dir("cancion") / "analysis.jsonld").read_text("utf-8"))
    lyrics = sorted(
        (n for n in document["@graph"] if n["@type"] == "fe:LyricLine"),
        key=lambda n: n["@id"],
    )
    assert [n["fe:text"] for n in lyrics] == ["a", "b", "c"]
    # Cubre el rango [1.0, 5.0] repartido en 3 segmentos crecientes.
    starts = [n["fe:startS"] for n in lyrics]
    assert starts == sorted(starts)
    assert lyrics[0]["fe:startS"] == 1.0


def test_lyrics_api_get_and_put() -> None:
    """La API expone GET/PUT de la letra editable.

    Trazabilidad: REQ-F-02, REQ-F-10.
    """
    _make_song_with_lyrics()
    client = TestClient(create_app())

    got = client.get("/api/songs/cancion/lyrics")
    assert got.status_code == 200
    assert got.json()["lines"] == ["linea uno", "linea dos"]

    put = client.put("/api/songs/cancion/lyrics", json={"lines": ["nueva", "letra"]})
    assert put.status_code == 200
    assert put.json()["saved"] == 2
    assert client.get("/api/songs/cancion/lyrics").json()["lines"] == ["nueva", "letra"]


def test_lyrics_api_missing_analysis_returns_422() -> None:
    """Una canción sin análisis no permite guardar letra (error controlado).

    Trazabilidad: specs.txt §10.
    """
    library.song_dir("vacia").mkdir(parents=True, exist_ok=True)
    client = TestClient(create_app())
    res = client.put("/api/songs/vacia/lyrics", json={"lines": ["x"]})
    assert res.status_code == 422
