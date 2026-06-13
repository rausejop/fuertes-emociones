// Tutorial de lead guitar: mástil visto de frente (como un vídeo de aprendizaje)
// con la posición actual resaltada, las notas que vienen atenuadas y la cola de
// próximos acordes con cuenta atrás.
// Trazabilidad: REQ-F-04 (Guitarra 3D / tutorial frontal), REQ-F-05 (acordes anticipados).

export const TUNING = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4 (cuerda 0 = grave)
export const STRING_NAMES = ["E", "A", "D", "G", "B", "e"];
export const BASS_TUNING = [28, 33, 38, 43]; // E1 A1 D2 G2 (bajo de 4 cuerdas)
export const BASS_NAMES = ["E", "A", "D", "G"];
const BASS_COLORS = ["#b78aff", "#5ec8ff", "#6ef58c", "#ffb347"];
const FRETS = 12;
const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const LOOKAHEAD_S = 2.5;

// Posición (cuerda, traste) más baja que produce la nota en una afinación dada.
function fretPositionFor(midi, tuning) {
  let best = null;
  for (let string = 0; string < tuning.length; string += 1) {
    const fret = midi - tuning[string];
    if (fret >= 0 && fret <= FRETS && (best === null || fret < best.fret)) {
      best = { string, fret };
    }
  }
  return best;
}

function midiToFretPosition(midi) {
  return fretPositionFor(midi, TUNING);
}

