"""Seguimiento melódico, rítmico y de letras sobre los stems separados.

Tres analizadores 100% locales (librosa) más un descargador de subtítulos
sincronizados (yt-dlp, gratuito):

  * ``track_melody``: pitch tracking pYIN → eventos de nota (REQ-F-03).
  * ``track_beats``: tempo y rejilla de pulsos (REQ-F-09, ritmo global).
  * ``parse_vtt_lyrics`` / ``download_lyrics``: letra con marcas de tiempo (REQ-F-02).

Los resultados se convierten a nodos JSON-LD (REQ-NF-01) con los conversores
``notes_to_jsonld``, ``beats_to_jsonld`` y ``lyrics_to_jsonld`` para integrarse
en el ``GraphEngine``.

Trazabilidad: REQ-F-02 (Sincronización de Letras), REQ-F-03 (Partitura de Melodía).
"""

from __future__ import annotations

import logging
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from src.audio.extractor import AudioExtractionError, base_ydl_options

logger = logging.getLogger(__name__)

ANALYSIS_SAMPLE_RATE = 22050
MIN_NOTE_DURATION_S = 0.08

_VTT_TIMESTAMP = r"(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})"
_VTT_CUE = re.compile(rf"{_VTT_TIMESTAMP}\s*-->\s*{_VTT_TIMESTAMP}")
_VTT_TAGS = re.compile(r"<[^>]+>")


@dataclass(frozen=True)
class NoteEvent:
    """Nota detectada en la melodía: inicio, duración, altura MIDI y nombre.

    Trazabilidad: REQ-F-03.
    """

    start_s: float
    duration_s: float
    midi: int
    name: str
    frequency_hz: float


@dataclass(frozen=True)
class LyricLine:
    """Línea de letra con su intervalo temporal y palabras opcionales (karaoke).

    ``words`` es una tupla de (inicio_s, duración_s, palabra) para el relleno
    progresivo tipo karaoke; vacía si la fuente no da tiempos por palabra.

    Trazabilidad: REQ-F-02.
    """

    start_s: float
    end_s: float
    text: str
    words: tuple[tuple[float, float, str], ...] = ()


@dataclass(frozen=True)
class BeatGrid:
    """Rejilla rítmica global: tempo y posiciones de los pulsos.

    Trazabilidad: REQ-F-09 (ritmo global de la escena).
    """

    tempo_bpm: float
    beat_times_s: tuple[float, ...]


def track_melody(
    wav_path: Path, min_note_duration_s: float = MIN_NOTE_DURATION_S
) -> list[NoteEvent]:
    """Detecta los eventos de nota de un stem melódico con pYIN (librosa).

    Agrupa frames sonoros consecutivos con la misma altura MIDI redondeada y
    descarta notas más cortas que ``min_note_duration_s``.

    Trazabilidad: REQ-F-03 (criterio de aceptación: notas == pitch detectado).
    """
    import librosa

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    f0, voiced, _prob = librosa.pyin(
        samples,
        fmin=float(librosa.note_to_hz("C2")),
        fmax=float(librosa.note_to_hz("C7")),
        sr=rate,
    )
    times = librosa.times_like(f0, sr=rate)

    notes: list[NoteEvent] = []
    current_midi: int | None = None
    start_time = 0.0
    frequencies: list[float] = []

    def close_note(end_time: float) -> None:
        if current_midi is None or not frequencies:
            return
        duration = end_time - start_time
        if duration < min_note_duration_s:
            return
        median_hz = float(np.median(np.asarray(frequencies)))
        notes.append(
            NoteEvent(
                start_s=round(float(start_time), 4),
                duration_s=round(duration, 4),
                midi=current_midi,
                name=str(librosa.midi_to_note(current_midi, unicode=False)),
                frequency_hz=round(median_hz, 2),
            )
        )

    for time, frequency, is_voiced in zip(times, f0, voiced):
        midi: int | None = None
        if bool(is_voiced) and not math.isnan(float(frequency)):
            midi = int(round(float(librosa.hz_to_midi(float(frequency)))))
        if midi != current_midi:
            close_note(float(time))
            current_midi = midi
            start_time = float(time)
            frequencies = []
        if midi is not None:
            frequencies.append(float(frequency))
    close_note(float(times[-1]) if len(times) else start_time)
    return notes


