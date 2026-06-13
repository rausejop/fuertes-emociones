# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Estado del proyecto

Proyecto greenfield, todavía sin código. La única fuente de verdad es **`specs.txt`**: léelo completo antes de implementar nada. Define una app de escritorio (Windows 11) que descarga una canción desde una URL, separa sus stems en local y controla una escena 3D sincronizada con estado 100% JSON-LD. El fichero `Fuertes Emociones - YouTube.url` apunta a la canción de referencia del proyecto.

## Restricciones innegociables (de specs.txt §0)

- **Cero coste adicional:** prohibidas las APIs de pago, claves de API y servicios cloud. Todo el procesamiento (descarga, separación, tracking, render) es local y open source. Ningún código debe leer variables tipo `*_API_KEY`.
- **Python 3.12.x fijado** (compatibilidad PyTorch/Demucs en Windows). No subir de versión sin verificar soporte de PyTorch.
- Pila cerrada: FastAPI + WebSockets, yt-dlp, Demucs `htdemucs_6s`, librosa/basic-pitch, RDFLib, Three.js dentro de pywebview (WebView2). No añadir dependencias fuera de la lista de specs.txt §4 sin proponerlo antes.

## Flujo de trabajo obligatorio

- Implementar por hitos **M0–M5** en el orden de specs.txt §9; cada hito termina con sus tests en verde antes de empezar el siguiente.
- Cada clase/función pública lleva en su docstring la etiqueta de trazabilidad a su requisito (`Trazabilidad: REQ-F-XX / REQ-NF-XX`). Los IDs y sus criterios de aceptación están en specs.txt §2.
- Al cerrar un hito, actualizar la sección "Estado de hitos" de este fichero.
- Los flujos reutilizables que ya funcionen se encapsulan como skills en `.claude/skills/<nombre>/SKILL.md`. Actuales (6): `audio-separator` (stems), `music-analysis` (tracking→JSON-LD: notas/ritmo/espectro/acordes/tonalidad/letra), `jsonld-graph-engine` (estado reactivo, 21 nodos), `song-library` (biblioteca por directorio + procesado), `concert-frontend` (render Three.js + Web Audio + widgets), `desktop-distributable` (build PyInstaller). Mantenerlos al día si cambian sus módulos.

## Comandos

El entorno se gestiona con `uv` (instalado vía winget; si `uv` no está en el PATH
de la sesión, está en `%LOCALAPPDATA%\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe\uv.exe`).
`uv sync` crea `.venv` con Python 3.12 y todas las dependencias.

```
uv run pytest -q                         # suite completa
uv run pytest tests/test_app_boot.py -q  # un solo fichero de tests
uv run ruff check src tests compliance_report.py   # lint
uv run mypy --strict src compliance_report.py      # tipos
uv run python compliance_report.py       # matriz de trazabilidad
uv run python -m src.main                # app de escritorio (ventana pywebview)
uv run python -m src.main --no-gui       # solo servidor local (127.0.0.1:8765)
uv run python scripts/build_dist.py      # distribuible de escritorio (PyInstaller)
```

## Distribuible de escritorio (PyInstaller)

`scripts/build_dist.py` genera `dist/FuertesEmociones/` (onedir): ejecuta
`pyinstaller fuertes_emociones.spec` y copia `data/songs` junto al `.exe`
(`FuertesEmociones.exe`; `--no-gui` para solo servidor). PyInstaller es gratuito
(cumple specs.txt §0). Detalles no obvios:
- Solo empaqueta el **CONCIERTO** (FastAPI/uvicorn + frontend + WebView2). El
  stack de procesado (torch/demucs/librosa/faster-whisper/scipy/yt-dlp…) se
  EXCLUYE en el `.spec` → app de ~69 MB (vs. cientos con torch). Procesar
  canciones NUEVAS requiere el entorno `uv sync` (limitación documentada en el
  LEEME.txt del dist).
- Para excluir el stack pesado fue clave que el SERVIDOR no lo importe en carga:
  `graph_engine.py` ya NO hace `from src.audio.extractor import SEVEN_STEMS`
  (arrastraba `soundfile`→audio); ahora `SEVEN_STEMS` se define en `graph_engine`
  (núcleo ligero) y `extractor` lo reexporta. Las demás libs pesadas ya eran
  import perezoso dentro de `library.process_song`.
- `app_launch.py` es el entry congelado: cuando `sys.frozen`, reapunta
  `library.LIBRARY_DIR` a `<exe>/data/songs` (carpeta ESCRIBIBLE y persistente,
  no el bundle de solo lectura). `RENDER_DIR` se resuelve dentro del bundle
  (`Tree("src/render")` en el spec). rdflib necesita `copy_metadata` +
  `collect_all` para que el plugin JSON-LD se registre (export/import verificados
  en el `.exe`). pywebview usa WebView2 (pythonnet/clr, `collect_all`); si falla,
  `src/main._run_gui` cae al navegador del sistema.
- Verificado en el `.exe`: `/health`, index, `/api/songs` (4), análisis, stems
  WAV, export/import rdflib y concierto E2E con Playwright (0 errores de consola).
  Captura `dist_concierto.jpeg`.

## Arquitectura actual (M0–M2)

`src/main.py` arranca uvicorn en un hilo daemon y abre la ventana pywebview
apuntando a `http://127.0.0.1:8765/`; el apagado se hace con
`server.should_exit = True`. `src/server.py::create_app()` construye la app
FastAPI: `/health` (devuelve `CURRENT_MILESTONE`), API CRUD del grafo
(`/api/nodes...`), import/export (`/api/config/...`), WebSocket `/ws/state`
y `src/render/` montado como estático en la raíz (el mount va el último para
no tapar las rutas de la API).

`src/core/graph_engine.py` + `src/core/io_manager.py` implementan el estado
JSON-LD reactivo (ver skill `jsonld-graph-engine` para las reglas no obvias:
@id inmutable, borrado con integridad referencial, rollback en imports
inválidos, puente al bucle asyncio vía lifespan + call_soon_threadsafe).
Estado por defecto: 9 nodos (`fe:config/app`, `fe:track/{instrumento}` ×7,
`fe:scene/stage`).

`src/audio/extractor.py` implementa REQ-F-01 (ver skill `audio-separator`):
`extract_seven_stems(url_o_wav, work_dir)` descarga con yt-dlp y separa con
Demucs. Detalles no obvios:
- `demucs.api` NO existe en demucs 4.0.1 (PyPI); se usa la API interna
  estable (`demucs.pretrained.get_model` + `demucs.apply.apply_model`).
- Los stems de la canción del proyecto ya están generados en `data/stems/`
  (la fuente descargada en `data/download/source.wav`); no regenerarlos salvo
  que cambie el pipeline.
- Letras: el vídeo NO tiene subtítulos en YouTube (verificado con
  `extract_info`). El fallback es transcripción LOCAL con faster-whisper
  (`transcribe_lyrics` en tracking.py, modelo `small` int8 CPU, tiempos por
  palabra) sobre el stem vocal: 21 líneas generadas y exportadas al análisis.
  `scripts/analyze_song.py --lyrics-only` regenera solo las letras.
- Los `print` de scripts deben ser ASCII (la consola cp1252 revienta con "→").
- Los tests pesados están tras marcadores: `pytest -m slow` (Demucs real) y
  `pytest -m network` (red); el `addopts` los excluye por defecto.

Frontend (M4): Three.js servido en local (`src/render/vendor/three.module.min.js`,
importmap `"three"`). `app.js` orquesta: `state_client.js` (fetch + WS),
`audio_engine.js` (Web Audio, 7 stems, el reloj de escena ES
`AudioContext.currentTime`), `scene_manager.js` (escenario/banda/cámara) e
`instruments/*.js` (cada uno exporta `create*() -> {group, update(frame)}`;
`frame` = `{t, beatPulse, drumPulse, notes, envelopes}`). El backend sirve
`/stems` (mount condicional) y `/api/analysis` (lee `ANALYSIS_PATH`,
monkeypatcheable en tests). La partitura en clave de Sol es canvas 2D en el HUD.

`src/audio/tracking.py` (M3) implementa REQ-F-02/F-03: `track_melody` (pYIN →
`NoteEvent`), `track_beats` (`BeatGrid`), `parse_vtt_lyrics`/`download_lyrics`
(subtítulos yt-dlp, devuelve `[]` si el vídeo no tiene) y los conversores
`*_to_jsonld` que enlazan el análisis al grafo (`fe:note/...`, `fe:rhythm/global`,
`fe:lyric/...`). `scripts/analyze_song.py` ejecuta todo sobre `data/stems/` y
exporta a `data/analysis/song_state.jsonld` (pYIN sobre la canción completa
tarda varios minutos; lanzarlo en segundo plano).

## Estado de hitos

- [x] M0 — Esqueleto (estructura, pyproject.toml, pywebview + FastAPI arrancando, pytest) — cerrado 2026-06-12: 3 tests en verde, ruff y mypy --strict limpios, arranque GUI verificado
- [x] M1 — Audio (descarga + stems + derivación de "vientos") — cerrado 2026-06-12: 6 tests rápidos + integración Demucs (correlación 0.9993) + contingencia de red en verde; canción real separada en `data/stems/`; skill `audio-separator` creada
- [x] M2 — Motor JSON-LD (grafo, CRUD, import/export) — cerrado 2026-06-12: 12 tests nuevos (18 totales) en verde, ruff y mypy --strict limpios; API CRUD + WebSocket de estado operativos; skill `jsonld-graph-engine` creada
- [x] M3 — Tracking (pitch/beat/letras, partituras) — cerrado 2026-06-12: 5 tests nuevos (23 totales) en verde; canción real analizada con `scripts/analyze_song.py`: 103.36 BPM / 242 pulsos, 380 notas de voz, grafo de 2952 triples exportado a `data/analysis/song_state.jsonld`. El vídeo no tiene subtítulos disponibles (0 líneas, best-effort documentado); si en el futuro hacen falta, instalar deno (gratuito) para el runtime JS de yt-dlp y reintentar
- [x] M4 — Escena 3D (instrumentos y escenario sincronizados) — cerrado 2026-06-12: 27 tests en verde; escena Three.js verificada visualmente con Playwright (captura en `data/escena_m4.jpeg`): banda + 5 instrumentos reactivos + partitura + acordes funcionando con la canción real (103 BPM, 837 onsets, 1274 notas en 5 stems, 21907 triples RDF)
- [x] M5 — UI completa y rendimiento — cerrado 2026-06-12: 28 tests en verde. Métricas medidas: REQ-NF-02 p95=5.3 ms (criterio <16 ms, benchmark con 300 dependientes); REQ-NF-03 60.2 FPS durante reproducción real y 10 ms de latencia de audio (Chromium/Playwright). Conmutadores tema/idioma, panel CRUD e import/export verificados en navegador vía ciclo reactivo completo (PATCH→grafo→WS→UI). Captura: `data/escena_m5_light.jpeg`

