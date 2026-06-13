// Tablaturas individuales: un widget por INSTRUMENTO con notas en la canción, en
// vez de un único panel «Tutorial & Tablatura». Cada instrumento usa la
// representación que le corresponde: trastes/cuerdas (guitarra, bajo, violín),
// línea melódica (voz, piano, vientos) o percusión (batería). Los nombres están
// localizados (ES/EN) y la canción puede personalizarlos (`trackLabels`), p. ej.
// el stem «winds» se rotula «Violines» en una canción de cuerdas. Se muestran
// solo los instrumentos que tienen contenido, y la representación de trastes para
// «winds» se elige según el roster (si toca cuerdas → violín).
// Trazabilidad: REQ-F-04 (tablatura por instrumento), REQ-F-09 (por canción).

import { drawTabLane, TUNING, STRING_NAMES, BASS_TUNING, BASS_NAMES } from "./tutorial.js";
import { makeWidget, setWidgetVisible } from "./widget.js";

const VIOLIN_TUNING = [55, 62, 69, 76]; // G3 D4 A4 E5 (violín, cuerda 0 = grave)
const VIOLIN_NAMES = ["G", "D", "A", "E"];
const STRING_COLORS = ["#b78aff", "#5ec8ff", "#6ef58c", "#ffe066", "#ffb347", "#ff5e7a"];

// Configuración por stem: etiqueta por defecto ES/EN, color y representación.
const STEM_TAB = {
  vocals: { es: "Voz", en: "Voice", color: "#7ee8fa", mode: "melodic" },
  guitar: { es: "Guitarra", en: "Guitar", color: "#ffb347", mode: "fretted", tuning: TUNING, names: STRING_NAMES },
  bass: { es: "Bajo", en: "Bass", color: "#6db5e8", mode: "fretted", tuning: BASS_TUNING, names: BASS_NAMES },
  piano: { es: "Piano", en: "Piano", color: "#2ee6a8", mode: "piano" },
  winds: { es: "Vientos", en: "Winds", color: "#e8c468", mode: "staff" },
  drums: { es: "Batería", en: "Drums", color: "#a07ad1", mode: "kit" },
};
// Piezas del kit: clase de golpe → fila, color, etiqueta y miembro que la toca.
const KIT_PIECES = [
  { kind: "hihat", es: "Charles", en: "Hi-hat", limb: "MD", color: "#ffe066" },
  { kind: "snare", es: "Caja", en: "Snare", limb: "MI", color: "#5ec8ff" },
  { kind: "kick", es: "Bombo", en: "Kick", limb: "PD", color: "#ff8c42" },
];
const RANGE_MODES = new Set(["melodic", "piano", "staff"]);
const STEM_ORDER = ["vocals", "guitar", "bass", "piano", "winds", "drums"];
const WINDOW_BEFORE = 0.6;
const WINDOW_AFTER = 4.5;
const fmtHz = (hz) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : String(Math.round(hz)));

function laneBackground(ctx, width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();
}

function beatGrid(ctx, beats, t, timeToX, top, bottom) {
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i];
    if (beat < t - WINDOW_BEFORE || beat > t + WINDOW_AFTER) continue;
    const bx = timeToX(beat);
    const isBar = i % 4 === 0;
    ctx.strokeStyle = isBar ? "rgba(126, 232, 250, 0.32)" : "rgba(126, 232, 250, 0.08)";
    ctx.lineWidth = isBar ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(bx, top);
    ctx.lineTo(bx, bottom);
    ctx.stroke();
  }
}

function nowLine(ctx, x, top, bottom, beatPulse) {
  ctx.shadowColor = "#ffb347";
  ctx.shadowBlur = 6 + beatPulse * 12;
  ctx.strokeStyle = `rgba(255, 179, 71, ${0.75 + beatPulse * 0.25})`;
  ctx.lineWidth = 2.4 + beatPulse;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bottom);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

