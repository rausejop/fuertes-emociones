// Partitura de orquesta: un pentagrama por CANAL ORQUESTAL FUNCIONAL (no por
// stem). Los canales los resuelve `orchestration.js` a partir del mapeo que cada
// canción declara en su grafo; cada canal funde las notas de los stems que lo
// alimentan (p. ej. «Base instrumental» = piano+guitarra+bajo a lo Spector, o
// «Armónico» = piano+vientos por defecto). Clave de Sol/Fa para canales con
// altura, línea de percusión para color, onda de intensidad para enlace. Todo
// se desplaza en sincronía con el reloj de audio.
// Trazabilidad: REQ-F-03 (Partitura de Melodía), REQ-F-06 (partitura de percusión).

import { maxChannels } from "./orchestration.js";

const LETTER_STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // clase de altura -> grado
const IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

const TREBLE_BOTTOM_STEP = 30; // E4: primera línea inferior en clave de Sol
const BASS_BOTTOM_STEP = 18; // G2: primera línea inferior en clave de Fa

const fmtHz = (hz) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : String(Math.round(hz)));

// Banda de frecuencia agregada de un canal (mín. grave – máx. agudo de sus
// stems), de la detección espectral, o "" si no hay datos.
function channelBand(channel, analysis) {
  const spectra = analysis.spectra;
  if (!spectra) return "";
  let low = Infinity;
  let high = -Infinity;
  for (const stem of channel.stems ?? []) {
    const s = spectra.get(stem);
    if (!s) continue;
    if (s.low < low) low = s.low;
    if (s.high > high) high = s.high;
  }
  return Number.isFinite(low) && Number.isFinite(high) ? `${fmtHz(low)}–${fmtHz(high)} Hz` : "";
}

