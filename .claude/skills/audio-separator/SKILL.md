---
name: audio-separator
description: Separa una canción (URL de YouTube o WAV local) en las 7 pistas lógicas del proyecto (vocals, guitar, bass, drums, piano, winds, others) con el pipeline local de src/audio/extractor.py. Usar cuando haya que extraer stems, descargar audio de una URL o regenerar las pistas de una canción.
---

# Separador de audio en 7 pistas (REQ-F-01)

## Contexto
Pipeline 100% local y gratuito: `yt-dlp` (descarga, requiere ffmpeg en PATH) →
Demucs `htdemucs_6s` (6 stems, modelo cacheado por torch hub tras la primera
ejecución) → derivación heurística de "winds" desde "other" (HPSS de librosa +
band-pass 200–4000 Hz; `winds + others == other` exacto).

## Implementación
Todo está en `src/audio/extractor.py`:
- `extract_seven_stems(source, work_dir)` — flujo completo; `source` puede ser
  URL o ruta a WAV. Genera `work_dir/download/source.wav` (si es URL) y
  `work_dir/stems/{vocals,guitar,bass,drums,piano,winds,others}.wav`.
- `download_audio(url, dest_dir)` — solo descarga (genera `source.wav`).
- `separate_stems(wav, out_dir)` / `derive_winds(other_wav, out_dir)` — pasos.
- `base_ydl_options()` — opciones yt-dlp centralizadas (User-Agent Chrome fijo,
  impersonación con `curl_cffi`, `remote_components: ejs:github`, reintentos +
  `sleep_interval_requests` contra el 429). Reutilizado por la descarga y por
  `download_lyrics` (skill `music-analysis`).
- `SEVEN_STEMS` — la tupla canónica de nombres de pista. **OJO: ya NO se define
  aquí**; se importa (reexporta) desde `src/core/graph_engine.py` para que el
  servidor del concierto no arrastre el stack de audio (ver skill
  `jsonld-graph-engine` y el build del distribuible).
- Errores controlados: todas las rutas de fallo lanzan `AudioExtractionError`.

## Reglas no obvias
- `demucs.api` NO existe en demucs 4.0.1 (PyPI). Se usa la API interna estable:
  `demucs.pretrained.get_model` + `demucs.apply.apply_model`, con la misma
  normalización (media/desv.) que `demucs.separate` para máxima fidelidad.
- yt-dlp lleva `remote_components: ["ejs:github"]` para resolver los retos JS de
  YouTube y `curl_cffi` (impersonación) para esquivar el aviso de impersonation
  y el 429. ffmpeg es obligatorio para el postproceso.
- En producción NO se llama a este módulo directamente por canción: lo orquesta
  `library.process_song` (skill `song-library`), que guarda los stems en
  `data/songs/<id>/stems/`. Usar `extract_seven_stems` suelto solo para pruebas.
- **Límite honesto** (no aislamiento mágico): Demucs separa por FUENTES (6 stems
  reales + "winds" derivada = 7). NO aísla 18 músicos doblados de una mezcla mono
  (p. ej. el Wall of Sound de Pitney funde todo a propósito). La descomposición
  por bandas de frecuencia (`track_spectrum`, skill `music-analysis`) MIDE el
  reparto espectral, pero tampoco separa instrumentos solapados a la misma nota.

## Ejemplo de uso
```powershell
uv run python -c "from pathlib import Path; from src.audio.extractor import extract_seven_stems; print(extract_seven_stems('https://www.youtube.com/watch?v=miKcrpvpzJI', Path('data/tmp')))"
```

## Notas
- En CPU, una canción de ~2,5 min tarda varios minutos en separarse.
- Verificación: `uv run pytest -m slow` ejecuta el test de integración
  (criterio de aceptación: 7 WAV no vacíos, correlación suma/original > 0.90).
- El análisis posterior (notas, ritmo, letra) lo cubre la skill `music-analysis`.
