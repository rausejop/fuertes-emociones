"""Edición y persistencia de la letra de una canción.

Permite EDITAR el texto de la letra y GRABARLO EN DISCO en el fichero
correspondiente (``lyrics/corrected.txt``) y, a la vez, reflejarlo en el grafo
de análisis (``analysis.jsonld``: nodos ``fe:LyricLine``) que alimenta el
karaoke y el panel de letra en pantalla. Los tiempos (sincronía con el audio)
se preservan emparejando por orden; si cambia el número de líneas, el rango
temporal de la voz se reparte de forma uniforme (best-effort).

Trazabilidad: REQ-F-02 (letras), REQ-F-10 (edición CRUD persistente).
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from src.core import library

_LOCK = threading.Lock()


class LyricsError(RuntimeError):
    """Fallo controlado al leer/guardar la letra (specs.txt §10)."""


def _analysis_path(song_id: str) -> Path:
    return library.song_dir(song_id) / "analysis.jsonld"


def _corrected_path(song_id: str) -> Path:
    return library.song_dir(song_id) / "lyrics" / "corrected.txt"


def _lyric_nodes(graph: list[dict[str, Any]]) -> list[dict[str, Any]]:
    nodes = [n for n in graph if n.get("@type") == "fe:LyricLine"]
    nodes.sort(key=lambda n: str(n.get("@id", "")))
    return nodes


def read_lines(song_id: str) -> list[str]:
    """Devuelve las líneas de letra actuales (texto), en orden temporal."""
    path = _analysis_path(song_id)
    if not path.exists():
        return []
    try:
        document: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise LyricsError(f"análisis ilegible: {exc}") from exc
    return [str(n.get("fe:text", "")) for n in _lyric_nodes(document.get("@graph", []))]


def save_lines(song_id: str, lines: list[str]) -> int:
    """Guarda la letra editada en disco (corrected.txt + analysis.jsonld).

    Empareja por orden con las líneas existentes para CONSERVAR los tiempos; si
    el número de líneas cambia, reparte el rango temporal vocal uniformemente.
    Devuelve el número de líneas guardadas.
    """
    clean = [ln.rstrip() for ln in lines]
    with _LOCK:
        path = _analysis_path(song_id)
        if not path.exists():
            raise LyricsError("esta canción no tiene análisis todavía")
        try:
            document: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as exc:
            raise LyricsError(f"análisis ilegible: {exc}") from exc

        graph: list[dict[str, Any]] = document.get("@graph", [])
        existing = _lyric_nodes(graph)
        timings = [(float(n.get("fe:startS", 0.0)), float(n.get("fe:endS", 0.0))) for n in existing]

        new_nodes = _rebuild_lyric_nodes(clean, existing, timings)

        # Sustituye los nodos de letra antiguos por los nuevos en el grafo.
        rest = [n for n in graph if n.get("@type") != "fe:LyricLine"]
        document["@graph"] = rest + new_nodes
        _atomic_write_json(path, document)

        # Graba también el fichero de letra corregida editable a mano.
        corrected = _corrected_path(song_id)
        corrected.parent.mkdir(parents=True, exist_ok=True)
        corrected.write_text("\n".join(clean) + "\n", encoding="utf-8")
    return len(clean)


def _rebuild_lyric_nodes(
    lines: list[str],
    existing: list[dict[str, Any]],
    timings: list[tuple[float, float]],
) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []
    same_count = len(lines) == len(existing)
    # Rango temporal de la voz para repartir si cambió el número de líneas.
    span_start = timings[0][0] if timings else 0.0
    span_end = timings[-1][1] if timings else float(len(lines))
    seg = (span_end - span_start) / max(1, len(lines))
    for i, text in enumerate(lines):
        if same_count:
            start_s, end_s = timings[i]
            prev_text = str(existing[i].get("fe:text", ""))
            # Conserva los tiempos por palabra solo si la línea no cambió.
            words = existing[i].get("fe:words", []) if text == prev_text else []
        else:
            start_s = span_start + i * seg
            end_s = start_s + seg
            words = []
        nodes.append(
            {
                "@id": f"fe:lyric/{i:05d}",
                "@type": "fe:LyricLine",
                "fe:track": {"@id": "fe:track/vocals"},
                "fe:startS": start_s,
                "fe:endS": end_s,
                "fe:text": text,
                "fe:words": words,
            }
        )
    return nodes


def _atomic_write_json(path: Path, document: dict[str, Any]) -> None:
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)