// Notas de un canal: fusión de las de todos sus stems, ordenadas por inicio.
function channelNotes(channel, analysis) {
  const out = [];
  for (const stem of channel.stems ?? []) {
    const notes = analysis.notesByTrack.get(stem);
    if (notes) out.push(...notes);
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

const SPACING = 7;
const STAVE_GAP = 52;
const LEFT = 86;
const WINDOW_BEFORE = 1.0;
const WINDOW_AFTER = 5.0;

function midiToStaffStep(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return octave * 7 + LETTER_STEP[((midi % 12) + 12) % 12];
}

function drawLedgerLines(ctx, x, step, bottomStep, bottomY) {
  // Líneas adicionales por encima/debajo del pentagrama, cada grado par.
  const topStep = bottomStep + 8;
  ctx.strokeStyle = "rgba(150, 155, 168, 0.7)";
  if (step < bottomStep) {
    for (let s = bottomStep - 2; s >= step; s -= 2) {
      const y = bottomY - (s - bottomStep) * (SPACING / 2);
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.stroke();
    }
  } else if (step > topStep) {
    for (let s = topStep + 2; s <= step; s += 2) {
      const y = bottomY - (s - bottomStep) * (SPACING / 2);
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.stroke();
    }
  }
}

export function scoreHeight(count = maxChannels()) {
  return count * STAVE_GAP + 26;
}

// `channels`: lista de canales orquestales ACTIVOS (de `resolveChannels`), cada
// uno con {es, en, clef, color, stems}. Un pentagrama por canal.
export function drawScore(canvas, analysis, t, language, channels = []) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const span = WINDOW_BEFORE + WINDOW_AFTER;
  const plotWidth = width - LEFT - 10;
  const timeToX = (time) => LEFT + ((time - t + WINDOW_BEFORE) / span) * plotWidth;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  // Cursor de tiempo común a todo el sistema.
  const cursorX = timeToX(t);
  ctx.strokeStyle = "rgba(126, 232, 250, 0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cursorX, 10);
  ctx.lineTo(cursorX, height - 10);
  ctx.stroke();

  // Líneas de compás (cada 4 pulsos), alineadas en todo el sistema.
  const barTimes = [];
  for (let i = 0; i < (analysis.beats?.length ?? 0); i += 4) {
    const beat = analysis.beats[i];
    if (beat >= t - WINDOW_BEFORE && beat <= t + WINDOW_AFTER) barTimes.push(beat);
  }

  channels.forEach((stave, index) => {
    const top = 22 + index * STAVE_GAP;
    const bottomY = top + 4 * SPACING;

    ctx.fillStyle = stave.color;
    ctx.font = "10px 'Segoe UI', sans-serif";
    ctx.fillText(language === "en" ? stave.en : stave.es, 6, top + 12);
    // Banda de frecuencia detectada del canal, bajo su nombre.
    const band = channelBand(stave, analysis);
    if (band) {
      ctx.fillStyle = "rgba(154, 160, 172, 0.8)";
      ctx.font = "8px 'Segoe UI', sans-serif";
      ctx.fillText(band, 6, top + 22);
    }

    ctx.strokeStyle = "#4a4f5e";
    ctx.lineWidth = 1;
    if (stave.clef === "percussion") {
      const y = top + 2 * SPACING;
      ctx.beginPath();
      ctx.moveTo(LEFT - 26, y);
      ctx.lineTo(width - 10, y);
      ctx.stroke();
      ctx.fillStyle = "#9aa0a6";
      ctx.font = "13px serif";
      ctx.fillText("𝄥", LEFT - 42, y + 5);

      ctx.strokeStyle = "rgba(150, 155, 168, 0.45)";
      for (const barTime of barTimes) {
        const x = timeToX(barTime);
        ctx.beginPath();
        ctx.moveTo(x, y - 9);
        ctx.lineTo(x, y + 9);
        ctx.stroke();
      }

      ctx.fillStyle = stave.color;
      for (const onset of analysis.drumOnsets) {
        if (onset < t - WINDOW_BEFORE || onset > t + WINDOW_AFTER) continue;
        const x = timeToX(onset);
        const active = Math.abs(onset - t) < 0.09;
        ctx.beginPath();
        ctx.moveTo(x, y - (active ? 8 : 5));
        ctx.lineTo(x + 3.5, y);
        ctx.lineTo(x, y + (active ? 8 : 5));
        ctx.lineTo(x - 3.5, y);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }
    if (stave.clef === "envelope") {
      // Pista sin notación (residuo "otros"): onda de intensidad sincronizada.
      const baseline = top + 3 * SPACING;
      ctx.beginPath();
      ctx.moveTo(LEFT - 26, baseline);
      ctx.lineTo(width - 10, baseline);
      ctx.stroke();
      ctx.strokeStyle = "rgba(150, 155, 168, 0.45)";
      for (const barTime of barTimes) {
        const x = timeToX(barTime);
        ctx.beginPath();
        ctx.moveTo(x, baseline - 12);
        ctx.lineTo(x, baseline + 4);
        ctx.stroke();
      }
      const envelope = analysis.envelopes?.get(stave.stems?.[0]);
      if (envelope && envelope.values.length > 0) {
        ctx.beginPath();
        ctx.moveTo(LEFT, baseline);
        const samples = 110;
        for (let s = 0; s <= samples; s += 1) {
          const time = t - WINDOW_BEFORE + (s / samples) * (WINDOW_BEFORE + WINDOW_AFTER);
          const index = Math.min(
            envelope.values.length - 1,
            Math.max(0, Math.floor(time * envelope.fps)),
          );
          const value = time < 0 ? 0 : envelope.values[index] ?? 0;
          ctx.lineTo(timeToX(time), baseline - value * 22);
        }
        ctx.lineTo(timeToX(t + WINDOW_AFTER), baseline);
        ctx.closePath();
        ctx.fillStyle = `${stave.color}55`;
        ctx.fill();
      }
      return;
    }

    for (let line = 0; line < 5; line += 1) {
      const y = top + line * SPACING;
      ctx.beginPath();
      ctx.moveTo(LEFT - 26, y);
      ctx.lineTo(width - 10, y);
      ctx.stroke();
    }
    // Líneas de compás del pentagrama.
    ctx.strokeStyle = "rgba(150, 155, 168, 0.45)";
    for (const barTime of barTimes) {
      const x = timeToX(barTime);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottomY);
      ctx.stroke();
    }
    ctx.strokeStyle = "#4a4f5e";
    ctx.fillStyle = "#9aa0a6";
    if (stave.clef === "treble") {
      ctx.font = "34px serif";
      ctx.fillText("𝄞", LEFT - 48, bottomY + 1);
    } else {
      ctx.font = "26px serif";
      ctx.fillText("𝄢", LEFT - 48, top + 3 * SPACING);
    }

    const bottomStep = stave.clef === "treble" ? TREBLE_BOTTOM_STEP : BASS_BOTTOM_STEP;
    const notes = channelNotes(stave, analysis);
    for (const note of notes) {
      if (note.end < t - WINDOW_BEFORE || note.start > t + WINDOW_AFTER) continue;
      const x = timeToX(note.start);
      const step = midiToStaffStep(note.midi);
      const y = bottomY - (step - bottomStep) * (SPACING / 2);
      drawLedgerLines(ctx, x, step, bottomStep, bottomY);
      const active = t >= note.start && t < note.end;
      // Plica de duración: línea hasta el final de la nota.
      ctx.strokeStyle = active ? stave.color : "rgba(160, 165, 178, 0.5)";
      ctx.lineWidth = active ? 2.4 : 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(Math.min(timeToX(note.end), width - 10), y);
      ctx.stroke();
      ctx.fillStyle = active ? stave.color : "#cfd2d8";
      ctx.beginPath();
      ctx.ellipse(x, y, 4.2, 3.3, -0.25, 0, Math.PI * 2);
      ctx.fill();
      if (IS_SHARP[((note.midi % 12) + 12) % 12]) {
        ctx.font = "10px sans-serif";
        ctx.fillText("#", x - 11, y + 3.5);
      }
    }
  });
}
