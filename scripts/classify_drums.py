"""Clasifica los golpes de batería de una canción ya procesada.

Lee los onsets del ``analysis.jsonld`` (fe:OnsetGrid de la batería), clasifica
cada golpe en bombo/caja/charles con ``classify_drum_onsets`` sobre el stem
``stems/drums.wav`` (sin re-separar) y reescribe el nodo con ``fe:onsetKinds``.
Alimenta el kit de batería (mano der.=plato, mano izq.=caja, pie=bombo).

Uso: ``uv run python scripts/classify_drums.py <song-id>``

Trazabilidad: REQ-F-06 (percusión), REQ-F-08 (kit 3D).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.tracking import classify_drum_onsets, onsets_to_jsonld  # noqa: E402
from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402


def main(song_id: str) -> int:
    """Reinyecta los golpes clasificados en el grafo de la canción.

    Trazabilidad: REQ-F-06.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    drums = directory / "stems" / "drums.wav"
    if not state_path.exists() or not drums.exists():
        print(f"ERROR: falta analysis.jsonld o drums.wav de '{song_id}'")
        return 1

    engine = GraphEngine()
    import_configuration(engine, state_path)
    grid = next(
        (n for n in engine.read_all() if n["@type"] == "fe:OnsetGrid" and n["@id"] == "fe:onsets/drums"),
        None,
    )
    if grid is None:
        print(f"ERROR: '{song_id}' no tiene onsets de batería")
        return 1

    onsets = tuple(float(value) for value in grid.get("fe:onsetTimesS", []))
    kinds = classify_drum_onsets(drums, onsets)
    engine.delete(grid["@id"])
    engine.create(onsets_to_jsonld("drums", onsets, kinds))
    engine.validate()
    exported = export_configuration(engine, state_path)

    counts = {kind: kinds.count(kind) for kind in ("kick", "snare", "hihat")}
    print(f"Golpes clasificados en '{song_id}': {len(onsets)} ({counts}) en {exported}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Clasifica los golpes de batería")
    parser.add_argument("song_id", help="id de la canción en data/songs/")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id))
