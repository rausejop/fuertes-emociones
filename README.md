# Fuertes Emociones — Visualizador Musical 3D y Herramienta Didáctica

Aplicación de escritorio (Windows 11) que toma una canción desde una URL, la
**separa en sus pistas instrumentales en local**, la analiza por completo
(tempo, ritmo, melodías, **acordes reales, tonalidad**, espectro y letra) y monta
un **concierto 3D de una banda** totalmente sincronizado con la música:
instrumentos que resaltan las notas exactas, partitura de orquesta, tablaturas
por instrumento, **karaoke proyectado en el escenario**, mezclador profesional
con ecualización adaptativa y público bailando según la época.

Además de ocio, es una **herramienta didáctica musical**: ver de frente el mástil
con el acorde y la escala que suenan, los acordes que vienen con antelación, las
tablaturas sincronizadas, aislar/silenciar cada instrumento, **bucle A–B de
práctica, metrónomo y ralentizar sin cambiar el tono**, e incluso editar la música
con un **secuenciador de bloques low-code** que exporta a Sonic Pi.

> **Coste cero.** Todo el procesamiento es **local, gratuito y open source**:
> sin APIs de pago, sin claves de API y sin servicios en la nube.

![Concierto](dist_concierto.jpeg)

---

## Tabla de contenidos
1. [Descarga rápida](#descarga-rápida)
2. [Qué es](#qué-es)
3. [Canciones incluidas](#canciones-incluidas)
4. [Instalación](#instalación)
5. [Cómo ejecutarlo](#cómo-ejecutarlo)
6. [Distribuible de escritorio (.exe)](#distribuible-de-escritorio-exe)
7. [Funcionalidades](#funcionalidades)
8. [Requisitos (REQ-F / REQ-NF)](#requisitos)
9. [Tech stack](#tech-stack)
10. [Cómo funciona por dentro](#cómo-funciona-por-dentro)
11. [Skills del agente](#skills-del-agente)
12. [Estructura del proyecto](#estructura-del-proyecto)
13. [Comandos de desarrollo](#comandos-de-desarrollo)
14. [Hoja de ruta](#hoja-de-ruta)

---

## Descarga rápida

¿Solo quieres **usar la aplicación** (sin instalar nada de desarrollo)? Descarga
el ejecutable de Windows desde la última *release*:

### ➡️ [Descargar la última versión (Releases)](../../releases/latest)

1. Descarga **`FuertesEmociones.zip`** del apartado *Assets* de la release.
2. Descomprímelo donde quieras.
3. Ejecuta **`FuertesEmociones.exe`**.

Incluye las 4 canciones ya procesadas; funciona **sin internet** y **sin claves
ni cuentas**. Requiere Windows 10/11 (el componente *WebView2* viene de serie en
Windows 11; si falta, la app abre el navegador del sistema). Para **procesar
canciones nuevas** desde una URL necesitas el entorno de desarrollo
(ver [Instalación](#instalación)).

> Nota: el `.zip` se publica como *asset* de la release, no dentro del repositorio
> (el audio no se versiona). Para generarlo tú mismo: `uv run python scripts/build_dist.py`.

---

## Qué es

Recibe una URL (p. ej. de YouTube), descarga el audio, lo divide en **7 pistas**
(voz, guitarra, bajo, batería, piano, vientos y otros) con un modelo de IA que
corre en tu máquina, lo analiza con técnicas de **MIR** (recuperación de
información musical) y reconstruye una escena tridimensional donde cada músico
toca su instrumento **en sincronía con la pista real**: el batería golpea en cada
ataque de percusión, el guitarrista desliza la mano por el mástil según la altura
de la nota, el vocalista abre la boca con la energía vocal.

Todo el estado interno de la aplicación (configuración, análisis, notación, estado
de cada instrumento, ficha y formación de cada canción) se modela como un **grafo
de Datos Enlazados JSON-LD** editable en tiempo real: cualquier cambio se propaga
en caliente a la escena, el sonido y los paneles sin reiniciar. **Nada está
hardcodeado**: el esquema es común a todas las canciones y cada una aporta sus
propios datos (banda, instrumentos, acordes, tonalidad, letra, ficha).

---

## Canciones incluidas

El distribuible viene con cuatro canciones ya procesadas, cada una con su banda,
ficha y análisis propios (mismo esquema, datos distintos):

| Canción | Artista | Año | Notas |
|---------|---------|-----|-------|
| **Fuertes Emociones** | Los Secretos | 1981 | Álbum homónimo, pista 8; banda de 5 (Álvaro voz+guitarra, Ramón solista, Enrique bajo, Nacho batería, Jesús teclados). |
| **Insurrección** | El Último de la Fila | 1986 | *Enemigos de lo ajeno*, pista 2; Do mayor. |
| **La Chica de Ayer** | Nacha Pop | 1980 | *Nacha Pop*, pista 4; Antonio Vega. |
| **Every Breath I Take** | Gene Pitney | 1961 | *Wall of Sound* de Phil Spector: 18 intérpretes doblados (Pitney + The Halos ×4, 3 pianos, cuerdas), violines y violonchelos en escena. |

---

## Instalación

Requisitos (una sola vez con `winget`, todos gratuitos):

```powershell
winget install astral-sh.uv      # gestor de entorno/paquetes Python
winget install Gyan.FFmpeg       # conversión de audio (necesario para yt-dlp)
```

La primera ejecución (`uv sync`, lo hace `run.cmd` automáticamente) crea un
entorno con **Python 3.12** y descarga las dependencias. La primera separación de
una canción descarga además el modelo **Demucs** (~2 GB, una vez) y el de
**Whisper** para la letra.

- **Python 3.12** se fija de forma estricta (`>=3.12,<3.13`) por compatibilidad de
  PyTorch/Demucs en Windows. `uv` lo provee aunque tengas otra versión.
- **ffmpeg** es necesario; **deno** (`winget install DenoLand.Deno`) es opcional y
  mejora la extracción de subtítulos de YouTube.

---

## Cómo ejecutarlo

**Doble clic en `run.cmd`**: cierra instancias previas (evita servidores zombi en
el puerto 8765), sincroniza el entorno, arranca el servidor local y abre el
navegador en `http://127.0.0.1:8765/`.

Alternativas manuales:

```powershell
uv run python -m src.main            # ventana de escritorio nativa (WebView2)
uv run python -m src.main --no-gui   # solo servidor (abre tú el navegador)
```

### Flujo de uso
1. **Preparación** (pantalla inicial):
   - *URLs a procesar*: pega una URL y se procesa entera en segundo plano
     (descarga → separación → análisis → letra) con **barra de progreso,
     porcentaje y detección de cuelgues** ("⚠ sin actividad" + botón ↻).
   - *Canciones procesadas*: marca con un checkbox las del concierto, renómbralas
     o bórralas del disco.
2. Pulsa **Comenzar concierto**: arranca el setlist; al terminar cada canción
   suenan **aplausos** y avanza a la siguiente automáticamente.
3. Durante el concierto: **▶/❚❚** y transporte, cámara con el ratón
   (orbitar/zoom/panorámica), **mezclador**, **Configuración** (⚙), **ficha** (ℹ),
   editor de conciertos (🎵), y **widgets arrastrables** (botón ✥ en cada panel).

---

## Distribuible de escritorio (.exe)

```powershell
uv run python scripts/build_dist.py
```

Genera `dist/FuertesEmociones/` con **`FuertesEmociones.exe`** (empaquetado con
**PyInstaller**, gratuito). Empaqueta el **concierto** (servidor + frontend +
ventana WebView2) y **excluye el stack pesado de IA** (PyTorch/Demucs/librosa/
Whisper…) para mantenerlo ligero (**~69 MB** la app; ~1 GB con las canciones).
Reproducir funciona sin internet; **procesar canciones nuevas** requiere el
entorno de desarrollo (`uv sync`). Si un equipo no tiene WebView2, la app abre el
navegador del sistema automáticamente. (Ver skill `desktop-distributable`.)

---

## Funcionalidades

### Análisis musical (100% local, en el grafo JSON-LD)
- **Separación en 7 pistas** con Demucs `htdemucs_6s` (+ "vientos" derivada).
- **Tempo y pulsos** (beat tracking) con BPM en display LED editable.
- **Onsets de batería clasificados** en bombo / caja / charles (multietiqueta).
- **Melodía** por pista (pitch tracking pYIN → eventos de nota).
- **Envolventes de energía** por pista (animaciones reactivas).
- **Perfil espectral + descomposición en 8 bandas** por instrumento (rango real
  de frecuencias, mostrado en mezclador, partitura y tablaturas).
- **Detección REAL de acordes** (croma/PCP + plantillas mayor/menor, séptimas por
  energía) con grados respecto a la tonalidad (I, IV, V, vi…).
- **Detección de tonalidad** (perfiles de Krumhansl-Schmuckler), badge en la barra.
- **Letra sincronizada**: subtítulos de YouTube o transcripción local con Whisper
  (tiempos por palabra); letra oficial editable y realineada conservando tiempos.

### Escena 3D
- **Banda real por canción** (formación leída del grafo, no hardcodeada):
  instrumentos de marca/modelo, amplificadores, batería con el nombre del grupo.
- **Músicos articulados**: brazos hombro→codo→mano con dedos que **se deslizan por
  el mástil** según la nota; **batería sentado** en su taburete; **cantantes sin
  instrumento bailan** al ritmo; vocalista que abre la boca con la energía.
- **Público con demografía por época** (proporción de edad/sexo derivada del año).
- Render fotorrealista: materiales físicos (laca clearcoat, cromados), sombras
  PCFSoft, IBL (RoomEnvironment) y tone mapping ACES Filmic. Cámara con el ratón.
- **Karaoke en el telón**: varias líneas que suben de abajo a arriba en blanco; la
  que suena se **enciende de izquierda a derecha en amarillo** con glow, sincronizada.
- **Panel de letra fijo** superpuesto (solo grupo y canción, configurable).

### Paneles y herramientas (widgets arrastrables)
- **Mezclador profesional**: 6 **canales funcionales** de orquestación
  (Melódico / Contrapunto / Armónico / Bajo / Color / Enlace) con ON/OFF, fader,
  **EQ de 3 bandas adaptativa** (centrada en el rango real del instrumento) y
  **espectro FFT en vivo**.
- **Partitura de orquesta** (un pentagrama por canal, clave de Sol/Fa, percusión).
- **Carrusel de acordes**: diagramas reales con grado, fluyendo al ritmo.
- **Mástil (acorde actual + siguiente)**: digitación sobre la escala de la
  tonalidad, trastes cuadrados y cuerdas con color.
- **Tablaturas por instrumento**: trastes (guitarra/bajo/violín), teclado tipo
  Synthesia (piano), pentagrama (vientos), kit de batería.
- **Tablatura clásica** estilo página impresa.
- **Editor de bloques 2D (low-code/no-code)**: secuenciador de pasos por
  instrumento; enciendes notas con el ratón y genera código **Sonic Pi en
  building blocks** (patrones reutilizables `define` + bucles). Audición Web Audio.
- **Editor Sonic Pi** + **sustitución de stems** (cambia una pista por tu render).
- **Exportaciones**: configuración `.jsonld`, **MIDI**, Sonic Pi `.rb`.

### Práctica (didáctico)
- **Bucle A–B**, **metrónomo** anclado al reloj de audio, **velocidad de estudio**
  (½×, ¾×) **sin cambiar el tono** (time-stretch WSOLA en Web Worker), transporte.

### UI global
- **i18n ES/EN** completo (incluidos tooltips, nombres de widget, badges).
- **Tema** Oscuro/Claro. **Configuración en tarjetas** centrada.
- **Widgets**: cerrar/minimizar/maximizar/**mover** y restaurar posiciones.
- **Ficha de investigación** por canción: carátula (iTunes), créditos, significado,
  historia, anécdotas, tracklist, formación y fuentes.
- **Biblioteca**: cada canción en su directorio; CRUD y setlist con avance + aplausos.

---

## Requisitos

### Funcionales (REQ-F)
| ID | Requisito | Estado |
|----|-----------|--------|
| REQ-F-01 | Separación en 7 pistas desde una URL, en local | ✅ |
| REQ-F-02 | Letras sincronizadas en karaoke (subtítulos o Whisper, tiempos por palabra) | ✅ |
| REQ-F-03 | Partitura de orquesta dinámica (pentagrama por canal, claves, percusión, compases) | ✅ |
| REQ-F-04 | Guitarra 3D que resalta la nota; tutorial frontal + tablatura sincronizada | ✅ |
| REQ-F-05 | Bajo 3D con acordes; carrusel de acordes reales y grados | ✅ |
| REQ-F-06 | Batería 3D animada con los onsets reales (kit clasificado) | ✅ |
| REQ-F-07 | Piano 3D que hunde, ilumina y nombra la tecla activa | ✅ |
| REQ-F-08 | Vientos/cuerdas 3D reactivos a su pista | ✅ |
| REQ-F-09 | Escenario, banda, público, luces y cámara con ratón | ✅ |
| REQ-F-10 | UI global: import/export, idioma, tema, mezclador, BPM, widgets, biblioteca | ✅ |

### No funcionales (REQ-NF)
| ID | Requisito | Criterio | Medido |
|----|-----------|----------|--------|
| REQ-NF-01 | 100% del estado como nodos JSON-LD validados con RDFLib | grafo RDF válido | ✅ |
| REQ-NF-02 | CRUD reactivo edición→recálculo en presupuesto de frame | p95 < 16 ms | **5.3 ms** |
| REQ-NF-03 | Windows 11: 60 FPS y latencia de audio < 20 ms | ≥60 FPS / <20 ms | **60.3 FPS / 10 ms** |

Restricción transversal: **sin APIs de pago, sin claves, sin nube** — todo local
y open source.

---

## Tech stack

**Backend (Python 3.12)** — FastAPI + Uvicorn (HTTP + WebSocket), pywebview
(WebView2), yt-dlp + curl-cffi (descarga), Demucs `htdemucs_6s` / PyTorch (stems),
librosa (pYIN, beats, onsets, croma CQT, STFT, HPSS), faster-whisper (letra),
RDFLib (validación JSON-LD), soundfile/numpy/scipy. Exportadores MIDI y Sonic Pi
en Python puro. Empaquetado con PyInstaller.

**Frontend (JavaScript ES modules, sin frameworks)** — Three.js (vendado:
materiales físicos, sombras PCFSoft, IBL, ACES), OrbitControls, Web Audio API
(7 stems, EQ por canal, AnalyserNode, time-stretch WSOLA en Web Worker), Canvas 2D
(partitura, tablaturas, acordes, LED, espectro).

**Herramientas** — uv (entorno reproducible), ruff (lint), mypy --strict (tipado),
pytest (46 tests), Playwright (verificación E2E del navegador).

---

## Cómo funciona por dentro

### Arquitectura general
```
URL → [Pipeline de audio + análisis]──► data/songs/<id>/{stems, analysis.jsonld, info.json, lyrics, cover}
                                              │
        Backend FastAPI ◄────────────────────┘
        ├── /api/songs...        biblioteca (CRUD + procesado en hilos)
        ├── /api/nodes...        CRUD del grafo de estado JSON-LD
        ├── /api/songs/{id}/...  analysis · stems · cover · lyrics · midi · sonicpi
        └── /ws/state            empuje de eventos del grafo en tiempo real
                                              │ WebSocket (deltas)
        Frontend Three.js ◄───────────────────┘
        Reloj de audio (Web Audio) = reloj de la escena 3D
```

### Pipeline de audio y análisis (`src/audio/`)
- `extractor.py` — `yt-dlp` descarga y convierte a WAV; **Demucs** separa en 6
  stems; la séptima ("vientos") se deriva de "otros" con HPSS + band-pass de modo
  que `vientos + otros == otros` exacto.
- `tracking.py` — melodía (pYIN), ritmo (beats/onsets + clasificación de kit),
  envolventes, espectro (bandas), **acordes** (croma + plantillas + 7ª),
  **tonalidad** (Krumhansl-Schmuckler) y letra. Todo a nodos JSON-LD.

### Motor de estado JSON-LD (`src/core/`)
- `graph_engine.py` — `GraphEngine` thread-safe: cada variable es un nodo con
  `@id`/`@type`. Editar un nodo propaga `recalculate` a sus dependientes (BFS con
  protección de ciclos); `validate()` parsea con RDFLib. **Estado por defecto: 21
  nodos.**
- `io_manager.py` — import/export `.jsonld` con rollback ante documentos inválidos.
- `library.py` — biblioteca: **cada canción vive completa en `data/songs/<id>/`**.
  `process_song` ejecuta todo el pipeline en un hilo daemon con estado/porcentaje y
  latido de actividad; `save_song` es atómico (resistente a carreras en Windows).
- `midi_export.py`, `sonicpi_export.py`, `sonicpi_store.py`, `stem_swap.py`,
  `lyrics_store.py` — exportaciones e edición, todo en Python puro.

### Servidor (`src/server.py`) y arranque (`src/main.py`)
FastAPI con la API CRUD del grafo, la biblioteca, los datos por canción y el canal
`/ws/state`. El puente motor→asyncio se hace en el `lifespan` con
`loop.call_soon_threadsafe`. `main.py` arranca uvicorn en un hilo y abre la
ventana WebView2 (con fallback al navegador).

### Frontend (`src/render/`)
`app.js` orquesta el bucle anclado al reloj de audio; `scene_manager.js`
(escenario/banda/público/telón), `audio_engine.js` (Web Audio), `instruments/*.js`
(cada uno `create*() → {group, update(frame)}`), y los paneles (`mixer.js`,
`score.js`, `chords.js`, `fretboard.js`, `tablatures.js`, `classictab.js`,
`blocks3d.js`, `sonicpi_editor.js`, `lyrics_panel.js`, `settings_panel.js`,
`widget.js`). El detalle está en la skill `concert-frontend`.

### Trazabilidad
Cada clase/función pública lleva su requisito en el docstring (`Trazabilidad:
REQ-...`); `compliance_report.py` compila la matriz (13/13 requisitos cubiertos).

---

## Skills del agente

Flujos reutilizables encapsulados en `.claude/skills/` (para Claude Code):

- **`audio-separator`** — separación en 7 pistas (yt-dlp → Demucs → vientos).
- **`music-analysis`** — análisis de stems → JSON-LD: melodía, ritmo, espectro,
  **acordes, tonalidad**, batería, letra; scripts de re-procesado.
- **`jsonld-graph-engine`** — motor de estado JSON-LD (21 nodos), CRUD reactivo,
  validación RDFLib, import/export.
- **`song-library`** — biblioteca por directorio, procesado en hilos, endpoints.
- **`concert-frontend`** — render Three.js, Web Audio, widgets y paneles.
- **`desktop-distributable`** — build PyInstaller del `.exe` de escritorio.

---

## Estructura del proyecto
```
├── run.cmd · README.md · ROADMAP.md · CLAUDE.md · specs.txt
├── pyproject.toml · compliance_report.py
├── fuertes_emociones.spec · app_launch.py     Build del distribuible (PyInstaller)
├── .claude/skills/            6 skills del agente
├── src/
│   ├── main.py · server.py    Orquestador de escritorio + servidor FastAPI
│   ├── audio/                 extractor.py (stems) · tracking.py (análisis MIR)
│   ├── core/                  graph_engine · io_manager · library · midi/sonicpi/stem/lyrics
│   └── render/                Frontend Three.js (escena, instrumentos, ~20 paneles)
├── scripts/                   analyze/detect_chords/detect_frequencies/classify_drums/
│                              apply_song_info/apply_corrected_lyrics/build_dist…
├── tests/                     pytest (boot, audio, grafo, tracking, biblioteca, MIDI, Sonic Pi…)
└── data/songs/<id>/           Una canción por directorio: stems, análisis, ficha, letra, carátula
```

---

## Comandos de desarrollo
```powershell
uv run pytest -q                       # suite de tests (46, rápidos)
uv run pytest -m slow                  # integración Demucs real
uv run pytest -m network               # tests que requieren red
uv run ruff check src tests            # lint
uv run mypy --strict src               # tipado estricto
uv run python compliance_report.py     # matriz de trazabilidad de requisitos
uv run python scripts/build_dist.py    # distribuible de escritorio
```

## Rendimiento medido
60.3 FPS durante la reproducción con la escena completa (banda, público, luces,
sombras) · 10 ms de latencia de audio · p95 = 5.3 ms en la propagación
edición→recálculo del grafo.

## Hoja de ruta
El plan de evolución (modo espera con MIDI/micrófono, puntuación de afinación y
ritmo, notación con VexFlow, ejecución vía Sonic Pi real) está en
[`ROADMAP.md`](ROADMAP.md).