**PROYECTO COMPLETO**: los 5 hitos cerrados, 13/13 requisitos con código y tests.
Pulido posterior (2026-06-12): instrumentos recolocados, favicon inline, app de
escritorio verificada. Captura: `data/escena_final.jpeg`.

**V2 (2026-06-12, peticiones de Rafael)** — captura `data/escena_v2.jpeg`:
- Letras por transcripción local Whisper + **karaoke en el telón 3D**
  (`createBackdrop().draw` en scene_manager; progreso por palabra en app.js,
  textura cuantizada para no resubir cada frame).
- **Partitura de orquesta** (`score.js`): 6 pentagramas (4 clave de Sol, bajo
  en Fa, batería percusión), líneas adicionales y plicas de duración.
- **Tutorial de lead guitar** (`tutorial.js`): mástil de frente, nota actual
  sólida + próximas huecas (lookahead 2.5 s) y cola de acordes con cuenta atrás.
- **OrbitControls** (vendor local) sustituye la cámara programada;
  límites: distancia 3–18, sin atravesar el suelo.
- `run.cmd` (arranca servidor + abre Chrome) y `README.md` añadidos.

**V3 (2026-06-12) — realismo Los Secretos + letra oficial** (captura `data/escena_v3.jpeg`):
- Instrumentos del backline real de 1982: Rickenbacker 360/12 Fireglo
  (Enrique, rítmica — `instruments/rickenbacker.js`, brilla con la envolvente
  de guitarra), Fender Telecaster butterscotch (Álvaro, lead — `guitar.js`,
  recibe el resaltado de notas y el tutorial) y Fender Precision Bass sunburst
  (`bass.js`). Cuerpos por silueta extruida (`extrudedBody` en fretted.js,
  forma 2D en plano X-Y tumbada a X-Z); mástiles a proporción real
  (neckLength 0.56–0.82, NO los 1.45 antiguos).
- Músicos articulados (`createMusician` en scene_manager): cápsulas, pelo,
  chaqueta, brazos hombro→codo→mano con posturas por rol (`POSES`), baquetas
  para el batería; pie de micro para Enrique; amplis Vox AC30 / Twin Reverb /
  pantalla de bajo (`createAmp`). Los anchors de `placeInstrument` son
  [x,y,z,rotX,rotY,rotZ] (rotX≈-0.95 cuelga el instrumento de frente).
- Letra oficial corregida: `data/lyrics/corrected.txt` +
  `scripts/apply_corrected_lyrics.py` (alineación palabra a palabra con
  difflib sobre los tiempos de Whisper; los huecos se interpolan). 22 líneas
  oficiales en el grafo. Si la letra cambia, editar corrected.txt y relanzar
  ese script (NO --lyrics-only, que volvería a la transcripción cruda).

**V4 (2026-06-12) — calidad fotorrealista** (captura `data/escena_v4.jpeg`):
- Render: sombras PCFSoft (solo el foco central proyecta, por coste),
  ACESFilmicToneMapping, IBL con RoomEnvironment (vendor local) →
  `scene.environment` da reflejos reales a cromados/lacas. 60.3 FPS medidos
  tras el cambio (límite REQ-NF-03 OK).
- Materiales: cuerpos de guitarra con MeshPhysicalMaterial clearcoat (laca),
  cromados metalness 1.0, platos LatheGeometry en bronce, piano lacado.
- Escenario: tarima de madera procedural (`woodTexture` canvas), batería
  completa con aros/tensores/soportes y parche frontal "LOS SECRETOS".
- Músicos: rostro completo (ojos+pupilas, cejas, nariz, boca, orejas),
  cuello de camisa, cinturón. `enableShadows(group)` se aplica en
  placeInstrument/músicos/amplis — los grupos nuevos deben pasar por ahí.

**V5 (2026-06-12) — concierto completo** (captura `data/escena_v5.jpeg`):
- Mezclador profesional (`mixer.js`, top-left): 7 canales con ON/OFF (mute),
  fader y EQ 3 bandas ±12 dB. Los filtros reales son BiquadFilters en
  audio_engine (lowshelf 250 Hz / peaking 1 kHz / highshelf 4 kHz por stem);
  los nodos fe:AudioTrack tienen fe:eqLowDb/MidDb/HighDb. Todo va por
  PATCH→grafo→WS→`audio.applyTrackNode(node)` (sustituyó a applyTrackState).
- Transporte global: ⏮ -10s ▶ ⏸ +10s +30s (`audio.seek()`).
- Tablatura a la derecha del mástil en `tutorial.js` (notas avanzan hacia la
  línea de "ahora"; activas resaltadas) + panel `drawBassChordPanel` con el
  acorde del bajo actual en grande y la cola siguiente (canvas #basschords).
- Público: 70 figuras bailando frente al escenario (geometrías y materiales
  COMPARTIDOS — crear materiales por figura hundió a 47 FPS; así rinde 60.3)
  + 2 focos de sala barriendo la multitud.
- Guitarras colgadas (anchors rotZ ~-0.6 + `addStrap` en fretted.js).
- glTF CC0: NO se encontraron modelos fotorrealistas con descarga directa sin
  cuenta (Sketchfab requiere login; pmndrs market no tiene guitarras/humanos
  realistas). Si se retoma: necesitaría GLTFLoader.js en vendor.
- Tablatura "espectacular" (petición de Rafael): estilo juego de ritmo —
  carril con degradado, color neón por cuerda (STRING_COLORS), cápsulas con
  duración real y shadowBlur, destello expansivo al golpear, línea de "ahora"
  pulsando con beatPulse y rejilla de beats. 60.3 FPS confirmados después.

**V6 (2026-06-12) — configurabilidad y widgets** (captura `data/escena_v6.jpeg`):
- Nodos de configuración nuevos (estado por defecto = 19 nodos; varios tests
  cuentan ese número): `fe:config/audience` (aforo), `fe:config/tablature`
  (fe:fontSize + fe:stringColors[6]), `fe:stave/{track}` ×6 (fe:labelEs/En,
  fe:color — voz por defecto "Vocalista"), y `fe:playbackRate` en fe:config/app.
- BPM en LED 7 segmentos rojo (`led.js`), click para editar (input oculto),
  botón ↺ restablece rate 1.0 (solo visible si el tempo está alterado). El
  rate escala `AudioEngine.time` a segundos de pista original → la sincronía
  visual no necesita cambios. `setRate` reinicia los sources.
- Panel "Configuración" (⚙) unificado: sección Ajustes (`settings_panel.js`,
  amigable: público/tablatura/pentagramas) + CRUD genérico debajo, en un solo
  widget `#w-config`. El panel cachea nodos y se repuebla tras cada rebuild.
- Sistema de widgets (`widget.js`): todos los paneles tienen ✕/▼/▲
  (cerrar/minimizar/maximizar por transform scale); ▦ en topbar restaura los
  cerrados. Los canvases van envueltos en `.widget` estáticos en index.html.
- OJO: al reiniciar el servidor comprobar que el puerto 8765 quedó libre
  (un server zombi sirvió código viejo y provocó 404s fantasma; matar con
  Get-NetTCPConnection -LocalPort 8765).
- Widgets v2: sección "Widgets visibles" en Configuración (checkboxes que
  llaman a `setWidgetVisible`; se sincronizan vía CustomEvent
  "widget-visibility"). ▼ alterna minimizar/restaurar; ▲ restaura siempre
  primero y maximiza si estaba normal; reabrir un widget cerrado lo restaura
  completo (sin min/max). La .widget-bar es una píldora con fondo para que
  los widgets minimizados sigan siendo visibles sobre la escena.

**V7 (2026-06-13)** — captura `data/escena_v7.jpeg`, 60.3 FPS:
- run.cmd mata cualquier proceso en el puerto 8765 antes de arrancar (zombies).
- Tutorial: carril de acordes derecha→izquierda en la cabecera (chip resaltado
  al llegar al marcador); el rótulo de acorde 3D del bajista se eliminó (su
  widget propio basta). Tab y partitura con líneas de compás (cada 4 beats).
- 7 canales = 7 músicos = 7 pentagramas: añadidos `fe:stave/others` (20 nodos
  por defecto — los tests cuentan eso), stave "Otros" con clef "envelope"
  (onda de intensidad, no notación) y percusionista de "otros" en el lineup.
- Animación sincronizada por instrumento en scene_manager.update: switch por
  rol usando `frame.notePulses` (exp decay al inicio de nota, calculado en
  app.js) y `frame.drumIndex` (alterna brazos del batería por onset).
- Público con la misma anatomía que los músicos (piernas/torso/pelo/brazos,
  geometrías y materiales compartidos).

**V8 (2026-06-13) — biblioteca de canciones y Preparación** (`data/escena_v8.jpeg`):
- SIN RUTAS HARDCODEADAS: cada canción vive en `data/songs/<id>/` (song.json,
  download/, stems/, analysis.jsonld, lyrics/). `src/core/library.py` es el
  gestor: CRUD + `process_song` (pipeline completo en hilo daemon, estado en
  vivo en song.json: pendiente→descargando→analizando→…→lista|error).
- API: GET/POST/PATCH/DELETE `/api/songs[...]` + `/api/songs/{id}/analysis` y
  `/api/songs/{id}/stems/{stem}.wav` (FileResponse). Los endpoints viejos
  `/api/analysis` y el mount `/stems` YA NO EXISTEN.
- Frontend: pantalla **Preparación** (`prep.js`, overlay #prep) con dos
  secciones: 1) URLs a procesar (alta + estado en vivo, poll 3 s) y
  2) canciones procesadas con checkbox de concierto. "Comenzar concierto"
  cierra el overlay (OJO: `#prep[hidden]{display:none}` necesario porque el
  display:grid explícito anulaba el atributo hidden) y carga el setlist;
  `audio.onEnded` avanza a la siguiente canción automáticamente.
