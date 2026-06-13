"""Tests del tracking melódico, rítmico y de letras (REQ-F-02, REQ-F-03).

Usan audio sintético con verdad-terreno conocida para validar los criterios de
aceptación: las notas detectadas coinciden con el pitch real y las marcas de
tiempo de la letra se preservan con desfase ≤ 200 ms.

Trazabilidad: REQ-F-02, REQ-F-03, REQ-NF-01 (nodos JSON-LD del análisis).
"""

from __future__ import annotations

import logging
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from src.audio.extractor import AudioExtractionError
from src.audio.tracking import (
    BeatGrid,
    beats_to_jsonld,
    envelope_to_jsonld,
    lyrics_to_jsonld,
    notes_to_jsonld,
    onsets_to_jsonld,
    parse_vtt_lyrics,
    track_beats,
    track_envelope,
    track_melody,
    track_onsets,
)
from src.core.graph_engine import GraphEngine, build_default_state

logger = logging.getLogger(__name__)

SAMPLE_RATE = 22050
# Verdad-terreno de la melodía sintética: (nombre, frecuencia Hz, duración s).
MELODY = (("A4", 440.0, 0.6), ("C5", 523.25, 0.6), ("E5", 659.25, 0.6))
LYRICS_SYNC_TOLERANCE_S = 0.2  # criterio de aceptación REQ-F-02

VTT_FIXTURE = """WEBVTT

00:00:01.000 --> 00:00:03.200
Primera <i>línea</i> de la letra

00:00:03.500 --> 00:00:05.000 align:start
Segunda línea
Segunda parte

00:00:05.500 --> 00:00:07.000
Segunda línea Segunda parte
"""


@pytest.fixture()
def melody_wav(tmp_path: Path) -> Path:
    """Genera una melodía de 3 notas puras con fundidos para evitar clics.

    Trazabilidad: REQ-F-03 (material de referencia).
    """
    fade = int(0.01 * SAMPLE_RATE)
    envelope_parts = []
    for _name, frequency, duration in MELODY:
        t = np.linspace(0, duration, int(SAMPLE_RATE * duration), endpoint=False)
        tone = 0.4 * np.sin(2 * np.pi * frequency * t)
        tone[:fade] *= np.linspace(0, 1, fade)
        tone[-fade:] *= np.linspace(1, 0, fade)
        envelope_parts.append(tone)
    path = tmp_path / "melody.wav"
    sf.write(path, np.concatenate(envelope_parts), SAMPLE_RATE)
    return path


@pytest.fixture()
def click_track(tmp_path: Path) -> Path:
    """Genera 8 s de clics a 120 BPM exactos (pulso cada 0,5 s).

    Trazabilidad: REQ-F-09 (ritmo global de referencia).
    """
    rng = np.random.default_rng(seed=7)
    samples = np.zeros(SAMPLE_RATE * 8)
    burst = rng.normal(0, 1, int(0.005 * SAMPLE_RATE)) * np.linspace(1, 0, int(0.005 * SAMPLE_RATE))
    for beat in np.arange(0, 8.0, 0.5):
        start = int(beat * SAMPLE_RATE)
        samples[start : start + burst.shape[0]] += 0.8 * burst
    path = tmp_path / "clicks.wav"
    sf.write(path, samples, SAMPLE_RATE)
    return path


def test_track_melody_matches_ground_truth(melody_wav: Path) -> None:
    """Criterio de aceptación REQ-F-03: las notas detectadas == pitch real.

    Trazabilidad: REQ-F-03.
    """
    notes = track_melody(melody_wav)
    sustained = [note for note in notes if note.duration_s >= 0.3]
    detected_names = [note.name for note in sustained]
    expected_names = [name for name, _f, _d in MELODY]
    logger.info("REQ-F-03: notas detectadas = %s (esperadas %s)", detected_names, expected_names)
    assert detected_names == expected_names

    expected_starts = np.cumsum([0.0] + [d for _n, _f, d in MELODY][:-1])
    for note, expected_start in zip(sustained, expected_starts):
        assert abs(note.start_s - float(expected_start)) < 0.15


