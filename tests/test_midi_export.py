"""Tests del exportador MIDI (REQ-F-03, REQ-F-10).

Verifica que el análisis JSON-LD se convierte en un Standard MIDI File válido
(cabecera MThd, pistas MTrk, tempo y notas).

Trazabilidad: REQ-F-03, REQ-F-10.
"""

from __future__ import annotations

import struct

from src.core.midi_export import song_to_midi


def _build_analysis() -> dict:  # type: ignore[type-arg]
    return {
        "@graph": [
            {"@type": "fe:BeatGrid", "fe:tempoBpm": 100.0, "fe:beatTimesS": [0.0, 0.6]},
            {
                "@type": "fe:NoteEvent",
                "fe:track": {"@id": "fe:track/guitar"},
                "fe:midi": 64,
                "fe:startS": 0.0,
                "fe:durationS": 0.5,
            },
            {
                "@type": "fe:NoteEvent",
                "fe:track": {"@id": "fe:track/bass"},
                "fe:midi": 40,
                "fe:startS": 0.5,
                "fe:durationS": 0.5,
            },
            {"@type": "fe:OnsetGrid", "fe:onsetTimesS": [0.0, 0.6, 1.2]},
        ]
    }


def test_song_to_midi_is_valid_smf() -> None:
    """Genera un SMF formato 1 con cabecera y varias pistas.

    Trazabilidad: REQ-F-03, REQ-F-10.
    """
    data = song_to_midi(_build_analysis())
    assert data[:4] == b"MThd"
    fmt, ntracks, division = struct.unpack(">HHH", data[8:14])
    assert fmt == 1
    # tempo + guitarra + bajo + percusión = 4 pistas
    assert ntracks == 4
    assert division == 480
    assert data.count(b"MTrk") == 4
    assert data.endswith(b"\xff\x2f\x00")  # End of Track final


def test_empty_analysis_still_valid() -> None:
    """Sin notas, el MIDI sigue siendo válido (solo pista de tempo).

    Trazabilidad: REQ-F-10, specs.txt §10.
    """
    data = song_to_midi({"@graph": []})
    assert data[:4] == b"MThd"
    _fmt, ntracks, _division = struct.unpack(">HHH", data[8:14])
    assert ntracks == 1