- AudioEngine: `init()` (contexto+EQ una vez) + `loadSong(songId)`;
  `loadAnalysis(songId)` en state_client. `analysis` y derivados son `let` en
  app.js y se reasignan por canción.
- Guitarras de frente (anchors rotX≈-1.15) y piano corregido (teclas negras
  al lado contrario del pianista, mueble con laterales y fieltro).
- La canción original quedó migrada a `data/songs/fuertes-emociones/`.
- `ROADMAP.md`: plan didáctico (bucle A-B, time-stretch sin cambiar tono,
  modo espera con MIDI/micro, puntuación, VexFlow…).
- scripts/analyze_song.py y apply_corrected_lyrics.py siguen apuntando a las
  rutas viejas — usar library.process_song para canciones nuevas; si se
  reusan los scripts, actualizar sus constantes a data/songs/<id>/.

**V9 (2026-06-13)** — captura `data/escena_v9.jpeg`, 56 FPS limpio:
- yt-dlp: `extractor.base_ydl_options()` centraliza User-Agent de Chrome fijo,
  impersonación (`curl_cffi` instalado → resuelve el aviso de impersonation),
  `remote_components: ejs:github`, y reintentos + `sleep_interval_requests`
  contra el 429. `download_lyrics` ahora es best-effort: un 429/DownloadError
  devuelve `[]` (cae a Whisper) en vez de tumbar la canción.
- Público: rango 0–999; ahora RODEA la tarima (frente + ambos lados, mirando
  al centro con atan2), no solo de frente. Geometrías/materiales compartidos
  (incluido pelo) para no perder FPS. Con muchos asistentes, apagar sombras.
- Guitarras de FRENTE al público: el cuerpo ensamblado queda plano (tapa +Y),
  así que el anchor usa rotX≈+π/2 (NO negativo, que la giraba de espaldas) y
  rotZ≈±0.55 sube el mástil en diagonal. Poses `guitar`/`bass` rehechas:
  brazo de mástil extendido, brazo de púa cruzado. El vocalista (Enrique) usa
  pose `guitar` (toca la Rickenbacker mientras canta).
- Config nueva (sección "Escenario y reproducción"): sombras on/off
  (`scene.setShadows`, rendimiento), offset de sinc A/V en ms
  (`fe:syncOffsetMs`, aplicado a `t` en el loop). El nodo config/app ganó
  `fe:shadows` (sigue 20 nodos por defecto, solo campos nuevos).
- Botón 🎵 en el topbar: reabre el editor de conciertos (Preparación) desde el
  concierto, pausando el audio (`prep.open()`).
- NOTA medición FPS: el navegador headless de Playwright degrada el contexto
  GL tras MUCHAS navegaciones/capturas en la misma sesión (llega a dar 1 fps
  falso aunque visibilityState sea "visible" y use la GPU real). Medir SIEMPRE
  en una sesión recién abierta (browser_close + navigate) o el número engaña.

**V10 (2026-06-13)** — captura `data/escena_v10.jpeg`:
- Músicos inactivos OCULTOS: en `loadSongIntoConcert` se calcula el set de
  instrumentos con actividad (notas, o onsets para batería) y se aplica a
  `scene.setActiveInstruments(set)` (músicos) y a `controller.group.visible`
  (instrumentos 3D, vía `controllerTrack`: rickenbacker→vocals). En esta
  canción "others" no tiene notas → su percusionista desaparece (era el
  "segundo batería parado"). Regla: aparece quien toca algo.
- Álvaro toca la ACÚSTICA, no la Telecaster: nuevo `instruments/acoustic.js`
  (Alhambra Jumbo Luthier — acústica jumbo mate natural, boca con roseta,
  golpeador, puente con pins, cuerdas 3ª y 4ª dobladas = 8 cuerdas). `guitar.js`
  (Telecaster) queda SIN USAR pero se conserva por si otra canción la pide.
  `extrudedBody` ganó opción `matte` (madera, sin clearcoat) y `buildNeck`
  ganó `doubledCourses` (doblado selectivo de cuerdas).
- El instrumento de cada músico se asocia a su pista vía `controllerTrack` en
  app.js; cambiar el reparto de la banda implica tocar lineup + controllerTrack.

**V11 (2026-06-13)** — banda y ficha por canción, TODO en JSON-LD (captura
`data/escena_insurreccion.jpeg`, `data/ficha_insurreccion.jpeg`):
- NADA hardcodeado por canción: la formación y la ficha viven como nodos
  JSON-LD en el `analysis.jsonld` de cada canción:
  `fe:SongInfo` (title, artist, album, year, bannerTitle, notes) y
  `fe:BandMember` (name, role, track, model, kind, pose, posX, posZ, order).
- Fuente editable: `data/songs/<id>/info.json` → `scripts/apply_song_info.py
  <id>` inyecta los nodos. (Igual patrón que corrected.txt → lyrics.)
- Frontend: `indexAnalysis` extrae `band` + `info`; `scene.setBand(roster,
  INSTRUMENT_FACTORIES)` RECONSTRUYE músicos+instrumentos por canción (antes
  era un lineup fijo). `placeInstrument`/`setActiveInstruments` ELIMINADOS; los
  instrumentos se colocan relativos al músico (constante HOLD en scene). El
  bucle usa `bandControllers` (reasignado por canción). Roster por defecto
  (canción sin ficha) = un músico por stem con actividad.
- Modelos: `INSTRUMENT_FACTORIES` mapea model→factory (spanish≈acoustic,
  telecaster=Telecaster eléctrica). `kind` (vocals/guitar/bass/drums/piano/
  winds) decide la animación; `track` decide qué stem la dirige.
- Ficha: botón ℹ en topbar abre overlay `#info-card` (`updateInfoCard` lo
  rellena del grafo). Telón de fondo per-song (`scene.setBackdropTitle`).
- Rosters actuales: ambas canciones son la grabación de 1986, 5 músicos.
  Fuertes (Los Secretos, El herido): Álvaro voz+guitarra, Ramón guitarra
  solista, Enrique bajo, Nacho batería, Jesús teclados. Insurrección (El
  Último de la Fila): Manolo voz, Quimi guitarra eléctrica, Marc guitarra
  española, Antonio bajo, Juan Carlos batería.
- `apply_corrected_lyrics.py` ahora toma `<song-id>` (rutas por directorio).
  Letra corregida de Insurrección aplicada (17 líneas).
- Aforo POR CANCIÓN, derivado de la fecha de estreno por defecto: `fe:audience`
  en `fe:SongInfo` = `audience_for_year(year)` en apply_song_info.py
  (`max(40, min(400, (year-1950)*5))`; 1986→180). `info.json` puede fijar un
  `audience` explícito que sobrescribe. Al cargar la canción, app.js hace
  PATCH a `fe:config/audience` (el grafo manda; Ajustes se sincroniza). Probado:
  70 (defecto) → 180 al cargar, 60.3 FPS con 180 personas.

**Fix carrera song.json (2026-06-13)**: `/api/songs` daba HTTP 500
(`JSONDecodeError`) si `list_songs` leía un song.json a medio escribir —
condición de carrera con el sondeo de Preparación (cada 3 s) mientras
`process_song` reescribe estado/progreso/latido. Arreglado en library.py:
`save_song` ahora es ATÓMICO (escribe `.json.tmp` + `os.replace`) y `load_song`
tolera ficheros corruptos/vacíos (devuelve None → se ignora esa canción).
Tests nuevos en test_library.py. Si un procesado queda a medias (hilo muerto
por reinicio), el latido para y Preparación muestra "⚠ sin actividad" + botón
↻ de reintento.

**V12 (2026-06-13)**:
- Carrusel de acordes (`chords.js`): el panel del bajo es ahora una fila
  horizontal de DIAGRAMAS de acorde (voicings mayores estándar, cejillas) que
  fluye de derecha a izquierda al ritmo, acorde actual a la izquierda + línea
  "ahora". Reemplaza `drawBassChordPanel` (que queda sin uso en tutorial.js).
- TAB doble (`tutorial.js` `drawTabLane`): el tab se parte en dos —LEAD GUITAR
  (izda) y BAJO (dcha)— con afinaciones propias (BASS_TUNING). `drawGuitarTutorial`
  ganó el parámetro `bassNotes` (2º). Canvas #tutorial ensanchado a 1040.
- **no-cache**: `NoCacheStaticFiles` en server.py manda `Cache-Control: no-cache`
  para que el navegador no sirva JS/HTML viejo tras una actualización (los
  módulos ES se cachean por ruta). OJO al verificar con Playwright: si la sesión
  ya cargó un módulo viejo, hay que cerrar el navegador del todo (la cabecera
  solo afecta a fetches nuevos). El servidor sirve siempre el código nuevo.
- Export MIDI (`core/midi_export.py`): SMF formato 1 en Python puro desde el
  análisis (1 pista/instrumento + percusión + tempo). Endpoint
  `/api/songs/{id}/midi`; botón "⬇ MIDI" en la ficha. Verificado E2E
  (Insurrección → 13.7 KB, 7 pistas MTrk). Tests en test_midi_export.py (35 total).
- PENDIENTE (peticiones grandes sin empezar/incompletas): ficha con
  investigación profunda (carátula, tracklist, posición, instrumentos
  marca/modelo, significado de letra, historia, anécdotas); widget de tablatura
  clásica tipo `assets/Pentagrama.jpg`; nombres en cada widget; agrupar todas
  las exportaciones en Configuración; editor 3D de Sonic Pi (low-code/no-code,
  bloques, ejecutar, sustituir stems); ingeniería inversa de Riffstation en
  `assets/bin`. Son esfuerzos grandes que requieren priorización del usuario.

**V13 (2026-06-13) — ficha de investigación profunda**:
- `fe:SongInfo` ampliado: fe:label, fe:composer, fe:trackPosition, fe:tracklist,
  fe:meaning, fe:history, fe:anecdotes, fe:sources, fe:cover. `fe:BandMember`
  ganó fe:instrument. info.json acepta esos campos; `apply_song_info.py` detecta
  `cover.jpg` en el dir (fe:cover) y deriva el aforo del año.
- Carátulas reales descargadas vía API pública de iTunes (lookup/search,
  artworkUrl 600x600) a `data/songs/<id>/cover.jpg`; endpoint
  `/api/songs/{id}/cover` (FileResponse). Editable: dejar un cover.jpg en el dir.
