// Tablatura clásica de lectura (página impresa, como assets/Pentagrama.jpg):
// SISTEMAS apilados (filas), cada uno con pentagrama en clave de Sol arriba y 6
// líneas de TAB con números de traste debajo, compases en 4/4 con líneas de
// barra y números de compás. Las cabezas de nota llevan plica; el compás en
// curso se resalta y la página avanza sola con la canción. Para la guitarra
// solista; lectura conforme a la notación de conservatorio.
// Trazabilidad: REQ-F-03 (partitura), REQ-F-04 (tablatura de guitarra).

const TUNING = [40, 45, 50, 55, 59, 64]; // mi grave (6ª) → mi agudo (1ª)
const STRING_NAMES = ["E", "A", "D", "G", "B", "e"];
const FRETS = 16;
const LETTER_STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];
const TREBLE_BOTTOM_STEP = 30; // mi4 (1ª línea inferior en clave de Sol)

const MEASURES_PER_SYSTEM = 4;
const SYSTEMS_PER_PAGE = 3;
const STAFF_SPACE = 7;
const TAB_SPACE = 7;

function fretPosition(midi) {
  let best = null;
  for (let s = 0; s < TUNING.length; s += 1) {
    const fret = midi - TUNING[s];
    if (fret >= 0 && fret <= FRETS && (best === null || fret < best.fret)) best = { string: s, fret };
  }
  return best;
}
const midiToStaffStep = (midi) => (Math.floor(midi / 12) - 1) * 7 + LETTER_STEP[((midi % 12) + 12) % 12];

// Compases (4/4) a partir de la rejilla de pulsos: cada 4 pulsos un compás.
function buildMeasures(beats) {
  const measures = [];
  for (let i = 0; i + 4 < beats.length; i += 4) {
    measures.push({ start: beats[i], end: beats[i + 4] });
  }
  return measures;
}

function drawSystem(ctx, sys) {
  const { left, right, notTop, tabTop } = sys;
  const notBottom = notTop + 4 * STAFF_SPACE;
  const tabBottom = tabTop + 5 * TAB_SPACE;
  ctx.strokeStyle = "#3a3a3a";
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i += 1) {
    const y = notTop + i * STAFF_SPACE;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  }
  for (let i = 0; i < 6; i += 1) {
    const y = tabTop + i * TAB_SPACE;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  }
  // Clave de Sol, indicación 4/4 y rótulo TAB.
  ctx.fillStyle = "#222";
  ctx.font = "26px serif";
  ctx.fillText("\u{1D11E}", left - 26, notBottom);
  ctx.font = "bold 12px serif";
  ctx.fillText("4", left - 12, notTop + 1.7 * STAFF_SPACE);
  ctx.fillText("4", left - 12, notTop + 3.6 * STAFF_SPACE);
  ctx.font = "bold 9px Georgia, serif";
  ctx.fillStyle = "#555";
  ctx.fillText("T", left - 26, tabTop + 10);
  ctx.fillText("A", left - 26, tabTop + 21);
  ctx.fillText("B", left - 26, tabTop + 32);
  return { notBottom, tabBottom };
}

