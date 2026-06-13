"""Punto de entrada del ejecutable empaquetado (PyInstaller).

Cuando la app va congelada en un .exe, la biblioteca de canciones debe vivir en
una carpeta ESCRIBIBLE junto al ejecutable (``<exe>/data/songs``), no dentro del
bundle de solo lectura. Aquí se reapunta ``library.LIBRARY_DIR`` antes de
arrancar el servidor. Los assets del frontend (``src/render``) van dentro del
bundle (solo lectura) y se resuelven solos.

Trazabilidad: REQ-NF-03 (aplicación de escritorio Windows 11).
"""

from __future__ import annotations

import sys
from pathlib import Path


def _redirect_writable_data() -> None:
    if not getattr(sys, "frozen", False):
        return
    base = Path(sys.executable).resolve().parent
    from src.core import library

    library.LIBRARY_DIR = base / "data" / "songs"
    library.LIBRARY_DIR.mkdir(parents=True, exist_ok=True)


if __name__ == "__main__":
    _redirect_writable_data()
    from src.main import main

    raise SystemExit(main())