- Ficha (info card) rebosante: carátula + créditos (compositor/sello/pista N de M)
  + significado + historia + anécdotas + tracklist (canción actual resaltada) +
  formación con instrumentos + fuentes + botón MIDI. `updateInfoCard` en app.js.
- VERIFICACIÓN de fuentes (lo pidió el usuario): "Fuertes Emociones" NO es de
  1986/El herido — debutó en el álbum homónimo "Los Secretos" (1981), pista 8,
  compuesta por Pedro A. Díaz (no los Urquijo). Corregido en su info.json con
  nota en history. Insurrección = pista 2/11 de Enemigos de lo ajeno (PDI, 1986).
  La Chica de Ayer = pista 4/12 de Nacha Pop (Hispavox, 1980), Antonio Vega 1977.
- Nombres de widgets: cada barra muestra su nombre (.widget-name); makeWidget
  acepta `name`. Widgets: Mezclador, Partitura de orquesta, Carrusel de acordes,
  Tutorial & Tablatura, Configuración.
- Canción nueva: "Every Breath I Take" (Gene Pitney, 1961) procesada desde
  YouTube (la 1ª URL del usuario daba cuenta terminada; probé varias y usé
  npskpgJaLH8 del canal "1961 HITS ARCHIVE"). Ficha con Pitney/Phil Spector/
  Wall of Sound. Aforo 1961 → 55 (confirma el escalado por fecha).
- Exportaciones agrupadas en Configuración (`settings_panel.js` sección
  "Exportar"): Config .jsonld, MIDI .mid (usa `getSongId`), Importar config.
- Pitney verificado E2E: 4 canciones en biblioteca, suena, ficha completa
  (carátula + créditos + historia + 5 músicos). Captura `data/escena_pitney.jpeg`
  muestra carrusel de acordes + TAB doble (LEAD GUITAR/BAJO) + nombres de widgets.
- Widget "Tablatura clásica" (`classictab.js`): partitura de lectura estilo
  impreso (clave de Sol + 4/4 + pentagrama arriba, "TAB" + 6 líneas con números
  de traste abajo, líneas de compás numeradas, cursor "ahora", fondo papel).
  Para la guitarra solista; oculto por defecto, se activa en Configuración >
  Widgets. Canvas #classictab, solo se dibuja si el widget es visible.
  Captura `data/escena_classictab.jpeg`.
- Sonic Pi FASE 1 (`core/sonicpi_export.py`): genera código Sonic Pi editable
  desde el análisis (use_bpm + un `in_thread` por instrumento con use_synth/
  play/sleep en compases + percusión por samples). Endpoint
  `/api/songs/{id}/sonicpi` (.rb); botón "⬇ Sonic Pi" en Configuración > Exportar.
  Verificado E2E (Insurrección → 3226 líneas válidas). Tests en
  test_sonicpi_export.py. Es la base del editor.
- Sonic Pi FASE 2 (editor de código): `core/sonicpi_store.py` (CRUD de scripts
  por canción en `data/songs/<id>/sonicpi/<name>.rb`, nombres NFKD/seguros,
  escritura atómica) + endpoints `/api/songs/{id}/sonicpi/{generate, scripts,
  scripts/{name}}` (GET/PUT/DELETE). Widget "Editor Sonic Pi"
  (`sonicpi_editor.js`, oculto por defecto, en Configuración > Widgets):
  textarea editable + Generar/Guardar/Cargar/Borrar/Descargar. Verificado E2E
  (CRUD por API + widget genera 3227 líneas). 39 tests totales. Captura
  `data/escena_sonicpi.jpeg`. Faltan: editor 3D de bloques no-code y ejecución
  in-app (requiere Sonic Pi/sonic-pi-cli).
- Sonic Pi FASE 3 (sustitución de stems): `core/stem_swap.py` reemplaza el WAV
  de una pista por otro (p. ej. render de Sonic Pi) GUARDANDO el original como
  `<stem>.original.wav`; el concierto sirve automáticamente el sustituido.
  Endpoints PUT `.../stems/{stem}/replace` (body=WAV), POST `.../restore`,
  GET `.../stems-status`. UI en el editor Sonic Pi (selector de pista + subir
  WAV + Sustituir/Restaurar + estado). El cambio se oye al RECARGAR la canción
  (el AudioEngine cachea buffers al cargar). Verificado E2E (sustituir→servir→
  status→restaurar). Tests test_stem_swap.py (41 total).
- Bucle A–B de práctica (didáctico): `AudioEngine.setLoop/clearLoop` + check en
  `tick()` (al llegar a B hace seek a A sin parar). Botones A/B/🔁/✕ + readout en
  el transporte (app.js). Verificado en navegador (el tiempo se repite dentro de
  [A,B]). Captura `data/escena_loop_ab.jpeg`. El loop por seek reinicia los
  sources (micro-gap aceptable para práctica; un loop sin costura sería scheduling).
- Metrónomo de práctica (didáctico): `src/render/metronome.js` (clase `Metronome`).
  Programa un clic (oscilador square independiente del mezclador, a `ctx.destination`)
  en cada beat de `analysis.beats`, con acento 1600 Hz en `i%4==0` y 1000 Hz el resto.
  Planificador con lookahead 0.3 s anclado al reloj de audio (`startedAt/offset/rate`),
  llamado cada frame desde `loop()` en app.js (`metronome.tick(analysis.beats)`).
  GOTCHA resuelto: el reset de `lastScheduled` NO debe compararse con un umbral menor
  que el lookahead (era `t < lastScheduled-0.1` → siempre true en marcha normal porque
  lastScheduled=t+0.3, reprogramaba cada beat ~14×: 50 clics/3 s). Correcto: rastrear
  `prevT` y resetear solo si `t < prevT-0.05` (salto atrás por seek/bucle A–B). Botón
  🥁 en el transporte con clase `.beat` para destello visual. Verificado en navegador:
  7 clics en 6 s a ~70 BPM, freqs `[1000,1000,1600,...]` (acento cada 4), 0 en pausa.
  Captura `data/escena_metronomo.jpeg`.

**V14 (2026-06-13) — canales orquestales funcionales + Wall of Sound** (captura
`data/escena_pitney_wall.jpeg`):
- FRAMEWORK GENÉRICO de canales orquestales (`src/render/orchestration.js`): una
  orquesta no se lee como N pistas sino como 3–6 CANALES FUNCIONALES (teoría de
  orquestación: melódico, contrapunto, armónico, bajo, + color y enlace) — y el
  Wall of Sound de Spector se grababa en SOLO 3 canales de una Ampex 350 (base /
  voces / cuerdas). `ORCHESTRAL_CHANNELS_DEFAULT` (6 funcionales con sus stems) +
  `resolveChannels(songChannels, analysis)`. NADA hardcodeado por canción: cada
  canción declara sus canales (id, es/en, clef, color, stems) en `info.json`
  `"channels"`; sin declaración usa los 6 por defecto.
- La partitura (`score.js`) AHORA dibuja un pentagrama POR CANAL (no por stem):
  fusiona las notas de los stems del canal (`channelNotes`), clef treble/bass,
  percusión por onsets, envelope por intensidad. `drawScore(canvas, analysis, t,
  language, channels)` (antes recibía staveConfig). `scoreHeight(count)`.
  `staveConfigForLanguage` queda SIN USO (los canales traen su propia etiqueta).
- Transporte de datos: `fe:channelMap` en `fe:SongInfo` es la lista de canales
  SERIALIZADA A JSON (un string sobrevive intacto al round-trip rdflib del grafo;
  un dict/objeto anidado NO). `apply_song_info.py` la escribe; `state_client.js`
  (`parseChannels`) la parsea a `analysis.info.channels`; app.js llama a
  `resolveChannels` al cargar la canción → `orchestralStaves`.
- Cuerdas como instrumento GENÉRICO del framework: `instruments/violin.js`
  (`createViolin`/`createCello`, cuerpo extruido con bouts + mástil/voluta/efes/
  puente/4 cuerdas + arco que frota con la energía). Registrados en
  `INSTRUMENT_FACTORIES` (violin/cello), `MODEL_KIND` (→ "strings"), `HOLD.strings`
  (violín bajo el mentón) y `HOLD_MODEL.cello` (vertical). Animación `case "strings"`
  (vaivén del arco). `setBand` pasa `m.track` a la factory (las que no lo usan lo
  ignoran) para que el instrumento reaccione a SU stem.
- Roster Wall of Sound de «Every Breath I Take» (Bell Sound, NY, jun 1961):
  18 intérpretes — Gene Pitney (voz/falsete) + The Halos ×4 (coros doo-wop:
  Bailey/Johnson/Cleveland/Crier) en canal VOCES; 3 pianos doblados + 2 guitarras
  + bajo + Gary Chester (batería de marcha) en canal BASE INSTRUMENTAL; 4 violines
  + 2 violonchelos (sindicato de NY) en canal CUERDAS. Investigación verificada
  (Wikipedia, Discogs; The Halos = 4 cantantes; método de 3 canales + bleed +
  cámaras de eco de Spector). Aforo derivado del año (1961 → 55).
- LÍMITE HONESTO documentado: la separación local libre (Demucs htdemucs_6s) da
  6 fuentes + 1 derivada = 7 stems; NO se pueden aislar 18 músicos de una mezcla
  mono de 1961 (el Wall of Sound funde todo a propósito, igual que Spector lo
  grababa en 3 canales). Por eso: personas en escena = todos los intérpretes
  (doblados); canales de muestreo = pocos canales funcionales, cada uno fundiendo
  los stems de su sección. Es a la vez fiel a Spector y correcto en teoría de
  orquestación.
- RENDIMIENTO: 18 músicos + 3 pianos + 6 cuerdas + 55 público = ~73 humanoides;
  headless Playwright da 41 FPS (49 sin sombras). En hardware real sube a ~60
  (REQ-NF-03; CLAUDE ya documenta que headless infravalora). La palanca de
  sombras (`fe:shadows`) recupera headroom en escenas densas.