def track_beats(wav_path: Path) -> BeatGrid:
    """Calcula el tempo global y los instantes de pulso de un stem rítmico.

    Trazabilidad: REQ-F-09 (sincronización al ritmo global), REQ-F-02.
    """
    import librosa

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    tempo, beats = librosa.beat.beat_track(y=samples, sr=rate, units="time")
    tempo_bpm = float(np.atleast_1d(tempo)[0])
    return BeatGrid(
        tempo_bpm=round(tempo_bpm, 2),
        beat_times_s=tuple(round(float(t), 4) for t in np.asarray(beats)),
    )


def parse_vtt_lyrics(vtt_text: str) -> list[LyricLine]:
    """Convierte subtítulos WebVTT en líneas de letra con marcas de tiempo.

    Elimina etiquetas de estilo y deduplica las líneas rodantes consecutivas
    de los subtítulos automáticos de YouTube.

    Trazabilidad: REQ-F-02 (criterio de aceptación: desfase ≤ 200 ms).
    """

    def to_seconds(hours: str | None, minutes: str, seconds: str, millis: str) -> float:
        return int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds) + int(millis) / 1000.0

    lines: list[LyricLine] = []
    raw_lines = vtt_text.splitlines()
    index = 0
    while index < len(raw_lines):
        match = _VTT_CUE.search(raw_lines[index])
        if not match:
            index += 1
            continue
        start = to_seconds(*match.groups()[0:4])
        end = to_seconds(*match.groups()[4:8])
        index += 1
        text_parts: list[str] = []
        while index < len(raw_lines) and raw_lines[index].strip():
            cleaned = _VTT_TAGS.sub("", raw_lines[index]).strip()
            if cleaned:
                text_parts.append(cleaned)
            index += 1
        text = " ".join(text_parts).strip()
        if text and (not lines or lines[-1].text != text):
            lines.append(LyricLine(start_s=round(start, 3), end_s=round(end, 3), text=text))
    return lines


def download_lyrics(
    url: str, dest_dir: Path, languages: tuple[str, ...] = ("es", "en")
) -> list[LyricLine]:
    """Descarga subtítulos sincronizados (manuales o automáticos) con yt-dlp.

    Best-effort: devuelve lista vacía si el vídeo no tiene subtítulos o si la
    descarga falla (p. ej. HTTP 429 de YouTube). El pipeline cae entonces a la
    transcripción local con Whisper, de modo que un fallo de subtítulos nunca
    tumba el procesado de la canción.

    Trazabilidad: REQ-F-02, specs.txt §10 (contingencia de red).
    """
    import yt_dlp

    dest_dir.mkdir(parents=True, exist_ok=True)
    options: dict[str, Any] = {
        **base_ydl_options(),
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": list(languages),
        "subtitlesformat": "vtt",
        "outtmpl": str(dest_dir / "lyrics.%(ext)s"),
    }
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            downloader.download([url])
    except yt_dlp.utils.DownloadError as exc:
        logger.warning("Subtítulos no disponibles para %s (se usará Whisper): %s", url, exc)
        return []

    for language in languages:
        candidate = dest_dir / f"lyrics.{language}.vtt"
        if candidate.exists():
            return parse_vtt_lyrics(candidate.read_text(encoding="utf-8"))
    return []


def transcribe_lyrics(
    wav_path: Path, language: str = "es", model_size: str = "small"
) -> list[LyricLine]:
    """Transcribe la letra desde el stem vocal con faster-whisper (local, gratuito).

    Devuelve líneas con marcas de tiempo por palabra (karaoke). El modelo se
    descarga una sola vez y queda cacheado; la inferencia es 100% CPU local.

    Trazabilidad: REQ-F-02 (extracción de letra desde el audio).
    """
    from faster_whisper import WhisperModel

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, _info = model.transcribe(
        str(wav_path), language=language, word_timestamps=True, vad_filter=True
    )
    lines: list[LyricLine] = []
    for segment in segments:
        text = segment.text.strip()
        if not text:
            continue
        words = tuple(
            (round(float(word.start), 3), round(float(word.end - word.start), 3), word.word.strip())
            for word in (segment.words or [])
            if word.word.strip()
        )
        lines.append(
            LyricLine(
                start_s=round(float(segment.start), 3),
                end_s=round(float(segment.end), 3),
                text=text,
                words=words,
            )
        )
    return lines