// Línea melódica (voz/piano/vientos): cápsulas por altura sobre el tiempo.
function drawMelodicLane(ctx, spec, notes, t, beats, beatPulse, width, height) {
  const top = 26;
  const bottom = height - 12;
  const span = WINDOW_BEFORE + WINDOW_AFTER;
  const timeToX = (time) => 14 + ((time - t + WINDOW_BEFORE) / span) * (width - 28);
  beatGrid(ctx, beats, t, timeToX, top, bottom);
  const { min, max } = spec.range;
  const range = Math.max(1, max - min);
  const pitchToY = (midi) => bottom - ((midi - min) / range) * (bottom - top);
  for (const note of notes) {
    if (note.end < t - WINDOW_BEFORE || note.start > t + WINDOW_AFTER) continue;
    const x = timeToX(note.start);
    const xEnd = Math.min(timeToX(note.end), width - 12);
    const y = pitchToY(note.midi);
    const active = t >= note.start && t < note.end;
    ctx.shadowColor = spec.color;
    ctx.shadowBlur = active ? 16 : 5;
    ctx.fillStyle = active ? spec.color : `${spec.color}55`;
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 5, Math.max(xEnd - x, 0) + 10, 10, 5);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (active && note.name) {
      ctx.fillStyle = "#10131a";
      ctx.font = "bold 9px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(note.name, x + 6, y + 3);
      ctx.textAlign = "left";
    }
  }
  nowLine(ctx, timeToX(t), top - 4, bottom + 4, beatPulse);
}

