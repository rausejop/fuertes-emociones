"""Tests del pipeline de extracción de audio (REQ-F-01).

Los tests rápidos usan audio sintético generado con numpy. El test de
integración (marcado ``slow``) ejecuta la separación Demucs real y valida el
criterio de aceptación: 7 WAV no vacíos y suma de stems ≈ mezcla original.

Trazabilidad: REQ-F-01 (Separación de Audio), REQ-F-08 (derivación de vientos).
"""

from __future__ import annotations

import logging
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from src.audio.extractor import (
    SEVEN_STEMS,
    AudioExtractionError,
    derive_winds,
    download_audio,
    extract_seven_stems,
)

logger = logging.getLogger(__name__)

SAMPLE_RATE = 44100
# Tolerancia documentada (specs.txt §2, REQ-F-01): la suma de stems debe
# correlacionar fuertemente con la mezcla original. Demucs no garantiza
# aditividad exacta, por lo que se exige correlación > 0.90.
RECONSTRUCTION_MIN_CORRELATION = 0.90


@pytest.fixture()
def synthetic_mix(tmp_path: Path) -> Path:
    """Genera una mezcla estéreo de 3 s: graves, melodía media y ruido percusivo.

    Trazabilidad: REQ-F-01 (audio de prueba del criterio de aceptación).
    """
    rng = np.random.default_rng(seed=42)
    t = np.linspace(0, 3.0, SAMPLE_RATE * 3, endpoint=False)
    bass = 0.12 * np.sin(2 * np.pi * 82.4 * t)  # E2
    melody = 0.10 * np.sin(2 * np.pi * 659.3 * t)  # E5
    hits = np.zeros_like(t)
    hits[:: SAMPLE_RATE // 2] = 1.0
    percussion = 0.08 * np.convolve(hits, rng.normal(0, 1, 256), mode="same")
    mono = bass + melody + percussion
    stereo = np.column_stack([mono, mono * 0.9])
    path = tmp_path / "mix.wav"
    sf.write(path, stereo, SAMPLE_RATE)
    return path


def test_derive_winds_is_exact_partition(synthetic_mix: Path, tmp_path: Path) -> None:
    """winds + others reconstruye exactamente la pista "other" de entrada.

    Trazabilidad: REQ-F-01, REQ-F-08.
    """
    winds_path, others_path = derive_winds(synthetic_mix, tmp_path / "out")
    original, _ = sf.read(synthetic_mix, dtype="float64", always_2d=True)
    winds, _ = sf.read(winds_path, dtype="float64", always_2d=True)
    others, _ = sf.read(others_path, dtype="float64", always_2d=True)

    assert winds_path.stat().st_size > 0
    assert others_path.stat().st_size > 0
    reconstruction_error = float(np.max(np.abs((winds + others) - original)))
    logger.info("REQ-F-01/F-08: error máximo de partición winds+others = %e", reconstruction_error)
    # Tolerancia: solo error de cuantización del WAV de salida.
    assert reconstruction_error < 1e-3


def test_derive_winds_extracts_melodic_band(synthetic_mix: Path, tmp_path: Path) -> None:
    """La heurística asigna a "winds" más energía melódica (banda media) que grave.

    Trazabilidad: REQ-F-08.
    """
    winds_path, _ = derive_winds(synthetic_mix, tmp_path / "out")
    winds, rate = sf.read(winds_path, dtype="float64", always_2d=True)
    spectrum = np.abs(np.fft.rfft(winds[:, 0]))
    freqs = np.fft.rfftfreq(winds.shape[0], 1.0 / rate)
    energy_bass = float(spectrum[freqs < 150].sum())
    energy_melodic = float(spectrum[(freqs >= 300) & (freqs <= 2000)].sum())
    logger.info("REQ-F-08: energía grave=%.2f, melódica=%.2f", energy_bass, energy_melodic)
    assert energy_melodic > energy_bass


def test_missing_input_raises_controlled_error(tmp_path: Path) -> None:
    """Un fichero inexistente produce AudioExtractionError, no un fallo genérico.

    Trazabilidad: REQ-F-01, specs.txt §10 (manejo explícito de fallos).
    """
    with pytest.raises(AudioExtractionError):
        extract_seven_stems(tmp_path / "no_existe.wav", tmp_path / "work")


@pytest.mark.network
def test_download_invalid_url_raises(tmp_path: Path) -> None:
    """Una URL inválida produce AudioExtractionError (contingencia de red).

    Trazabilidad: REQ-F-01, specs.txt §10.
    """
    with pytest.raises(AudioExtractionError):
        download_audio("https://invalid.example.invalid/nada", tmp_path)


@pytest.mark.slow
def test_extract_seven_stems_integration(synthetic_mix: Path, tmp_path: Path) -> None:
    """Criterio de aceptación REQ-F-01: 7 WAV no vacíos y suma ≈ mezcla original.

    Trazabilidad: REQ-F-01.
    """
    stems = extract_seven_stems(synthetic_mix, tmp_path / "work")

    assert set(stems) == set(SEVEN_STEMS)
    for name, path in stems.items():
        assert path.exists() and path.stat().st_size > 0, f"pista vacía: {name}"

    original, _ = sf.read(synthetic_mix, dtype="float64", always_2d=True)
    total = np.zeros_like(original)
    # winds + others == other exacto, por lo que se suman las 7 pistas lógicas.
    for path in stems.values():
        stem_audio, _ = sf.read(path, dtype="float64", always_2d=True)
        length = min(total.shape[0], stem_audio.shape[0])
        total[:length] += stem_audio[:length]

    flat_original = original.ravel()
    flat_total = total.ravel()[: flat_original.shape[0]]
    correlation = float(np.corrcoef(flat_original, flat_total)[0, 1])
    logger.info("REQ-F-01: correlación reconstrucción/original = %.4f", correlation)
    assert correlation > RECONSTRUCTION_MIN_CORRELATION
