// Utilidades de armonía: parseo de acordes, notas de escala, tonos de acorde y
// grados (números romanos) respecto a la tonalidad. Alimenta el mástil (acorde +
// escala resaltados) y el carrusel (grado I/IV/V/vi…).
// Trazabilidad: REQ-F-05 (lectura armónica didáctica).

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_PC = {
  C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11,
};
const SCALE_INTERVALS = { maj: [0, 2, 4, 5, 7, 9, 11], min: [0, 2, 3, 5, 7, 8, 10] };
const CHORD_INTERVALS = {
  maj: [0, 4, 7], min: [0, 3, 7],
  dom7: [0, 4, 7, 10], min7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
};
// Número romano por intervalo (0..11) respecto a la tónica.
const ROMAN = ["I", "bII", "II", "bIII", "III", "IV", "bV", "V", "bVI", "VI", "bVII", "VII"];

// Separa un nombre ("G", "Am", "G7", "Cmaj7", "F#m7") en raíz y calidad.
export function parseChordName(name) {
  const match = /^([A-G]#?)(.*)$/.exec(name ?? "");
  if (!match) return null;
  const rootName = match[1];
  const suffix = match[2];
  const quality =
    suffix === "" ? "maj"
      : suffix === "m" ? "min"
        : suffix === "7" ? "dom7"
          : suffix === "m7" ? "min7"
            : suffix === "maj7" ? "maj7"
              : "maj";
  return { rootPc: NOTE_PC[rootName], rootName, quality };
}

// Clases de altura de la escala de la tonalidad (mayor o menor natural).
export function scalePitchClasses(root, mode) {
  const set = new Set();
  for (const interval of SCALE_INTERVALS[mode] ?? SCALE_INTERVALS.maj) set.add((root + interval) % 12);
  return set;
}

// Clases de altura de un acorde (tríada o séptima).
export function chordTones(rootPc, quality) {
  const set = new Set();
  for (const interval of CHORD_INTERVALS[quality] ?? CHORD_INTERVALS.maj) set.add((rootPc + interval) % 12);
  return set;
}

// Grado (número romano) de un acorde respecto a la tonalidad. La cifra viene del
// intervalo; las mayúsculas/minúsculas, de la calidad real (mayor=MAY, menor=min);
// las séptimas añaden el sufijo.
export function chordDegree(keyRoot, chordRootPc, quality) {
  const interval = ((chordRootPc - keyRoot) % 12 + 12) % 12;
  let roman = ROMAN[interval];
  if (quality === "min" || quality === "min7") roman = roman.toLowerCase();
  if (quality === "dom7" || quality === "min7") roman += "7";
  else if (quality === "maj7") roman += "maj7";
  return roman;
}

// Acorde activo de una progresión en el instante t (con un pequeño margen).
export function currentChordAt(chords, t) {
  let current = null;
  for (const chord of chords ?? []) {
    if (chord.start <= t && t < chord.end + 0.3) current = chord;
    else if (chord.start > t) break;
  }
  return current;
}
