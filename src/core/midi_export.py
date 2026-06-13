"""Exportación de una canción analizada a un fichero MIDI (Standard MIDI File).

Escribe un SMF de formato 1 (una pista por instrumento) en Python puro, sin
dependencias, a partir de los nodos JSON-LD del análisis (``fe:NoteEvent`` por
pista, ``fe:BeatGrid`` para el tempo, ``fe:OnsetGrid`` para la percusión).

Trazabilidad: REQ-F-03 (notación/melodía exportable), REQ-F-10 (exportación).
"""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Any

TICKS_PER_QUARTER = 480
MELODIC_TRACKS = ("vocals", "guitar", "bass", "piano", "winds")
# Programa General MIDI por pista (timbre aproximado).
GM_PROGRAM = {
    "vocals": 52,  # Choir Aahs
    "guitar": 27,  # Electric Guitar (clean)
    "bass": 33,  # Electric Bass (finger)
    "piano": 0,  # Acoustic Grand Piano
    "winds": 65,  # Alto Sax
}
DRUM_CHANNEL = 9  # canal 10 (0-indexado) = percusión GM
DRUM_NOTE = 38  # Acoustic Snare
DRUM_HIT_TICKS = TICKS_PER_QUARTER // 4


def _vlq(value: int) -> bytes:
    """Codifica un entero como cantidad de longitud variable (VLQ) de MIDI.

    Trazabilidad: REQ-F-10.
    """
    buffer = value & 0x7F
    out = bytearray()
    value >>= 7
    while value:
        buffer <<= 8
        buffer |= (value & 0x7F) | 0x80
        value >>= 7
    while True:
        out.append(buffer & 0xFF)
        if buffer & 0x80:
            buffer >>= 8
        else:
            break
    return bytes(out)


def _track_chunk(events: list[tuple[int, bytes]]) -> bytes:
    """Construye un chunk MTrk a partir de eventos (tick_absoluto, datos).

    Trazabilidad: REQ-F-10.
    """
    events.sort(key=lambda item: item[0])
    body = bytearray()
    last = 0
    for tick, data in events:
        body += _vlq(tick - last)
        body += data
        last = tick
    body += _vlq(0) + b"\xff\x2f\x00"  # End of Track
    return b"MTrk" + struct.pack(">I", len(body)) + bytes(body)


def _seconds_to_ticks(seconds: float, bpm: float) -> int:
    return max(0, round(seconds * bpm / 60.0 * TICKS_PER_QUARTER))


def song_to_midi(analysis: dict[str, Any]) -> bytes:
    """Convierte el documento de análisis JSON-LD en bytes de un SMF formato 1.

    Trazabilidad: REQ-F-03, REQ-F-10.
    """
    graph = analysis.get("@graph", [])
    bpm = 120.0
    notes_by_track: dict[str, list[dict[str, Any]]] = {}
    onsets: list[float] = []
    for node in graph:
        node_type = node.get("@type")
        if node_type == "fe:BeatGrid":
            bpm = float(node.get("fe:tempoBpm", 120.0)) or 120.0
        elif node_type == "fe:NoteEvent":
            track = str(node.get("fe:track", {}).get("@id", "")).split("/")[-1]
            notes_by_track.setdefault(track, []).append(node)
        elif node_type == "fe:OnsetGrid":
            onsets = [float(o) for o in node.get("fe:onsetTimesS", [])]

    tracks: list[bytes] = []

    # Pista 0: tempo.
    tempo_us = max(1, round(60_000_000 / bpm))
    meta = bytearray(b"\xff\x51\x03") + struct.pack(">I", tempo_us)[1:]
    tracks.append(_track_chunk([(0, bytes(meta))]))

    # Una pista por instrumento melódico.
    for index, track in enumerate(MELODIC_TRACKS):
        notes = notes_by_track.get(track, [])
        if not notes:
            continue
        channel = index if index < DRUM_CHANNEL else index + 1
        events: list[tuple[int, bytes]] = [
            (0, bytes([0xC0 | channel, GM_PROGRAM[track]]))  # cambio de programa
        ]
        for note in notes:
            midi = int(note.get("fe:midi", 60))
            start = _seconds_to_ticks(float(note.get("fe:startS", 0.0)), bpm)
            end = start + max(1, _seconds_to_ticks(float(note.get("fe:durationS", 0.2)), bpm))
            events.append((start, bytes([0x90 | channel, midi & 0x7F, 90])))
            events.append((end, bytes([0x80 | channel, midi & 0x7F, 0])))
        tracks.append(_track_chunk(events))

    # Pista de percusión desde los onsets.
    if onsets:
        drum_events: list[tuple[int, bytes]] = []
        for onset in onsets:
            start = _seconds_to_ticks(onset, bpm)
            drum_events.append((start, bytes([0x90 | DRUM_CHANNEL, DRUM_NOTE, 100])))
            drum_events.append((start + DRUM_HIT_TICKS, bytes([0x80 | DRUM_CHANNEL, DRUM_NOTE, 0])))
        tracks.append(_track_chunk(drum_events))

    header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), TICKS_PER_QUARTER)
    return header + b"".join(tracks)


def export_song_midi(analysis_path: Path) -> bytes:
    """Lee el análisis JSON-LD de una canción y devuelve su MIDI.

    Trazabilidad: REQ-F-10.
    """
    analysis = json.loads(analysis_path.read_text(encoding="utf-8"))
    return song_to_midi(analysis)
