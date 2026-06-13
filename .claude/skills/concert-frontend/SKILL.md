---
name: concert-frontend
description: Trabajar con el frontend del concierto 3D (src/render/) - escena Three.js, motor Web Audio de 7 stems, widgets arrastrables, mezclador/partitura/tablaturas/acordes/mástil, karaoke en el telón, panel de letra, editor de bloques low-code y el ciclo reactivo PATCH→grafo→WS→UI. Usar al tocar la escena, los widgets, el audio o cualquier panel del navegador.
---

# Frontend del concierto 3D (REQ-F-04..F-08, REQ-NF-02/03)

## Contexto
Todo el frontend es JS de módulos ES servido en local desde `src/render/`
(Three.js y OrbitControls/RoomEnvironment vendados en `vendor/`). El estado es
100% el grafo JSON-LD: la UI NO muta en local, hace `PATCH` a un nodo y reacciona
cuando el cambio vuelve por WebSocket (`state_client.js`). El reloj de la escena
ES `AudioContext.currentTime`.

## Piezas clave
- `app.js` — orquestador: bucle `requestAnimationFrame`, carga de canción
  (`loadSongIntoConcert`), `indexAnalysis(doc)` → `analysis` (notes/beats/onsets/
  drumKinds/envelopes/spectra/chords/key/lyrics/info/band), `ingestSettingsNode`
  (aplica nodos de config a la escena/paneles), `frame` = {t, beatPulse, drumPulse,
  notes, notePulses, drumIndex, envelopes}.
- `audio_engine.js` — Web Audio: 7 stems, EQ 3 bandas por stem (BiquadFilter),
  `AnalyserNode` (espectro en vivo), EQ ADAPTATIVA (`eqBandsFromProfile`),
  time-stretch que conserva el tono (OLA + WSOLA en `wsola_worker.js` Web Worker),
  bucle A–B, `seek/setRate/setSpeed`, `applause.ogg`.
- `scene_manager.js` — escenario, `createMusician` (humanoide articulado: brazos
  hombro→codo→mano con 4 dedos; `seated` para el batería en `createStool`;
  `dancing` para cantantes sin instrumento), `setBand(roster, factories, bandName)`
  (reconstruye músicos+instrumentos por canción; instrumento es HIJO del músico,
  intercambiable), público con demografía por época, telón = `createBackdrop`
  (karaoke multilínea: líneas que suben en blanco + actual en amarillo izq→dcha
  con glow). `instruments/*.js` exportan `create*() -> {group, update(frame)}`.
- Widgets (`widget.js`): cada panel tiene barra con ✥ (MOVER, arrastre con
  pointer capture, persiste en memoria hasta cerrar) / ▼ / ▲ / ✕;
  `resetWidgetPositions()` (botón en Config) restaura el CSS. `makeWidget(id, el,
  {es,en})`. Paneles: mezclador (`mixer.js`, 6 canales funcionales), partitura
  (`score.js`), carrusel de acordes (`chords.js`), tablaturas por instrumento
  (`tablatures.js`: fretted/piano/staff/kit), mástil (`fretboard.js`), tablatura
  clásica (`classictab.js`), editor de bloques 2D (`blocks3d.js`), editor Sonic Pi
  (`sonicpi_editor.js`), panel de letra fijo (`lyrics_panel.js`, solo grupo+canción).
- `settings_panel.js` — Configuración en TARJETAS (`startCard()`), centrada;
  edita nodos por la API. `control_panel.js` — CRUD genérico del grafo (textContent,
  no innerHTML, anti-XSS).

## Reglas no obvias
- Canales funcionales (`orchestration.js`): una orquesta se lee como 6 CANALES
  (Melódico/Contrapunto/Armónico/Bajo/Color/Enlace), no como N stems. Mezclador y
  partitura los muestran SIEMPRE; el `channelMap` por canción mapea stems→canal.
- i18n del "chrome": `data-en-title`/`data-en-text`/`data-en-placeholder` +
  `applyChromeLanguage(lang)`. Tema/idioma se cambian por PATCH a `fe:config/app`.
- `NoCacheStaticFiles` evita servir JS viejo; al verificar con Playwright hay que
  CERRAR el navegador del todo (los módulos ES ya cargados no recogen la cabecera).
- Medición de FPS: el headless de Playwright INFRAVALORA (degrada el GL tras muchas
  navegaciones). Medir en sesión recién abierta; REQ-NF-03 (60 FPS) se cumple en
  hardware real. Palanca `fe:shadows` para escenas densas.
- `frame.notes[track]` desliza la mano del mástil; `frame.notePulses` pisa dedos;
  `frame.drumIndex` alterna brazos del batería.

## Verificación
Servir (`uv run python -m src.main --no-gui`) y abrir `http://127.0.0.1:8765/`
con Playwright; comprobar 0 errores de consola, que arranca el concierto y que el
ciclo reactivo PATCH→grafo→WS→panel funciona. Tests JS de sintaxis: `node --check`.
