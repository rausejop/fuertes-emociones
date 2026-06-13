// Mástil de guitarra en DOS paneles: a la izquierda el acorde que suena AHORA y
// a la derecha el SIGUIENTE (para anticiparlo), cada uno con su digitación
// (dedos en los trastes exactos + ×/○ + nº, raíz naranja) sobre la escala de la
// tonalidad. Todo se alimenta del grafo (fe:KeyEstimate + fe:ChordEvent),
// sincronizado con el carrusel. Trazabilidad: REQ-F-04, REQ-F-05.

import {
  parseChordName, scalePitchClasses, chordDegree, currentChordAt,
} from "./harmony.js";
import { chordVoicing } from "./chords.js";

const TUNING = [40, 45, 50, 55, 59, 64]; // mi grave (6ª) … mi agudo (1ª)
const STRING_NAMES = ["E", "A", "D", "G", "B", "e"];
// Color por cuerda (grave → aguda), para leer la digitación de un vistazo.
const STRING_COLORS = ["#ff5d5d", "#ff9f43", "#ffe14d", "#51e36b", "#48b6ff", "#c77dff"];
const FRETS = 5; // pocos trastes, MÁS CUADRADOS (más espacio entre traste y traste)
const MARKERS = [3, 5, 7, 9, 12];

// Dibuja un mástil (cabecera + diapasón + escala + digitación) en una región.
function drawNeck(ctx, x0, w, height, scale, chord, key, label) {
  const parsed = chord ? parseChordName(chord.name) : null;
  const chordRoot = parsed ? parsed.rootPc : -1;
  const degree = key && parsed ? chordDegree(key.root, parsed.rootPc, parsed.quality) : "";

  ctx.fillStyle = "#cfd2d8";
  ctx.font = "bold 11px 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`${label}${chord ? `  ${chord.name} (${degree})` : "  —"}`, x0 + 4, 16);

  const left = x0 + 26;
  const top = 30;
  const boardW = w - 38;
  const boardH = height - top - 12;
  const fretGap = boardW / FRETS;
  const strGap = boardH / (TUNING.length - 1);
  const yOf = (string) => top + (TUNING.length - 1 - string) * strGap; // 6ª abajo

  ctx.fillStyle = "#241a12";
  ctx.fillRect(left, top - 6, boardW, boardH + 12);
  for (let f = 0; f <= FRETS; f += 1) {
    const x = left + f * fretGap;
    ctx.strokeStyle = f === 0 ? "#e8e6e3" : "#6a6f7a";
    ctx.lineWidth = f === 0 ? 3.5 : 1;
    ctx.beginPath(); ctx.moveTo(x, top - 6); ctx.lineTo(x, top + boardH + 6); ctx.stroke();
  }
  ctx.fillStyle = "rgba(232,230,227,0.22)";
  for (const m of MARKERS) {
    if (m > FRETS) continue;
    const x = left + (m - 0.5) * fretGap;
    const y = top + boardH / 2;
    if (m === 12) {
      ctx.beginPath(); ctx.arc(x, y - strGap, 3.5, 0, Math.PI * 2); ctx.arc(x, y + strGap, 3.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let s = 0; s < TUNING.length; s += 1) {
    const y = yOf(s);
    ctx.strokeStyle = STRING_COLORS[s];
    ctx.lineWidth = 1 + (5 - s) * 0.16;
    ctx.globalAlpha = 0.7;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + boardW, y); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = STRING_COLORS[s];
    ctx.font = "bold 11px 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(STRING_NAMES[s], left - 5, y + 4);
  }
  // Escala (puntos pequeños tenues).
  for (let s = 0; s < TUNING.length; s += 1) {
    for (let f = 0; f <= FRETS; f += 1) {
      if (!scale.has((TUNING[s] + f) % 12)) continue;
      const x = f === 0 ? left : left + (f - 0.5) * fretGap;
      ctx.fillStyle = "rgba(126, 232, 250, 0.2)";
      ctx.beginPath(); ctx.arc(x, yOf(s), 2.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Digitación del acorde (dedos + ×/○).
  const voicing = chord ? chordVoicing(chord.name) : null;
  if (!voicing) return;
  for (let s = 0; s < TUNING.length; s += 1) {
    const fret = voicing[s];
    const y = yOf(s);
    if (fret === -1) {
      ctx.fillStyle = "#8d93a0";
      ctx.font = "bold 10px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("×", left - 13, y + 4);
      continue;
    }
    if (fret === 0) {
      ctx.strokeStyle = "#e8e6e3";
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(left - 13, y, 4, 0, Math.PI * 2); ctx.stroke();
      continue;
    }
    const x = left + (fret - 0.5) * fretGap;
    const isRoot = (TUNING[s] + fret) % 12 === chordRoot;
    ctx.fillStyle = isRoot ? "#ffb347" : "#7ee8fa";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#10131a";
    ctx.font = "bold 9px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(fret), x, y + 3);
  }
}

export function drawFretboard(canvas, key, chords, t, language) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.86)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  const scale = key ? scalePitchClasses(key.root, key.mode) : new Set();
  const current = currentChordAt(chords, t);
  const next = (chords ?? []).find((c) => c.start > t) ?? null;

  // Separador central.
  ctx.strokeStyle = "rgba(126,232,250,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width / 2, 8);
  ctx.lineTo(width / 2, height - 8);
  ctx.stroke();

  const nowLabel = language === "en" ? "▶ Now:" : "▶ Ahora:";
  const nextLabel = language === "en" ? "⏭ Next:" : "⏭ Siguiente:";
  drawNeck(ctx, 0, width / 2 - 4, height, scale, current, key, nowLabel);
  drawNeck(ctx, width / 2 + 4, width / 2 - 4, height, scale, next, key, nextLabel);
}
