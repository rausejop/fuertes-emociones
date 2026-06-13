"""Tests del exportador de Sonic Pi (REQ-F-10, REQ-F-03).

Trazabilidad: REQ-F-10, REQ-F-03.
"""

from __future__ import annotations

from src.core.sonicpi_export import song_to_sonicpi


def _analysis() -> dict:  # type: ignore[type-arg]
    return {
        "@graph": [
            {"@type": "fe:SongInfo", "fe:title": "Demo"},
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
                "fe:track": {"@id": "fe:track/guitar"},
                "fe:midi": 67,
                "fe:startS": 0.5,
                "fe:durationS": 0.5,
            },
            {"@type": "fe:OnsetGrid", "fe:onsetTimesS": [0.0, 0.6]},
        ]
    }


def test_generates_valid_sonicpi() -> None:
    """El código usa building blocks (define), parámetros y los llama en hilos.

    Trazabilidad: REQ-F-10, REQ-F-03.
    """
    code = song_to_sonicpi(_analysis())
    assert "use_bpm 100.0" in code
    assert "in_thread do" in code
    assert "use_synth :pluck" in code  # pista de guitarra
    assert "define :guitar_p1 do |root, amp|" in code  # building block con parámetros
    assert "play root + 0" in code  # nota raíz del bloque (transposición por parámetro)
    assert "guitar_p1 64" in code  # llamada al bloque con su root
    assert "sleep" in code
    assert "sample :drum_snare_hard" in code  # percusión
    # bloques balanceados: cada 'do' se cierra con un 'end'.
    import re

    assert len(re.findall(r"\bdo\b", code)) == len(re.findall(r"\bend\b", code))


def test_repeating_pattern_uses_loop() -> None:
    """Un compás que se repite se define una vez y se llama en un bucle .times.

    Trazabilidad: REQ-F-10, REQ-F-03.
    """
    # Tres compases idénticos (misma figura) en la guitarra → un bloque + bucle.
    notes = []
    for bar in range(3):
        base = bar * 4 * 0.6  # 4 beats por compás a 100 bpm ≈ 2.4 s
        notes.append(
            {
                "@type": "fe:NoteEvent",
                "fe:track": {"@id": "fe:track/guitar"},
                "fe:midi": 60,
                "fe:startS": base,
                "fe:durationS": 0.5,
            }
        )
    analysis = {
        "@graph": [{"@type": "fe:BeatGrid", "fe:tempoBpm": 100.0}, *notes],
    }
    code = song_to_sonicpi(analysis)
    assert "3.times do" in code
    assert code.count("define :guitar_p1") == 1


def test_empty_analysis_minimal() -> None:
    """Sin notas, devuelve al menos el use_bpm.

    Trazabilidad: REQ-F-10.
    """
    code = song_to_sonicpi({"@graph": []})
    assert "use_bpm" in code