def test_track_beats_finds_120_bpm(click_track: Path) -> None:
    """El tempo detectado en el material de referencia es 120 BPM ± 5.

    Trazabilidad: REQ-F-09.
    """
    grid = track_beats(click_track)
    logger.info("REQ-F-09: tempo detectado = %.2f BPM, %d pulsos", grid.tempo_bpm, len(grid.beat_times_s))
    assert 115.0 <= grid.tempo_bpm <= 125.0
    assert len(grid.beat_times_s) >= 10
    # Cada pulso detectado cae cerca de un múltiplo de 0,5 s.
    for beat in grid.beat_times_s:
        nearest = round(beat / 0.5) * 0.5
        assert abs(beat - nearest) < 0.1


def test_parse_vtt_preserves_timestamps_within_tolerance() -> None:
    """Criterio de aceptación REQ-F-02: desfase letra–audio ≤ 200 ms.

    Trazabilidad: REQ-F-02.
    """
    lines = parse_vtt_lyrics(VTT_FIXTURE)
    assert len(lines) == 2  # la tercera cue es un duplicado rodante y se descarta
    assert lines[0].text == "Primera línea de la letra"
    assert lines[1].text == "Segunda línea Segunda parte"

    drift_first = abs(lines[0].start_s - 1.0)
    drift_second = abs(lines[1].start_s - 3.5)
    logger.info("REQ-F-02: desfases = %.3fs / %.3fs", drift_first, drift_second)
    assert drift_first <= LYRICS_SYNC_TOLERANCE_S
    assert drift_second <= LYRICS_SYNC_TOLERANCE_S
    assert lines[0].end_s == pytest.approx(3.2, abs=LYRICS_SYNC_TOLERANCE_S)


def test_track_onsets_finds_clicks(click_track: Path) -> None:
    """Los onsets detectados caen sobre la rejilla de clics de referencia.

    Trazabilidad: REQ-F-06 (animación de batería por golpe).
    """
    onsets = track_onsets(click_track)
    assert len(onsets) >= 12
    for onset in onsets:
        nearest = round(onset / 0.5) * 0.5
        assert abs(onset - nearest) < 0.08

    node = onsets_to_jsonld("drums", onsets)
    assert node["@id"] == "fe:onsets/drums"
    assert node["fe:onsetTimesS"] == list(onsets)


def test_track_envelope_is_normalized(click_track: Path) -> None:
    """La envolvente RMS está en [0, 1] y cubre toda la duración al fps pedido.

    Trazabilidad: REQ-F-08, REQ-F-09.
    """
    fps = 20
    envelope = track_envelope(click_track, fps=fps)
    assert all(0.0 <= value <= 1.0 for value in envelope)
    assert max(envelope) == 1.0
    expected_frames = 8 * fps
    assert abs(len(envelope) - expected_frames) <= fps  # tolerancia de un segundo

    node = envelope_to_jsonld("drums", envelope, fps)
    assert node["fe:fps"] == fps
    assert len(node["fe:values"]) == len(envelope)


def test_missing_audio_raises_controlled_error(tmp_path: Path) -> None:
    """Ficheros inexistentes producen AudioExtractionError, no fallos genéricos.

    Trazabilidad: specs.txt §10.
    """
    with pytest.raises(AudioExtractionError):
        track_melody(tmp_path / "no_existe.wav")
    with pytest.raises(AudioExtractionError):
        track_beats(tmp_path / "no_existe.wav")


def test_analysis_converts_to_valid_jsonld(melody_wav: Path) -> None:
    """Los resultados del análisis se integran como nodos JSON-LD válidos (RDFLib).

    Trazabilidad: REQ-NF-01, REQ-F-02, REQ-F-03.
    """
    engine = GraphEngine()
    build_default_state(engine)

    notes = track_melody(melody_wav)
    grid = BeatGrid(tempo_bpm=120.0, beat_times_s=(0.0, 0.5, 1.0))
    lyrics = parse_vtt_lyrics(VTT_FIXTURE)

    for node in notes_to_jsonld("vocals", notes):
        engine.create(node)
    engine.create(beats_to_jsonld(grid))
    for node in lyrics_to_jsonld(lyrics):
        engine.create(node)

    triples = engine.validate()
    total_nodes = len(engine.read_all())
    logger.info("REQ-NF-01: %d nodos de análisis validados (%d triples)", total_nodes, triples)
    assert triples >= total_nodes
    # Las notas quedan enlazadas a su pista (grafo de dependencias activo).
    first_note = engine.read("fe:note/vocals/00000")
    assert first_note["fe:track"] == {"@id": "fe:track/vocals"}