// Tablatura estilo juego de ritmo para un instrumento en un rectángulo dado:
// cápsulas neón por cuerda que avanzan hacia la línea de "ahora", con rejilla
// de pulsos/compases y destello al golpear. Reutilizable (guitarra y bajo).
// Trazabilidad: REQ-F-04 (guitarra), REQ-F-05 (bajo).
export function drawTabLane(ctx, opts) {
  const {
    x, w, top, height, t, notes, tuning, stringNames, stringColors,
    beats, beatPulse, tabFont, title,
  } = opts;
  const windowBefore = 0.6;
  const windowAfter = 4.5;
  const span = windowBefore + windowAfter;
  const stringGap = height / (tuning.length - 1);
  const timeToX = (time) => x + 18 + ((time - t + windowBefore) / span) * (w - 30);
  const tabTop = top - 8;
  const tabBottom = top + height + 8;

  const lane = ctx.createLinearGradient(x, 0, x + w, 0);
  lane.addColorStop(0, "rgba(38, 22, 56, 0.85)");
  lane.addColorStop(0.18, "rgba(16, 18, 30, 0.9)");
  lane.addColorStop(1, "rgba(10, 12, 18, 0.6)");
  ctx.fillStyle = lane;
  ctx.beginPath();
  ctx.roundRect(x - 4, tabTop - 6, w + 8, tabBottom - tabTop + 12, 8);
  ctx.fill();

  // Rejilla de pulsos con líneas de compás (cada 4 pulsos, más marcadas).
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i];
    if (beat < t - windowBefore || beat > t + windowAfter) continue;
    const bx = timeToX(beat);
    const isBar = i % 4 === 0;
    ctx.strokeStyle = isBar ? "rgba(126, 232, 250, 0.38)" : "rgba(126, 232, 250, 0.10)";
    ctx.lineWidth = isBar ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(bx, tabTop);
    ctx.lineTo(bx, tabBottom);
    ctx.stroke();
  }

  ctx.font = "bold 10px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#9aa0a6";
  ctx.textAlign = "left";
  ctx.fillText(title, x, top - 16);

  for (let string = 0; string < tuning.length; string += 1) {
    const y = top + height - string * stringGap;
    ctx.strokeStyle = `${stringColors[string]}40`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.stroke();
    ctx.fillStyle = stringColors[string];
    ctx.font = `bold ${Math.max(9, tabFont - 1)}px 'Segoe UI', sans-serif`;
    ctx.fillText(stringNames[string], x + 2, y - 4);
  }

  ctx.textAlign = "center";
  for (const note of notes ?? []) {
    if (note.end < t - windowBefore || note.start > t + windowAfter) continue;
    const position = fretPositionFor(note.midi, tuning);
    if (!position) continue;
    const nx = timeToX(note.start);
    const xEnd = Math.min(timeToX(note.end), x + w);
    const y = top + height - position.string * stringGap;
    const color = stringColors[position.string];
    const active = t >= note.start && t < note.end;
    const closeness = Math.max(0, 1 - (note.start - t) / windowAfter);

    ctx.shadowColor = color;
    ctx.shadowBlur = active ? 18 : 6 + closeness * 6;
    ctx.fillStyle = active ? color : `${color}55`;
    ctx.beginPath();
    ctx.roundRect(nx - 8, y - 8, Math.max(xEnd - nx, 0) + 16, 16, 8);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (active) {
      const age = Math.min((t - note.start) / 0.18, 1);
      ctx.strokeStyle = `${color}${Math.round((1 - age) * 200).toString(16).padStart(2, "0")}`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(timeToX(t), y, 10 + age * 16, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = active ? "#10131a" : "#e8e6e3";
    ctx.font = `bold ${tabFont}px 'Segoe UI', sans-serif`;
    ctx.fillText(String(position.fret), nx, y + tabFont * 0.36);
  }

  const nowX = timeToX(t);
  ctx.shadowColor = "#ffb347";
  ctx.shadowBlur = 6 + beatPulse * 14;
  ctx.strokeStyle = `rgba(255, 179, 71, ${0.75 + beatPulse * 0.25})`;
  ctx.lineWidth = 2.5 + beatPulse * 1.5;
  ctx.beginPath();
  ctx.moveTo(nowX, tabTop);
  ctx.lineTo(nowX, tabBottom);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffb347";
  ctx.beginPath();
  ctx.moveTo(nowX - 5, tabTop - 4);
  ctx.lineTo(nowX + 5, tabTop - 4);
  ctx.lineTo(nowX, tabTop + 4);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = "left";
}

export function pitchName(midi) {
  return PITCH_NAMES[((midi % 12) + 12) % 12];
}

// Colapsa la secuencia de notas en eventos de acorde (cambios de clase de altura).
// Trazabilidad: REQ-F-05.
export function chordEventsFromNotes(notes) {
  const events = [];
  let last = null;
  for (const note of notes ?? []) {
    const name = pitchName(note.midi);
    if (name !== last) {
      events.push({ time: note.start, name });
      last = name;
    }
  }
  return events;
}

// Cuantiza los acordes a la rejilla de pulsos: toma el acorde activo en cada
// pulso y fusiona repetidos. Así el carrusel cambia a lo sumo en cada pulso
// (≤ 4 por compás en 4/4), sin el parpadeo del seguimiento crudo nota a nota.
// Trazabilidad: REQ-F-05 (lectura didáctica, no jitter).
export function quantizeChords(chordEvents, beats) {
  if (!beats || beats.length < 2 || !chordEvents?.length) return chordEvents ?? [];
  const out = [];
  let prev = null;
  let cursor = 0;
  let name = null;
  for (const beat of beats) {
    while (cursor < chordEvents.length && chordEvents[cursor].time <= beat + 1e-6) {
      name = chordEvents[cursor].name;
      cursor += 1;
    }
    if (name && name !== prev) {
      out.push({ time: beat, name });
      prev = name;
    }
  }
  return out;
}

export function upcomingChords(events, t, count = 3) {
  const upcoming = [];
  for (const event of events) {
    if (event.time > t) {
      upcoming.push(event);
      if (upcoming.length >= count) break;
    }
  }
  return upcoming;
}

export function currentChord(events, t) {
  let current = null;
  for (const event of events) {
    if (event.time <= t) current = event;
    else break;
  }
  return current;
}

// Colores neón por cuerda para la tablatura (grave a aguda); configurables
// desde el panel de Ajustes vía el nodo fe:config/tablature.
const DEFAULT_STRING_COLORS = ["#b78aff", "#5ec8ff", "#6ef58c", "#ffe066", "#ffb347", "#ff5e7a"];

export function drawGuitarTutorial(
  canvas, notes, bassNotes, chordEvents, t, labels, beatPulse = 0, beats = [], options = {},
) {
  const STRING_COLORS = options.stringColors ?? DEFAULT_STRING_COLORS;
  const tabFont = options.fontSize ?? 11;
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  // ----- acorde actual + carril de próximos acordes que avanza de derecha a
  // izquierda (como la tablatura), para ver con antelación lo que viene.
  // Trazabilidad: REQ-F-05.
  const current = currentChord(chordEvents, t);
  ctx.font = "bold 17px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#ffb347";
  ctx.fillText(`${labels.chord}: ${current ? current.name : "—"}`, 12, 26);

  {
    const laneLeft = 150;
    const laneWidth = width - laneLeft - 14;
    const laneY = 8;
    const laneHeight = 22;
    const windowAfter = 6.0;
    const chordToX = (time) => laneLeft + 14 + ((time - t) / windowAfter) * (laneWidth - 28);

    ctx.fillStyle = "rgba(16, 18, 30, 0.85)";
    ctx.beginPath();
    ctx.roundRect(laneLeft, laneY, laneWidth, laneHeight, 6);
    ctx.fill();
    // Marcador de "ahora" a la izquierda del carril.
    ctx.strokeStyle = "rgba(255, 179, 71, 0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(laneLeft + 14, laneY + 1);
    ctx.lineTo(laneLeft + 14, laneY + laneHeight - 1);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.font = "bold 12px 'Segoe UI', sans-serif";
    for (const event of chordEvents) {
      if (event.time < t - 0.4) continue;
      if (event.time > t + windowAfter) break;
      const x = chordToX(Math.max(event.time, t));
      const hitting = event.time <= t + 0.12;
      if (hitting) {
        ctx.fillStyle = "#ffb347";
        ctx.beginPath();
        ctx.roundRect(x - 13, laneY + 2, 26, laneHeight - 4, 5);
        ctx.fill();
        ctx.fillStyle = "#10131a";
      } else {
        const closeness = Math.max(0.25, 1 - (event.time - t) / windowAfter);
        ctx.fillStyle = `rgba(255, 179, 71, ${closeness})`;
      }
      ctx.fillText(event.name, x, laneY + laneHeight - 7);
    }
    ctx.textAlign = "left";
  }

  // ----- mástil de frente: cuerda grave abajo, como en los tutoriales
  const tabAreaWidth = Math.max(0, width - 480); // tablatura a la derecha
  const left = 34;
  const top = 44;
  const boardWidth = width - tabAreaWidth - left - 24;
  const boardHeight = height - top - 16;
  const stringGap = boardHeight / (TUNING.length - 1);
  const fretGap = boardWidth / FRETS;

  ctx.fillStyle = "#3a2a1a";
  ctx.fillRect(left, top - 6, boardWidth, boardHeight + 12);

  // Trastes (la cejuela más gruesa) y marcadores de posición clásicos.
  for (let fret = 0; fret <= FRETS; fret += 1) {
    const x = left + fret * fretGap;
    ctx.strokeStyle = fret === 0 ? "#e8e6e3" : "#8d93a0";
    ctx.lineWidth = fret === 0 ? 4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, top - 6);
    ctx.lineTo(x, top + boardHeight + 6);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(232, 230, 227, 0.25)";
  for (const marker of [3, 5, 7, 9, 12]) {
    const x = left + (marker - 0.5) * fretGap;
    const y = top + boardHeight / 2;
    if (marker === 12) {
      ctx.beginPath();
      ctx.arc(x, y - stringGap, 4, 0, Math.PI * 2);
      ctx.arc(x, y + stringGap, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cuerdas (grave abajo) y sus nombres.
  for (let string = 0; string < TUNING.length; string += 1) {
    const y = top + boardHeight - string * stringGap;
    ctx.strokeStyle = "#cfd2d8";
    ctx.lineWidth = 2.2 - string * 0.25;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + boardWidth, y);
    ctx.stroke();
    ctx.fillStyle = "#9aa0a6";
    ctx.font = "11px 'Segoe UI', sans-serif";
    ctx.fillText(STRING_NAMES[string], 12, y + 4);
  }

  const dotAt = (position, style) => {
    const x = position.fret === 0 ? left - 12 : left + (position.fret - 0.5) * fretGap;
    const y = top + boardHeight - position.string * stringGap;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    if (style.fill) {
      ctx.fillStyle = style.color;
      ctx.fill();
      ctx.fillStyle = "#10131a";
      ctx.font = "bold 10px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(position.fret), x, y + 3.5);
      ctx.textAlign = "left";
    } else {
      ctx.globalAlpha = style.alpha;
      ctx.strokeStyle = style.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  };

  // Notas próximas (huecas, más tenues cuanto más lejanas) y nota actual (sólida).
  let activeNote = null;
  for (const note of notes ?? []) {
    if (note.end < t) continue;
    if (note.start > t + LOOKAHEAD_S) break;
    const position = midiToFretPosition(note.midi);
    if (!position) continue;
    if (note.start <= t && t < note.end) {
      activeNote = note;
    } else {
      const distance = (note.start - t) / LOOKAHEAD_S;
      dotAt(position, { fill: false, color: "#ffb347", alpha: 0.85 - distance * 0.6 });
    }
  }
  if (activeNote) {
    const position = midiToFretPosition(activeNote.midi);
    dotAt(position, { fill: true, color: "#ffb347" });
    ctx.fillStyle = "#ffb347";
    ctx.font = "bold 13px 'Segoe UI', sans-serif";
    ctx.fillText(activeNote.name, left + boardWidth - 30, 24);
  }

  // ----- TAB doble: a la izquierda Lead Guitar, a la derecha el Bajo (mismo
  // formato de juego de ritmo). Trazabilidad: REQ-F-04, REQ-F-05.
  if (tabAreaWidth > 120) {
    const regionLeft = left + boardWidth + 30;
    const regionRight = width - 12;
    const gap = 22;
    const half = (regionRight - regionLeft - gap) / 2;
    drawTabLane(ctx, {
      x: regionLeft, w: half, top, height: boardHeight, t,
      notes, tuning: TUNING, stringNames: STRING_NAMES, stringColors: STRING_COLORS,
      beats, beatPulse, tabFont, title: "LEAD GUITAR",
    });
    drawTabLane(ctx, {
      x: regionLeft + half + gap, w: half, top, height: boardHeight, t,
      notes: bassNotes, tuning: BASS_TUNING, stringNames: BASS_NAMES, stringColors: BASS_COLORS,
      beats, beatPulse, tabFont, title: "BAJO",
    });
  }
}

// Panel vertical de acordes del bajo: el acorde que suena en grande y los
// siguientes en cola con cuenta atrás (formato A, B, C…).
// Trazabilidad: REQ-F-05 (acordes del bajo anticipados).
export function drawBassChordPanel(canvas, chordEvents, t, labels) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(10, 12, 18, 0.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 10);
  ctx.fill();

  ctx.fillStyle = "#6db5e8";
  ctx.font = "bold 12px 'Segoe UI', sans-serif";
  ctx.fillText(labels.bassChords, 12, 20);

  const current = currentChord(chordEvents, t);
  ctx.textAlign = "center";
  ctx.fillStyle = "#7ee8fa";
  ctx.font = "bold 56px 'Segoe UI', sans-serif";
  ctx.fillText(current ? current.name : "—", width / 2, 78);

  const next = upcomingChords(chordEvents, t, 4);
  ctx.font = "14px 'Segoe UI', sans-serif";
  next.forEach((event, index) => {
    const alpha = 0.85 - index * 0.17;
    ctx.fillStyle = `rgba(154, 197, 232, ${alpha})`;
    ctx.fillText(
      `${event.name}  ·  ${(event.time - t).toFixed(1)}s`,
      width / 2,
      102 + index * 19,
    );
  });
  ctx.textAlign = "left";
}
