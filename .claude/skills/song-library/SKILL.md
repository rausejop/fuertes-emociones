---
name: song-library
description: Gestionar la biblioteca de canciones del proyecto (src/core/library.py) - cada canción en su propio directorio data/songs/<id>/, con CRUD, procesado completo en segundo plano (descarga+stems+análisis+letra) y seguimiento de progreso. Usar al añadir/listar/borrar canciones, depurar el procesado o tocar las rutas por canción.
---

# Biblioteca de canciones por directorio (REQ-F-01 / REQ-F-10)

## Contexto
Regla absoluta del proyecto: **NADA hardcodeado; todo lo de una canción vive en
su propio directorio** `data/songs/<id>/`:
- `song.json`            metadatos (id, title, url, status, progress, inConcert, addedAt, updatedAt)
- `download/source.wav`  audio descargado
- `stems/*.wav`          las 7 pistas separadas (`<stem>.original.wav` si se sustituyó)
- `analysis.jsonld`      grafo completo (ritmo, onsets+kinds, melodías, envolventes,
                         espectro, acordes, tonalidad, letra, ficha + roster)
- `lyrics/corrected.txt` letra oficial editable (se realinea con los tiempos)
- `info.json`            ficha + formación editable → `apply_song_info.py`
- `cover.jpg`            carátula (iTunes lookup o manual); endpoint `/cover`
- `sonicpi/*.rb`         scripts Sonic Pi guardados (editor low-code)

## Implementación (`src/core/library.py`)
- CRUD: `list_songs`, `load_song`, `create_song(url, title=None, start_processing=True)`,
  `update_song(id, fields)` (solo `title`/`inConcert` editables), `delete_song(id)`,
  `retry_song(id)`. `song_dir(id)` da la ruta.
- `process_song(id)` — pipeline completo en hilo daemon; escribe `status`/
  `progress` (0–100) en cada etapa. Ejecuta TODO el análisis (melodía, ritmo,
  onsets+clasificación de batería, envolventes, espectro+bandas, acordes,
  tonalidad, letra) vía skills `audio-separator` + `music-analysis`, construye un
  `GraphEngine` y exporta `analysis.jsonld`.
- `SongLibraryError` para fallos controlados.
- `LIBRARY_DIR` es el directorio base (monkeypatcheable en tests; **el ejecutable
  empaquetado lo reapunta a `<exe>/data/songs`**, ver skill `desktop-distributable`).

## Reglas no obvias
- `_slugify` normaliza con NFKD: la ñ/acentos NO rompen el id del directorio.
- Ids únicos: colisión → sufijo `-2`, `-3`…
- **Latido de actividad**: un hilo refresca `updatedAt` durante los pasos largos.
  El frontend marca "⚠ sin actividad" si para → distingue "trabajando" de "colgado".
- **`save_song` es ATÓMICO** (escribe `song.<pid>.<tid>.tmp` + `os.replace` con
  backoff): evita el HTTP 500 `JSONDecodeError` por carrera lector/escritor y el
  `PermissionError [WinError 5]` de Windows. `load_song` tolera ficheros corruptos
  (devuelve None → se ignora esa canción). Si agota reintentos, no propaga.
- Errores del pipeline quedan como `status="error: ..."` sin tumbar el servidor;
  el botón ↻ de Preparación llama a `retry_song`.
- API en `src/server.py` (la pantalla `prep.js` y el concierto las consumen):
  `GET/POST /api/songs`, `PATCH/DELETE /api/songs/{id}`, `POST .../retry`,
  `GET .../analysis`, `GET .../stems/{stem}.wav`, `GET .../cover`,
  `GET/PUT .../lyrics`, `GET .../midi`, `GET .../sonicpi[/generate|/scripts...]`,
  `PUT .../stems/{stem}/replace` + `POST .../restore` + `GET .../stems-status`
  (sustitución de stems, `src/core/stem_swap.py`).
- Exportaciones puras-python (sin libs pesadas, por eso van en el distribuible):
  `core/midi_export.py` (SMF formato 1) y `core/sonicpi_export.py` (BUILDING
  BLOCKS: `define` reutilizables + bucles `.times`, no play/sleep planos).

## Ejemplo de uso
```python
from src.core import library
song = library.create_song("https://www.youtube.com/watch?v=...", title="Demo")
# procesa en segundo plano; seguir el estado:
print(library.load_song(song["id"])["status"], library.load_song(song["id"])["progress"])
```
Verificación: `uv run pytest tests/test_library.py -q` (CRUD en disco + API).
