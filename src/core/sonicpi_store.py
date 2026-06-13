"""Almacén de scripts Sonic Pi editables por canción.

Cada canción guarda sus versiones editadas en ``data/songs/<id>/sonicpi/<name>.rb``.
Permite crear, leer, actualizar, listar y borrar scripts desde la UI del editor.

Trazabilidad: REQ-F-10 (crear/guardar/editar/borrar código Sonic Pi).
"""

from __future__ import annotations

import os
import re
import threading
import unicodedata
from pathlib import Path
from typing import Any

from src.core import library

_SAVE_LOCK = threading.Lock()
_NAME_RE = re.compile(r"[^a-zA-Z0-9_-]+")


class SonicPiStoreError(RuntimeError):
    """Fallo controlado del almacén de scripts (nombre inválido, no existe).

    Trazabilidad: REQ-F-10, specs.txt §10.
    """


def _scripts_dir(song_id: str) -> Path:
    return library.song_dir(song_id) / "sonicpi"


def safe_name(name: str) -> str:
    """Normaliza el nombre de un script a un nombre de fichero seguro.

    Trazabilidad: REQ-F-10.
    """
    decomposed = unicodedata.normalize("NFKD", name.lower())
    ascii_name = "".join(c for c in decomposed if not unicodedata.combining(c))
    clean = _NAME_RE.sub("-", ascii_name).strip("-")
    if not clean:
        raise SonicPiStoreError("nombre de script vacío o inválido")
    return clean[:60]


def list_scripts(song_id: str) -> list[str]:
    """Lista los nombres de los scripts guardados de una canción.

    Trazabilidad: REQ-F-10.
    """
    directory = _scripts_dir(song_id)
    if not directory.exists():
        return []
    return sorted(p.stem for p in directory.glob("*.rb"))


def load_script(song_id: str, name: str) -> str:
    """Devuelve el contenido de un script; lanza si no existe.

    Trazabilidad: REQ-F-10.
    """
    path = _scripts_dir(song_id) / f"{safe_name(name)}.rb"
    if not path.exists():
        raise SonicPiStoreError(f"script desconocido: {name}")
    return path.read_text(encoding="utf-8")


def save_script(song_id: str, name: str, code: str) -> str:
    """Guarda (crea o actualiza) un script de forma atómica; devuelve su nombre.

    Trazabilidad: REQ-F-10.
    """
    if library.load_song(song_id) is None:
        raise SonicPiStoreError(f"canción desconocida: {song_id}")
    clean = safe_name(name)
    directory = _scripts_dir(song_id)
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{clean}.rb"
    with _SAVE_LOCK:
        tmp = directory / f"{clean}.{os.getpid()}.{threading.get_ident()}.tmp"
        tmp.write_text(code, encoding="utf-8")
        os.replace(tmp, target)
    return clean


def delete_script(song_id: str, name: str) -> None:
    """Borra un script guardado; lanza si no existe.

    Trazabilidad: REQ-F-10.
    """
    path = _scripts_dir(song_id) / f"{safe_name(name)}.rb"
    if not path.exists():
        raise SonicPiStoreError(f"script desconocido: {name}")
    path.unlink()


def script_payload(song_id: str) -> dict[str, Any]:
    """Lista los scripts de una canción para la API.

    Trazabilidad: REQ-F-10.
    """
    return {"scripts": list_scripts(song_id)}