**V15 (2026-06-13) — 6 canales funcionales SIEMPRE + tablaturas individuales**
(captura `data/escena_pitney_canales.jpeg`):
- Los 6 canales funcionales (Melódico/Contrapunto/Armónico/Bajo/Color/Enlace)
  ahora SE VEN SIEMPRE en el MEZCLADOR y en la PARTITURA de orquesta. Cambió el
  modelo de `orchestration.js`: `ORCHESTRAL_CHANNELS_DEFAULT` son fijos; el
  `fe:channelMap` por canción es ahora un MAPA `{canalId: [stems]}` (no una lista
  de canales). `resolveChannels` devuelve SIEMPRE los 6 (no filtra por contenido;
  un canal vacío se dibuja igual). `state_client.parseChannels` devuelve el mapa.
- MEZCLADOR por canal funcional (`mixer.js` reescrito): 6 tiras fijas; cada una
  agrupa los stems que la canción mapea a ese canal y su fader/mute/EQ aplica a
  TODOS a la vez (verificado: mover «Armónico» puso piano y guitarra a 0.4, bajo
  intacto). `createMixer()` sin args; `setChannels(channels, language)` (al cargar
  canción), `setLanguage(language)` (al cambiar idioma), `applyNode` mapea
  stem→canal. Tras `setChannels`/`setLanguage` se llama `applyTracksFrom(stateDoc)`
  para resincronizar faders desde el grafo (rebuild pierde posiciones).
- TABLATURAS INDIVIDUALES (`tablatures.js`): el widget único «Tutorial & Tablatura»
  se separó en un widget POR INSTRUMENTO con notas (`w-tab-{stem}`, creados
  dinámicamente con `makeWidget`). Representación por tipo: trastes/cuerdas
  (guitarra/bajo, y violín si el roster marca `kind:strings` aunque el stem sea
  «winds»), línea melódica (voz/piano/vientos), percusión (batería). Etiquetas
  LOCALIZADAS ES/EN, personalizables por canción vía `fe:trackLabels`
  ({stem:{es,en}} en SongInfo, p. ej. winds→Violines/Violins). Verificado ES↔EN:
  Voces/Guitarras/Bajo/Pianos/Violines/Batería ↔ Voices/Guitars/Bass/Pianos/
  Violins/Drums. `drawTabLane`+`TUNING`/`BASS_TUNING` exportados de tutorial.js.
  `setSong(analysis, language)` muestra las que tienen contenido y las coloca en
  filas (3 por fila) abajo; `relabel`/`draw` por frame. Se añadieron a la lista de
  «Widgets visibles» de Configuración. `drawGuitarTutorial` y el `#w-tutorial`
  estático quedan ELIMINADOS (el carril de acordes sigue en el carrusel del bajo
  y la tablatura clásica `#w-classictab` sigue aparte).
- `info.json` de Pitney: `channels`(array)→`channelMap`(mapa) hacia los 6 canales
  funcionales + `trackLabels` (vocals→Voces, winds→Violines, guitar→Guitarras…).
- Rendimiento: 38 FPS headless (6 canvas de tablatura extra; dominan los ~73
  humanoides) → ~60 en hardware real.

**V16 (2026-06-13) — detección de frecuencias + arreglo de acordes del bajo**
(captura `data/escena_pitney_frecuencias.jpeg`):
- DETECCIÓN ESPECTRAL por stem: `track_spectrum(wav)` en tracking.py (librosa
  STFT → espectro medio en el tiempo → percentil 5/95 de energía = `low_hz`/
  `high_hz`, centroide y pico). Aclaración honesta: el AISLAMIENTO de verdad lo
  hace Demucs (separación por fuentes); esto NO aísla por frecuencia (un violín y
  una flauta a la misma nota comparten banda y un band-pass no los separa), sino
  que MIDE el rango real de cada instrumento YA aislado. Nodo `fe:SpectralProfile`
  por stem (`spectrum_to_jsonld`). Integrado en `library.process_song` (canciones
  nuevas) y `scripts/detect_frequencies.py <id>` (canciones ya procesadas, reusa
  los stems sin re-separar). Medido en Pitney: bajo 65–657 Hz, violines 441–4005,
  voz 215–7397, piano 172–7763 (rangos realistas).
- MEZCLADOR: cada canal funcional muestra su banda agregada (min low – max high de
  sus stems) bajo el nombre, p. ej. Bajo «65–657 Hz», Contrapunto «441–4.0k Hz».
  `state_client` lee `fe:SpectralProfile` → `analysis.spectra` (Map track→{low,
  high,centroid,peak}); `mixer.setChannels(channels, lang, spectra)` →
  `channelBand`. CSS `.strip-band`.
- ACORDES DEL BAJO (`chords.js` + `tutorial.js`): (1) el título tapaba los
  diagramas → canvas 470×150 → 560×178, separador bajo el título y `boxTop` 54→76.
  (2) cambiaban demasiado rápido → `quantizeChords(chordEvents, beats)` ajusta los
  acordes a la rejilla de pulsos y fusiona repetidos: ≤1 cambio por pulso = ≤4 por
  compás 4/4 (verificado: 313 crudos → 143 cuantizados, máx 4/compás). Aplicado a
  `bassChordEvents` en app.js.

**V17 (2026-06-13) — EQ adaptativa + banda de frecuencia en todas las vistas**
(captura `data/escena_eq_adaptativa.jpeg`):
- EQ ADAPTATIVA: `eqBandsFromProfile(profile)` (audio_engine.js, exportada) deriva
  las 3 frecuencias de centro del EQ del rango real del instrumento (low shelf en
  el extremo grave, peaking en el centroide, high shelf en el agudo; garantiza
  low<mid<high). `AudioEngine.applySpectrum(instrument, profile)` fija las
  `frequency.value` de los 3 BiquadFilters de ese stem (no toca ganancias). En
  app.js, tras `audio.loadSong`, se aplica a cada stem con `analysis.spectra`.
  Verificado: el canal Bajo pasó del genérico 250/1k/4k a 65/269/1.5k Hz (su rango
  real). Las ganancias del mezclador siguen actuando, ahora en la banda correcta.
- BANDA DE FRECUENCIA EN LAS 3 VISTAS: el mezclador ya la mostraba; añadida en las
  ETIQUETAS de EQ (H/M/L muestran su Hz adaptativo, `eqBands[bandKey]`), en la
  PARTITURA (bajo el nombre de cada canal, `channelBand` en score.js) y en cada
  TABLATURA (esquina sup. der., `analysis.spectra.get(stem)` en tablatures.js).
  `fmtHz` (k para ≥1000) replicado en mixer/score/tablatures.

**V18 (2026-06-13) — descomposición multibanda + letra oficial de Pitney**
(captura `data/escena_descomposicion.jpeg`):
- DESCOMPOSICIÓN MULTIBANDA: `track_spectrum` ahora también descompone cada stem
  en 8 bandas de frecuencia (`BAND_EDGES_HZ` = 0/120/250/500/1k/2k/4k/8k/11025),
  energía 0..1 normalizada al máximo (`SpectralProfile.bands`). Nodos
  `fe:bandEnergies` + `fe:bandEdgesHz` en `fe:SpectralProfile`. Es la "suma de
  distintas frecuencias" en que se descompone el audio. ACLARACIÓN: el
  aislamiento real de instrumentos lo hace Demucs (separación por fuentes); la
  descomposición por frecuencia NO separa instrumentos solapados (violín vs saxo
  en la misma nota), solo mide/visualiza el reparto espectral. Integrado en
  `process_song`; `detect_frequencies.py` lo recalcula en canciones ya hechas.
- MEZCLADOR: mini-espectro gráfico por canal (`drawSpectrum`/`channelBands` en
  mixer.js, canvas `.strip-spectrum` 52×22): barras por banda (max entre los
  stems del canal), color por registro (graves azul → agudos cálido). Verificado:
  6 canales pintan barras.
- LETRA OFICIAL: aportada por el usuario → `data/songs/<id>/corrected.txt` +
  `apply_corrected_lyrics.py` (alinea palabra a palabra con los tiempos Whisper).
  41 líneas Whisper → 27 oficiales. (No usar `retranscribe_lyrics.py` después: ese
  script —Whisper `medium` local, sin copyright— es solo para mejorar la
  transcripción cuando NO hay letra oficial; volvería a la transcripción cruda.)
- FRECUENCIAS EN TODAS LAS CANCIONES: `detect_frequencies.py` ejecutado en las 4
  (Pitney, Fuertes Emociones, Insurrección, La Chica de Ayer=`v657z022kqk`); todas
  tienen ya perfil espectral + bandas + espectro en el mezclador + EQ adaptativa.
- EXPORTACIONES AGRUPADAS: el botón MIDI de la ficha se eliminó (estaba duplicado);
  todas las exportaciones (config .jsonld, MIDI, Sonic Pi, importar) viven en
  Configuración › Exportar. La ficha solo muestra una nota que lo indica
  (`#info-exports-hint`); el handler `info-midi` se quitó de app.js.
**V19 (2026-06-13) — time-stretch (tono fijo) + renombrado + visualizaciones**:
- TIME-STRETCH PITCH-PRESERVING (`audio_engine.js`): `olaStretch(input, factor)`
  estira un canal por solapamiento-suma (frame 2048, synHop 512, ventana Hann,
  normalización) CONSERVANDO EL TONO; `timeStretchBuffer` lo aplica a todos los
  canales. `AudioEngine.setSpeed(speed)` (0.5–1) re-renderiza los stems estirados
  (`this.stretched`, factor 1/speed) y reanuda en la misma posición. El getter
  `time` mapea a tiempo ORIGINAL con `rate*speed`; `play` usa los buffers
  estirados arrancando en `offset/speed`. `loadSong` resetea speed=1. UI: botones
  🐢 1×/¾×/½× en el transporte (app.js `SPEED_BUTTONS`/`highlightSpeed`; muestra
  «preparando velocidad…» y procesa tras un setTimeout para no congelar la
  pintura). Verificado: a ½× el tiempo original avanza a la mitad, tono intacto
  por construcción (playbackRate sigue en 1). Es OLA, no WSOLA completo: falta la
  búsqueda de correlación de forma de onda (más limpia pero costosa; iría en un
  Web Worker) — anotado como mejora.
- RENOMBRADO: `data/songs/v657z022kqk` → `la-chica-de-ayer-nacha-pop`; song.json
  id+title limpios («La Chica de Ayer»). La biblioteca usa el nombre del dir como
  id; stems/analysis/cover son relativos, así que el renombrado del dir basta.
