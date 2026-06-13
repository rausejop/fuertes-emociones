// Carrusel de acordes: fila horizontal que fluye de derecha a izquierda al
// ritmo de la canción. Cada acorde se muestra con su diagrama (caja de acorde
// con digitación estándar), con el acorde actual destacado a la izquierda y los
// siguientes entrando por la derecha. Didáctico y conforme a la notación de
// diagramas de acorde de conservatorio (cuerdas, trastes, cejilla, X/O).
// Trazabilidad: REQ-F-05 (acordes anticipados, lectura didáctica).

import { parseChordName, chordDegree } from "./harmony.js";

// Voicings mayores estándar por clase de altura (0=C … 11=B). Cada entrada es
// la digitación de las 6 cuerdas de grave (6ª, mi) a aguda (1ª, mi):
//   -1 = cuerda al aire muteada (×) · 0 = al aire (○) · n = traste pisado.
// Posiciones abiertas donde existen; cejillas (E-shape / A-shape) para el resto.
const MAJOR_SHAPES = {
  C: [-1, 3, 2, 0, 1, 0],
  "C#": [-1, 4, 6, 6, 6, 4],
  D: [-1, -1, 0, 2, 3, 2],
  "D#": [-1, 6, 8, 8, 8, 6],
  E: [0, 2, 2, 1, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  "F#": [2, 4, 4, 3, 2, 2],
  G: [3, 2, 0, 0, 0, 3],
  "G#": [4, 6, 6, 5, 4, 4],
  A: [-1, 0, 2, 2, 2, 0],
  "A#": [-1, 1, 3, 3, 3, 1],
  B: [-1, 2, 4, 4, 4, 2],
};
// Voicings menores estándar (abiertos donde existen; cejilla E/A-shape el resto).
const MINOR_SHAPES = {
  C: [-1, 3, 5, 5, 4, 3],
  "C#": [-1, 4, 6, 6, 5, 4],
  D: [-1, -1, 0, 2, 3, 1],
  "D#": [-1, 6, 8, 8, 7, 6],
  E: [0, 2, 2, 0, 0, 0],
  F: [1, 3, 3, 1, 1, 1],
  "F#": [2, 4, 4, 2, 2, 2],
  G: [3, 5, 5, 3, 3, 3],
  "G#": [4, 6, 6, 4, 4, 4],
  A: [-1, 0, 2, 2, 1, 0],
  "A#": [-1, 1, 3, 3, 2, 1],
  B: [-1, 2, 4, 4, 3, 2],
};

// Voicings de SÉPTIMA estándar (abiertos donde existen; cejilla el resto).
const DOM7_SHAPES = {
  C: [-1, 3, 2, 3, 1, 0], "C#": [-1, 4, 3, 4, 2, 1], D: [-1, -1, 0, 2, 1, 2],
  "D#": [-1, -1, 1, 3, 2, 3], E: [0, 2, 0, 1, 0, 0], F: [1, 3, 1, 2, 1, 1],
  "F#": [2, 4, 2, 3, 2, 2], G: [3, 2, 0, 0, 0, 1], "G#": [4, 6, 4, 5, 4, 4],
  A: [-1, 0, 2, 0, 2, 0], "A#": [-1, 1, 3, 1, 3, 1], B: [-1, 2, 1, 2, 0, 2],
};
const MIN7_SHAPES = {
  C: [-1, 3, 1, 3, 1, 3], "C#": [-1, 4, 2, 4, 2, 4], D: [-1, -1, 0, 2, 1, 1],
  "D#": [-1, -1, 1, 3, 2, 2], E: [0, 2, 0, 0, 0, 0], F: [1, 3, 1, 1, 1, 1],
  "F#": [2, 4, 2, 2, 2, 2], G: [3, 5, 3, 3, 3, 3], "G#": [4, 6, 4, 4, 4, 4],
  A: [-1, 0, 2, 0, 1, 0], "A#": [-1, 1, 3, 1, 2, 1], B: [-1, 2, 0, 2, 0, 2],
};
const MAJ7_SHAPES = {
  C: [-1, 3, 2, 0, 0, 0], "C#": [-1, 4, 3, 1, 1, 1], D: [-1, -1, 0, 2, 2, 2],
  "D#": [-1, -1, 1, 3, 3, 3], E: [0, 2, 1, 1, 0, 0], F: [1, 3, 2, 2, 1, 0],
  "F#": [2, 4, 3, 3, 2, 2], G: [3, 2, 0, 0, 0, 2], "G#": [4, 6, 5, 5, 4, 4],
  A: [-1, 0, 2, 1, 2, 0], "A#": [-1, 1, 3, 2, 3, 1], B: [-1, 2, 4, 3, 4, 2],
};

// Separa un nombre ("Am", "C", "G7", "Cmaj7") y devuelve su digitación.
function parseChord(name) {
  const match = /^([A-G]#?)(.*)$/.exec(name ?? "");
  if (!match) return { frets: null };
  const [, root, suffix] = match;
  const map = { "": MAJOR_SHAPES, m: MINOR_SHAPES, 7: DOM7_SHAPES, m7: MIN7_SHAPES, maj7: MAJ7_SHAPES };
  return { frets: (map[suffix] ?? MAJOR_SHAPES)[root] ?? null };
}

// Digitación (frets por cuerda, grave→aguda; -1 muteada, 0 al aire) de un acorde.
export function chordVoicing(name) {
  return parseChord(name).frets;
}

const FRET_SPACES = 4; // trastes visibles en cada diagrama

// Dibuja una caja de acorde (diagrama) centrada en cx, esquina superior topY.
function drawChordBox(ctx, cx, topY, boxW, boxH, name, color, active, degree = "") {
  const { frets } = parseChord(name);
  const left = cx - boxW / 2;
  const stringGap = boxW / 5; // 6 cuerdas → 5 huecos
  const fretGap = boxH / FRET_SPACES;
  const markY = topY - 7; // fila de × / ○ sobre la cejuela

  const fretted = frets ? frets.filter((f) => f > 0) : [];
  const minF = fretted.length ? Math.min(...fretted) : 1;
  const maxF = fretted.length ? Math.max(...fretted) : 1;
  const startFret = maxF <= FRET_SPACES ? 1 : minF; // posición abierta o cejilla

  // Grado respecto a la tonalidad (I/IV/V/vi…) sobre el nombre.
  if (degree) {
    ctx.textAlign = "center";
    ctx.fillStyle = active ? "#ffb347" : "rgba(255,179,71,0.65)";
    ctx.font = `bold ${active ? 12 : 10}px 'Segoe UI', sans-serif`;
    ctx.fillText(degree, cx, topY - 31);
  }
  // Nombre del acorde encima.
  ctx.textAlign = "center";
  ctx.fillStyle = active ? color : "rgba(200,205,218,0.78)";
  ctx.font = `bold ${active ? 19 : 15}px 'Segoe UI', sans-serif`;
  ctx.fillText(name, cx, topY - 16);

  if (!frets) {
    ctx.textAlign = "left";
    return;
  }

  // Rejilla: cuerdas (verticales) y trastes (horizontales).
  ctx.strokeStyle = active ? color : "rgba(150,156,172,0.55)";
  ctx.lineWidth = 1;
  for (let s = 0; s < 6; s += 1) {
    const x = left + s * stringGap;
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, topY + boxH);
    ctx.stroke();
  }
  for (let f = 0; f <= FRET_SPACES; f += 1) {
    const y = topY + f * fretGap;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + boxW, y);
    ctx.stroke();
  }

  // Cejuela gruesa (posición abierta) o número de traste (cejilla).
  if (startFret === 1) {
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(left, topY + 0.5);
    ctx.lineTo(left + boxW, topY + 0.5);
    ctx.stroke();
    ctx.lineWidth = 1;
  } else {
    ctx.fillStyle = active ? color : "rgba(180,185,200,0.7)";
    ctx.font = "9px 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`${startFret}ª`, left - 3, topY + fretGap * 0.7);
    ctx.textAlign = "center";
  }

  // Marcadores × (muteada) y ○ (al aire) sobre la cejuela.
  ctx.fillStyle = active ? "#cfd2d8" : "rgba(180,185,200,0.6)";
  ctx.font = "9px 'Segoe UI', sans-serif";
  for (let s = 0; s < 6; s += 1) {
    const x = left + s * stringGap;
    if (frets[s] === -1) ctx.fillText("×", x, markY);
    else if (frets[s] === 0) ctx.fillText("○", x, markY);
  }

  // Cejilla: si el traste más bajo pisado se repite en ≥2 cuerdas, barra.
  const barreStrings = frets
    .map((f, i) => (f === minF && minF > 0 ? i : -1))
    .filter((i) => i >= 0);
  if (barreStrings.length >= 2) {
    const y = topY + (minF - startFret + 0.5) * fretGap;
    ctx.strokeStyle = active ? color : "rgba(180,185,200,0.7)";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(left + barreStrings[0] * stringGap, y);
    ctx.lineTo(left + barreStrings[barreStrings.length - 1] * stringGap, y);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // Puntos de digitación.
  ctx.fillStyle = active ? color : "rgba(200,205,218,0.7)";
  for (let s = 0; s < 6; s += 1) {
    if (frets[s] > 0) {
      const x = left + s * stringGap;
      const y = topY + (frets[s] - startFret + 0.5) * fretGap;
      ctx.beginPath();
      ctx.arc(x, y, active ? 4.2 : 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.textAlign = "left";
}

// Carrusel horizontal de acordes sincronizado con el reloj de la canción.
// Trazabilidad: REQ-F-05.
export function drawChordCarousel(canvas, chordEvents, t, labels, beatPulse = 0, key = null) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  // Cabecera con separador, para que el título no tape los acordes.
  ctx.fillStyle = "#6db5e8";
  ctx.font = "bold 12px 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(labels.bassChords, 12, 18);
  ctx.strokeStyle = "rgba(126, 232, 250, 0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(10, 28);
  ctx.lineTo(width - 10, 28);
  ctx.stroke();

  const nowX = Math.round(width * 0.24); // acorde actual a la izquierda/centro
  const windowBefore = 1.2;
  const windowAhead = 6.5;
  const span = windowBefore + windowAhead;
  const pxPerSec = (width - nowX - 14) / windowAhead;
  const boxTop = 76; // bajado para separarlo del título
  const boxW = 48;
  const boxH = 52;
  const rowY = boxTop + boxH / 2;

  // Carril y línea de "ahora" (pulsa con el ritmo). El carril empieza bajo el
  // separador y cubre el grado + nombre + diagrama, sin que su borde corte por
  // encima de los acordes.
  ctx.fillStyle = "rgba(16, 18, 30, 0.6)";
  ctx.fillRect(0, 34, width, boxTop + boxH + 30 - 34);
  ctx.strokeStyle = `rgba(126, 232, 250, ${0.55 + beatPulse * 0.4})`;
  ctx.lineWidth = 2 + beatPulse * 1.5;
  ctx.beginPath();
  ctx.moveTo(nowX, 36);
  ctx.lineTo(nowX, boxTop + boxH + 18);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = "#7ee8fa";
  ctx.font = "9px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("▶ ahora", nowX, boxTop + boxH + 30);

  // Índice del acorde activo (el último cuyo inicio ya pasó).
  let activeIndex = -1;
  for (let i = 0; i < chordEvents.length; i += 1) {
    if (chordEvents[i].time <= t) activeIndex = i;
    else break;
  }

  ctx.save();
  ctx.beginPath();
  // El recorte arranca por encima del grado y el nombre (antes en 52 los cortaba).
  ctx.rect(2, 30, width - 4, boxTop + boxH + 30 - 30);
  ctx.clip();
  for (let i = 0; i < chordEvents.length; i += 1) {
    const event = chordEvents[i];
    if (event.time < t - windowBefore || event.time > t + windowAhead) continue;
    // x fluye de derecha a izquierda: el acorde actual queda fijado en nowX.
    const x = i === activeIndex ? Math.max(nowX, nowX + (event.time - t) * pxPerSec) : nowX + (event.time - t) * pxPerSec;
    const active = i === activeIndex;
    let degree = "";
    if (key) {
      const parsed = parseChordName(event.name);
      if (parsed) degree = chordDegree(key.root, parsed.rootPc, parsed.quality);
    }
    drawChordBox(ctx, x, boxTop, active ? boxW + 6 : boxW, active ? boxH + 4 : boxH, event.name, "#7ee8fa", active, degree);
    // Cuenta atrás para los que vienen.
    if (event.time > t) {
      ctx.fillStyle = "rgba(154, 197, 232, 0.65)";
      ctx.font = "9px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${(event.time - t).toFixed(1)}s`, x, boxTop + boxH + 14);
    }
  }
  ctx.restore();
  ctx.textAlign = "left";
}
