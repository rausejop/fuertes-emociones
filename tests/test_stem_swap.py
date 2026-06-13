"""Tests de la sustitución de pistas (stems) por audio externo.

Trazabilidad: REQ-F-10 (sustituir/restaurar; original a salvo).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from src.core import library, stem_swap


@pytest.fixture(autouse=True)
def isolated_library(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(library, "LIBRARY_DIR", tmp_path)
    return tmp_path


def _song_with_stem() -> str:
    song = library.create_song("https://e.invalid/v", title="Demo", start_processing=False)
    stems = library.song_dir(song["id"]) / "stems"
    stems.mkdir(parents=True)
    (stems / "guitar.wav").write_bytes(b"RIFForiginalguitar")
    return song["id"]


def test_replace_and_restore() -> None:
    """Sustituir guarda el original y sirve el nuevo; restaurar lo recupera.

    Trazabilidad: REQ-F-10.
    """
    sid = _song_with_stem()
    assert stem_swap.replaced_stems(sid) == []

    stem_swap.replace_stem(sid, "guitar", b"RIFFnuevoaudiogenerado")
    stem = library.song_dir(sid) / "stems" / "guitar.wav"
    backup = library.song_dir(sid) / "stems" / "guitar.original.wav"
    assert stem.read_bytes() == b"RIFFnuevoaudiogenerado"
    assert backup.read_bytes() == b"RIFForiginalguitar"  # original a salvo
    assert stem_swap.replaced_stems(sid) == ["guitar"]

    stem_swap.restore_stem(sid, "guitar")
    assert stem.read_bytes() == b"RIFForiginalguitar"
    assert not backup.exists()
    assert stem_swap.replaced_stems(sid) == []


def test_invalid_inputs() -> None:
    """Pista desconocida, WAV inválido y restaurar sin sustituir fallan controlados.

    Trazabilidad: REQ-F-10, specs.txt §10.
    """
    sid = _song_with_stem()
    with pytest.raises(stem_swap.StemSwapError):
        stem_swap.replace_stem(sid, "inexistente", b"RIFFx")
    with pytest.raises(stem_swap.StemSwapError):
        stem_swap.replace_stem(sid, "guitar", b"no-es-wav")
    with pytest.raises(stem_swap.StemSwapError):
        stem_swap.restore_stem(sid, "guitar")