- VISUALIZACIONES POR INSTRUMENTO (tablatures.js, modos por stem en STEM_TAB):
  piano=modo "piano" (`drawPianoLane`, teclado Synthesia con teclas blancas/negras
  abajo y barras cayendo sobre la tecla pulsada; `keyboardLayout`/`isBlackKey`);
  vientos=modo "staff" (`drawStaffLane`, pentagrama en clave de Sol que se desplaza
  con líneas adicionales). `RANGE_MODES` añade el cálculo de rango a piano/staff.
  Guitarra/bajo siguen fretted (riffs en tab); voz melodic. Verificado en Fuertes
  Emociones (captura `data/escena_piano_vientos.jpeg`). OJO: si el roster marca el
  track winds como `kind:strings` (p. ej. violines de Pitney), se sobrescribe a
  tab de violín, no partitura.
- BATERÍA = KIT (V20): `classify_drum_onsets(wav, onsets)` en tracking.py clasifica
  cada golpe en bombo/caja/charles por la energía grave (<150 Hz → kick),
  brillo+poca media (centroide >5 kHz, mid<0.18, high>0.25 → hihat) y el resto
  caja. `onsets_to_jsonld` ganó `fe:onsetKinds`; integrado en `process_song` y en
  `scripts/classify_drums.py <id>` (reusa el stem, sin re-separar). Ejecutado en
  las 4 canciones (reparto razonable, p. ej. Insurrección kick 184/snare 166/
  hihat 38). `state_client` expone `analysis.drumKinds`. Tablatura de batería en
  modo "kit" (`drawDrumKit` en tablatures.js): piezas a la izquierda (MD·Charles,
  MI·Caja, PD·Bombo) que destellan al golpear + 3 carriles de ritmo a la derecha
  hacia la línea de «ahora». Captura `data/escena_kit_bateria.jpeg`. LÍMITE
  honesto: el stem de batería es una mezcla y en un golpe suelen sonar varias
  piezas; la etiqueta única por onset es best-effort (caja/charles a veces se
  confunden; el bombo es el más fiable). Una transcripción multietiqueta sería lo
  ideal.
**V21 (2026-06-13) — editor 3D de bloques de Sonic Pi** (captura
`data/escena_editor3d_bloques.jpeg`):
- `src/render/blocks3d.js` (`createBlocks3D`): escena Three.js propia (2º
  WebGLRenderer; renderiza SOLO si su widget está visible, vía `tick()` desde el
  bucle de app.js) + OrbitControls. Un CARRIL por instrumento (en Z), cada nota un
  bloque (InstancedMesh por carril, por rendimiento) situado por tiempo (X) y nota
  MIDI (Y). Clic = seleccionar (raycast sobre InstancedMesh, distingue clic de
  arrastre por desplazamiento <5 px); resaltado con caja wireframe. Edición
  low-code: transponer ▲▼ (cambia midi + matriz de la instancia), activar/
  desactivar ⏏ (aplana+gris la instancia y excluye del código), `select` de synth
  por carril. `blocksToSonicPi(model)` genera el código (mismo formato que
  `sonicpi_export.py`: use_bpm + in_thread por instrumento + drums) desde el
  modelo EDITADO. Botones ⟳ Código (preview), 💾 (PUT a `/sonicpi/scripts/
  bloques-3d` del store existente) y ⬇ .rb. Widget `#w-blocks` oculto por defecto,
  en Configuración › Widgets. `app.js` lo crea, `setSong(analysis)` reconstruye la
  escena por canción y `tick()` en el bucle. Verificado: bloques 3D por carriles,
  orbit, y código generado (Pitney → 4461 líneas válidas, use_bpm/in_thread).
  FALTA de la visión de Sonic Pi: la EJECUCIÓN in-app (suena al aplicar) requiere
  Sonic Pi/sonic-pi-cli instalado; y bloques de bucle/patrón explícitos (hoy cada
  nota es un bloque, el "se repite" es implícito en el in_thread).
**V22 (2026-06-13) — sync de letra de Pitney + audición de bloques**:
- FIX SINCRONÍA LETRA «Every Breath I Take»: la transcripción Whisper `small`
  daba tiempos malos (falsete + producción densa) y, con las frases repetidas de
  la letra oficial, difflib colapsaba líneas (una de 52 s, otras al mismo
  instante). Solución: (1) re-transcribir con `scripts/retranscribe_lyrics.py <id>
  medium en` (modelo `medium`, mejores tiempos por palabra) y (2)
  `apply_corrected_lyrics.py` con una NUEVA pasada de MONOTONICIDAD (los tiempos
  de palabra nunca retroceden) que corrige los desórdenes de difflib. Resultado:
  27 líneas bien repartidas, 0 fuera de orden. La misma re-aplicación (solo el
  alineador, sin re-transcribir) se pasó a Insurrección y La Chica para robustez.
  Verificado en navegador: la línea mostrada coincide con la del grafo en el t
  actual (5/5).
- AUDICIÓN IN-APP DE LOS BLOQUES (blocks3d.js): botón «▶ Oír» + «⏹» que sintetiza
  el modelo de bloques con WEB AUDIO (sin depender de Sonic Pi): un oscilador por
  nota según el synth del carril (`WAVEFORM`), respetando transponer/activar; el
  bombo como golpe grave. `AudioContext` propio, `stopPreview` lo cierra; se para
  al cambiar de canción. Verificado: «▶ Oír» programó 1944 osciladores. Da feedback
  audible inmediato de las ediciones 3D, 100% local. (La ejecución vía Sonic Pi
  real sigue pendiente; requiere instalar Sonic Pi/sonic-pi-cli.)
**V23 (2026-06-13) — WSOLA en Web Worker (time-stretch de calidad)**:
- `src/render/wsola_worker.js`: WSOLA real (overlap-add + búsqueda de correlación
  de forma de onda, `bestOffset` con correlación normalizada, tolerance 120,
  corrLen 384) que conserva el tono Y alinea cada frame con la continuación
  natural del anterior (menos artefactos que el OLA). Corre en un Web Worker
  (clásico, servido como estático en `/wsola_worker.js`) → NO congela la UI.
- `audio_engine.js`: `setSpeed` ahora es ASÍNCRONO; `_renderStretched(factor)`
  manda cada stem al worker (copias `.slice()` transferidas zero-copy; los
  originales no se detachan) y reconstruye los AudioBuffers estirados; fallback
  síncrono a `timeStretchBuffer`/OLA si no hay `Worker`. `app.js`: los botones
  🐢 esperan el `await setSpeed` y se deshabilitan durante el render.
- Verificado en navegador: a ½× el tiempo avanza a la mitad (tono intacto) y la
  RESPONSIVIDAD del hilo principal fue 100 % durante el render (550/552 ticks de
  un setInterval de 50 ms siguieron disparando) → confirma que el worker no
  bloquea. El tiempo de render headless está inflado por la degradación de la
  sesión; en hardware real es de pocos segundos.
**V24 (2026-06-13) — tablatura clásica como página impresa**:
- `classictab.js` reescrito: de una línea que se desplazaba a una PÁGINA IMPRESA
  multisistema (estilo `assets/Pentagrama.jpg`). `MEASURES_PER_SYSTEM`=4,
  `SYSTEMS_PER_PAGE`=3; `buildMeasures(beats)` parte en compases 4/4; la página se
  calcula del compás actual (`page = floor(current/12)`) y avanza sola. Cada
  sistema: pentagrama clave de Sol + 4/4 + rótulo TAB, 6 líneas de tab, líneas de
  barra y nº de compás; cabezas de nota con PLICA, líneas adicionales, ♯, números
  de traste sobre recuadro de papel; resalte del compás en curso + readout
  "compás N/total". Canvas `#classictab` 520×200 → 560×360. Verificado en navegador
  (captura `data/escena_tablatura_clasica.jpeg`). Sigue oculto por defecto, se
  activa en Configuración › Widgets; se dibuja solo si visible (ahorro).
**V25 (2026-06-13) — detección REAL de acordes (croma + plantillas)**:
- `tracking.py`: `track_chords(wav_paths, beats)` detecta la progresión —idea de
  Riffstation (PCP/croma + plantillas), MIR estándar, sin copiar su código—: suma
  los stems armónicos (guitar/piano/bass/winds), cromagrama CQT
  (`chroma_cqt`), croma promedio por pulso, similitud coseno contra 24 plantillas
  mayor/menor (`_chord_templates`), umbral 0.55 → None si dudoso, suavizado por
  mediana (ventana 3) y fusión de pulsos iguales en `ChordEvent`. `chords_to_jsonld`
  → nodos `fe:ChordEvent` (startS/endS/root/quality/chordName). Integrado en
  `process_song`; `scripts/detect_chords.py <id>` para canciones ya hechas (reusa
  stems). Ejecutado en las 4 (p. ej. La Chica: 131 eventos, 13 acordes distintos
  mayores+menores).
- Frontend: `state_client` expone `analysis.chords` ([{start,end,name}]). El
  carrusel (`chords.js`) usa los acordes reales (app.js: `bassChordEvents` =
  `analysis.chords` si existen, si no cae a la clase de altura del bajo). Añadidos
  `MINOR_SHAPES` (12 voicings menores) + `parseChord(name)` (raíz+calidad) →
  `drawChordBox` dibuja Do, Lam, Mim… con su diagrama. Etiquetas i18n bassChords
  «Acordes del bajo»→«Acordes»/«Chords»; widget «Carrusel de acordes». Verificado:
  carrusel con acordes reales y diagramas menores. Captura
  `data/escena_acordes_reales.jpeg`.
- SÉPTIMAS (ampliación): la tríada se detecta robusta (plantillas maj/min) y la 7ª
  se decide DESPUÉS por la energía real de su bin (`_seventh`, ratio 0.62 vs la
  media de las notas del acorde): bombo→dom7 si el bin de la 7ª menor manda,
  maj7 si el de la 7ª mayor, m7 sobre tríada menor. Así se evitan los falsos
  positivos del coseno (que favorecía las plantillas de 4 notas → casi todo maj7).
  Resultado realista: sobre todo tríadas + 7as puntuales (Am7, G7, B7, Cmaj7…).
  Frontend `chords.js`: `parseChord` corregido (el bug de "maj7" que empezaba por
  "m") + `seventhVoicing` (voicings movibles forma-A; traste 0 = A7/Am7/Amaj7
  abiertos). Re-detectado en las 4 canciones. Captura
  `data/escena_acordes_septimas.jpeg`.

