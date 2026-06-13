---
name: music-analysis
description: Analizar los stems de una canción (src/audio/tracking.py) - melodía (pitch), ritmo (beats/onsets), envolventes de energía y letra sincronizada (subtítulos o Whisper local), convirtiendo todo a nodos JSON-LD. Usar al extraer notas/acordes/partitura/letra de un audio o al añadir un analizador nuevo.
---

# Análisis musical → JSON-LD (REQ-F-02 / REQ-F-03 / REQ-F-06)

## Contexto
Sobre los stems ya separados (skill `audio-separator`), extrae todo lo que
alimenta la partitura, la tablatura, los acordes y el karaoke. 100% local
(librosa + faster-whisper); cada resultado se convierte a nodos JSON-LD que se
insertan en el `GraphEngine` (skill `jsonld-graph-engine`).

## Implementación (`src/audio/tracking.py`)
Analizadores → dataclasses → conversores `*_to_jsonld`:
- `track_melody(wav)` → `list[NoteEvent]` (pYIN) → `fe:NoteEvent`.
- `track_beats(wav)` → `BeatGrid` (tempo + pulsos) → `fe:BeatGrid`.
- `track_onsets(wav)` → instantes de ataque → `fe:OnsetGrid`.
- `classify_drum_onsets(wav, onsets)` → etiqueta MULTILABEL por golpe
  (bombo/caja/charles unidos con "+", por banda de frecuencia) → `fe:onsetKinds`.
- `track_envelope(wav, fps=20)` → RMS 0..1 → `fe:Envelope` (animaciones).
- `track_spectrum(wav)` → `SpectralProfile` (low/high/centroid/peak + 8 bandas de
  energía `BAND_EDGES_HZ`) → `fe:SpectralProfile` (banda en mezclador + EQ adaptativa).
- `track_chords(wav_paths, beats)` → `list[ChordEvent]`: croma CQT + plantillas
  mayor/menor (idea de Riffstation, MIR estándar), 7ª por energía del bin
  (`_seventh`), cuantizado y fusionado → `fe:ChordEvent` (root/quality/chordName).
- `track_key(wav_paths)` → `KeyEstimate` (Krumhansl-Schmuckler sobre croma medio)
  → `fe:key/global`.
- `download_lyrics(url, dir)` → subtítulos VTT (best-effort, `[]` ante 429/sin
  subs) · `transcribe_lyrics(wav, language)` → Whisper local (modelo `small`,
  tiempos por palabra) como fallback. `parse_vtt_lyrics` deduplica líneas rodantes.
- `lyrics_to_jsonld` → `fe:LyricLine` (con `fe:words` para karaoke palabra a palabra).

## Scripts (todos toman `<song-id>` y trabajan sobre `data/songs/<id>/`)
- `scripts/analyze_song.py` — análisis base (legado; rutas antiguas).
- `scripts/detect_chords.py <id>` — acordes + tonalidad (reusa stems).
- `scripts/detect_frequencies.py <id>` — perfil espectral + bandas (reusa stems).
- `scripts/classify_drums.py <id>` — clasifica los onsets de batería en piezas.
- `scripts/apply_song_info.py <id>` — inyecta `fe:SongInfo` + `fe:BandMember`
  (ficha y formación) desde `data/songs/<id>/info.json`.
- `scripts/apply_corrected_lyrics.py <id>` — alinea palabra a palabra (difflib +
  pasada de MONOTONICIDAD) la letra oficial (`corrected.txt`) con los tiempos.
- `scripts/retranscribe_lyrics.py <id> medium <lang>` — re-transcribe con Whisper
  `medium` (mejores tiempos) SOLO cuando no hay letra oficial.
- Edición de letra en caliente: `src/core/lyrics_store.py` (`read_lines`/
  `save_lines`) graba `corrected.txt` Y reescribe los `fe:LyricLine` del análisis
  CONSERVANDO tiempos; endpoints `GET/PUT /api/songs/{id}/lyrics`.

## Reglas no obvias
- Stems melódicos analizados: vocals, guitar, bass, piano, winds (drums/others no).
  Acordes/tonalidad usan la suma de stems ARMÓNICOS (guitar/piano/bass/winds).
- En producción TODO lo orquesta `library.process_song` (melodía, ritmo, onsets+
  kinds, envolventes, espectro, acordes, tonalidad, letra). Los scripts son para
  re-procesar canciones ya hechas sin re-separar.
- 7ª: la tríada se detecta robusta y la 7ª se decide DESPUÉS por energía del bin
  (evita el sesgo del coseno hacia plantillas de 4 notas). Resultado: tríadas +
  7as puntuales (Am7, G7, Cmaj7…).
- Batería multilabel: el stem es una mezcla; en un golpe suelen sonar varias
  piezas. La etiqueta única por onset es best-effort (el bombo es el más fiable).
- pYIN/croma sobre una canción entera tarda minutos: lanzar en segundo plano.
- Los `print` de los scripts deben ser ASCII (consola cp1252 revienta con "→").

## Ejemplo de uso
```python
from pathlib import Path
from src.audio.tracking import track_melody, notes_to_jsonld
notes = track_melody(Path("data/songs/<id>/stems/vocals.wav"))
nodes = notes_to_jsonld("vocals", notes)  # nodos fe:NoteEvent listos para el grafo
```
Verificación: `uv run pytest tests/test_tracking.py -q` (verdad-terreno sintética).