export function drawClassicTab(canvas, notes, t, beats, label) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(246, 244, 238, 0.97)"; // papel
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  const measures = buildMeasures(beats);
  const left = 44;
  const right = width - 14;
  const usable = right - left;
  const measureW = usable / MEASURES_PER_SYSTEM;
  const measuresPerPage = MEASURES_PER_SYSTEM * SYSTEMS_PER_PAGE;

  // Compás actual y página que lo contiene (la lectura avanza por páginas).
  let current = measures.findIndex((m) => t >= m.start && t < m.end);
  if (current < 0) current = t >= (measures.at(-1)?.end ?? 0) ? measures.length - 1 : 0;
  const page = Math.max(0, Math.floor(current / measuresPerPage));
  const pageStart = page * measuresPerPage;

  const systemH = (height - 22) / SYSTEMS_PER_PAGE;
  for (let s = 0; s < SYSTEMS_PER_PAGE; s += 1) {
    const notTop = 18 + s * systemH + 8;
    const tabTop = notTop + 4 * STAFF_SPACE + 18;
    const sys = { left, right, notTop, tabTop };
    const { notBottom, tabBottom } = drawSystem(ctx, sys);

    for (let c = 0; c < MEASURES_PER_SYSTEM; c += 1) {
      const mIndex = pageStart + s * MEASURES_PER_SYSTEM + c;
      const measure = measures[mIndex];
      const x0 = left + c * measureW;
      const x1 = x0 + measureW;
      // Línea de barra y número de compás.
      ctx.strokeStyle = "#555";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x1, notTop); ctx.lineTo(x1, notBottom);
      ctx.moveTo(x1, tabTop); ctx.lineTo(x1, tabBottom);
      ctx.stroke();
      if (!measure) continue;
      ctx.fillStyle = "#aaa";
      ctx.font = "8px Georgia, serif";
      ctx.fillText(String(mIndex + 1), x0 + 2, notTop - 3);
      // Resalte del compás en curso.
      if (mIndex === current) {
        ctx.fillStyle = "rgba(220, 130, 40, 0.12)";
        ctx.fillRect(x0, notTop - 2, measureW, tabBottom - notTop + 4);
      }

      const span = Math.max(0.001, measure.end - measure.start);
      for (const note of notes ?? []) {
        if (note.start < measure.start || note.start >= measure.end) continue;
        const pos = fretPosition(note.midi);
        if (!pos) continue;
        const frac = (note.start - measure.start) / span;
        const x = x0 + 8 + frac * (measureW - 16);
        const active = t >= note.start && t < note.end;
        const stepAbs = midiToStaffStep(note.midi);
        const stepY = notBottom - (stepAbs - TREBLE_BOTTOM_STEP) * (STAFF_SPACE / 2);
        const tabY = tabTop + (5 - pos.string) * TAB_SPACE;

        // Líneas adicionales.
        ctx.strokeStyle = "#3a3a3a";
        ctx.lineWidth = 1;
        if (stepAbs < TREBLE_BOTTOM_STEP) {
          for (let st = TREBLE_BOTTOM_STEP - 2; st >= stepAbs; st -= 2) {
            const ly = notBottom - (st - TREBLE_BOTTOM_STEP) * (STAFF_SPACE / 2);
            ctx.beginPath(); ctx.moveTo(x - 5, ly); ctx.lineTo(x + 5, ly); ctx.stroke();
          }
        } else if (stepAbs > TREBLE_BOTTOM_STEP + 8) {
          for (let st = TREBLE_BOTTOM_STEP + 10; st <= stepAbs; st += 2) {
            const ly = notBottom - (st - TREBLE_BOTTOM_STEP) * (STAFF_SPACE / 2);
            ctx.beginPath(); ctx.moveTo(x - 5, ly); ctx.lineTo(x + 5, ly); ctx.stroke();
          }
        }
        // Cabeza de nota con plica.
        ctx.fillStyle = active ? "#0b7285" : "#222";
        ctx.beginPath();
        ctx.ellipse(x, stepY, 3.6, 2.8, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = active ? "#0b7285" : "#222";
        ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(x + 3.4, stepY); ctx.lineTo(x + 3.4, stepY - 16); ctx.stroke();
        if (IS_SHARP[((note.midi % 12) + 12) % 12]) {
          ctx.fillStyle = active ? "#0b7285" : "#222";
          ctx.font = "9px serif";
          ctx.fillText("♯", x - 11, stepY + 3);
        }
        // Número de traste en la TAB (sobre recuadro de papel).
        ctx.fillStyle = "rgba(246,244,238,0.97)";
        ctx.fillRect(x - 5, tabY - 5, 11, 11);
        ctx.fillStyle = active ? "#0b7285" : "#222";
        ctx.font = `bold ${active ? 11 : 10}px Georgia, serif`;
        ctx.textAlign = "center";
        ctx.fillText(String(pos.fret), x, tabY + 3.5);
        ctx.textAlign = "left";
      }
    }
    // Nombres de cuerda al inicio del primer sistema.
    if (s === 0) {
      ctx.fillStyle = "#bbb";
      ctx.font = "7px Georgia, serif";
      for (let i = 0; i < 6; i += 1) ctx.fillText(STRING_NAMES[5 - i], left + 2, tabTop + i * TAB_SPACE + 2.5);
    }
  }

  ctx.fillStyle = "#555";
  ctx.font = "bold 10px Georgia, serif";
  ctx.fillText(`${label} · compás ${current + 1}/${measures.length}`, left, height - 5);
}
