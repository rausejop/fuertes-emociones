"""Pipeline de extracción de pistas: descarga por URL, separación de stems y derivación de vientos.

Flujo completo (todo local y open source, sin servicios de pago):
  1. ``download_audio``: descarga el audio de una URL con yt-dlp y lo convierte a WAV (ffmpeg).
  2. ``separate_stems``: separa 6 stems con Demucs ``htdemucs_6s``
     (vocals, drums, bass, guitar, piano, other).
  3. ``derive_winds``: divide "other" en "winds" (componente armónica filtrada en banda,
     heurística best-effort documentada en specs.txt §2) y "others" (residuo).
  4. ``extract_seven_stems``: orquesta el flujo y devuelve las 7 pistas lógicas.

Trazabilidad: REQ-F-01 (Separación de Audio).
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from src.core.graph_engine import SEVEN_STEMS as SEVEN_STEMS  # noqa: F401 (reexport)

logger = logging.getLogger(__name__)

DEMUCS_MODEL = "htdemucs_6s"
DEMUCS_STEMS = ("vocals", "drums", "bass", "guitar", "piano", "other")

# Banda de paso para la heurística de vientos (rango melódico típico de saxo,
# trompeta y flauta). Documentado como best-effort en specs.txt §2 (REQ-F-08).
WINDS_BAND_HZ = (200.0, 4000.0)

# User-Agent de navegador fijo para todas las descargas (peticionado por el
# usuario): evita bloqueos por user-agent por defecto de las librerías.
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36"
)


class AudioExtractionError(RuntimeError):
    """Fallo controlado del pipeline de extracción (red, formato o separación).

    Trazabilidad: REQ-F-01, specs.txt §10 (manejo explícito de fallos).
    """


def _impersonate_target() -> Any:
    """Objetivo de impersonación de navegador para yt-dlp (requiere curl_cffi).

    Devuelve None si el backend no está instalado, para no romper la descarga.

    Trazabilidad: REQ-F-01.
    """
    try:
        import curl_cffi  # noqa: F401  (solo se comprueba disponibilidad)
        from yt_dlp.networking.impersonate import ImpersonateTarget

        return ImpersonateTarget.from_str("chrome")
    except Exception:  # backend ausente o API distinta: sin impersonación
        return None


def base_ydl_options() -> dict[str, Any]:
    """Opciones comunes de yt-dlp para todas las descargas del proyecto.

    Incluye el User-Agent de Chrome fijo, impersonación de navegador (si
    ``curl_cffi`` está disponible — soluciona el aviso de impersonation), el
    resolutor de retos JS y reintentos con espera entre peticiones para no
    chocar con el rate-limit de YouTube (HTTP 429).

    Trazabilidad: REQ-F-01, REQ-F-02, specs.txt §10.
    """
    options: dict[str, Any] = {
        "quiet": True,
        "noprogress": True,
        "http_headers": {"User-Agent": USER_AGENT},
        "user_agent": USER_AGENT,
        "remote_components": ["ejs:github"],
        "retries": 5,
        "fragment_retries": 5,
        "extractor_retries": 3,
        "sleep_interval_requests": 1,
    }
    target = _impersonate_target()
    if target is not None:
        options["impersonate"] = target
    return options


def download_audio(url: str, dest_dir: Path) -> Path:
    """Descarga el mejor audio disponible de ``url`` y lo convierte a WAV.

    Devuelve la ruta del WAV descargado. Lanza ``AudioExtractionError`` ante
    fallos de red o de extracción (ruta de contingencia de specs.txt §10).

    Trazabilidad: REQ-F-01.
    """
    import yt_dlp

    dest_dir.mkdir(parents=True, exist_ok=True)
    options: dict[str, Any] = {
        **base_ydl_options(),
        "format": "bestaudio/best",
        "outtmpl": str(dest_dir / "source.%(ext)s"),
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "wav"},
        ],
    }
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            downloader.download([url])
    except yt_dlp.utils.DownloadError as exc:
        raise AudioExtractionError(f"No se pudo descargar el audio de {url}: {exc}") from exc

    wav_path = dest_dir / "source.wav"
    if not wav_path.exists() or wav_path.stat().st_size == 0:
        raise AudioExtractionError(f"La descarga no produjo un WAV válido en {wav_path}.")
    return wav_path


def separate_stems(audio_path: Path, out_dir: Path) -> dict[str, Path]:
    """Separa ``audio_path`` en los 6 stems de Demucs ``htdemucs_6s``.

    Devuelve un mapa nombre de stem → ruta WAV. El modelo se descarga una sola
    vez (gratuito) y queda cacheado localmente por torch hub. Se usa la API
    interna estable de demucs 4.0.x (``demucs.api`` no existe en PyPI).

    Trazabilidad: REQ-F-01.
    """
    import torch
    from demucs.apply import apply_model
    from demucs.audio import convert_audio
    from demucs.pretrained import get_model

    if not audio_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {audio_path}")
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        model = get_model(DEMUCS_MODEL)
        model.eval()

        audio, sample_rate = sf.read(audio_path, dtype="float32", always_2d=True)
        wav = torch.from_numpy(audio.T)  # (canales, muestras)
        wav = convert_audio(  # type: ignore[no-untyped-call]
            wav, sample_rate, model.samplerate, model.audio_channels
        )

        # Normalización idéntica a demucs.separate para máxima fidelidad.
        ref = wav.mean(0)
        wav_norm = (wav - ref.mean()) / (ref.std() + 1e-8)
        with torch.no_grad():
            sources = apply_model(model, wav_norm[None], device="cpu", progress=False)[0]
        sources = sources * (ref.std() + 1e-8) + ref.mean()
    except AudioExtractionError:
        raise
    except Exception as exc:  # demucs/torch lanzan excepciones heterogéneas
        raise AudioExtractionError(f"Fallo en la separación Demucs: {exc}") from exc

    stems: dict[str, Path] = {}
    for name, source in zip(model.sources, sources):
        stem_path = out_dir / f"{name}.wav"
        sf.write(stem_path, source.cpu().numpy().T, model.samplerate)
        stems[name] = stem_path

    missing = set(DEMUCS_STEMS) - set(stems)
    if missing:
        raise AudioExtractionError(f"Demucs no produjo los stems esperados: {sorted(missing)}")
    return stems


def derive_winds(other_path: Path, out_dir: Path) -> tuple[Path, Path]:
    """Divide el stem "other" en "winds" y "others" (residuo exacto).

    Heurística best-effort (specs.txt §2): la componente armónica de "other"
    (HPSS de librosa) filtrada en la banda melódica de vientos se asigna a
    "winds"; "others" es la diferencia, de modo que winds + others == other.

    Trazabilidad: REQ-F-01, REQ-F-08.
    """
    import librosa
    from scipy.signal import butter, sosfiltfilt

    audio, sample_rate = sf.read(other_path, dtype="float64", always_2d=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    winds = np.zeros_like(audio)
    sos = butter(
        4, WINDS_BAND_HZ, btype="bandpass", fs=float(sample_rate), output="sos"
    )
    for channel in range(audio.shape[1]):
        harmonic, _percussive = librosa.effects.hpss(np.ascontiguousarray(audio[:, channel]))
        winds[: harmonic.shape[0], channel] = sosfiltfilt(sos, harmonic)

    others = audio - winds
    winds_path = out_dir / "winds.wav"
    others_path = out_dir / "others.wav"
    sf.write(winds_path, winds, sample_rate)
    sf.write(others_path, others, sample_rate)
    return winds_path, others_path


def extract_seven_stems(source: str | Path, work_dir: Path) -> dict[str, Path]:
    """Pipeline completo: fuente (URL o WAV local) → 7 pistas lógicas en ``work_dir``.

    Devuelve el mapa con las claves de ``SEVEN_STEMS``:
    vocals, guitar, bass, drums, piano, winds, others.

    Trazabilidad: REQ-F-01.
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    if isinstance(source, Path) or Path(str(source)).suffix.lower() == ".wav":
        audio_path = Path(source)
        if not audio_path.exists():
            raise AudioExtractionError(f"No existe el fichero de audio: {audio_path}")
    else:
        audio_path = download_audio(str(source), work_dir / "download")

    stems = separate_stems(audio_path, work_dir / "stems")
    winds_path, others_path = derive_winds(stems["other"], work_dir / "stems")

    result = {
        "vocals": stems["vocals"],
        "guitar": stems["guitar"],
        "bass": stems["bass"],
        "drums": stems["drums"],
        "piano": stems["piano"],
        "winds": winds_path,
        "others": others_path,
    }
    for name, path in result.items():
        if not path.exists() or path.stat().st_size == 0:
            raise AudioExtractionError(f"La pista '{name}' está vacía o no se generó: {path}")
    return result
