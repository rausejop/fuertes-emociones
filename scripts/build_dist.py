"""Construye el distribuible de escritorio y prepara la carpeta de entrega.

Pasos:
  1. Ejecuta PyInstaller con ``fuertes_emociones.spec`` (onedir).
  2. Copia la biblioteca de canciones ya procesadas (``data/songs``) JUNTO al
     ejecutable, en ``dist/FuertesEmociones/data/songs`` (carpeta escribible que
     el launcher reapunta), para que el concierto funcione nada más abrirlo.
  3. Escribe un LÉEME.txt de uso.

Uso:  uv run python scripts/build_dist.py [--skip-pyinstaller] [--no-songs]

Trazabilidad: REQ-NF-03 (aplicación de escritorio Windows 11), specs.txt §0
(todo local y open source: PyInstaller es gratuito).
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "FuertesEmociones"
SPEC = ROOT / "fuertes_emociones.spec"

README = """Fuertes Emociones — Visualizador 3D
====================================

Ejecuta FuertesEmociones.exe para abrir el concierto.

- Las canciones ya procesadas estan en  data\\songs\\  (junto al .exe).
  Puedes anadir o quitar carpetas de cancion ahi.
- El programa abre una ventana de escritorio (WebView2, incluido en Windows 11).
  Si tu equipo no tiene WebView2, abrira el navegador por defecto.
- 100% local: no requiere internet ni servicios de pago para reproducir.

NOTA: procesar canciones NUEVAS desde una URL (descarga + separacion de pistas)
necesita el entorno de desarrollo (uv sync) por las librerias de IA (Demucs,
PyTorch...), que no se incluyen en este distribuible para mantenerlo ligero.
"""


def run_pyinstaller() -> None:
    print("==> PyInstaller (puede tardar varios minutos)...")
    subprocess.run(
        [sys.executable, "-m", "PyInstaller", str(SPEC), "--noconfirm", "--clean"],
        cwd=ROOT,
        check=True,
    )


def copy_songs() -> None:
    src = ROOT / "data" / "songs"
    dst = DIST / "data" / "songs"
    if not src.exists():
        print(f"AVISO: no existe {src}; se omiten canciones.")
        return
    print(f"==> Copiando canciones a {dst} ...")
    dst.mkdir(parents=True, exist_ok=True)
    for song in src.iterdir():
        if song.is_dir():
            target = dst / song.name
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(song, target)
            print(f"    + {song.name}")


def write_readme() -> None:
    (DIST / "LEEME.txt").write_text(README, encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build del distribuible de escritorio")
    parser.add_argument("--skip-pyinstaller", action="store_true", help="No reconstruir el .exe")
    parser.add_argument("--no-songs", action="store_true", help="No copiar data/songs")
    args = parser.parse_args(argv)

    if not args.skip_pyinstaller:
        run_pyinstaller()
    if not DIST.exists():
        print(f"ERROR: no se genero {DIST}.")
        return 1
    if not args.no_songs:
        copy_songs()
    write_readme()
    print(f"\nLISTO. Distribuible en: {DIST}")
    print("Ejecuta FuertesEmociones.exe (o FuertesEmociones.exe --no-gui para solo servidor).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
