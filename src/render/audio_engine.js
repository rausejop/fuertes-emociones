// Motor de reproducción Web Audio: 7 stems sincronizados con ganancia por pista.
// El reloj de la escena ES el reloj de audio (AudioContext.currentTime), de modo
// que toda la animación 3D queda anclada a la reproducción real.
// Trazabilidad: REQ-F-01 (pistas aisladas), REQ-NF-02 (volumen en caliente),
// REQ-NF-03 (baja latencia, reloj de audio).

// Deriva las 3 frecuencias de centro del EQ (graves/medios/agudos) del rango
// REAL del instrumento (detección espectral): el low shelf cerca del extremo
// grave, el peaking en el centroide (donde está la energía) y el high shelf
// cerca del extremo agudo, garantizando low < mid < high. Así cada banda del
// ecualizador actúa dentro del rango propio del instrumento (EQ adaptativa).
// Trazabilidad: REQ-F-10 (EQ por instrumento), REQ-NF-02.
export function eqBandsFromProfile(profile) {
  if (!profile) return null;
  const low = Math.max(40, Math.min(profile.low ?? 250, 1000));
  const high = Math.max(1500, Math.min(profile.high ?? 4000, 14000));
  let mid = profile.centroid ?? Math.sqrt(low * high);
  mid = Math.max(low * 1.5, Math.min(mid, high * 0.7));
  if (!(mid > low && mid < high)) mid = Math.sqrt(low * high);
  return { low: Math.round(low), mid: Math.round(mid), high: Math.round(high) };
}

// Ventana de Hann para el solapamiento.
function hannWindow(size) {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  return window;
}

// Time-stretch por solapamiento-suma (OLA): estira un canal por `factor`
// (>1 = más largo = más lento) CONSERVANDO EL TONO. La posición de análisis
// avanza a `synHop/factor` y la de síntesis a `synHop`, con ventana de Hann y
// normalización. Es la base del WSOLA (sin la búsqueda de correlación, que sería
// más limpia pero costosa); suficiente para ralentizar y practicar sin alterar
// la afinación. Trazabilidad: REQ-F-10 (práctica), ROADMAP (time-stretch).
function olaStretch(input, factor) {
  const frame = 2048;
  const synHop = frame >> 2; // 512 (75 % de solapamiento)
  const anaHop = synHop / factor;
  const window = hannWindow(frame);
  const finalLen = Math.round(input.length * factor);
  const out = new Float32Array(finalLen + frame);
  const norm = new Float32Array(finalLen + frame);
  let ana = 0;
  let syn = 0;
  while (ana + frame < input.length && syn + frame < out.length) {
    const base = ana | 0;
    for (let i = 0; i < frame; i += 1) {
      out[syn + i] += input[base + i] * window[i];
      norm[syn + i] += window[i];
    }
    ana += anaHop;
    syn += synHop;
  }
  const result = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i += 1) result[i] = norm[i] > 1e-6 ? out[i] / norm[i] : 0;
  return result;
}

// Estira un AudioBuffer completo (todos sus canales) conservando el tono.
function timeStretchBuffer(context, buffer, factor) {
  const out = context.createBuffer(
    buffer.numberOfChannels,
    Math.round(buffer.length * factor),
    buffer.sampleRate,
  );
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    out.copyToChannel(olaStretch(buffer.getChannelData(ch), factor), ch);
  }
  return out;
}

export class AudioEngine {
  constructor(instruments) {
    this.instruments = instruments;
    this.context = null;
    this.master = null;
    this.buffers = new Map();
    this.gains = new Map();
    this.filters = new Map(); // instrumento -> { low, mid, high } (EQ 3 bandas)
    this.analysers = new Map(); // instrumento -> AnalyserNode (espectro en vivo)
    this.trackState = new Map(); // instrumento -> { volume, muted }
    this.sources = [];
    this.playing = false;
    this.offset = 0;
    this.startedAt = 0;
    this.rate = 1.0; // velocidad global con cambio de tono (BPM editable)
    this.speed = 1.0; // velocidad de práctica SIN cambiar el tono (time-stretch)
    this.stretched = new Map(); // instrumento -> buffer estirado para `speed`≠1
    this.loop = null; // bucle A–B de práctica: { start, end } en segundos
  }

  // Define el bucle A–B (segundos de pista original) para repetir un pasaje.
  setLoop(start, end) {
    if (end - start < 0.2) return;
    this.loop = { start: Math.max(0, start), end };
  }

  clearLoop() {
    this.loop = null;
  }

