// Orquestador del frontend: carga estado y análisis, monta la escena 3D, los
// instrumentos y el audio, y ejecuta el bucle de animación anclado al reloj de audio.
// Trazabilidad: REQ-F-02..F-09 (integración), REQ-NF-02 (hot updates vía WebSocket).

import { createScene } from "./scene_manager.js";
import { createAcoustic } from "./instruments/acoustic.js";
import { createGuitar } from "./instruments/guitar.js";
import { createBass } from "./instruments/bass.js";
import { createDrums } from "./instruments/drums.js";
import { createPiano } from "./instruments/piano.js";
import { createWinds } from "./instruments/winds.js";
import { createRickenbacker } from "./instruments/rickenbacker.js";
import { createViolin, createCello } from "./instruments/violin.js";

// Modelos de instrumento disponibles para el roster de cada canción (el modelo
// "spanish" reutiliza la acústica de nylon). Nada de banda hardcodeada: cada
// canción declara su formación en su propio grafo JSON-LD (nodos fe:BandMember).
const INSTRUMENT_FACTORIES = {
  acoustic: createAcoustic,
  spanish: createAcoustic,
  telecaster: createGuitar,
  rickenbacker: createRickenbacker,
  bass: createBass,
  drums: createDrums,
  piano: createPiano,
  winds: createWinds,
  violin: createViolin,
  cello: createCello,
};
// Roster por defecto (canciones sin ficha): un músico por stem con actividad.
const DEFAULT_MODEL = {
  vocals: "rickenbacker",
  guitar: "acoustic",
  bass: "bass",
  drums: "drums",
  piano: "piano",
  winds: "winds",
};
const DEFAULT_POS = {
  vocals: [0, 0.7],
  guitar: [2.6, -0.5],
  bass: [-2.6, -0.5],
  drums: [0, -2.7],
  piano: [-4.0, -1.6],
  winds: [4.0, -1.6],
};
import { AudioEngine } from "./audio_engine.js";
import { AppContext, patchNode } from "./app_context.js";
import { createControlPanel } from "./control_panel.js";
import {
  activeNoteAt,
  connectStateChannel,
  envelopeAt,
  indexAnalysis,
  lastIndexBefore,
  loadAnalysis,
  loadState,
} from "./state_client.js";

import { drawScore, scoreHeight } from "./score.js";
import { resolveChannels } from "./orchestration.js";
import { chordEventsFromNotes, quantizeChords } from "./tutorial.js";
import { createTablatures } from "./tablatures.js";
import { drawChordCarousel } from "./chords.js";
import { drawClassicTab } from "./classictab.js";
import { createMixer } from "./mixer.js";
import { createSettingsPanel } from "./settings_panel.js";
import { drawBpmLed } from "./led.js";
import { initWidgets, makeWidget } from "./widget.js";
import { createPrepScreen } from "./prep.js";
import { createSonicPiEditor } from "./sonicpi_editor.js";
import { createBlocks3D } from "./blocks3d.js";
import { drawFretboard } from "./fretboard.js";
import { createLyricsPanel } from "./lyrics_panel.js";
import { playApplause } from "./applause.js";
import { NOTE_NAMES } from "./harmony.js";
import { Metronome } from "./metronome.js";

const INSTRUMENTS = ["vocals", "guitar", "bass", "drums", "piano", "winds", "others"];
const MELODIC = ["vocals", "guitar", "bass", "piano", "winds"];

// Progreso de karaoke dentro de una línea: por palabras si hay tiempos, lineal si no.
// Trazabilidad: REQ-F-02.
function karaokeProgress(line, t) {
  if (!line) return 0;
  if (line.words && line.words.length > 0) {
    let sung = 0;
    for (const word of line.words) {
      if (t >= word.t + word.d) sung += 1;
      else if (t >= word.t) sung += (t - word.t) / Math.max(word.d, 0.01);
      else break;
    }
    return sung / line.words.length;
  }
  return (t - line.start) / Math.max(line.end - line.start, 0.01);
}

// ------------------------------------------------------------------- arranque

