"""Biblioteca de canciones: cada canción vive completa en su propio directorio.

Estructura por canción (``data/songs/<id>/``):
  - ``song.json``      metadatos (título, url, estado, en concierto)
  - ``download/source.wav``  audio descargado
  - ``stems/*.wav``    las 7 pistas separadas
  - ``analysis.jsonld``  análisis completo (ritmo, melodías, letra) en JSON-LD
  - ``lyrics/``        subtítulos descargados, si los hay

``create_song`` registra la canción y lanza en un hilo el proceso completo
(descarga → separación → análisis → letra), actualizando ``song.json`` con el
estado en cada paso para que la UI de Preparación lo muestre en vivo.

Trazabilidad: REQ-F-01 (pipeline por canción), REQ-F-10 (gestión de la lista).
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import threading
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
LIBRARY_DIR = PROJECT_ROOT / "data" / "songs"
META_FILE = "song.json"
ENVELOPE_FPS = 20
MELODIC_STEMS = ("vocals", "guitar", "bass", "piano", "winds")
EDITABLE_FIELDS = {"title", "inConcert"}
_SAVE_LOCK = threading.Lock()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class SongLibraryError(RuntimeError):
    """Fallo controlado de la biblioteca de canciones (specs.txt §10).

    Trazabilidad: REQ-F-10.
    """


def _slugify(text: str) -> str:
    """Convierte un texto en un id de directorio seguro.

    Trazabilidad: REQ-F-10.
    """
    decomposed = unicodedata.normalize("NFKD", text.lower())
    ascii_text = "".join(c for c in decomposed if not unicodedata.combining(c))
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")
    return slug[:60] or "cancion"


def song_dir(song_id: str) -> Path:
    """Directorio raíz de una canción.

    Trazabilidad: REQ-F-01 (todo lo de una canción en un mismo directorio).
    """
    return LIBRARY_DIR / song_id


def load_song(song_id: str) -> dict[str, Any] | None:
    """Lee los metadatos de una canción; None si no existe o está corrupta.

    Tolera ficheros vacíos/parciales (p. ej. leídos a mitad de escritura) sin
    propagar la excepción, para que un song.json dañado no tumbe toda la lista.

    Trazabilidad: REQ-F-10 (Read), specs.txt §10 (manejo explícito de fallos).
    """
    meta_path = song_dir(song_id) / META_FILE
    if not meta_path.exists():
        return None
    try:
        data: dict[str, Any] = json.loads(meta_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    return data


def save_song(meta: dict[str, Any]) -> None:
    """Persiste los metadatos de una canción de forma ATÓMICA.

    Escribe en un fichero temporal único y lo renombra (os.replace), de modo que
    un lector concurrente nunca vea un song.json a medio escribir. En Windows
    ``os.replace`` puede fallar con PermissionError si el destino está abierto
    por otro hilo justo en ese instante (la pantalla de Preparación sondea
    mientras el pipeline actualiza estado/progreso); es transitorio, así que se
    reintenta con un breve backoff.

    Trazabilidad: REQ-F-10, specs.txt §10 (manejo explícito de fallos).
    """
    directory = song_dir(meta["id"])
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / META_FILE
    payload = json.dumps(meta, indent=2, ensure_ascii=False)
    with _SAVE_LOCK:
        # Nombre temporal único por escritura (evita colisiones entre hilos).
        tmp = directory / f"song.{os.getpid()}.{threading.get_ident()}.tmp"
        tmp.write_text(payload, encoding="utf-8")
        last_error: OSError | None = None
        for attempt in range(8):
            try:
                os.replace(tmp, target)
                return
            except PermissionError as exc:  # destino abierto por un lector (Windows)
                last_error = exc
                time.sleep(0.03 * (attempt + 1))
        # Si tras los reintentos sigue bloqueado, no propagar: limpiar el tmp.
        tmp.unlink(missing_ok=True)
        logger.warning("No se pudo reemplazar %s tras reintentos: %s", target, last_error)


def list_songs() -> list[dict[str, Any]]:
    """Lista todas las canciones del disco, ordenadas por fecha de alta.

    Trazabilidad: REQ-F-10 (Read de la lista).
    """
    if not LIBRARY_DIR.exists():
        return []
    songs = []
    for directory in LIBRARY_DIR.iterdir():
        meta = load_song(directory.name) if directory.is_dir() else None
        if meta:
            songs.append(meta)
    songs.sort(key=lambda meta: str(meta.get("addedAt", "")))
    return songs


def create_song(
    url: str, title: str | None = None, start_processing: bool = True
) -> dict[str, Any]:
    """Registra una canción nueva y lanza su procesado completo en segundo plano.

    Trazabilidad: REQ-F-01, REQ-F-10 (Create).
    """
    if not url or not url.strip():
        raise SongLibraryError("la URL no puede estar vacía")
    base = _slugify(title) if title else _slugify(url.rsplit("=", 1)[-1].rsplit("/", 1)[-1])
    song_id = base
    counter = 2
    while (LIBRARY_DIR / song_id).exists():
        song_id = f"{base}-{counter}"
        counter += 1
    meta: dict[str, Any] = {
        "id": song_id,
        "title": title or url,
        "url": url.strip(),
        "status": "pendiente",
        "progress": 0,
        "inConcert": True,
        "addedAt": _now(),
        "updatedAt": _now(),
    }
    save_song(meta)
    if start_processing:
        threading.Thread(target=process_song, args=(song_id,), daemon=True).start()
    return meta


def update_song(song_id: str, fields: dict[str, Any]) -> dict[str, Any]:
    """Actualiza campos editables (título, inConcert) de una canción.

    Trazabilidad: REQ-F-10 (Update).
    """
    meta = load_song(song_id)
    if meta is None:
        raise SongLibraryError(f"canción desconocida: {song_id}")
    for key, value in fields.items():
        if key in EDITABLE_FIELDS:
            meta[key] = value
    save_song(meta)
    return meta


def retry_song(song_id: str) -> dict[str, Any]:
    """Relanza el procesado completo de una canción (tras un error).

    Trazabilidad: REQ-F-01, specs.txt §10 (recuperación de fallos).
    """
    meta = load_song(song_id)
    if meta is None:
        raise SongLibraryError(f"canción desconocida: {song_id}")
    meta["status"] = "pendiente"
    meta["progress"] = 0
    meta["updatedAt"] = _now()
    save_song(meta)
    threading.Thread(target=process_song, args=(song_id,), daemon=True).start()
    return meta


def delete_song(song_id: str) -> None:
    """Borra la canción y todo su directorio.

    Trazabilidad: REQ-F-10 (Delete).
    """
    directory = song_dir(song_id)
    if not (directory / META_FILE).exists():
        raise SongLibraryError(f"canción desconocida: {song_id}")
    shutil.rmtree(directory)


def _set_status(song_id: str, status: str, progress: int | None = None) -> None:
    meta = load_song(song_id)
    if meta is not None:
        meta["status"] = status
        if progress is not None:
            meta["progress"] = max(0, min(100, progress))
        meta["updatedAt"] = _now()
        save_song(meta)


def process_song(song_id: str) -> None:
    """Pipeline completo de una canción: descarga, stems, análisis y letra.

    Cada paso actualiza ``song.json`` para seguimiento en vivo; los errores se
    registran como estado ``error: ...`` sin tumbar el servidor.

    Trazabilidad: REQ-F-01, REQ-F-02, REQ-F-03, specs.txt §10.
    """
    from src.audio.extractor import SEVEN_STEMS, extract_seven_stems
    from src.audio.tracking import (
        beats_to_jsonld,
        chords_to_jsonld,
        classify_drum_onsets,
        download_lyrics,
        key_to_jsonld,
        envelope_to_jsonld,
        lyrics_to_jsonld,
        notes_to_jsonld,
        onsets_to_jsonld,
        spectrum_to_jsonld,
        track_beats,
        track_chords,
        track_envelope,
        track_key,
        track_melody,
        track_onsets,
        track_spectrum,
        transcribe_lyrics,
    )
    from src.core.graph_engine import GraphEngine, build_default_state
    from src.core.io_manager import export_configuration

    directory = song_dir(song_id)
    meta = load_song(song_id)
    if meta is None:
        return

    # Latido de actividad: refresca updatedAt cada 20 s incluso durante los
    # pasos largos (separación Demucs), para que la UI distinga "trabajando"
    # de "colgado" aunque el porcentaje no avance.
    stop_heartbeat = threading.Event()

    def _heartbeat() -> None:
        while not stop_heartbeat.wait(20):
            try:
                alive = load_song(song_id)
                if alive is None:
                    return
                alive["updatedAt"] = _now()
                save_song(alive)
            except Exception:  # un fallo de E/S nunca debe matar el latido
                logger.exception("Fallo en el latido de %s", song_id)

    threading.Thread(target=_heartbeat, daemon=True).start()
    try:
        _set_status(song_id, "obteniendo información", progress=2)
        try:
            import yt_dlp

            from src.audio.extractor import base_ydl_options

            options = {**base_ydl_options(), "skip_download": True}
            with yt_dlp.YoutubeDL(options) as downloader:
                info = downloader.extract_info(meta["url"], download=False)
            if meta["title"] == meta["url"] and info and info.get("title"):
                meta["title"] = str(info["title"])
                save_song(meta)
        except Exception:
            pass  # el título es cosmético; el pipeline sigue

        _set_status(song_id, "descargando y separando pistas", progress=5)
        stems = extract_seven_stems(meta["url"], directory)

        engine = GraphEngine()
        build_default_state(engine)

        _set_status(song_id, "analizando ritmo", progress=45)
        grid = track_beats(stems["drums"])
        engine.create(beats_to_jsonld(grid))
        drum_onsets = track_onsets(stems["drums"])
        drum_kinds = classify_drum_onsets(stems["drums"], drum_onsets)
        engine.create(onsets_to_jsonld("drums", drum_onsets, drum_kinds))
        # Acordes reales y tonalidad desde los stems armónicos (croma).
        harmonic = [stems[name] for name in ("guitar", "piano", "bass", "winds")]
        for node in chords_to_jsonld(track_chords(harmonic, grid.beat_times_s)):
            engine.create(node)
        key = track_key(harmonic)
        if key is not None:
            engine.create(key_to_jsonld(key))
        _set_status(song_id, "calculando envolventes y frecuencias", progress=50)
        for instrument in SEVEN_STEMS:
            envelope = track_envelope(stems[instrument], fps=ENVELOPE_FPS)
            engine.create(envelope_to_jsonld(instrument, envelope, ENVELOPE_FPS))
            # Huella de frecuencias del instrumento (banda en el mezclador, EQ).
            engine.create(spectrum_to_jsonld(instrument, track_spectrum(stems[instrument])))

        for index, instrument in enumerate(MELODIC_STEMS):
            _set_status(song_id, f"transcribiendo melodía ({instrument})", progress=55 + index * 7)
            for node in notes_to_jsonld(instrument, track_melody(stems[instrument])):
                engine.create(node)

        _set_status(song_id, "extrayendo letra", progress=88)
        lyrics = download_lyrics(meta["url"], directory / "lyrics")
        if not lyrics:
            lyrics = transcribe_lyrics(stems["vocals"], language="es")
        for node in lyrics_to_jsonld(lyrics):
            engine.create(node)

        _set_status(song_id, "validando y exportando", progress=96)
        engine.validate()
        export_configuration(engine, directory / "analysis")
        _set_status(song_id, "lista", progress=100)
    except Exception as exc:  # contingencia: el error queda visible en la lista
        _set_status(song_id, f"error: {exc}"[:300])
    finally:
        stop_heartbeat.set()
