"""Genera código Sonic Pi (.rb) editable a partir del análisis de una canción.

En vez de volcar una lista plana de ``play``/``sleep``, sigue el estilo del
tutorial de Sonic Pi: descompone cada instrumento en COMPASES, detecta los
compases que se REPITEN y los define como BUILDING BLOCKS reutilizables
(``define :guitar_p1 do |root, amp| … end``), pasando PARÁMETROS por bloque
(transposición ``root`` y volumen ``amp``) y llamándolos en BUCLES
(``4.times do … end``) cuando un patrón se repite. Así el código es compacto,
legible y editable, y es la base del editor low-code/no-code.

Trazabilidad: REQ-F-10 (exportación), REQ-F-03 (notación → código editable).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

MELODIC_TRACKS = ("vocals", "guitar", "bass", "piano", "winds")
# Sintetizador de Sonic Pi por pista (timbre aproximado).
SYNTH = {
    "vocals": "pretty_bell",
    "guitar": "pluck",
    "bass": "fm",
    "piano": "piano",
    "winds": "prophet",
}
DRUM_SAMPLE = "drum_snare_hard"
BEATS_PER_BAR = 4.0
GRID = 0.25  # cuantización de offsets dentro del compás (1/16)
MIN_SLEEP = 0.0625


def _beats(seconds: float, bpm: float) -> float:
    return seconds * bpm / 60.0


def _snap(beat: float) -> float:
    return round(round(beat / GRID) * GRID, 3)


def _collapse(seq: list[tuple[Any, ...]]) -> list[tuple[tuple[Any, ...], int]]:
    """Agrupa operaciones consecutivas idénticas en (op, repeticiones)."""
    out: list[tuple[tuple[Any, ...], int]] = []
    i = 0
    while i < len(seq):
        j = i
        while j < len(seq) and seq[j] == seq[i]:
            j += 1
        out.append((seq[i], j - i))
        i = j
    return out


def _melodic_blocks(
    track: str, notes: list[dict[str, Any]], bpm: float
) -> tuple[list[str], list[str]]:
    """Devuelve (defines de bloques, hilo) para un instrumento melódico.

    Trazabilidad: REQ-F-10.
    """
    events: list[tuple[float, int, float]] = []
    for note in notes:
        start = _beats(float(note.get("fe:startS", 0.0)), bpm)
        dur = max(MIN_SLEEP, round(_beats(float(note.get("fe:durationS", 0.2)), bpm), 3))
        events.append((start, int(note.get("fe:midi", 60)), dur))
    events.sort()

    bars: dict[int, list[tuple[float, int, float]]] = {}
    max_bar = 0
    for start, midi, dur in events:
        bar = int(start // BEATS_PER_BAR)
        off = _snap(start - bar * BEATS_PER_BAR)
        bars.setdefault(bar, []).append((off, midi, dur))
        max_bar = max(max_bar, bar)

    # Cada compás se reduce a una firma RELATIVA a su nota raíz; las firmas
    # iguales comparten un bloque y solo cambia el parámetro `root`.
    defs: dict[tuple[tuple[float, int, float], ...], str] = {}
    bodies: list[tuple[str, tuple[tuple[float, int, float], ...]]] = []
    seq: list[tuple[Any, ...]] = []
    for bar in range(max_bar + 1):
        evs = sorted(bars.get(bar, []))
        if not evs:
            seq.append(("rest",))
            continue
        root = evs[0][1]
        rel = tuple((off, midi - root, dur) for off, midi, dur in evs)
        if rel not in defs:
            name = f"{track}_p{len(defs) + 1}"
            defs[rel] = name
            bodies.append((name, rel))
        seq.append(("call", defs[rel], root))

    block_lines: list[str] = []
    for name, rel in bodies:
        block_lines.append(f"define :{name} do |root, amp|")
        cursor = 0.0
        for off, relm, dur in rel:
            if off > cursor + 1e-6:
                block_lines.append(f"  sleep {round(off - cursor, 3)}")
                cursor = off
            sign = "+" if relm >= 0 else "-"
            block_lines.append(f"  play root {sign} {abs(relm)}, release: {dur}, amp: amp")
        if cursor < BEATS_PER_BAR - 1e-6:
            block_lines.append(f"  sleep {round(BEATS_PER_BAR - cursor, 3)}")
        block_lines.append("end")
        block_lines.append("")

    thread: list[str] = [f"# --- {track} ---", "in_thread do", f"  use_synth :{SYNTH[track]}"]
    for op, count in _collapse(seq):
        if op[0] == "rest":
            thread.append(f"  sleep {round(BEATS_PER_BAR * count, 3)}")
            continue
        _, name, root = op
        if count > 1:
            thread.append(f"  {count}.times do")
            thread.append(f"    {name} {root}, 0.7")
            thread.append("  end")
        else:
            thread.append(f"  {name} {root}, 0.7")
    thread.append("end")
    thread.append("")
    return block_lines, thread


def _drum_blocks(onsets: list[float], bpm: float) -> tuple[list[str], list[str]]:
    """Bloques reutilizables de percusión por compás (mismo patrón → un bloque)."""
    beats = sorted(_beats(o, bpm) for o in onsets)
    bars: dict[int, list[float]] = {}
    max_bar = 0
    for b in beats:
        bar = int(b // BEATS_PER_BAR)
        bars.setdefault(bar, []).append(_snap(b - bar * BEATS_PER_BAR))
        max_bar = max(max_bar, bar)

    defs: dict[tuple[float, ...], str] = {}
    bodies: list[tuple[str, tuple[float, ...]]] = []
    seq: list[tuple[Any, ...]] = []
    for bar in range(max_bar + 1):
        hits = tuple(sorted(set(bars.get(bar, []))))
        if not hits:
            seq.append(("rest",))
            continue
        if hits not in defs:
            name = f"drums_p{len(defs) + 1}"
            defs[hits] = name
            bodies.append((name, hits))
        seq.append(("call", defs[hits]))

    block_lines: list[str] = []
    for name, hits in bodies:
        block_lines.append(f"define :{name} do |amp|")
        cursor = 0.0
        for off in hits:
            if off > cursor + 1e-6:
                block_lines.append(f"  sleep {round(off - cursor, 3)}")
                cursor = off
            block_lines.append(f"  sample :{DRUM_SAMPLE}, amp: amp")
        if cursor < BEATS_PER_BAR - 1e-6:
            block_lines.append(f"  sleep {round(BEATS_PER_BAR - cursor, 3)}")
        block_lines.append("end")
        block_lines.append("")

    thread: list[str] = ["# --- drums ---", "in_thread do"]
    for op, count in _collapse(seq):
        if op[0] == "rest":
            thread.append(f"  sleep {round(BEATS_PER_BAR * count, 3)}")
            continue
        name = op[1]
        if count > 1:
            thread.append(f"  {count}.times do")
            thread.append(f"    {name} 0.8")
            thread.append("  end")
        else:
            thread.append(f"  {name} 0.8")
    thread.append("end")
    thread.append("")
    return block_lines, thread


def song_to_sonicpi(analysis: dict[str, Any]) -> str:
    """Convierte el documento de análisis JSON-LD en un programa Sonic Pi.

    Trazabilidad: REQ-F-10, REQ-F-03.
    """
    graph = analysis.get("@graph", [])
    bpm = 120.0
    notes_by_track: dict[str, list[dict[str, Any]]] = {}
    onsets: list[float] = []
    title = ""
    for node in graph:
        node_type = node.get("@type")
        if node_type == "fe:BeatGrid":
            bpm = float(node.get("fe:tempoBpm", 120.0)) or 120.0
        elif node_type == "fe:NoteEvent":
            track = str(node.get("fe:track", {}).get("@id", "")).split("/")[-1]
            notes_by_track.setdefault(track, []).append(node)
        elif node_type == "fe:OnsetGrid":
            onsets = [float(o) for o in node.get("fe:onsetTimesS", [])]
        elif node_type == "fe:SongInfo":
            title = str(node.get("fe:title", ""))

    header: list[str] = [
        f"# {title} — generado por Fuertes Emociones (editable en Sonic Pi)",
        "# Cada instrumento usa 'building blocks' (define) que se llaman en bucles.",
        f"use_bpm {round(bpm, 2)}",
        "",
    ]
    all_blocks: list[str] = []
    all_threads: list[str] = []
    for track in MELODIC_TRACKS:
        if notes_by_track.get(track):
            blocks, thread = _melodic_blocks(track, notes_by_track[track], bpm)
            all_blocks += blocks
            all_threads += thread
    if onsets:
        blocks, thread = _drum_blocks(onsets, bpm)
        all_blocks += blocks
        all_threads += thread

    if all_blocks:
        all_blocks = ["# === Building blocks (patrones reutilizables) ==="] + all_blocks
    return "\n".join(header + all_blocks + all_threads)


def export_song_sonicpi(analysis_path: Path) -> str:
    """Lee el análisis JSON-LD de una canción y devuelve su código Sonic Pi.

    Trazabilidad: REQ-F-10.
    """
    analysis = json.loads(analysis_path.read_text(encoding="utf-8"))
    return song_to_sonicpi(analysis)
