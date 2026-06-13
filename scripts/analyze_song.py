"""Analiza la canción del proyecto y exporta el grafo completo a data/analysis/.

Uso: ``uv run python scripts/analyze_song.py``
Requiere los stems ya generados en ``data/stems/`` (skill audio-separator).

Trazabilidad: REQ-F-02, REQ-F-03, REQ-F-09, REQ-NF-01.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.extractor import SEVEN_STEMS  # noqa: E402
from src.audio.tracking import (  # noqa: E402
    LyricLine,
    beats_to_jsonld,
    download_lyrics,
    envelope_to_jsonld,
    lyrics_to_jsonld,
    notes_to_jsonld,
    onsets_to_jsonld,
    track_beats,
    track_envelope,
    track_melody,
    track_onsets,
)
from src.core.graph_engine import GraphEngine, build_default_state  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402

SONG_URL = "https://www.youtube.com/watch?v=miKcrpvpzJI"
STEMS_DIR = Path("data/stems")
MELODIC_STEMS = ("vocals", "guitar", "bass", "piano", "winds")
ENVELOPE_FPS = 20


def main() -> int:
    """Ejecuta ritmo + letras + melodía y exporta el documento JSON-LD.

    Trazabilidad: REQ-F-02, REQ-F-03, REQ-F-09.
    """
    engine = GraphEngine()
    build_default_state(engine)

    grid = track_beats(STEMS_DIR / "drums.wav")
    engine.create(beats_to_jsonld(grid))
    print(f"Ritmo: {grid.tempo_bpm} BPM, {len(grid.beat_times_s)} pulsos", flush=True)

    onsets = track_onsets(STEMS_DIR / "drums.wav")
    engine.create(onsets_to_jsonld("drums", onsets))
    print(f"Batería: {len(onsets)} onsets", flush=True)

    for instrument in SEVEN_STEMS:
        envelope = track_envelope(STEMS_DIR / f"{instrument}.wav", fps=ENVELOPE_FPS)
        engine.create(envelope_to_jsonld(instrument, envelope, ENVELOPE_FPS))
    print(f"Envolventes RMS calculadas para {len(SEVEN_STEMS)} pistas", flush=True)

    lyrics = obtain_lyrics()
    for node in lyrics_to_jsonld(lyrics):
        engine.create(node)
    print(f"Letras: {len(lyrics)} líneas sincronizadas", flush=True)

    for instrument in MELODIC_STEMS:
        notes = track_melody(STEMS_DIR / f"{instrument}.wav")
        for node in notes_to_jsonld(instrument, notes):
            engine.create(node)
        print(f"Melodía [{instrument}]: {len(notes)} eventos de nota", flush=True)

    triples = engine.validate()
    exported = export_configuration(engine, Path("data/analysis/song_state"))
    print(f"Grafo validado ({triples} triples RDF) y exportado a {exported}")
    return 0


def obtain_lyrics() -> "list[LyricLine]":
    """Letras: primero subtítulos de YouTube; si no hay, transcripción local Whisper.

    Trazabilidad: REQ-F-02 (extracción de YouTube o del audio).
    """
    from src.audio.tracking import transcribe_lyrics

    lyrics = download_lyrics(SONG_URL, Path("data/lyrics"))
    if lyrics:
        print("Letras obtenidas de subtítulos de YouTube", flush=True)
        return lyrics
    print("Sin subtítulos en YouTube; transcribiendo el stem vocal con Whisper…", flush=True)
    return transcribe_lyrics(STEMS_DIR / "vocals.wav", language="es")


def update_lyrics_only() -> int:
    """Actualiza solo los nodos de letra del análisis ya exportado.

    Trazabilidad: REQ-F-02.
    """
    engine = GraphEngine()
    path = Path("data/analysis/song_state.jsonld")
    count = import_configuration(engine, path)
    removed = 0
    for node in engine.read_all():
        if node["@type"] == "fe:LyricLine":
            engine.delete(node["@id"])
            removed += 1
    lyrics = obtain_lyrics()
    for node in lyrics_to_jsonld(lyrics):
        engine.create(node)
    triples = engine.validate()
    exported = export_configuration(engine, path)
    print(
        f"Letras actualizadas: {removed} antiguas -> {len(lyrics)} lineas "
        f"({count} nodos previos, {triples} triples) en {exported}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Análisis de la canción del proyecto")
    parser.add_argument("--lyrics-only", action="store_true", help="solo actualizar letras")
    args = parser.parse_args()
    raise SystemExit(update_lyrics_only() if args.lyrics_only else main())