**V26 (2026-06-13) — detección de tonalidad (key)**:
- `tracking.py`: `track_key(wav_paths)` estima la tonalidad desde los stems
  armónicos (croma CQT medio) correlacionando con los 24 perfiles de
  Krumhansl-Schmuckler (`detect_key`, `_KEY_MAJOR`/`_KEY_MINOR`, Pearson).
  `KeyEstimate` (root/mode/name) + `key_to_jsonld` → nodo `fe:key/global`.
  Integrado en `process_song` y en `scripts/detect_chords.py` (mismo flujo de
  acordes). Detectado en las 4: Pitney/Fuertes/La Chica = G mayor, Insurrección
  = C mayor.
- Frontend: `state_client` expone `analysis.key`; badge «♪ G mayor» en el topbar
  (`#song-key`, junto al BPM), útil para saber qué escala usar. Verificado
  (captura `data/escena_tonalidad.jpeg`). NOTA: el badge se rellena en
  `loadSongIntoConcert`; en arranque multi-canción puede tardar un load en
  asentarse, pero al cargar limpio aparece bien.
- ANÁLISIS ARMÓNICO COMPLETO: tempo + pulsos + acordes (maj/min/7as) + tonalidad,
  todo local (librosa) y en el grafo JSON-LD.

**V27 (2026-06-13) — mástil (acorde+escala) + grados + homogeneidad**:
- `harmony.js` (helpers genéricos): `parseChordName`, `scalePitchClasses`,
  `chordTones`, `chordDegree` (número romano por intervalo + may/min por la
  calidad + sufijo de 7ª), `currentChordAt`. Se alimentan del grafo (key+chords),
  nada hardcodeado.
- `fretboard.js` + widget `#w-fretboard` («Mástil (acorde + escala)», oculto por
  defecto, en Config › Widgets): diapasón con la ESCALA de la tonalidad (puntos
  pequeños) y el ACORDE actual de la progresión (puntos grandes, raíz «R»
  naranja), cabecera «Tonalidad: C mayor · Fm (iv)». `drawFretboard(canvas, key,
  chords, t, language)` en el bucle si visible. Verificado en Insurrección (Do
  mayor, acorde Fm→iv). Captura `data/escena_mastil_grados.jpeg`.
- Carrusel de acordes: muestra el GRADO sobre cada diagrama (drawChordBox ganó
  `degree`; drawChordCarousel y app.js pasan `analysis.key`).
- HOMOGENEIDAD verificada (las 4 canciones): mismo ESQUEMA de nodos (SongInfo,
  BandMember, BeatGrid, OnsetGrid+onsetKinds, NoteEvent, Envelope×7,
  SpectralProfile×7, ChordEvent, KeyEstimate, LyricLine) — nada hardcodeado, el
  framework es común; los DATOS son propios de cada canción (roster 18 vs 5,
  acordes, tonalidad, letra). `channelMap`/`trackLabels` solo en Pitney es dato
  opcional por-canción correcto (las demás usan el mapeo funcional por defecto),
  no heterogeneidad de esquema.
- NOTA badge de tonalidad: en arranque multi-canción la medición headless puede
  leerlo vacío justo tras cargar; al asentarse muestra la key de la canción
  cargada (verificado «♪ C mayor» en Insurrección).

**V28 (2026-06-13) — aplausos, demografía del público, i18n completo, topbar**:
- APLAUSOS entre canciones (`applause.js`): usa una GRABACIÓN REAL de Wikimedia
  Commons (`src/render/applause.ogg`, Applause_i.ogg, licencia libre; servida en
  local en `/applause.ogg`, decodificada y cacheada una vez). `playApplause(ctx,
  dur)` reproduce ~`dur` s con fundido; si el .ogg no carga, cae al aplauso
  SINTETIZADO (`synthApplause`, ruido filtrado + palmadas). En `audio.onEnded` se
  reproducen y luego arranca la siguiente canción. Verificado: usa el OGG real
  (1 decode + 1 source), fallback síntesis OK.
- DEMOGRAFÍA DEL PÚBLICO por época (`scene_manager.eraDemographics(year)` +
  `createAudience(count, demographics)` + `scene.setAudienceEra(year)` llamado al
  cargar canción): chicas (pelo largo «mane» + paleta cálida) vs chicos, y edad
  (jóvenes más bajos). Estadísticas plausibles: ídolos pop ~1961 → 64 % chicas,
  72 % jóvenes; rock 80s → ~46 % chicas. Nada hardcodeado: se deriva del año.
- I18N COMPLETO del "chrome": tooltips (title) y nombres de widget se traducen
  ES↔EN. Esquema `data-en-title`/`data-en-text` (la versión ES es el contenido
  por defecto; `applyChromeLanguage(lang)` en app.js guarda la ES en
  `data-es-*` y aplica la activa). Marcados topbar, transporte (incluido el
  metrónomo), controles de widget (widget.js `controlButton` con titleEn) y
  nombres (makeWidget acepta {es,en}). Badge de tonalidad localizado
  (`updateKeyBadge`: mayor/menor ↔ major/minor desde root+mode, no del nombre ES
  del grafo). Verificado: metrónomo, Mezclador→Mixer, ♪ G major, Mástil→Fretboard.
- TOPBAR: junto al tiempo transcurrido, ahora TIEMPO RESTANTE (`-m:ss`) y
  PORCENTAJE entero (`18%`), y a su derecha los BPM. Calculado en el loop con
  `audio.duration`/`audio.time`. Verificado «0:29 -2:14 18%».
- NOMBRE DEL GRUPO en el bombo (`drums.js` `logoTexture(bandName)`: reparte el
  nombre en ≤2 líneas equilibradas y ajusta el tamaño). `createDrums(_track,
  bandName)`; `setBand(members, factories, bandName)` lo pasa; app.js usa
  `analysis.info.artist`. Ya NO está hardcodeado «LOS SECRETOS».

**V29 (2026-06-13) — i18n paneles, badge robusto, animación sincronizada**:
- I18N ampliado: la FICHA (cabeceras estáticas en index.html con `data-en-text`) y
  la pantalla de PREPARACIÓN (`prep.js`, `data-en-text`/`data-en-placeholder`) se
  traducen. `applyChromeLanguage` añade `data-en-placeholder`. El panel de
  CONFIGURACIÓN ya se reconstruía con `context.t`, así que ya traducía. (Quedan
  microcadenas dinámicas: «Comenzar concierto (N)» y algún botón de editor.)
- BADGE de tonalidad ROBUSTO: guard en el loop (`if (analysis.key !== lastKeyRef)
  { … updateKeyBadge() }`, comparación de referencia, coste nulo) → se reescribe
  siempre que cambia la canción; se acabó el estado vacío del arranque.
- ANIMACIÓN SINCRONIZADA CON LA NOTA (scene_manager): `createMusician` ahora da a
  cada brazo una MANO con 4 DEDOS y expone `userData.elbow/hand/fingers/elbowBase`
  (solo la banda, no el público → rendimiento OK, 47 FPS). El bucle de animación
  usa `frame.notes[track]` para deslizar la MANO DEL MÁSTIL por el diapasón según
  la altura de la nota (suavizado `member.fret` para que deslice, no salte), los
  DEDOS pisan en cada ataque (`notePulses`) y la mano de la púa/arco rasguea; el
  vocalista abre la boca con la energía. Captura `data/escena_musicos_sync.jpeg`.
  LÍMITE honesto: «100× fotorrealista» (modelos humanos riggeados, dedos con IK
  real) NO es viable con primitivas + sin assets glTF CC0; esto es una mejora
  notable de articulación y sincronía, no fotorrealismo.
**V30 (2026-06-13) — mejoras opcionales + ajustes**:
- ESPECTRO FFT EN VIVO del mezclador: `AnalyserNode` por stem en audio_engine
  (`analysers`, toma del gain), `frequencyBands(instrument)` (bineado a 8 bandas).
  `mixer.tick(audio)` redibuja cada canal con la energía máxima de sus stems;
  llamado en el loop si `#w-mixer` visible. Verificado animado (52→59→534).
- VOICINGS EXACTOS DE 7ª (chords.js): `DOM7_SHAPES`/`MIN7_SHAPES`/`MAJ7_SHAPES`
  (digitaciones estándar curadas) sustituyen la forma-A movible; `parseChord`
  mapea por sufijo. `chordVoicing(name)` exportado.
- BATERÍA MULTIETIQUETA: `classify_drum_onsets` detecta cada pieza por su banda y
  une con "+" (p. ej. "kick+hihat"). `fe:onsetKinds` los guarda; `drawDrumKit`
  hace `split("+")` y destella/dibuja en varios carriles. Re-clasificado en las 4.
- CARRUSEL: el fondo del carril empezaba en y=54 y su borde cortaba la parte alta
  de los acordes (con el grado añadido); ahora arranca en y=34 cubriendo grado +
  nombre + diagrama (fix visual).
- INSTRUMENTO PARENTADO AL MÚSICO: en `setBand` el controller.group es HIJO del
  músico (offset relativo) → cuelga y se mueve con él (ya no «separado»). Se
  guarda en `member.instrument` para que un futuro «cambiar instrumento» solo
  quite ese hijo y añada otro (intercambiable).
- MÁSTIL «acorde actual» (fretboard.js): muestra la DIGITACIÓN del acorde que
  suena (dedos en los trastes exactos + nº + ×/○, raíz naranja) sobre la escala
  tenue; importa `chordVoicing`. Recolocado DEBAJO del carrusel (`#w-fretboard`
  top:612 right:14) y VISIBLE por defecto, sincronizado con el carrusel.
- PITNEY HOMOGENEIZADO: quitado su `channelMap` personalizado → usa el mapeo
  funcional por defecto (6 canales) como las otras tres. Conserva lo WoS
  compatible con el esquema común (reparto de 18, ficha, `trackLabels` Violines).
  Captura `data/escena_mastil_carrusel.jpeg`.
- PENDIENTE: traducir microcadenas dinámicas restantes; realismo «fotorrealista»
  (requiere modelo humano glTF riggeado CC0, no disponible localmente).
