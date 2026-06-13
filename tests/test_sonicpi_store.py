"""Tests del almacén de scripts Sonic Pi (CRUD por canción).

Trazabilidad: REQ-F-10 (crear/guardar/editar/borrar código Sonic Pi).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from src.core import library, sonicpi_store


@pytest.fixture(autouse=True)
def isolated_library(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(library, "LIBRARY_DIR", tmp_path)
    return tmp_path


def test_script_crud_roundtrip() -> None:
    """Crear, listar, leer, actualizar y borrar scripts de una canción.

    Trazabilidad: REQ-F-10.
    """
    song = library.create_song("https://e.invalid/v", title="Demo", start_processing=False)
    sid = song["id"]
    assert sonicpi_store.list_scripts(sid) == []

    sonicpi_store.save_script(sid, "Mi Versión!", "use_bpm 120\nplay 60")
    assert sonicpi_store.list_scripts(sid) == ["mi-version"]  # nombre normalizado
    assert "play 60" in sonicpi_store.load_script(sid, "mi-version")

    sonicpi_store.save_script(sid, "mi-version", "use_bpm 90")  # actualiza
    assert sonicpi_store.load_script(sid, "mi-version") == "use_bpm 90"

    sonicpi_store.delete_script(sid, "mi-version")
    assert sonicpi_store.list_scripts(sid) == []
    with pytest.raises(sonicpi_store.SonicPiStoreError):
        sonicpi_store.load_script(sid, "mi-version")


def test_invalid_name_and_unknown_song() -> None:
    """Nombre vacío y canción desconocida lanzan error controlado.

    Trazabilidad: REQ-F-10, specs.txt §10.
    """
    with pytest.raises(sonicpi_store.SonicPiStoreError):
        sonicpi_store.safe_name("  ")
    with pytest.raises(sonicpi_store.SonicPiStoreError):
        sonicpi_store.save_script("no-existe", "x", "code")
