// Aplausos entre canciones. Usa una grabación REAL de aplausos de Wikimedia
// Commons (Applause_i.ogg, licencia libre), servida en local; si por lo que
// fuera no carga, cae a un aplauso SINTETIZADO con Web Audio (sin dependencias).
// Todo local y gratuito. Trazabilidad: REQ-F-09 (concierto realista).

const APPLAUSE_URL = "/applause.ogg";
let cachedBytes = null; // ArrayBuffer del .ogg (se descarga una vez)
let cachedBuffer = null; // AudioBuffer decodificado
let cachedCtx = null;

async function loadApplauseBuffer(ctx) {
  if (cachedBuffer && cachedCtx === ctx) return cachedBuffer;
  if (!cachedBytes) {
    const response = await fetch(APPLAUSE_URL);
    if (!response.ok) throw new Error(`applause.ogg: ${response.status}`);
    cachedBytes = await response.arrayBuffer();
  }
  // decodeAudioData "detacha" el buffer: se pasa una copia para poder reusarlo.
  cachedBuffer = await ctx.decodeAudioData(cachedBytes.slice(0));
  cachedCtx = ctx;
  return cachedBuffer;
}

// Reproduce los aplausos por `ctx.destination`. Devuelve una promesa que se
// resuelve al terminar (para encadenar la siguiente canción).
export async function playApplause(ctx, duration = 4) {
  if (!ctx) return;
  try {
    ctx.resume?.();
  } catch {
    /* contexto ya activo */
  }
  try {
    const buffer = await loadApplauseBuffer(ctx);
    const now = ctx.currentTime + 0.05;
    const playFor = Math.min(buffer.duration, Math.max(2, duration));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.9, now + 0.3);
    gain.gain.setValueAtTime(0.9, now + playFor - 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + playFor); // fundido de salida
    source.connect(gain).connect(ctx.destination);
    source.start(now);
    source.stop(now + playFor + 0.05);
    await new Promise((resolve) => setTimeout(resolve, playFor * 1000));
  } catch {
    await synthApplause(ctx, duration); // fallback sin red
  }
}

// ----- Fallback sintetizado (ruido filtrado + palmadas) -----

function noiseBuffer(ctx, seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function synthApplause(ctx, duration = 4) {
  const now = ctx.currentTime + 0.05;
  const attack = Math.min(0.5, duration * 0.2);
  const release = Math.min(1.0, duration * 0.25);
  const master = ctx.createGain();
  master.connect(ctx.destination);
  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(0.5, now + attack);
  master.gain.setValueAtTime(0.5, now + duration - release);
  master.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  const bed = ctx.createBufferSource();
  bed.buffer = noiseBuffer(ctx, duration + 0.3);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 2200;
  band.Q.value = 0.5;
  bed.connect(band).connect(master);
  bed.start(now);
  bed.stop(now + duration + 0.2);

  const clap = noiseBuffer(ctx, 0.04);
  const claps = Math.floor(duration * 24);
  const clapWindow = Math.max(0.1, duration - 0.4);
  for (let i = 0; i < claps; i += 1) {
    const when = now + 0.1 + Math.random() * clapWindow;
    const src = ctx.createBufferSource();
    src.buffer = clap;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1500;
    const gain = ctx.createGain();
    const peak = 0.12 + Math.random() * 0.16;
    gain.gain.setValueAtTime(peak, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    src.connect(hp).connect(gain).connect(master);
    src.start(when);
    src.stop(when + 0.06);
  }
  return new Promise((resolve) => setTimeout(resolve, duration * 1000));
}