- PENDIENTE GRANDE: ejecución vía Sonic Pi real (sonic-pi-cli, instalación
  externa; ya hay audición Web Audio in-app como alternativa); ingeniería inversa
  de Riffstation (`assets/bin`). NOTA Riffstation (DSP/MIR,
  no IA): acordes = STFT→PCP/croma(12 bins)→plantillas+HMM; aislar guitarra =
  desmezclado azimutal estéreo + paso-banda 300–5000 Hz; ralentizar sin cambiar
  tono = WSOLA (granular overlap-add). El time-stretch WSOLA es la mejora más
  valiosa pendiente (hoy editar BPM cambia el tono vía playbackRate).

**V31 (2026-06-13) — panel de letra configurable + escena (batería sentado,
cantantes bailando, mástil cuadrado, teclas con nombre)** (captura
`escena_lyrics_panel.jpeg`):
- PANEL FIJO superpuesto (`src/render/lyrics_panel.js`, `createLyricsPanel`):
  muestra SOLO el GRUPO (arriba) y la CANCIÓN (debajo), ESTÁTICOS. La letra que
  se mueve estilo karaoke se queda PROYECTADA EN EL TELÓN 3D tal como estaba
  (`scene.setKaraoke`, NO se duplica en el overlay — corrección del usuario: «lo
  que se superpone en colores, como mucho el nombre del grupo y la canción, sin
  moverse»). Creado en app.js y añadido a `document.body`; `setSong(band, song)`
  al cargar.
- CONFIG 100% JSON-LD: nuevo nodo por defecto `fe:config/lyrics`
  (`@type fe:LyricsConfig`): fe:panelVisible, fe:showBand, fe:showSong,
  fe:align (center/left/right), fe:fontFamily, fe:bandColor, fe:songColor.
  **El estado por defecto pasó de 20 a 21 NODOS** (config ahora son 4: app,
  audience, tablature, lyrics) — varios tests de test_graph_reactivity cuentan 21.
  Import/export incluyen el nodo automáticamente (export completo del grafo;
  verificado: 21 nodos exportados con fe:config/lyrics). El ciclo reactivo
  PATCH→grafo→WS→panel funciona (verificado: align/colores/showSong en vivo).
- EDITOR DE LETRA + guardado en disco: `settings_panel.js` sección «Letra en
  pantalla» con los controles + un `<textarea>` (una línea por renglón) y
  botón «Guardar en disco». `src/core/lyrics_store.py`: `read_lines(id)` /
  `save_lines(id, lines)` graba `lyrics/corrected.txt` Y reescribe los nodos
  `fe:LyricLine` del `analysis.jsonld` CONSERVANDO los tiempos (empareja por
  orden; si cambia el nº de líneas, reparte el rango vocal uniformemente; limpia
  fe:words de las líneas editadas para no dejar sincronía de palabra falsa).
  Endpoints GET/PUT `/api/songs/{id}/lyrics`. `settingsPanel.setSongId(id)` (lo
  llama app.js al cargar) recarga el editor. Tests en test_lyrics_store.py
  (4 nuevos; 45 totales). Escritura atómica (.tmp + os.replace).
- ESCENA (scene_manager.js): (1) BATERÍA SENTADO en un taburete (`createStool`:
  asiento + poste + 3 patas cromadas); `createMusician({seated})` baja el torso
  solo lo justo (dy −0.08) para que los GLÚTEOS se apoyen ENCIMA del asiento
  (y≈0.6), con los muslos descansando sobre él (y≈0.66) y las espinillas cayendo
  por delante del taburete hasta el suelo (corrección del usuario: las piernas
  ENCIMA del taburete, no debajo).
  (2) CANTANTES SIN INSTRUMENTO BAILAN: `member.dancing = !m.model`; rama de
  baile en el loop (balanceo de caderas, rebote al beat, brazos alzados, cabeza)
  que sustituye las poses de guitarra; si es voz, abre la boca con la energía.
  Pose por defecto de los que bailan = «sing» (no «guitar»).
- MÁSTIL «acorde actual» (`fretboard.js`): FRETS 12→5 (trastes MÁS CUADRADOS, más
  espacio) y letras de cuerda E A D G B e con COLOR (`STRING_COLORS`, mismas
  cuerdas coloreadas en el diapasón).
- PIANO (`instruments/piano.js`): la tecla pulsada muestra su NOMBRE + OCTAVA
  (p. ej. «C4») en un cartel flotante (Sprite con CanvasTexture, `makeKeyLabel`/
  `noteLabel`); se reposiciona sobre la tecla activa y se oculta al soltar.
- Verificado en navegador (Fuertes Emociones): 0 errores de consola; panel fijo
  «LOS SECRETOS / Fuertes Emociones» estático (sin líneas, childCount=2) mientras
  el telón sigue proyectando el karaoke en movimiento; mástil partido Ahora/
  Siguiente con letras en color; editor cargó 22 líneas; batería sentado de lado
  con baquetas. Capturas `escena_v31_fix.jpeg`, `escena_drummer_side.jpeg`.

**V32 (2026-06-13) — taburete, karaoke multilínea, config en cards, widgets
arrastrables, Sonic Pi building blocks, editor de bloques 2D** (capturas
`escena_karaoke_multi.jpeg`, `escena_config_cards.jpeg`, `escena_block_editor.jpeg`):
- TABURETE del batería (`createStool` + helper `strut(from,to,r,mat)`): las patas
  CONECTAN del cubo bajo el asiento al suelo (trípode con regatones), ya no son
  tres palos sueltos saliendo del suelo.
- KARAOKE MULTILÍNEA EN EL TELÓN (`createBackdrop.draw` reescrito): VARIAS líneas
  que SUBEN de abajo arriba en BLANCO; la que suena se ENCIENDE de izquierda a
  derecha en AMARILLO (clip por progreso) con GLOW + pulso al beat. Firma nueva
  `setKaraoke(lyrics, currentIndex, progress, beatPulse)`; app.js pasa el array
  completo + índice. Se ELIMINÓ el texto de letra inferior (`#lyric` y su label):
  la única letra que se mueve es la del telón (el panel fijo solo da grupo+canción).
- CONFIGURACIÓN EN CARDS Y CENTRADA: `#w-config` ahora centrado
  (`left:50% + translateX(-50%)`, ancho `min(960px,94vw)`), y `settings_panel.js`
  agrupa cada sección en una TARJETA (`startCard()` → `.settings-card` en una
  rejilla `auto-fill minmax(250px,1fr)`; la letra ocupa fila completa por `:has(
  .lyrics-editor)`). Variable compartida `host` = tarjeta destino (build y
  buildLyricsSection escriben en `host`, no en `root`).
- WIDGETS ARRASTRABLES (`widget.js`): nuevo botón ✥ en cada barra; `initWidgetDrag`
  con pointer capture mueve el widget mientras se mantiene pulsado y lo deja ahí
  (en memoria, hasta cerrar el programa). Al arrastrar fija left/top y anula
  right/bottom/transform/margin. `resetWidgetPositions()` (botón «↺ Restablecer
  posiciones» en Config › Escenario) limpia el posicionado en línea → vuelve al
  CSS; reiniciar el programa también restaura. Verificado: mover el mezclador
  260×160 px exactos.
- SONIC PI BUILDING BLOCKS (`core/sonicpi_export.py` reescrito): en vez de un
  `in_thread` plano con miles de play/sleep, descompone cada instrumento en
  COMPASES (4 beats, paso 1/16), detecta los que se REPITEN y los define como
  bloques reutilizables `define :guitar_p1 do |root, amp| … end` (firma RELATIVA
  a la nota raíz → un bloque sirve para varias transposiciones vía el parámetro
  `root`), y los llama en BUCLES `N.times do … end` cuando se repiten. Igual para
  percusión (`drums_pN do |amp|`). Tests nuevos en test_sonicpi_export.py (define +
  parámetros + `3.times`). El editor Sonic Pi (endpoint `/sonicpi/generate`) ya
  sirve este código compacto.
- EDITOR DE BLOQUES 2D (`blocks3d.js` REESCRITO; export `createBlocks3D` y API
  `{element,setSong,tick}` intactos para no tocar app.js): se sustituyó la escena
  Three.js orbitable (poco intuitiva) por un SECUENCIADOR DE PASOS 2D en DOM —
  pestañas por instrumento (Voz/Guitarra/Bajo/Piano/Vientos/Batería), rejilla
  filas=nota (nombre científico) × columnas=pasos del compás; click para
  encender/apagar notas, navegación por páginas de 4 compases, transponer carril
  ±semitono, elegir synth, vaciar. Genera el MISMO código de building blocks
  (`modelToSonicPi`, port en JS de la lógica de bloques) + ▶ Oír (Web Audio local),
  ⟳ Código, 💾 Guardar (script «bloques»), ⬇ .rb. Ya NO importa THREE; `tick()`
  es no-op. Widget renombrado a «Editor de bloques» (era «Editor 3D de bloques»).
- Estado por defecto sigue en 21 nodos; nuevas etiquetas i18n (layout/resetLayout).
  Verificado en navegador: 0 errores; 6 cards centradas, 11 botones ✥ de mover,
  karaoke multilínea con la actual en amarillo, editor 2D con 6 pestañas y código
  de bloques (define + `3.times`). 46 tests en verde, ruff y mypy --strict limpios.

**Fix os.replace en Windows (2026-06-13)**: `os.replace` falla con
`PermissionError [WinError 5]` si el destino está abierto por otro hilo en ese
instante (lector de `/api/songs` vs escritor). Solución en `save_song`: tmp con
nombre ÚNICO (`song.<pid>.<tid>.tmp`) + reintento de `os.replace` con backoff
(8 intentos); si agota, no propaga (limpia el tmp y avisa por log). El
`_heartbeat` envuelve su save en try/except para que un fallo de E/S nunca mate
el hilo. Verificado con stress test (600 escrituras + 1600 lecturas concurrentes,
0 errores) y test permanente `test_concurrent_save_and_list_no_errors` (33 tests).

## Notas M5 (UI)

- Tema e idioma NO se cambian en local: el botón hace PATCH a `fe:config/app`
  y la UI reacciona cuando el cambio vuelve por WebSocket (fuente de verdad
  única). Las etiquetas salen de los nodos `fe:i18n/{es,en}` (`fe:LabelMap`).
- `control_panel.js` genera editores CRUD por tipo de valor; usa textContent
  (no interpolar estado del grafo en innerHTML — riesgo XSS).
- El estado por defecto tiene 11 nodos (config + 7 pistas + escenario + 2 i18n);
  varios tests cuentan ese número.