async function main() {
  const canvas = document.getElementById("scene");
  const scoreCanvas = document.getElementById("score");
  scoreCanvas.height = scoreHeight();
  const classicTabCanvas = document.getElementById("classictab");
  const bassChordsCanvas = document.getElementById("basschords");
  const playButton = document.getElementById("play");
  const status = document.getElementById("status");
  const timeLabel = document.getElementById("time");
  const timeRemaining = document.getElementById("time-remaining");
  const timePercent = document.getElementById("time-percent");
  const bpmCanvas = document.getElementById("bpm");
  const bpmInput = document.getElementById("bpm-input");
  const noteLabel = document.getElementById("note");

  const themeButton = document.getElementById("toggle-theme");
  const langButton = document.getElementById("toggle-lang");
  const panelButton = document.getElementById("toggle-panel");

  status.textContent = "cargando estado…";
  let stateDoc = await loadState();
  const context = new AppContext(stateDoc);
  // El análisis y las pistas se cargan por canción desde la biblioteca
  // (menú de Preparación); nada de la canción está hardcodeado.
  const emptyAnalysis = () => ({
    notesByTrack: new Map(),
    beats: [],
    tempo: 0,
    drumOnsets: [],
    envelopes: new Map(),
    lyrics: [],
    band: [],
    info: {},
  });
  let analysis = emptyAnalysis();
  let analysisLoaded = false;
  // Canales orquestales activos de la canción (un pentagrama por canal).
  let orchestralStaves = [];

  const scene = createScene(canvas);
  // La banda (músicos + instrumentos) se reconstruye por canción desde su
  // grafo JSON-LD; `bandControllers` son los controladores 3D activos.
  let bandControllers = [];

  const audio = new AudioEngine(INSTRUMENTS);
  const metronome = new Metronome(audio);
  audio.init();

  // Mezclador profesional con EQ por canal (REQ-F-10): tira por pista.
  const mixer = createMixer();
  makeWidget("w-mixer", mixer.element, { es: "Mezclador", en: "Mixer" });
  // Tablaturas individuales por instrumento (un widget por instrumento con notas).
  const tablatures = createTablatures();

  // Ajustes visuales gobernados por el grafo (público, tablatura, partitura, BPM).
  const settings = {
    audienceCount: 70,
    tabFontSize: 11,
    stringColors: null,
    staves: new Map(),
    playbackRate: 1,
    syncOffsetMs: 0,
  };
  let currentSongId = null;
  const settingsPanel = createSettingsPanel({ context, getSongId: () => currentSongId });

  // Panel de letra fijo en pantalla (Grupo / Canción / karaoke), configurable.
  const lyricsPanel = createLyricsPanel();
  document.body.appendChild(lyricsPanel.element);

  // Editor de Sonic Pi (widget oculto por defecto; se activa en Configuración).
  const sonicPiEditor = createSonicPiEditor({ getSongId: () => currentSongId });
  const sonicPiWidget = makeWidget("w-sonicpi", sonicPiEditor.element, { es: "Editor Sonic Pi", en: "Sonic Pi editor" });
  sonicPiWidget.hidden = true;

  // Editor de bloques de Sonic Pi (secuenciador 2D; oculto por defecto, en Config).
  const blocks3d = createBlocks3D({ getSongId: () => currentSongId });
  makeWidget("w-blocks", blocks3d.element, { es: "Editor de bloques", en: "Block editor" }).hidden = true;

  // Mástil bajo el carrusel: muestra la DIGITACIÓN del acorde actual sobre la
  // escala de la tonalidad, sincronizado con el carrusel. Visible por defecto.
  const fretboardCanvas = document.createElement("canvas");
  fretboardCanvas.id = "fretboard";
  fretboardCanvas.width = 560;
  fretboardCanvas.height = 168;
  makeWidget("w-fretboard", fretboardCanvas, { es: "Mástil — acorde actual", en: "Fretboard — current chord" });

  function ingestSettingsNode(node) {
    switch (node?.["@type"]) {
      case "fe:AudienceConfig": {
        const count = node["fe:count"];
        if (typeof count === "number" && count !== settings.audienceCount) {
          settings.audienceCount = count;
          scene.setAudienceCount(count);
        }
        break;
      }
      case "fe:TablatureConfig":
        if (typeof node["fe:fontSize"] === "number") settings.tabFontSize = node["fe:fontSize"];
        if (Array.isArray(node["fe:stringColors"])) settings.stringColors = node["fe:stringColors"];
        break;
      case "fe:StaveConfig": {
        const track = node["fe:track"]?.["@id"]?.split("/").pop();
        if (track) {
          settings.staves.set(track, {
            labelEs: node["fe:labelEs"],
            labelEn: node["fe:labelEn"],
            color: node["fe:color"],
          });
        }
        break;
      }
      case "fe:LyricsConfig":
        lyricsPanel.setConfig({
          panelVisible: node["fe:panelVisible"] !== false,
          showBand: node["fe:showBand"] !== false,
          showSong: node["fe:showSong"] !== false,
          align: node["fe:align"],
          fontFamily: node["fe:fontFamily"],
          bandColor: node["fe:bandColor"],
          songColor: node["fe:songColor"],
        });
        break;
      case "fe:AppConfiguration":
        if (typeof node["fe:playbackRate"] === "number") {
          settings.playbackRate = node["fe:playbackRate"];
          audio.setRate(settings.playbackRate);
        }
        if (typeof node["fe:syncOffsetMs"] === "number") {
          settings.syncOffsetMs = node["fe:syncOffsetMs"];
        }
        if (typeof node["fe:shadows"] === "boolean") {
          scene.setShadows(node["fe:shadows"]);
        }
        break;
      default:
        break;
    }
    settingsPanel.applyNode(node);
  }
  for (const node of stateDoc["@graph"] ?? []) ingestSettingsNode(node);

  function staveConfigForLanguage() {
    const map = new Map();
    for (const [track, stave] of settings.staves) {
      map.set(track, {
        label: context.language === "en" ? stave.labelEn : stave.labelEs,
        color: stave.color,
      });
    }
    return map;
  }

  // BPM en LED de 7 segmentos, editable (acelera/ralentiza todo).
  let lastBpmDrawn = -1;
  function currentBpm() {
    return analysis.tempo ? analysis.tempo * settings.playbackRate : 0;
  }
  bpmCanvas.addEventListener("click", () => {
    bpmInput.hidden = false;
    bpmInput.value = String(Math.round(currentBpm()));
    bpmInput.focus();
  });
  bpmInput.addEventListener("change", () => {
    bpmInput.hidden = true;
    if (!analysis.tempo) return;
    const target = Number(bpmInput.value);
    if (Number.isFinite(target) && target > 0) {
      patchNode("fe:config/app", { "fe:playbackRate": target / analysis.tempo }).catch(console.error);
    }
  });
  bpmInput.addEventListener("blur", () => (bpmInput.hidden = true));
  // Restablecer los BPM originales de la canción (rate = 1.0).
  const bpmReset = document.getElementById("bpm-reset");
  bpmReset.addEventListener("click", () => {
    patchNode("fe:config/app", { "fe:playbackRate": 1.0 }).catch(console.error);
  });

  // Estado inicial de las pistas desde el grafo JSON-LD (REQ-NF-01).
  function applyTracksFrom(doc) {
    for (const node of doc["@graph"] ?? []) {
      if (node["@type"] === "fe:AudioTrack") {
        audio.applyTrackNode(node);
        mixer.applyNode(node);
      }
    }
  }
  applyTracksFrom(stateDoc);

  // Panel CRUD (REQ-F-10, REQ-NF-02).
  const panel = createControlPanel({
    context,
    onImported: async () => {
      stateDoc = await loadState();
      applyTracksFrom(stateDoc);
      panel.refresh(stateDoc);
    },
  });
  panel.refresh(stateDoc);

  // Configuración unificada: Ajustes (amigable) + CRUD del grafo en un widget.
  const configHolder = document.createElement("div");
  configHolder.append(settingsPanel.element, panel.element);
  const configWidget = makeWidget("w-config", configHolder, "Configuración");
  configWidget.hidden = true;
  settingsPanel.setOpen(true);

  // Tema e idioma aplicados desde el grafo (REQ-F-10): el conmutador edita el
  // nodo y este bloque reacciona cuando el cambio vuelve confirmado.
  function applyContext() {
    document.body.classList.toggle("light", context.theme === "light");
    scene.setTheme(context.theme);
    themeButton.textContent = context.theme === "dark" ? "☀" : "🌙";
    langButton.textContent = context.language.toUpperCase();
    panelButton.title = context.t("panel");
    playButton.textContent = context.t("play");
    document.getElementById("btn-pause").textContent = context.t("pause");
    status.textContent = analysisLoaded ? context.t("ready") : context.t("noAnalysis");
    // El mezclador relocaliza los nombres de canal; resincroniza tras rehacer.
    mixer.setLanguage(context.language);
    applyTracksFrom(stateDoc);
    tablatures.relabel(analysis, context.language);
    applyChromeLanguage(context.language); // tooltips, nombres de widget, badge
  }
  context.onChange(applyContext);

  // Traduce el "chrome" de la UI (tooltips title, nombres de widget) al idioma
  // activo: la versión ES es el contenido por defecto; la EN va en data-en-*.
  function applyChromeLanguage(lang) {
    for (const el of document.querySelectorAll("[data-en-title]")) {
      if (el.dataset.esTitle === undefined) el.dataset.esTitle = el.title;
      el.title = lang === "en" ? el.dataset.enTitle : el.dataset.esTitle;
    }
    for (const el of document.querySelectorAll("[data-en-text]")) {
      if (el.dataset.esText === undefined) el.dataset.esText = el.textContent;
      el.textContent = lang === "en" ? el.dataset.enText : el.dataset.esText;
    }
    for (const el of document.querySelectorAll("[data-en-placeholder]")) {
      if (el.dataset.esPlaceholder === undefined) el.dataset.esPlaceholder = el.placeholder;
      el.placeholder = lang === "en" ? el.dataset.enPlaceholder : el.dataset.esPlaceholder;
    }
    updateKeyBadge();
  }

  // Badge de tonalidad localizado (mayor/menor ↔ major/minor) desde el grafo.
  function updateKeyBadge() {
    const el = document.getElementById("song-key");
    if (!analysis.key) { el.textContent = ""; return; }
    const mode = context.language === "en"
      ? (analysis.key.mode === "maj" ? "major" : "minor")
      : (analysis.key.mode === "maj" ? "mayor" : "menor");
    el.textContent = `♪ ${NOTE_NAMES[analysis.key.root]} ${mode}`;
  }
  applyChromeLanguage(context.language); // estado inicial de la traducción del chrome

  // Propagación en caliente desde el backend (REQ-NF-02).
  connectStateChannel(async (event) => {
    const node = event.node ?? {};
    if (node["@type"] === "fe:AudioTrack") {
      audio.applyTrackNode(node);
      mixer.applyNode(node);
    }
    ingestSettingsNode(node);
    context.applyEvent(event);
    if (event.op === "reload") {
      stateDoc = await loadState();
      applyTracksFrom(stateDoc);
      panel.refresh(stateDoc);
    } else {
      panel.applyEvent(event);
    }
  });

  // Transporte global: inicio, -10 s, play, pausa, +10 s, +30 s.
  const pauseButton = document.getElementById("btn-pause");
  for (const button of document.querySelectorAll("#transport button")) button.disabled = false;
  playButton.addEventListener("click", () => audio.play());
  pauseButton.addEventListener("click", () => audio.pause());
  document.getElementById("btn-start").addEventListener("click", () => audio.seek(0));
  document.getElementById("btn-back").addEventListener("click", () => audio.seek(audio.time - 10));
  document.getElementById("btn-fwd").addEventListener("click", () => audio.seek(audio.time + 10));
  document.getElementById("btn-ff").addEventListener("click", () => audio.seek(audio.time + 30));

  // Bucle A–B de práctica: marcar A y B y repetir ese pasaje.
  const loopA = document.getElementById("btn-loop-a");
  const loopB = document.getElementById("btn-loop-b");
  const loopToggle = document.getElementById("btn-loop");
  const loopClear = document.getElementById("btn-loop-clear");
  const loopReadout = document.getElementById("loop-readout");
  let markA = null;
  let markB = null;
  let loopEnabled = false;
  const fmt = (s) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
  function applyLoop() {
    if (loopEnabled && markA != null && markB != null && markB > markA) {
      audio.setLoop(markA, markB);
    } else {
      audio.clearLoop();
    }
    loopToggle.classList.toggle("active", loopEnabled && audio.loop != null);
    loopA.classList.toggle("set", markA != null);
    loopB.classList.toggle("set", markB != null);
    loopReadout.textContent =
      markA != null || markB != null
        ? `A ${markA != null ? fmt(markA) : "—"} → B ${markB != null ? fmt(markB) : "—"}`
        : "";
  }
  loopA.addEventListener("click", () => { markA = audio.time; if (markB != null && markB <= markA) markB = null; applyLoop(); });
  loopB.addEventListener("click", () => { markB = audio.time; if (markA != null && markA >= markB) markA = null; applyLoop(); });
  loopToggle.addEventListener("click", () => { loopEnabled = !loopEnabled; applyLoop(); });
  loopClear.addEventListener("click", () => { markA = null; markB = null; loopEnabled = false; applyLoop(); });

  // Metrónomo: clic audible en cada pulso, con acento en el primer tiempo.
  const metroButton = document.getElementById("btn-metronome");
  metroButton.addEventListener("click", () => {
    metroButton.classList.toggle("active", metronome.toggle());
  });

  // Velocidad de práctica SIN cambiar el tono (time-stretch OLA): ralentiza
  // para aprender el pasaje manteniendo la afinación. Re-renderiza los stems.
  const SPEED_BUTTONS = [["btn-speed-100", 1], ["btn-speed-75", 0.75], ["btn-speed-50", 0.5]];
  function highlightSpeed(speed) {
    for (const [id, value] of SPEED_BUTTONS) {
      document.getElementById(id).classList.toggle("active", Math.abs(value - speed) < 0.001);
    }
  }
  for (const [id, speed] of SPEED_BUTTONS) {
    document.getElementById(id).addEventListener("click", async () => {
      if (Math.abs(audio.speed - speed) < 0.001) return;
      if (speed !== 1) status.textContent = "preparando velocidad (WSOLA, sin cambiar el tono)…";
      for (const [bid] of SPEED_BUTTONS) document.getElementById(bid).disabled = true;
      await audio.setSpeed(speed); // WSOLA en Web Worker, no congela la UI
      highlightSpeed(speed);
      for (const [bid] of SPEED_BUTTONS) document.getElementById(bid).disabled = false;
      status.textContent = context.t("ready");
    });
  }

  themeButton.addEventListener("click", () => context.toggleTheme().catch(console.error));
  langButton.addEventListener("click", () => context.toggleLanguage().catch(console.error));
  panelButton.addEventListener("click", () => {
    const opening = configWidget.hidden;
    configWidget.hidden = !opening;
    if (opening) {
      panel.setOpen(true);
      settingsPanel.setOpen(true);
    }
  });
  initWidgets();
  applyContext();

  let guitarNotes = [];
  let bassNotes = [];
  let chordEvents = [];
  let bassChordEvents = [];

  // ------------------------------- setlist del concierto (Preparación)
  let setlist = [];
  let setlistIndex = 0;

  async function loadSongIntoConcert(index) {
    const song = setlist[index];
    if (!song) return;
    setlistIndex = index;
    playButton.disabled = true;
    status.textContent = `cargando «${song.title}»…`;
    const doc = await loadAnalysis(song.id);
    analysis = doc ? indexAnalysis(doc) : emptyAnalysis();
    analysisLoaded = Boolean(doc);
    // Resuelve los canales orquestales de la canción (declarados en su grafo o
    // los 6 funcionales por defecto). Un pentagrama por canal con contenido.
    orchestralStaves = resolveChannels(analysis.info.channels, analysis);
    // El mezclador muestra siempre los 6 canales funcionales con el mapeo de
    // esta canción; resincroniza faders/EQ desde el grafo tras reconstruir.
    mixer.setChannels(orchestralStaves, context.language, analysis.spectra);
    applyTracksFrom(stateDoc);
    // Tablaturas: una por instrumento con contenido, rotuladas según la canción.
    tablatures.setSong(analysis, context.language);
    blocks3d.setSong(analysis); // editor 3D de bloques de Sonic Pi
    guitarNotes = analysis.notesByTrack.get("guitar") ?? [];
    bassNotes = analysis.notesByTrack.get("bass") ?? [];
    chordEvents = chordEventsFromNotes(guitarNotes);
    // Carrusel: acordes REALES detectados (croma+plantillas); si la canción no
    // los tiene, se cae a la clase de altura del bajo (cuantizada a pulsos).
    bassChordEvents = analysis.chords.length
      ? analysis.chords.map((c) => ({ time: c.start, name: c.name }))
      : quantizeChords(chordEventsFromNotes(bassNotes), analysis.beats);
    lastBpmDrawn = -1;

    // La formación de la banda viene del grafo de la canción (fe:BandMember).
    // Si la canción no la define, se deriva una por defecto: un músico por
    // stem con actividad (notas, o golpes para batería).
    const roster = analysis.band.length > 0 ? analysis.band : defaultRoster();
    // El nombre del grupo (artista) rotula el parche del bombo.
    const bandName = analysis.info.artist || analysis.info.bannerTitle || song.title || "";
    bandControllers = scene.setBand(roster, INSTRUMENT_FACTORIES, bandName);

    // El aforo también es por canción: si la ficha lo define, se aplica al
    // nodo de configuración (el grafo manda y Ajustes queda sincronizado).
    if (typeof analysis.info.audience === "number") {
      patchNode("fe:config/audience", { "fe:count": analysis.info.audience }).catch(console.error);
    }
    // Demografía del público (chicas/chicos y edad) según la época de la canción.
    scene.setAudienceEra(analysis.info.year);

    await audio.loadSong(song.id, (done, total, name) => {
      status.textContent = `cargando pistas ${done}/${total} (${name})…`;
    });
    // EQ adaptativa: centra las 3 bandas de cada stem en su frecuencia real.
    for (const [instrument, profile] of analysis.spectra) {
      audio.applySpectrum(instrument, profile);
    }
    highlightSpeed(1); // cada canción arranca a velocidad normal
    // Título, telón y ficha desde la información de la canción (grafo JSON-LD).
    const bannerTitle = analysis.info.bannerTitle || analysis.info.title || song.title;
    document.querySelector("#topbar h1").textContent = (analysis.info.title || song.title).toUpperCase();
    // Tonalidad estimada (badge en el topbar, localizado): qué escala usar.
    updateKeyBadge();
    scene.setBackdropTitle(bannerTitle);
    // Panel de letra fijo: grupo + título de la canción (la letra va en el loop).
    lyricsPanel.setSong(
      analysis.info.artist || analysis.info.bannerTitle || song.title || "",
      analysis.info.title || song.title || "",
    );
    if (settingsPanel.setSongId) settingsPanel.setSongId(song.id);
    updateInfoCard(song);
    sonicPiEditor.refreshList();
    status.textContent = context.t("ready");
    playButton.disabled = false;
  }

  // Roster por defecto cuando la canción no declara su banda en el grafo.
  function defaultRoster() {
    const members = [];
    for (const name of ["vocals", "guitar", "bass", "drums", "piano", "winds"]) {
      const hasNotes = (analysis.notesByTrack.get(name)?.length ?? 0) > 0;
      const hasOnsets = name === "drums" && analysis.drumOnsets.length > 0;
      if (hasNotes || hasOnsets) {
        members.push({ track: name, model: DEFAULT_MODEL[name], pos: DEFAULT_POS[name] });
      }
    }
    return members;
  }

  // Avance automático al terminar cada canción: aplausos del público y luego
  // arranca la siguiente canción del setlist.
  audio.onEnded = async () => {
    if (setlistIndex + 1 >= setlist.length) return;
    status.textContent = context.t("applause");
    await playApplause(audio.context, 4);
    await loadSongIntoConcert(setlistIndex + 1);
    audio.play();
  };

  const prep = createPrepScreen({
    onStart: async (selected) => {
      setlist = selected;
      await loadSongIntoConcert(0);
    },
  });

  // Volver al editor de conciertos sin salir de la app: pausa y reabre.
  document.getElementById("open-prep").addEventListener("click", () => {
    audio.pause();
    prep.open();
  });

  // Ficha de la canción: se rellena desde el grafo JSON-LD (fe:SongInfo /
  // fe:BandMember) al cargar cada canción. Nada hardcodeado.
  const infoCard = document.getElementById("info-card");
  function setSection(id, text) {
    const sec = document.getElementById(`${id}-sec`);
    document.getElementById(id).textContent = text || "";
    sec.hidden = !text;
  }
  function updateInfoCard(song) {
    currentSongId = song.id;
    const info = analysis.info;
    document.getElementById("info-title").textContent = info.title || song.title;
    document.getElementById("info-meta").textContent = [info.artist, info.album, info.year]
      .filter(Boolean)
      .join(" · ");
    const credits = [];
    if (info.composer) credits.push(`Compositor: ${info.composer}`);
    if (info.label) credits.push(`Sello: ${info.label}`);
    if (info.trackPosition && info.tracklist?.length) {
      credits.push(`Pista ${info.trackPosition} de ${info.tracklist.length}`);
    }
    document.getElementById("info-credits").textContent = credits.join("  ·  ");
    document.getElementById("info-notes").textContent = info.notes || "";

    // Carátula del disco (servida desde el directorio de la canción si existe).
    const cover = document.getElementById("info-cover");
    if (info.cover) {
      cover.src = `/api/songs/${encodeURIComponent(song.id)}/cover`;
      cover.hidden = false;
      cover.onerror = () => { cover.hidden = true; };
    } else {
      cover.hidden = true;
    }

    setSection("info-meaning", info.meaning);
    setSection("info-history", info.history);
    setSection("info-anecdotes", info.anecdotes);

    // Tracklist con la canción actual resaltada.
    const tlSec = document.getElementById("info-tracklist-sec");
    const ol = document.getElementById("info-tracklist");
    ol.replaceChildren();
    if (info.tracklist?.length) {
      document.getElementById("info-album-title").textContent = `Disco: ${info.album || ""}`;
      info.tracklist.forEach((track, i) => {
        const li = document.createElement("li");
        li.textContent = track;
        if (i + 1 === info.trackPosition) li.className = "current";
        ol.appendChild(li);
      });
      tlSec.hidden = false;
    } else {
      tlSec.hidden = true;
    }

    const bandTitle = document.getElementById("info-band-title");
    const list = document.getElementById("info-band");
    list.replaceChildren();
    bandTitle.textContent = analysis.band.length ? "Formación e instrumentos" : "";
    for (const m of analysis.band) {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.className = "bm-name";
      name.textContent = m.name || "";
      const role = document.createElement("span");
      role.className = "bm-role";
      role.textContent = [m.role, m.instrument].filter(Boolean).join(" — ");
      li.append(name, role);
      list.appendChild(li);
    }
    const sources = document.getElementById("info-sources");
    sources.textContent = info.sources?.length ? `Fuentes: ${info.sources.join(", ")}` : "";
  }
  document.getElementById("open-info").addEventListener("click", () => {
    infoCard.hidden = false;
  });
  // (Las exportaciones —MIDI, Sonic Pi, configuración— viven agrupadas en
  // Configuración › Exportar; la ficha ya no las duplica.)
  document.getElementById("info-close").addEventListener("click", () => {
    infoCard.hidden = true;
  });
  infoCard.addEventListener("click", (e) => {
    if (e.target === infoCard) infoCard.hidden = true;
  });

  function frameAt(t) {
    const beatIndex = lastIndexBefore(analysis.beats, t);
    const beatPulse = beatIndex >= 0 ? Math.exp(-(t - analysis.beats[beatIndex]) * 6) : 0;
    const onsetIndex = lastIndexBefore(analysis.drumOnsets, t);
    const drumPulse = onsetIndex >= 0 ? Math.exp(-(t - analysis.drumOnsets[onsetIndex]) * 9) : 0;
    const notes = {};
    const notePulses = {};
    for (const name of MELODIC) {
      const note = activeNoteAt(analysis.notesByTrack.get(name), t);
      notes[name] = note;
      // Impulso al arrancar cada nota: mueve el brazo del músico que la toca.
      notePulses[name] = note ? Math.exp(-(t - note.start) * 9) : 0;
    }
    const envelopes = {};
    for (const name of INSTRUMENTS) envelopes[name] = envelopeAt(analysis.envelopes.get(name), t);
    return { t, beatPulse, drumPulse, drumIndex: onsetIndex, notes, notePulses, envelopes };
  }

  let lastKeyRef = null;
  function loop() {
    audio.tick();
    // Badge de tonalidad robusto: se reescribe siempre que cambia la canción
    // (comparación de referencia, coste nulo), evitando estados vacíos.
    if (analysis.key !== lastKeyRef) { lastKeyRef = analysis.key; updateKeyBadge(); }
    // Metrónomo: programa los clics próximos y refresca el destello del botón.
    metronome.tick(analysis.beats);
    if (metronome.enabled) {
      const pulse = metronome.flash(analysis.beats, audio.time);
      metroButton.classList.toggle("beat", pulse > 0.5);
    }
    // Offset de sincronización A/V: adelanta/retrasa lo visual respecto al audio.
    const t = audio.time + settings.syncOffsetMs / 1000;
    const frame = frameAt(t);

    for (const controller of bandControllers) controller.update(frame);
    scene.update(frame);
    drawScore(scoreCanvas, analysis, t, context.language, orchestralStaves);
    // Tablaturas individuales por instrumento (las visibles con contenido).
    tablatures.draw(analysis, t, analysis.beats, frame.beatPulse);
    blocks3d.tick(); // render del editor 3D de bloques (solo si está visible)
    if (!document.getElementById("w-mixer").hidden) mixer.tick(audio); // espectro FFT en vivo

    const bpm = Math.round(currentBpm());
    if (bpm !== lastBpmDrawn) {
      drawBpmLed(bpmCanvas, bpm);
      lastBpmDrawn = bpm;
      // El botón de restablecer solo aparece si el tempo está alterado.
      bpmReset.hidden = Math.abs(settings.playbackRate - 1.0) < 0.005;
    }
    drawChordCarousel(
      bassChordsCanvas,
      bassChordEvents,
      t,
      { bassChords: context.t("bassChords") },
      frame.beatPulse,
      analysis.key,
    );
    // Tablatura clásica (solo si su widget está visible, para ahorrar dibujado).
    if (!document.getElementById("w-classictab").hidden) {
      drawClassicTab(classicTabCanvas, guitarNotes, t, analysis.beats, "Lead Guitar");
    }
    // Mástil con escala + acorde actual (solo si su widget está visible).
    if (!document.getElementById("w-fretboard").hidden) {
      drawFretboard(fretboardCanvas, analysis.key, analysis.chords, t, context.language);
    }

    const minutes = Math.floor(t / 60);
    const seconds = Math.floor(t % 60).toString().padStart(2, "0");
    timeLabel.textContent = `${minutes}:${seconds}`;
    // Tiempo restante y % transcurrido (entero) junto al elapsed.
    const total = audio.duration;
    if (total > 0) {
      const left = Math.max(0, total - audio.time);
      timeRemaining.textContent = `-${Math.floor(left / 60)}:${Math.floor(left % 60).toString().padStart(2, "0")}`;
      timePercent.textContent = `${Math.min(100, Math.round((audio.time / total) * 100))}%`;
    } else {
      timeRemaining.textContent = "";
      timePercent.textContent = "";
    }
    noteLabel.textContent = frame.notes.vocals ? `♪ ${frame.notes.vocals.name}` : "";

    // Karaoke en el TELÓN: varias líneas que suben de abajo arriba, en blanco, y
    // la línea actual se enciende de izquierda a derecha en amarillo, sincronizada.
    const lyricIndex = lastIndexBefore(analysis.lyrics, t, (l) => l.start);
    const lyric = lyricIndex >= 0 ? analysis.lyrics[lyricIndex] : null;
    const lyricActive = lyric && t < lyric.end + 0.8;
    scene.setKaraoke(
      analysis.lyrics,
      lyricIndex,
      lyricActive ? karaokeProgress(lyric, t) : (lyric ? 1 : 0),
      frame.beatPulse,
    );

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

main().catch((error) => {
  document.getElementById("status").textContent = `error: ${error.message}`;
  console.error(error);
});
