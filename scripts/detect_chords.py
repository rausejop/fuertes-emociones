"""Detecta la progresión de acordes de una canción ya procesada.

Lee los pulsos del ``analysis.jsonld`` (fe:BeatGrid), suma los stems armónicos
(guitarra/piano/bajo/vientos) y detecta los acordes con ``track_chords`` (croma
CQT + plantillas mayor/menor + suavizado), reescribiendo los nodos
``fe:ChordEvent``. Alimenta el carrusel de acordes y los tutoriales con acordes
reales (Do, Lam, Sol…) en vez de la clase de altura del bajo. Sin re-separar.

Uso: ``uv run python scripts/detect_chords.py <song-id>``

Trazabilidad: REQ-F-05.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.tracking import (  # noqa: E402
    chords_to_jsonld,
    key_to_jsonld,
    track_chords,
    track_key,
)
from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402


def main(song_id: str) -> int:
    """Detecta y reinyecta la progresión de acordes de la canción.

    Trazabilidad: REQ-F-05.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    stems_dir = directory / "stems"
    if not state_path.exists():
        print(f"ERROR: no existe el analisis de '{song_id}'")
        return 1

    engine = GraphEngine()
    import_configuration(engine, state_path)
    grid = next((n for n in engine.read_all() if n["@type"] == "fe:BeatGrid"), None)
    if grid is None:
        print(f"ERROR: '{song_id}' no tiene rejilla de pulsos")
        return 1
    beats = tuple(float(value) for value in grid.get("fe:beatTimesS", []))
    harmonic = [stems_dir / f"{name}.wav" for name in ("guitar", "piano", "bass", "winds")]

    chords = track_chords(harmonic, beats)
    key = track_key(harmonic)
    for node in engine.read_all():
        if node["@type"] in ("fe:ChordEvent", "fe:KeyEstimate"):
            engine.delete(node["@id"])
    for node in chords_to_jsonld(chords):
        engine.create(node)
    if key is not None:
        engine.create(key_to_jsonld(key))
    engine.validate()
    exported = export_configuration(engine, state_path)

    names = [c.name for c in chords]
    distinct = sorted(set(names))
    key_name = key.name if key else "?"
    print(f"Acordes en '{song_id}': {len(chords)} eventos, {len(distinct)} distintos; tonalidad: {key_name}")
    print(f"  {distinct[:14]} -> {exported}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Detecta la progresión de acordes")
    parser.add_argument("song_id", help="id de la canción en data/songs/")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id))
