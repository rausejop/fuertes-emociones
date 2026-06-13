// Framework genérico de CANALES ORQUESTALES FUNCIONALES.
//
// Dos verdades convergen en el mismo principio: (1) la teoría de orquestación
// (Piston, Adler, Rimsky-Korsakov) lee una orquesta de decenas de músicos como
// 3–6 CANALES FUNCIONALES —melódico, contrapunto, armónico, bajo, y los
// complementarios color y enlace—, no como decenas de pistas; (2) el «Wall of
// Sound» de Phil Spector se grababa físicamente en SOLO 3 canales de una Ampex
// 350 (base instrumental / voces / cuerdas) y se reducía a mono. En ambos casos
// decenas de fuentes se funden en pocos canales bien definidos.
//
// Los 6 canales funcionales son FIJOS y SE VEN SIEMPRE (en el mezclador y en la
// partitura de orquesta), aunque alguno quede vacío en una canción. Lo que cada
// canción declara en su grafo (`fe:channelMap`) es solo el MAPEO de qué stems
// separados (los que produce Demucs) alimentan cada canal funcional; lo no
// declarado usa los stems por defecto del canal. Nada hardcodeado por canción:
// el marco (los 6 canales) es común; cada canción solo aporta su mapeo. Una
// canción mete los violines en el contrapunto; otra, la guitarra solista: el
// mismo framework sirve para ambas, y el oyente siempre lee los mismos 6 planos.
//
// Trazabilidad: REQ-F-03 (partitura de orquesta), REQ-F-09 (por canción),
// REQ-NF-01 (estado 100% JSON-LD).

// Canales por defecto (canción sin `fe:channelMap`): los 6 funcionales de la
// teoría, con su agrupación estándar de los 7 stems. Cada canal trae sus stems
// fuente, su clave (treble/bass/percussion/envelope) y su color.
export const ORCHESTRAL_CHANNELS_DEFAULT = [
  { id: "melodico", es: "Melódico", en: "Melody", clef: "treble", color: "#7ee8fa", stems: ["vocals"] },
  { id: "contrapunto", es: "Contrapunto", en: "Counter-melody", clef: "treble", color: "#ffb347", stems: ["guitar"] },
  { id: "armonico", es: "Armónico", en: "Harmony", clef: "treble", color: "#2ee6a8", stems: ["piano", "winds"] },
  { id: "bajo", es: "Bajo", en: "Bass", clef: "bass", color: "#6db5e8", stems: ["bass"] },
  { id: "color", es: "Color", en: "Color / FX", clef: "percussion", color: "#a07ad1", stems: ["drums"] },
  { id: "enlace", es: "Enlace", en: "Bridge", clef: "envelope", color: "#8d93a0", stems: ["others"] },
];

// Resuelve los 6 canales funcionales para una canción. SIEMPRE devuelve los 6
// (deben verse siempre, en mezclador y partitura), aunque alguno quede vacío.
// `channelMap` es un mapa por canción {id: [stems]} que reasigna qué stems
// alimentan cada canal funcional; lo no declarado usa los stems por defecto del
// canal. El resultado alimenta tanto la partitura de orquesta como el mezclador.
export function resolveChannels(channelMap, _analysis) {
  const map = channelMap && typeof channelMap === "object" ? channelMap : {};
  return ORCHESTRAL_CHANNELS_DEFAULT.map((channel) => ({
    ...channel,
    stems: Array.isArray(map[channel.id]) && map[channel.id].length ? map[channel.id] : channel.stems,
  }));
}

// Altura del canvas de partitura para `count` canales (dimensionado del widget).
export function maxChannels() {
  return ORCHESTRAL_CHANNELS_DEFAULT.length;
}
