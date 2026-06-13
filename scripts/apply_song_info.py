"""Inyecta la ficha y la formación de una canción como nodos JSON-LD.

Lee ``data/songs/<id>/info.json`` (fuente editable: título, artista, disco, año,
notas y banda) y escribe los nodos ``fe:SongInfo`` y ``fe:BandMember`` en el
``analysis.jsonld`` de esa canción. Así NADA está hardcodeado: cada canción
define en su propio grafo JSON-LD sus artistas, instrumentos, disco, estética
y formación, que el frontend consume para montar la banda y la ficha.

Uso: ``uv run python scripts/apply_song_info.py <song-id>``

Trazabilidad: REQ-F-09 (formación real por canción), REQ-NF-01 (todo en JSON-LD).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402


def audience_for_year(year: int) -> int:
    """Aforo por defecto derivado del año de estreno de la canción.

    Crece con las décadas (fama y venues mayores con el tiempo), acotado a un
    rango razonable para rendimiento. p. ej. 1986 → ~180.

    Trazabilidad: REQ-F-09.
    """
    if not year:
        return 70
    return max(40, min(400, round((year - 1950) * 5)))


def song_info_to_nodes(info: dict[str, Any]) -> list[dict[str, Any]]:
    """Convierte el info.json en nodos JSON-LD (ficha + miembros de banda).

    El aforo se deriva del año de estreno salvo que ``info.json`` lo fije.

    Trazabilidad: REQ-F-09, REQ-NF-01.
    """
    year = int(info.get("year", 0))
    audience = int(info["audience"]) if "audience" in info else audience_for_year(year)
    nodes: list[dict[str, Any]] = [
        {
            "@id": "fe:song/info",
            "@type": "fe:SongInfo",
            "fe:title": info.get("title", ""),
            "fe:artist": info.get("artist", ""),
            "fe:album": info.get("album", ""),
            "fe:year": info.get("year", 0),
            "fe:bannerTitle": info.get("bannerTitle", info.get("artist", "")),
            "fe:notes": info.get("notes", ""),
            "fe:audience": audience,
            # Ficha de investigación profunda (verificada en varias fuentes).
            "fe:label": info.get("label", ""),
            "fe:composer": info.get("composer", ""),
            "fe:trackPosition": int(info.get("trackPosition", 0)),
            "fe:tracklist": list(info.get("tracklist", [])),
            "fe:meaning": info.get("meaning", ""),
            "fe:history": info.get("history", ""),
            "fe:anecdotes": info.get("anecdotes", ""),
            "fe:sources": list(info.get("sources", [])),
            "fe:cover": "cover.jpg" if info.get("_hasCover") else "",
            # Mapeo de los 6 canales funcionales fijos: {canalId: [stems]}. Se
            # serializa a JSON para sobrevivir intacto al round-trip del grafo.
            # Vacío => el frontend usa los stems por defecto de cada canal.
            "fe:channelMap": (
                json.dumps(info["channelMap"], ensure_ascii=False) if info.get("channelMap") else ""
            ),
            # Etiquetas localizadas por stem {stem: {es, en}} para las tablaturas
            # individuales (p. ej. winds -> Violines/Violins en esta canción).
            "fe:trackLabels": (
                json.dumps(info["trackLabels"], ensure_ascii=False) if info.get("trackLabels") else ""
            ),
        }
    ]
    for order, member in enumerate(info.get("band", [])):
        node: dict[str, Any] = {
            "@id": f"fe:band/{order:02d}",
            "@type": "fe:BandMember",
            "fe:name": member.get("name", ""),
            "fe:role": member.get("role", ""),
            "fe:instrument": member.get("instrument", ""),
            "fe:track": member.get("track", "vocals"),
            "fe:pose": member.get("pose", "guitar"),
            "fe:posX": float(member.get("pos", [0, 0])[0]),
            "fe:posZ": float(member.get("pos", [0, 0])[1]),
            "fe:order": order,
        }
        if member.get("model"):
            node["fe:model"] = member["model"]
        if member.get("kind"):
            node["fe:kind"] = member["kind"]
        if member.get("canal"):
            node["fe:canal"] = member["canal"]  # canal orquestal funcional que sirve
        nodes.append(node)
    return nodes




def main(song_id: str) -> int:
    """Aplica la ficha de la canción a su grafo de análisis.

    Trazabilidad: REQ-F-09, REQ-NF-01.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    info_path = directory / "info.json"
    if not state_path.exists():
        print(f"ERROR: no existe el analisis de '{song_id}' en {state_path}")
        return 1
    if not info_path.exists():
        print(f"ERROR: falta la ficha editable en {info_path}")
        return 1

    info = json.loads(info_path.read_text(encoding="utf-8"))
    info["_hasCover"] = (directory / "cover.jpg").exists()
    engine = GraphEngine()
    import_configuration(engine, state_path)

    # Reemplaza cualquier ficha/banda previa.
    for node in engine.read_all():
        if node["@type"] in ("fe:SongInfo", "fe:BandMember"):
            engine.delete(node["@id"])
    for node in song_info_to_nodes(info):
        engine.create(node)

    triples = engine.validate()
    exported = export_configuration(engine, state_path)
    members = len(info.get("band", []))
    print(f"Ficha aplicada a '{song_id}': {members} musicos ({triples} triples) en {exported}")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Aplica la ficha JSON-LD de una canción")
    parser.add_argument("song_id", help="id de la canción en data/songs/")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id))
