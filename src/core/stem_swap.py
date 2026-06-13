"""Sustitución temporal de pistas (stems) por audio externo/generado.

Permite reemplazar el WAV de una pista por otro (p. ej. el audio renderizado
desde Sonic Pi) GUARDANDO el original como ``<stem>.original.wav``; el concierto
usa automáticamente el WAV sustituido (el endpoint sirve ``stems/<stem>.wav``).
Se puede restaurar el original en cualquier momento.

Trazabilidad: REQ-F-01 (pistas), REQ-F-10 (sustituir/restaurar; original a salvo).
"""

from __future__ import annotations

import os
import shutil
import threading
from pathlib import Path

from src.core import library

STEM_NAMES = ("vocals", "guitar", "bass", "drums", "piano", "winds", "others")
_SWAP_LOCK = threading.Lock()


class StemSwapError(RuntimeError):
    """Fallo controlado de la sustitución de pistas (specs.txt §10).

    Trazabilidad: REQ-F-10.
    """


def _stem_path(song_id: str, stem: str) -> Path:
    return library.song_dir(song_id) / "stems" / f"{stem}.wav"


def _backup_path(song_id: str, stem: str) -> Path:
    return library.song_dir(song_id) / "stems" / f"{stem}.original.wav"


def _validate(song_id: str, stem: str) -> None:
    if stem not in STEM_NAMES:
        raise StemSwapError(f"pista desconocida: {stem}")
    if not _stem_path(song_id, stem).exists():
        raise StemSwapError(f"la canción no tiene la pista '{stem}'")


def replace_stem(song_id: str, stem: str, wav_bytes: bytes) -> None:
    """Sustituye la pista por ``wav_bytes``, conservando el original a salvo.

    Trazabilidad: REQ-F-10.
    """
    _validate(song_id, stem)
    if not wav_bytes[:4] == b"RIFF":
        raise StemSwapError("el contenido no parece un WAV (falta cabecera RIFF)")
    path = _stem_path(song_id, stem)
    backup = _backup_path(song_id, stem)
    with _SWAP_LOCK:
        if not backup.exists():  # respalda el original una sola vez
            shutil.copy2(path, backup)
        tmp = path.with_suffix(".wav.tmp")
        tmp.write_bytes(wav_bytes)
        os.replace(tmp, path)


def restore_stem(song_id: str, stem: str) -> None:
    """Restaura el original de una pista sustituida.

    Trazabilidad: REQ-F-10.
    """
    _validate(song_id, stem)
    backup = _backup_path(song_id, stem)
    if not backup.exists():
        raise StemSwapError(f"la pista '{stem}' no está sustituida")
    path = _stem_path(song_id, stem)
    with _SWAP_LOCK:
        shutil.copy2(backup, path)
        backup.unlink()


def replaced_stems(song_id: str) -> list[str]:
    """Lista las pistas actualmente sustituidas (tienen original respaldado).

    Trazabilidad: REQ-F-10.
    """
    return [s for s in STEM_NAMES if _backup_path(song_id, s).exists()]
