// Web Worker de WSOLA (Waveform Similarity Overlap-Add): time-stretch que
// conserva el tono Y alinea cada frame por correlación de forma de onda con la
// continuación natural del frame anterior, reduciendo los artefactos del OLA
// simple. Corre fuera del hilo principal (no congela la UI) y devuelve los
// canales estirados por transferencia (zero-copy).
// Trazabilidad: REQ-F-10 (práctica didáctica, ralentizar sin cambiar el tono).

function hann(size) {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  return window;
}

// Busca, alrededor de `center`, el desplazamiento que mejor casa (correlación
// normalizada) el segmento de entrada con la continuación natural `refStart`.
function bestOffset(x, refStart, center, tolerance, length) {
  if (refStart < 0 || refStart + length >= x.length) return center;
  let best = center;
  let bestScore = -Infinity;
  for (let delta = -tolerance; delta <= tolerance; delta += 1) {
    const a = center + delta;
    if (a < 0 || a + length >= x.length) continue;
    let dot = 0;
    let energy = 0;
    for (let k = 0; k < length; k += 2) {
      const value = x[a + k];
      dot += value * x[refStart + k];
      energy += value * value;
    }
    const score = dot / Math.sqrt(energy + 1e-9);
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

function wsola(input, factor) {
  const frame = 2048;
  const synHop = 512; // 75 % de solapamiento
  const tolerance = 120; // ± búsqueda de correlación (muestras)
  const corrLen = 384; // región de correlación (coste acotado)
  const window = hann(frame);
  const anaHop = synHop / factor;
  const outLen = Math.round(input.length * factor);
  const out = new Float32Array(outLen + frame);
  const norm = new Float32Array(outLen + frame);
  let synPos = 0;
  let anaIdeal = 0;
  let prevTail = 0;
  let first = true;
  while (synPos + frame < out.length && anaIdeal + frame < input.length) {
    const center = Math.round(anaIdeal);
    const anaStart = first ? center : bestOffset(input, prevTail, center, tolerance, corrLen);
    first = false;
    for (let i = 0; i < frame; i += 1) {
      const s = anaStart + i;
      if (s >= 0 && s < input.length) {
        out[synPos + i] += input[s] * window[i];
        norm[synPos + i] += window[i];
      }
    }
    prevTail = anaStart + synHop; // continuación natural del frame copiado
    anaIdeal += anaHop;
    synPos += synHop;
  }
  const result = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) result[i] = norm[i] > 1e-6 ? out[i] / norm[i] : 0;
  return result;
}

self.onmessage = (event) => {
  const { instrument, channels, factor, sampleRate } = event.data;
  const stretched = channels.map((channel) => wsola(channel, factor));
  const length = stretched.length ? stretched[0].length : 0;
  self.postMessage(
    { instrument, channels: stretched, sampleRate, length },
    stretched.map((channel) => channel.buffer),
  );
};
