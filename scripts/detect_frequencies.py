"""Detecta la huella de frecuencias de cada stem e inyecta nodos JSON-LD.

Para canciones YA procesadas: carga cada stem WAV de ``data/songs/<id>/stems/``
(que Demucs ya aisló) y calcula su rango de frecuencias real (graves, agudos,
centroide, pico) con ``track_spectrum``, escribiendo un nodo ``fe:SpectralProfile``
por instrumento en el ``analysis.jsonld``. NO vuelve a separar (reusa los stems).
El mezclador muestra entonces la banda de frecuencias de cada canal.

Uso: ``uv run python scripts/detect_frequencies.py <song-id>``

Trazabilidad: REQ-F-08, REQ-F-10 (frecuencia por instrumento), REQ-NF-01.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.extractor import SEVEN_STEMS  # noqa: E402
from src.audio.tracking import spectrum_to_jsonld, track_spectrum  # noqa: E402
from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402


def main(song_id: str) -> int:
    """Inyecta la huella de frecuencias de cada stem en el grafo de la canción.

    Trazabilidad: REQ-F-08, REQ-F-10.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    stems_dir = directory / "stems"
    if not state_path.exists():
        print(f"ERROR: no existe el analisis de '{song_id}' en {state_path}")
        return 1

    engine = GraphEngine()
    import_configuration(engine, state_path)

    # Reemplaza cualquier huella previa.
    for node in engine.read_all():
        if node["@type"] == "fe:SpectralProfile":
            engine.delete(node["@id"])

    detected = 0
    for instrument in SEVEN_STEMS:
        wav = stems_dir / f"{instrument}.wav"
        if not wav.exists():
            print(f"  (sin stem) {instrument}")
            continue
        profile = track_spectrum(wav)
        engine.create(spectrum_to_jsonld(instrument, profile))
        detected += 1
        print(
            f"  {instrument:8s}  {profile.low_hz:7.0f}-{profile.high_hz:7.0f} Hz  "
            f"centroide {profile.centroid_hz:6.0f}  pico {profile.peak_hz:6.0f}"
        )

    engine.validate()
    exported = export_configuration(engine, state_path)
    print(f"Frecuencias detectadas en '{song_id}': {detected} instrumentos en {exported}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Detecta la frecuencia de cada stem")
    parser.add_argument("song_id", help="id de la canción en data/songs/")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id))