  // Crea el contexto y la cadena de mezcla/EQ una sola vez (sin canción).
  init() {
    if (this.context) return;
    this.context = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.context.createGain();
    this.master.connect(this.context.destination);
    for (const instrument of this.instruments) {
      const gain = this.context.createGain();
      gain.connect(this.master);
      this.gains.set(instrument, gain);
      // Analizador FFT por canal (toma del gain, post-EQ): espectro EN VIVO del
      // mezclador. Trazabilidad: REQ-F-10 (mezclador), REQ-NF-03 (tiempo real).
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      gain.connect(analyser);
      this.analysers.set(instrument, analyser);
      // Cadena de ecualización profesional por canal: low shelf 250 Hz,
      // campana 1 kHz y high shelf 4 kHz, antes del fader (REQ-F-10/NF-02).
      const low = this.context.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 250;
      const mid = this.context.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;
      const high = this.context.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 4000;
      low.connect(mid);
      mid.connect(high);
      high.connect(gain);
      this.filters.set(instrument, { low, mid, high });
      this.trackState.set(instrument, { volume: 1, muted: false });
    }
  }

  // Carga (o recarga) las pistas de una canción concreta de la biblioteca.
  async loadSong(songId, onProgress) {
    this.init();
    this.pause();
    this.offset = 0;
    this.speed = 1.0; // cada canción arranca a velocidad normal
    this.stretched.clear();
    this.buffers.clear();
    let loaded = 0;
    for (const instrument of this.instruments) {
      try {
        const response = await fetch(
          `/api/songs/${encodeURIComponent(songId)}/stems/${instrument}.wav`,
        );
        if (response.ok) {
          const data = await response.arrayBuffer();
          this.buffers.set(instrument, await this.context.decodeAudioData(data));
        } else {
          console.warn(`stem no disponible: ${instrument}`);
        }
      } catch (error) {
        console.warn(`fallo cargando stem ${instrument}:`, error);
      }
      loaded += 1;
      if (onProgress) onProgress(loaded, this.instruments.length, instrument);
    }
  }

  get duration() {
    let max = 0;
    for (const buffer of this.buffers.values()) max = Math.max(max, buffer.duration);
    return max;
  }

  // Posición en segundos DE LA PISTA ORIGINAL: con rate != 1 el reloj avanza
  // escalado, de modo que toda la sincronía visual sigue siendo válida.
  get time() {
    if (!this.context) return 0;
    // Tiempo de PISTA ORIGINAL: con time-stretch (`speed`<1) el buffer es más
    // largo, así que el tiempo original avanza escalado por rate*speed.
    return this.playing
      ? this.offset + (this.context.currentTime - this.startedAt) * this.rate * this.speed
      : this.offset;
  }

  play() {
    if (!this.context || this.playing || this.buffers.size === 0) return;
    this.context.resume();
    const startAt = this.context.currentTime + 0.05;
    // Con time-stretch suenan los buffers estirados; el offset (tiempo original)
    // se mapea a la posición del buffer dividiendo por `speed`.
    const active = this.speed !== 1 && this.stretched.size ? this.stretched : this.buffers;
    this.sources = [];
    for (const [instrument, buffer] of active) {
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this.rate;
      source.connect(this.filters.get(instrument).low);
      source.start(startAt, Math.min(this.offset / this.speed, buffer.duration));
      this.sources.push(source);
    }
    this.startedAt = startAt;
    this.playing = true;
  }

  // Velocidad de práctica SIN cambiar el tono (time-stretch). 1 = normal;
  // <1 ralentiza. Re-renderiza los stems estirados con WSOLA en un Web Worker
  // (no congela la UI) y reanuda en la misma posición. Es asíncrono.
  // Trazabilidad: REQ-F-10 (herramienta didáctica).
  async setSpeed(speed) {
    const clamped = Math.max(0.5, Math.min(speed, 1));
    if (Math.abs(clamped - this.speed) < 0.001 || !this.context) return;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.speed = clamped;
    this.stretched.clear();
    if (clamped !== 1) {
      await this._renderStretched(1 / clamped);
    }
    if (wasPlaying) this.play();
  }