// Línea de percusión (batería): rombos en los onsets reales.
function drawPercussionLane(ctx, spec, onsets, t, beats, beatPulse, width, height) {
  const span = WINDOW_BEFORE + WINDOW_AFTER;
  const timeToX = (time) => 14 + ((time - t + WINDOW_BEFORE) / span) * (width - 28);
  const y = height / 2 + 4;
  beatGrid(ctx, beats, t, timeToX, 20, height - 12);
  ctx.strokeStyle = "#4a4f5e";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(14, y);
  ctx.lineTo(width - 12, y);
  ctx.stroke();
  ctx.fillStyle = spec.color;
  for (const onset of onsets) {
    if (onset < t - WINDOW_BEFORE || onset > t + WINDOW_AFTER) continue;
    const x = timeToX(onset);
    const active = Math.abs(onset - t) < 0.09;
    const s = active ? 9 : 6;
    ctx.shadowColor = spec.color;
    ctx.shadowBlur = active ? 14 : 0;
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.6, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s * 0.6, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  nowLine(ctx, timeToX(t), 20, height - 12, beatPulse);
}

const WHITE_CLASSES = [0, 2, 4, 5, 7, 9, 11];
const isBlackKey = (midi) => !WHITE_CLASSES.includes(((midi % 12) + 12) % 12);

// Distribución del teclado: lista de teclas blancas en [min,max] y función x(midi).
function keyboardLayout(min, max, width) {
  const whites = [];
  for (let m = min; m <= max; m += 1) if (!isBlackKey(m)) whites.push(m);
  if (!whites.length) return null;
  const whiteW = width / whites.length;
  const xOf = (midi) => {
    if (!isBlackKey(midi)) return whites.indexOf(midi) * whiteW + whiteW / 2;
    // Tecla negra: a medio camino entre las blancas vecinas.
    const below = whites.indexOf(midi - 1);
    const above = whites.indexOf(midi + 1);
    if (below >= 0 && above >= 0) return ((below + above) / 2) * whiteW + whiteW / 2;
    const ref = below >= 0 ? below : above;
    return ref * whiteW + whiteW;
  };
  return { whites, whiteW, xOf };
}

// Piano estilo «Synthesia»: teclado abajo y barras verticales que caen sobre la
// tecla que se pulsa, en sincronía con el ritmo. Trazabilidad: REQ-F-04.
function drawPianoLane(ctx, spec, notes, t, width, height) {
  const keyboardH = 30;
  const fallH = height - keyboardH - 6;
  const layout = keyboardLayout(spec.range.min, spec.range.max, width);
  if (!layout) return;
  const lookahead = 3.5;
  const active = new Set();
  // Barras que caen (las notas próximas y la actual).
  for (const note of notes) {
    if (note.end < t - 0.1 || note.start > t + lookahead) continue;
    const x = layout.xOf(note.midi);
    const w = (isBlackKey(note.midi) ? 0.6 : 0.9) * layout.whiteW;
    // y de la cabeza (inicio) y la cola (fin): el inicio llega al teclado en t.
    const yHead = fallH * (1 - (note.start - t) / lookahead);
    const yTail = fallH * (1 - (note.end - t) / lookahead);
    const top = Math.min(yHead, yTail);
    const barH = Math.max(4, Math.abs(yHead - yTail));
    const isNow = note.start <= t && t < note.end;
    if (isNow) active.add(note.midi);
    ctx.fillStyle = isNow ? spec.color : `${spec.color}88`;
    ctx.shadowColor = spec.color;
    ctx.shadowBlur = isNow ? 12 : 0;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, Math.min(top, fallH), w, Math.min(barH, fallH - top + barH), 3);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Teclado: blancas primero, negras encima; las pulsadas se iluminan.
  const keyTop = height - keyboardH;
  for (const midi of layout.whites) {
    const x = layout.xOf(midi) - layout.whiteW / 2;
    ctx.fillStyle = active.has(midi) ? spec.color : "#e8e6e3";
    ctx.fillRect(x + 0.5, keyTop, layout.whiteW - 1, keyboardH);
    ctx.strokeStyle = "#2a2d36";
    ctx.strokeRect(x + 0.5, keyTop, layout.whiteW - 1, keyboardH);
  }
  for (let m = spec.range.min; m <= spec.range.max; m += 1) {
    if (!isBlackKey(m)) continue;
    const bw = layout.whiteW * 0.62;
    const x = layout.xOf(m) - bw / 2;
    ctx.fillStyle = active.has(m) ? spec.color : "#15171d";
    ctx.fillRect(x, keyTop, bw, keyboardH * 0.62);
  }
}

// Partitura compacta (vientos): pentagrama en clave de Sol que se desplaza con
// el reloj; las notas entran por la derecha. Trazabilidad: REQ-F-03.
function drawStaffLane(ctx, spec, notes, t, width, height) {
  const LETTER_STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  const top = 30;
  const spacing = 8;
  const bottomY = top + 4 * spacing;
  const bottomStep = 30; // E4 (primera línea en clave de Sol)
  const windowBefore = 0.5;
  const windowAfter = 4.0;
  const span = windowBefore + windowAfter;
  const left = 38;
  const timeToX = (time) => left + ((time - t + windowBefore) / span) * (width - left - 12);
  const stepOf = (midi) => (Math.floor(midi / 12) - 1) * 7 + LETTER_STEP[((midi % 12) + 12) % 12];

  for (let line = 0; line < 5; line += 1) {
    const y = top + line * spacing;
    ctx.strokeStyle = "#4a4f5e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left - 22, y);
    ctx.lineTo(width - 12, y);
    ctx.stroke();
  }
  ctx.fillStyle = "#9aa0a6";
  ctx.font = "30px serif";
  ctx.fillText("𝄞", left - 36, bottomY + 2); // clave de Sol
  ctx.strokeStyle = `${spec.color}`;
  ctx.beginPath();
  ctx.moveTo(timeToX(t), top - 6);
  ctx.lineTo(timeToX(t), bottomY + 6);
  ctx.stroke();
  for (const note of notes) {
    if (note.end < t - windowBefore || note.start > t + windowAfter) continue;
    const x = timeToX(note.start);
    const step = stepOf(note.midi);
    const y = bottomY - (step - bottomStep) * (spacing / 2);
    const isNow = note.start <= t && t < note.end;
    // Líneas adicionales si la nota se sale del pentagrama.
    ctx.strokeStyle = "rgba(150,155,168,0.6)";
    for (let s = bottomStep - 2; s >= step; s -= 2) {
      const ly = bottomY - (s - bottomStep) * (spacing / 2);
      ctx.beginPath(); ctx.moveTo(x - 7, ly); ctx.lineTo(x + 7, ly); ctx.stroke();
    }
    for (let s = bottomStep + 10; s <= step; s += 2) {
      const ly = bottomY - (s - bottomStep) * (spacing / 2);
      ctx.beginPath(); ctx.moveTo(x - 7, ly); ctx.lineTo(x + 7, ly); ctx.stroke();
    }
    ctx.fillStyle = isNow ? spec.color : "#cfd2d8";
    ctx.beginPath();
    ctx.ellipse(x, y, 4.3, 3.3, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Kit de batería: a la izquierda las piezas (charles=mano der., caja=mano izq.,
// bombo=pie der.) que destellan al golpear; a la derecha tres carriles con el
// ritmo exacto desplazándose hacia la línea de «ahora». Trazabilidad: REQ-F-06.
function drawDrumKit(ctx, onsets, kinds, t, beats, beatPulse, width, height) {
  const laneLeft = 104;
  const rowY = { hihat: 30, snare: 72, kick: 116 };
  const windowBefore = 0.5;
  const windowAfter = 4.0;
  const span = windowBefore + windowAfter;
  const timeToX = (time) => laneLeft + 18 + ((time - t + windowBefore) / span) * (width - laneLeft - 36);

  // ¿Hay un golpe de cada tipo sonando ahora? (para el destello del kit). Cada
  // golpe puede tener VARIAS piezas (multietiqueta "kick+hihat").
  const hitNow = { hihat: 0, snare: 0, kick: 0 };
  for (let i = 0; i < onsets.length; i += 1) {
    const dt = onsets[i] - t;
    if (dt < -0.12) continue;
    if (dt > windowAfter) break;
    if (Math.abs(dt) >= 0.09) continue;
    const strength = 1 - Math.abs(dt) / 0.09;
    for (const piece of (kinds[i] || "snare").split("+")) {
      if (piece in hitNow) hitNow[piece] = Math.max(hitNow[piece], strength);
    }
  }

  // Líneas de pulso/compás en los carriles.
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i];
    if (beat < t - windowBefore || beat > t + windowAfter) continue;
    const bx = timeToX(beat);
    ctx.strokeStyle = i % 4 === 0 ? "rgba(126,232,250,0.28)" : "rgba(126,232,250,0.08)";
    ctx.lineWidth = i % 4 === 0 ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(bx, 14);
    ctx.lineTo(bx, height - 8);
    ctx.stroke();
  }

  // Piezas del kit (izquierda) + carriles (derecha).
  for (const piece of KIT_PIECES) {
    const y = rowY[piece.kind];
    const flash = hitNow[piece.kind];
    // Etiqueta miembro + pieza.
    ctx.fillStyle = piece.color;
    ctx.font = "bold 10px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${piece.limb} · ${piece.es}`, 8, y + 3);
    // Icono de la pieza (plato/caja redondos; bombo rectangular).
    ctx.save();
    ctx.shadowColor = piece.color;
    ctx.shadowBlur = flash * 16;
    ctx.fillStyle = flash > 0.05 ? piece.color : `${piece.color}40`;
    ctx.beginPath();
    if (piece.kind === "kick") {
      ctx.roundRect(74, y - 9, 22, 18, 4);
    } else {
      ctx.ellipse(85, y, 11, piece.kind === "hihat" ? 4.5 : 8, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
    // Carril del ritmo.
    ctx.strokeStyle = "#3a3f4a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(laneLeft, y);
    ctx.lineTo(width - 12, y);
    ctx.stroke();
  }

  // Golpes desplazándose hacia la línea de «ahora» (un rombo por cada pieza
  // del golpe: multietiqueta "kick+hihat" dibuja en sus dos carriles).
  for (let i = 0; i < onsets.length; i += 1) {
    const onset = onsets[i];
    if (onset < t - windowBefore || onset > t + windowAfter) continue;
    const x = timeToX(onset);
    const active = Math.abs(onset - t) < 0.08;
    for (const pieceKind of (kinds[i] || "snare").split("+")) {
      const piece = KIT_PIECES.find((p) => p.kind === pieceKind) ?? KIT_PIECES[1];
      const y = rowY[pieceKind] ?? rowY.snare;
      ctx.fillStyle = active ? piece.color : `${piece.color}66`;
      ctx.shadowColor = piece.color;
      ctx.shadowBlur = active ? 12 : 0;
      const s = active ? 6.5 : 4.5;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.7, y);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - s * 0.7, y);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // Línea de «ahora» pulsando con el ritmo.
  const nowX = timeToX(t);
  ctx.strokeStyle = `rgba(255,179,71,${0.7 + beatPulse * 0.3})`;
  ctx.lineWidth = 2.2 + beatPulse * 1.4;
  ctx.beginPath();
  ctx.moveTo(nowX, 14);
  ctx.lineTo(nowX, height - 8);
  ctx.stroke();
}

export function createTablatures() {
  const widgets = new Map(); // stem -> { id, wrap, canvas, nameSpan, spec, visible }

  for (const stem of STEM_ORDER) {
    const canvas = document.createElement("canvas");
    canvas.width = 340;
    canvas.height = 150;
    const id = `w-tab-${stem}`;
    const wrap = makeWidget(id, canvas, STEM_TAB[stem].es);
    wrap.hidden = true;
    wrap.style.position = "fixed";
    const nameSpan = wrap.querySelector(".widget-name");
    widgets.set(stem, { id, wrap, canvas, nameSpan, spec: null });
  }

  // Reposiciona las tablaturas visibles en filas a lo largo de la parte inferior.
  function layout() {
    let index = 0;
    const cols = 3;
    for (const stem of STEM_ORDER) {
      const w = widgets.get(stem);
      if (w.wrap.hidden) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      w.wrap.style.left = `${14 + col * 350}px`;
      w.wrap.style.bottom = `${96 + row * 182}px`;
      w.wrap.style.top = "auto";
      w.wrap.style.transformOrigin = "bottom left";
      index += 1;
    }
  }

  // Prepara las tablaturas para una canción: qué instrumentos se muestran, su
  // representación (según el roster) y su etiqueta localizada.
  function setSong(analysis, language) {
    const trackLabels = analysis.info?.trackLabels ?? {};
    // kind real por track desde el roster (winds puede ser cuerdas).
    const kindByTrack = new Map();
    for (const member of analysis.band ?? []) {
      if (member.track && member.kind) kindByTrack.set(member.track, member.kind);
    }
    for (const stem of STEM_ORDER) {
      const w = widgets.get(stem);
      const base = STEM_TAB[stem];
      const notes = analysis.notesByTrack.get(stem) ?? [];
      const onsets = stem === "drums" ? analysis.drumOnsets ?? [] : [];
      const usesOnsets = base.mode === "percussion" || base.mode === "kit";
      const hasContent = usesOnsets ? onsets.length > 0 : notes.length > 0;
      if (!hasContent) {
        w.wrap.hidden = true; // oculto directo (no lo marca como «cerrado»)
        w.spec = null;
        continue;
      }
      // Representación: si el roster dice que este track son cuerdas, tablatura
      // de violín aunque el stem sea «winds»/otro.
      let spec = { ...base, color: base.color };
      if (kindByTrack.get(stem) === "strings") {
        spec = { ...spec, mode: "fretted", tuning: VIOLIN_TUNING, names: VIOLIN_NAMES };
      }
      if (RANGE_MODES.has(spec.mode)) {
        let min = Infinity;
        let max = -Infinity;
        for (const n of notes) {
          if (n.midi < min) min = n.midi;
          if (n.midi > max) max = n.midi;
        }
        spec.range = Number.isFinite(min) ? { min: min - 2, max: max + 2 } : { min: 48, max: 72 };
      }
      w.spec = spec;
      const label = trackLabels[stem]?.[language] ?? base[language] ?? base.es;
      w.nameSpan.textContent = label;
      setWidgetVisible(w.id, true);
    }
    layout();
  }

  // Reetiqueta al cambiar de idioma (sin tocar visibilidad ni specs).
  function relabel(analysis, language) {
    const trackLabels = analysis.info?.trackLabels ?? {};
    for (const stem of STEM_ORDER) {
      const w = widgets.get(stem);
      if (!w.spec) continue;
      w.nameSpan.textContent = trackLabels[stem]?.[language] ?? STEM_TAB[stem][language];
    }
  }

  // Dibuja todas las tablaturas visibles (llamado cada frame).
  function draw(analysis, t, beats, beatPulse) {
    for (const stem of STEM_ORDER) {
      const w = widgets.get(stem);
      if (!w.spec || w.wrap.hidden || w.wrap.classList.contains("min")) continue;
      const ctx = w.canvas.getContext("2d");
      const { width, height } = w.canvas;
      laneBackground(ctx, width, height);
      const notes = analysis.notesByTrack.get(stem) ?? [];
      if (w.spec.mode === "fretted") {
        drawTabLane(ctx, {
          x: 12, w: width - 24, top: 26, height: height - 48, t,
          notes, tuning: w.spec.tuning, stringNames: w.spec.names, stringColors: STRING_COLORS,
          beats, beatPulse, tabFont: 11, title: "",
        });
      } else if (w.spec.mode === "kit") {
        drawDrumKit(ctx, analysis.drumOnsets ?? [], analysis.drumKinds ?? [], t, beats, beatPulse, width, height);
      } else if (w.spec.mode === "percussion") {
        drawPercussionLane(ctx, w.spec, analysis.drumOnsets ?? [], t, beats, beatPulse, width, height);
      } else if (w.spec.mode === "piano") {
        drawPianoLane(ctx, w.spec, notes, t, width, height);
      } else if (w.spec.mode === "staff") {
        drawStaffLane(ctx, w.spec, notes, t, width, height);
      } else {
        drawMelodicLane(ctx, w.spec, notes, t, beats, beatPulse, width, height);
      }
      // Banda de frecuencia detectada del instrumento (esquina superior derecha).
      const sp = analysis.spectra?.get(stem);
      if (sp) {
        ctx.fillStyle = "rgba(154, 160, 172, 0.9)";
        ctx.font = "9px 'Segoe UI', sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(`${fmtHz(sp.low)}–${fmtHz(sp.high)} Hz`, width - 10, 14);
        ctx.textAlign = "left";
      }
    }
  }

  return { setSong, relabel, draw };
}
