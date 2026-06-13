// Metrónomo de práctica: programa un clic en cada pulso real de la canción
// (rejilla de beats del análisis), con acento en el primer tiempo de cada
// compás (cada 4 pulsos). Usa un planificador con lookahead anclado al reloj de
// audio para una temporización precisa, y expone el último beat para el destello
// visual. Didáctico: marca el tempo mientras practicas.
// Trazabilidad: REQ-F-06 (ritmo), REQ-NF-03 (baja latencia de audio).

export class Metronome {
  constructor(audio) {
    this.audio = audio;
    this.enabled = false;
    this.lastScheduled = -1; // tiempo (original-s) hasta el que ya se programó
    this.prevT = null; // t del frame anterior (para detectar saltos hacia atrás)
    this.lastBeatIndex = -1; // último pulso sonado (para el destello)
  }

  toggle() {
    this.enabled = !this.enabled;
    this.lastScheduled = -1;
    this.prevT = null;
    return this.enabled;
  }

  // Programa los clics de los pulsos próximos. Se llama cada frame del bucle.
  tick(beats) {
    if (!this.enabled || !this.audio.playing || !this.audio.context || !beats.length) return;
    const t = this.audio.time;
    const lookahead = 0.3; // programa 300 ms por delante
    // Solo se reprograma si el reloj retrocede (seek o bucle A–B). En marcha
    // normal lastScheduled va por delante de t, así que NO debe reiniciarse.
    if (this.prevT != null && t < this.prevT - 0.05) this.lastScheduled = t;
    this.prevT = t;
    const from = Math.max(this.lastScheduled, t - 0.05);
    const until = t + lookahead;
    for (let i = 0; i < beats.length; i += 1) {
      const beat = beats[i];
      if (beat <= from) continue;
      if (beat > until) break;
      const when = this.audio.startedAt + (beat - this.audio.offset) / this.audio.rate;
      if (when >= this.audio.context.currentTime) this._click(when, i % 4 === 0);
    }
    this.lastScheduled = until;
  }

  // Pulso actual (0..1, decae) para el destello visual del metrónomo.
  flash(beats, t) {
    if (!beats.length) return 0;
    let idx = -1;
    for (let i = 0; i < beats.length; i += 1) {
      if (beats[i] <= t) idx = i;
      else break;
    }
    if (idx < 0) return 0;
    this.lastBeatIndex = idx;
    return Math.exp(-(t - beats[idx]) * 8);
  }

  _click(when, accent) {
    const ctx = this.audio.context;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = accent ? 1600 : 1000;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.45 : 0.28, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(gain).connect(ctx.destination); // independiente del mezclador
    osc.start(when);
    osc.stop(when + 0.06);
  }
}