  // Genera los buffers estirados. WSOLA en Web Worker si está disponible;
  // si no, OLA síncrono (fallback). `factor` = 1/speed (buffer más largo).
  _renderStretched(factor) {
    if (typeof Worker === "undefined") {
      for (const [instrument, buffer] of this.buffers) {
        this.stretched.set(instrument, timeStretchBuffer(this.context, buffer, factor));
      }
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      if (!this._worker) this._worker = new Worker("/wsola_worker.js");
      const worker = this._worker;
      const jobs = [...this.buffers.entries()];
      if (!jobs.length) { resolve(); return; }
      let done = 0;
      const onMessage = (event) => {
        const { instrument, channels, sampleRate, length } = event.data;
        if (length > 0) {
          const buffer = this.context.createBuffer(channels.length, length, sampleRate);
          channels.forEach((channel, i) => buffer.copyToChannel(channel, i));
          this.stretched.set(instrument, buffer);
        }
        done += 1;
        if (done === jobs.length) { worker.removeEventListener("message", onMessage); resolve(); }
      };
      worker.addEventListener("message", onMessage);
      for (const [instrument, buffer] of jobs) {
        // Copias (.slice) para poder transferirlas sin detachar los originales.
        const channels = [];
        for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c).slice());
        worker.postMessage(
          { instrument, channels, factor, sampleRate: buffer.sampleRate },
          channels.map((channel) => channel.buffer),
        );
      }
    });
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.time;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* ya parado */
      }
    }
    this.sources = [];
    this.playing = false;
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  // Cambia la velocidad global (acelera/ralentiza TODO, BPM editable).
  setRate(rate) {
    const clamped = Math.max(0.25, Math.min(rate, 2.5));
    if (Math.abs(clamped - this.rate) < 0.001) return;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.rate = clamped;
    if (wasPlaying) this.play();
  }

  // Salta a un instante (transporte): mantiene el estado de reproducción.
  seek(seconds) {
    const target = Math.max(0, Math.min(seconds, this.duration || 0));
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.offset = target;
    if (wasPlaying) this.play();
  }

  // EQ ADAPTATIVA: centra las 3 bandas del ecualizador de un stem en su rango
  // de frecuencias detectado (fe:SpectralProfile). No cambia las ganancias
  // (esas las maneja el mezclador), solo DÓNDE actúa cada banda.
  // Trazabilidad: REQ-F-10.
  applySpectrum(instrument, profile) {
    const eq = this.filters.get(instrument);
    const bands = eqBandsFromProfile(profile);
    if (!eq || !bands) return;
    eq.low.frequency.value = bands.low;
    eq.mid.frequency.value = bands.mid;
    eq.high.frequency.value = bands.high;
  }

  // Energía EN VIVO por banda (8 bandas como BAND_EDGES_HZ) de un stem, leída de
  // su analizador FFT. Devuelve valores 0..1 o null si no hay audio.
  frequencyBands(instrument) {
    const analyser = this.analysers.get(instrument);
    if (!analyser || !this.context) return null;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const nyquist = this.context.sampleRate / 2;
    const edges = [0, 120, 250, 500, 1000, 2000, 4000, 8000, 11025];
    const bands = [];
    for (let b = 0; b < edges.length - 1; b += 1) {
      const lo = Math.floor((edges[b] / nyquist) * data.length);
      const hi = Math.min(data.length, Math.ceil((edges[b + 1] / nyquist) * data.length));
      let sum = 0;
      let count = 0;
      for (let i = lo; i < hi; i += 1) { sum += data[i]; count += 1; }
      bands.push(count ? sum / count / 255 : 0);
    }
    return bands;
  }

  // Aplica en caliente el estado completo de un nodo fe:AudioTrack:
  // volumen, mute y las tres bandas de EQ (REQ-NF-02, REQ-F-10).
  applyTrackNode(node) {
    const instrument = node["fe:instrument"];
    const state = this.trackState.get(instrument);
    if (!state) return;
    if (typeof node["fe:volume"] === "number") state.volume = node["fe:volume"];
    if (typeof node["fe:muted"] === "boolean") state.muted = node["fe:muted"];
    const gain = this.gains.get(instrument);
    if (gain) gain.gain.value = state.muted ? 0 : state.volume;
    const eq = this.filters.get(instrument);
    if (eq) {
      if (typeof node["fe:eqLowDb"] === "number") eq.low.gain.value = node["fe:eqLowDb"];
      if (typeof node["fe:eqMidDb"] === "number") eq.mid.gain.value = node["fe:eqMidDb"];
      if (typeof node["fe:eqHighDb"] === "number") eq.high.gain.value = node["fe:eqHighDb"];
    }
  }

  tick() {
    if (!this.playing) return;
    // Bucle A–B de práctica: al llegar a B, vuelve a A sin parar.
    if (this.loop && this.time >= this.loop.end) {
      this.seek(this.loop.start);
      return;
    }
    // Fin de canción: vuelve al inicio en pausa y avisa (avance de setlist).
    if (this.duration > 0 && this.time >= this.duration) {
      this.pause();
      this.offset = 0;
      if (this.onEnded) this.onEnded();
    }
  }
}