def track_onsets(wav_path: Path) -> tuple[float, ...]:
    """Detecta los instantes de ataque (onsets) de un stem percusivo.

    Trazabilidad: REQ-F-06 (animación de batería por golpe).
    """
    import librosa

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    onsets = librosa.onset.onset_detect(y=samples, sr=rate, units="time")
    return tuple(round(float(t), 4) for t in np.asarray(onsets))


def track_envelope(wav_path: Path, fps: int = 20) -> tuple[float, ...]:
    """Envolvente RMS normalizada (0..1) muestreada a ``fps`` valores por segundo.

    Alimenta las animaciones de intensidad (vientos, banda bailando).

    Trazabilidad: REQ-F-08, REQ-F-09.
    """
    import librosa

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    hop = max(1, int(rate) // fps)
    rms = librosa.feature.rms(y=samples, hop_length=hop)[0]
    peak = float(np.max(rms))
    if peak <= 0.0:
        peak = 1.0
    return tuple(round(float(value) / peak, 4) for value in rms)


# Bordes de las bandas de frecuencia para la descomposición espectral (Hz).
# 8 bandas estilo ecualizador gráfico: sub-graves … brillo. Es la "suma de
# distintas frecuencias" en que se descompone cada stem.
BAND_EDGES_HZ: tuple[float, ...] = (0.0, 120.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 11025.0)


@dataclass(frozen=True)
class SpectralProfile:
    """Huella de frecuencias de un stem: en qué banda del espectro vive.

    Se mide sobre el stem YA aislado por Demucs (separación por fuentes), no para
    aislar (eso ya lo hizo Demucs), sino para SABER el rango real de cada
    instrumento: graves (``low_hz``, percentil 5 de energía), agudos
    (``high_hz``, percentil 95), brillo medio (``centroid_hz``) y la frecuencia
    de mayor energía (``peak_hz``). ``bands`` es la descomposición multibanda
    (energía 0..1 por banda de ``BAND_EDGES_HZ``). Alimenta el mezclador (banda y
    espectro por canal), la EQ adaptativa y el etiquetado.

    Trazabilidad: REQ-F-08, REQ-F-10 (mezclador/EQ por instrumento).
    """

    low_hz: float
    high_hz: float
    centroid_hz: float
    peak_hz: float
    bands: tuple[float, ...] = ()


NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")


@dataclass(frozen=True)
class ChordEvent:
    """Acorde detectado en un tramo: raíz (0..11), calidad y nombre (Do, Lam…).

    Trazabilidad: REQ-F-05 (acordes reales para el carrusel y los tutoriales).
    """

    start_s: float
    end_s: float
    root: int
    quality: str  # "maj" | "min"
    name: str


def _chord_templates() -> list[tuple[int, str, Any]]:
    """Plantillas binarias de TRÍADA (mayor/menor) por raíz, normalizadas.

    Idea estándar de MIR (Perfil de Clase de Altura + plantillas): mayor = raíz,
    3ª mayor y 5ª; menor = 3ª menor. La 7ª NO va aquí: se decide después por la
    energía real del bin de la séptima (ver `_seventh`), porque el coseno
    favorece las plantillas de más notas y sobre-detectaría séptimas. NO copia
    código de terceros.
    """
    intervals = {"maj": (0, 4, 7), "min": (0, 3, 7)}
    templates: list[tuple[int, str, Any]] = []
    for root in range(12):
        for quality, steps in intervals.items():
            vector = np.zeros(12, dtype=float)
            for step in steps:
                vector[(root + step) % 12] = 1.0
            vector /= np.linalg.norm(vector)
            templates.append((root, quality, vector))
    return templates


def _seventh(chroma_vec: Any, root: int, quality: str, ratio: float = 0.62) -> str:
    """Decide el sufijo de séptima de una tríada por la energía del bin de la 7ª.

    Solo añade la 7ª si su bin tiene energía comparable (>= `ratio`) a la media de
    las notas del acorde, evitando los falsos positivos del coseno. Devuelve el
    nombre completo (p. ej. "G7", "Am7", "Cmaj7" o la tríada sin sufijo).
    """
    third = 4 if quality == "maj" else 3
    tones = (root, (root + third) % 12, (root + 7) % 12)
    tone_energy = float(sum(chroma_vec[t] for t in tones)) / 3.0
    if tone_energy <= 1e-9:
        return NOTE_NAMES[root] + ("" if quality == "maj" else "m")
    minor7 = float(chroma_vec[(root + 10) % 12])
    major7 = float(chroma_vec[(root + 11) % 12])
    if quality == "maj":
        if minor7 >= ratio * tone_energy and minor7 >= major7:
            return NOTE_NAMES[root] + "7"
        if major7 >= ratio * tone_energy:
            return NOTE_NAMES[root] + "maj7"
        return NOTE_NAMES[root]
    if minor7 >= ratio * tone_energy:
        return NOTE_NAMES[root] + "m7"
    return NOTE_NAMES[root] + "m"


def track_chords(
    wav_paths: list[Path], beats: tuple[float, ...], min_score: float = 0.55
) -> list[ChordEvent]:
    """Detecta la progresión de acordes desde los stems armónicos.

    Suma los stems armónicos (guitarra/piano/bajo/vientos), calcula un cromagrama
    CQT, promedia la croma por pulso, la compara con las plantillas mayor/menor
    (similitud coseno), suaviza por mediana (ventana 3) y fusiona pulsos iguales
    en eventos de acorde. Es la base de Riffstation (croma + plantillas), 100%
    local y sin copiar su código.

    Trazabilidad: REQ-F-05.
    """
    import librosa

    if not beats:
        return []
    mix: Any = None
    for path in wav_paths:
        if not path.exists():
            continue
        samples, _ = librosa.load(str(path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
        if mix is None:
            mix = samples
        else:
            length = min(len(mix), len(samples))
            mix = mix[:length] + samples[:length]
    if mix is None:
        return []

    chroma = librosa.feature.chroma_cqt(y=mix, sr=ANALYSIS_SAMPLE_RATE)
    times = librosa.frames_to_time(np.arange(chroma.shape[1]), sr=ANALYSIS_SAMPLE_RATE)
    templates = _chord_templates()

    raw: list[tuple[int, str, str] | None] = []
    for index, start in enumerate(beats):
        end = beats[index + 1] if index + 1 < len(beats) else start + 0.5
        mask = (times >= start) & (times < end)
        if not mask.any():
            raw.append(None)
            continue
        vector = chroma[:, mask].mean(axis=1)
        norm = float(np.linalg.norm(vector))
        if norm < 1e-6:
            raw.append(None)
            continue
        unit = vector / norm
        best_root = -1
        best_quality = ""
        best_score = -1.0
        for root, quality, template in templates:
            score = float(np.dot(unit, template))
            if score > best_score:
                best_score = score
                best_root = root
                best_quality = quality
        if best_score < min_score:
            raw.append(None)
            continue
        # Tríada robusta; la 7ª se decide por la energía real de su bin.
        name = _seventh(vector, best_root, best_quality)
        suffix = name[len(NOTE_NAMES[best_root]):]
        quality_full = {"": "maj", "m": "min", "7": "dom7", "m7": "min7", "maj7": "maj7"}[suffix]
        raw.append((best_root, quality_full, name))

    # Suavizado por mediana (ventana 3): elimina acordes espurios de un solo pulso.
    smoothed: list[tuple[int, str, str] | None] = []
    for index in range(len(raw)):
        window = [raw[j] for j in range(max(0, index - 1), min(len(raw), index + 2)) if raw[j]]
        smoothed.append(max(set(window), key=window.count) if window else None)

    # Fusión de pulsos consecutivos con el mismo acorde en eventos.
    events: list[ChordEvent] = []
    index = 0
    while index < len(smoothed):
        label = smoothed[index]
        if label is None:
            index += 1
            continue
        end_index = index
        while end_index + 1 < len(smoothed) and smoothed[end_index + 1] == label:
            end_index += 1
        start = float(beats[index])
        end = float(beats[end_index + 1]) if end_index + 1 < len(beats) else float(beats[end_index]) + 0.5
        events.append(ChordEvent(round(start, 3), round(end, 3), label[0], label[1], label[2]))
        index = end_index + 1
    return events


def track_spectrum(wav_path: Path, n_fft: int = 2048) -> SpectralProfile:
    """Detecta el rango de frecuencias de un stem (espectro medio en el tiempo).

    Trazabilidad: REQ-F-08, REQ-F-10.
    """
    import librosa

    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    magnitudes = np.abs(librosa.stft(samples, n_fft=n_fft))
    freqs = librosa.fft_frequencies(sr=rate, n_fft=n_fft)
    energy = magnitudes.mean(axis=1)
    energy[0] = 0.0  # ignora la componente DC
    total = float(energy.sum())
    if total <= 0.0:
        return SpectralProfile(0.0, 0.0, 0.0, 0.0)
    cumulative = np.cumsum(energy) / total
    last = len(freqs) - 1
    low_idx = min(int(np.searchsorted(cumulative, 0.05)), last)
    high_idx = min(int(np.searchsorted(cumulative, 0.95)), last)
    centroid = float((freqs * energy).sum() / total)
    peak = float(freqs[int(np.argmax(energy))])
    # Descomposición multibanda: energía por banda, normalizada al máximo.
    raw_bands = []
    for index in range(len(BAND_EDGES_HZ) - 1):
        lo, hi = BAND_EDGES_HZ[index], BAND_EDGES_HZ[index + 1]
        mask = (freqs >= lo) & (freqs < hi)
        raw_bands.append(float(energy[mask].sum()))
    band_peak = max(raw_bands) if raw_bands else 0.0
    bands = tuple(round(value / band_peak, 4) if band_peak > 0 else 0.0 for value in raw_bands)
    return SpectralProfile(
        low_hz=round(float(freqs[low_idx]), 1),
        high_hz=round(float(freqs[high_idx]), 1),
        centroid_hz=round(centroid, 1),
        peak_hz=round(peak, 1),
        bands=bands,
    )


# ------------------------------------------------------ conversores JSON-LD


def notes_to_jsonld(instrument: str, notes: list[NoteEvent]) -> list[dict[str, Any]]:
    """Convierte eventos de nota en nodos JSON-LD enlazados a su pista.

    Trazabilidad: REQ-F-03, REQ-NF-01.
    """
    return [
        {
            "@id": f"fe:note/{instrument}/{index:05d}",
            "@type": "fe:NoteEvent",
            "fe:track": {"@id": f"fe:track/{instrument}"},
            "fe:startS": note.start_s,
            "fe:durationS": note.duration_s,
            "fe:midi": note.midi,
            "fe:noteName": note.name,
            "fe:frequencyHz": note.frequency_hz,
        }
        for index, note in enumerate(notes)
    ]


def beats_to_jsonld(grid: BeatGrid) -> dict[str, Any]:
    """Convierte la rejilla rítmica en el nodo global de ritmo.

    Trazabilidad: REQ-F-09, REQ-NF-01.
    """
    return {
        "@id": "fe:rhythm/global",
        "@type": "fe:BeatGrid",
        "fe:tempoBpm": grid.tempo_bpm,
        "fe:beatTimesS": list(grid.beat_times_s),
    }


def classify_drum_onsets(
    wav_path: Path, onsets: tuple[float, ...], n_fft: int = 1024
) -> tuple[str, ...]:
    """Clasifica cada golpe de batería en bombo/caja/charles por su frecuencia.

    Para cada onset analiza una ventana corta y decide por la energía grave y el
    centroide espectral: bombo (kick, energía <150 Hz), charles/plato (hihat,
    centroide muy agudo) o caja (snare, el resto, banda media + ruido). Permite
    dibujar el kit (mano der.=plato, mano izq.=caja, pie=bombo).

    Trazabilidad: REQ-F-06 (percusión), REQ-F-08 (kit 3D).
    """
    import librosa

    if not onsets:
        return ()
    if not wav_path.exists():
        raise AudioExtractionError(f"No existe el fichero de audio: {wav_path}")
    samples, rate = librosa.load(str(wav_path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / rate)
    window = np.hanning(n_fft)
    kinds: list[str] = []
    for onset in onsets:
        start = int(onset * rate)
        segment = samples[start : start + n_fft]
        if len(segment) < n_fft:
            segment = np.pad(segment, (0, n_fft - len(segment)))
        magnitude = np.abs(np.fft.rfft(segment * window))
        total = float(magnitude.sum()) + 1e-9
        low_ratio = float(magnitude[freqs < 150].sum()) / total
        mid_ratio = float(magnitude[(freqs >= 200) & (freqs < 2000)].sum()) / total
        high_ratio = float(magnitude[freqs >= 5000].sum()) / total
        centroid = float((freqs * magnitude).sum()) / total
        # MULTIETIQUETA: en un golpe suelen sonar varias piezas a la vez (p. ej.
        # bombo+charles en el tiempo 1). Se detecta cada una por su banda y se
        # unen con "+". Best-effort sobre la mezcla (caja/charles a veces se
        # confunden); el bombo es el más fiable.
        present: list[str] = []
        if low_ratio > 0.28 or centroid < 250:
            present.append("kick")  # bombo: domina lo grave
        if high_ratio > 0.22 and centroid > 3500:
            present.append("hihat")  # charles/plato: energía aguda brillante
        if mid_ratio > 0.22 and not (high_ratio > mid_ratio * 1.6):
            present.append("snare")  # caja: cuerpo en banda media + ruido
        if not present:
            present.append("snare")  # por defecto si nada destaca
        kinds.append("+".join(present))
    return tuple(kinds)


def onsets_to_jsonld(
    instrument: str, onsets: tuple[float, ...], kinds: tuple[str, ...] = ()
) -> dict[str, Any]:
    """Convierte los onsets de un stem en su nodo JSON-LD.

    ``kinds`` (opcional) clasifica cada golpe (bombo/caja/charles) para el kit.

    Trazabilidad: REQ-F-06, REQ-NF-01.
    """
    node: dict[str, Any] = {
        "@id": f"fe:onsets/{instrument}",
        "@type": "fe:OnsetGrid",
        "fe:track": {"@id": f"fe:track/{instrument}"},
        "fe:onsetTimesS": list(onsets),
    }
    if kinds:
        node["fe:onsetKinds"] = list(kinds)
    return node


def envelope_to_jsonld(instrument: str, envelope: tuple[float, ...], fps: int) -> dict[str, Any]:
    """Convierte la envolvente RMS de un stem en su nodo JSON-LD.

    Trazabilidad: REQ-F-08, REQ-F-09, REQ-NF-01.
    """
    return {
        "@id": f"fe:envelope/{instrument}",
        "@type": "fe:Envelope",
        "fe:track": {"@id": f"fe:track/{instrument}"},
        "fe:fps": fps,
        "fe:values": list(envelope),
    }


def spectrum_to_jsonld(instrument: str, profile: SpectralProfile) -> dict[str, Any]:
    """Convierte la huella de frecuencias de un stem en su nodo JSON-LD.

    Trazabilidad: REQ-F-08, REQ-F-10, REQ-NF-01.
    """
    return {
        "@id": f"fe:spectrum/{instrument}",
        "@type": "fe:SpectralProfile",
        "fe:track": {"@id": f"fe:track/{instrument}"},
        "fe:freqLowHz": profile.low_hz,
        "fe:freqHighHz": profile.high_hz,
        "fe:centroidHz": profile.centroid_hz,
        "fe:peakHz": profile.peak_hz,
        # Descomposición multibanda (energía 0..1 por banda) + bordes en Hz.
        "fe:bandEnergies": list(profile.bands),
        "fe:bandEdgesHz": list(BAND_EDGES_HZ),
    }


@dataclass(frozen=True)
class KeyEstimate:
    """Tonalidad estimada de la canción: raíz (0..11), modo y nombre.

    Trazabilidad: REQ-F-05 (análisis armónico para practicar).
    """

    root: int
    mode: str  # "maj" | "min"
    name: str  # "G mayor" / "E menor"


# Perfiles de tonalidad de Krumhansl-Schmuckler (pesos de cada grado).
_KEY_MAJOR = (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88)
_KEY_MINOR = (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17)


def detect_key(chroma_mean: Any) -> KeyEstimate:
    """Estima la tonalidad correlacionando la croma media con los 24 perfiles.

    Trazabilidad: REQ-F-05.
    """
    major = np.array(_KEY_MAJOR)
    minor = np.array(_KEY_MINOR)
    best_root = 0
    best_mode = "maj"
    best_score = -2.0
    for root in range(12):
        for mode, profile in (("maj", major), ("min", minor)):
            rotated = np.roll(profile, root)
            score = float(np.corrcoef(chroma_mean, rotated)[0, 1])
            if score > best_score:
                best_score = score
                best_root = root
                best_mode = mode
    name = f"{NOTE_NAMES[best_root]} {'mayor' if best_mode == 'maj' else 'menor'}"
    return KeyEstimate(best_root, best_mode, name)


def track_key(wav_paths: list[Path]) -> KeyEstimate | None:
    """Detecta la tonalidad desde los stems armónicos (cromagrama CQT medio).

    Trazabilidad: REQ-F-05.
    """
    import librosa

    mix: Any = None
    for path in wav_paths:
        if not path.exists():
            continue
        samples, _ = librosa.load(str(path), sr=ANALYSIS_SAMPLE_RATE, mono=True)
        if mix is None:
            mix = samples
        else:
            length = min(len(mix), len(samples))
            mix = mix[:length] + samples[:length]
    if mix is None:
        return None
    chroma = librosa.feature.chroma_cqt(y=mix, sr=ANALYSIS_SAMPLE_RATE)
    return detect_key(chroma.mean(axis=1))


def key_to_jsonld(key: KeyEstimate) -> dict[str, Any]:
    """Convierte la tonalidad estimada en su nodo JSON-LD.

    Trazabilidad: REQ-F-05, REQ-NF-01.
    """
    return {
        "@id": "fe:key/global",
        "@type": "fe:KeyEstimate",
        "fe:keyRoot": key.root,
        "fe:keyMode": key.mode,
        "fe:keyName": key.name,
    }


def chords_to_jsonld(chords: list[ChordEvent]) -> list[dict[str, Any]]:
    """Convierte la progresión de acordes en nodos JSON-LD.

    Trazabilidad: REQ-F-05, REQ-NF-01.
    """
    return [
        {
            "@id": f"fe:chord/{index:04d}",
            "@type": "fe:ChordEvent",
            "fe:startS": chord.start_s,
            "fe:endS": chord.end_s,
            "fe:root": chord.root,
            "fe:quality": chord.quality,
            "fe:chordName": chord.name,
        }
        for index, chord in enumerate(chords)
    ]


def lyrics_to_jsonld(lines: list[LyricLine]) -> list[dict[str, Any]]:
    """Convierte líneas de letra en nodos JSON-LD enlazados a la pista vocal.

    Trazabilidad: REQ-F-02, REQ-NF-01.
    """
    return [
        {
            "@id": f"fe:lyric/{index:05d}",
            "@type": "fe:LyricLine",
            "fe:track": {"@id": "fe:track/vocals"},
            "fe:startS": line.start_s,
            "fe:endS": line.end_s,
            "fe:text": line.text,
            "fe:words": [{"t": t, "d": d, "w": w} for t, d, w in line.words],
        }
        for index, line in enumerate(lines)
    ]
