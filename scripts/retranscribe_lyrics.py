"""Re-transcribe la letra de una canción desde su stem vocal (Whisper local).

Mejora la letra existente usando un modelo mayor (p. ej. ``medium``) y el idioma
correcto, 100% local sobre ``data/songs/<id>/stems/vocals.wav``. Reemplaza los
nodos ``fe:LyricLine`` del ``analysis.jsonld``. No descarga texto con copyright:
transcribe el audio que el usuario ya posee. Si se dispone de la letra oficial,
usar en su lugar ``corrected.txt`` + ``apply_corrected_lyrics.py``.

Uso: ``uv run python scripts/retranscribe_lyrics.py <song-id> [modelo] [idioma]``

Trazabilidad: REQ-F-02 (letra desde el audio, local).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.tracking import lyrics_to_jsonld, transcribe_lyrics  # noqa: E402
from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402


def main(song_id: str, model: str, language: str) -> int:
    """Re-transcribe y reinyecta la letra de la canción.

    Trazabilidad: REQ-F-02.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    vocals = directory / "stems" / "vocals.wav"
    if not state_path.exists() or not vocals.exists():
        print(f"ERROR: falta analysis.jsonld o vocals.wav de '{song_id}'")
        return 1

    print(f"Transcribiendo '{song_id}' con Whisper '{model}' ({language})...")
    lines = transcribe_lyrics(vocals, language=language, model_size=model)

    engine = GraphEngine()
    import_configuration(engine, state_path)
    for node in engine.read_all():
        if node["@type"] == "fe:LyricLine":
            engine.delete(node["@id"])
    for node in lyrics_to_jsonld(lines):
        engine.create(node)
    engine.validate()
    exported = export_configuration(engine, state_path)
    print(f"Letra re-transcrita: {len(lines)} lineas en {exported}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Re-transcribe la letra (Whisper local)")
    parser.add_argument("song_id")
    parser.add_argument("model", nargs="?", default="medium")
    parser.add_argument("language", nargs="?", default="en")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id, args.model, args.language))
