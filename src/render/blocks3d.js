// Editor de BLOQUES (low-code / no-code) — secuenciador de pasos 2D.
//
// Sustituye al antiguo editor 3D orbitable (poco intuitivo) por una REJILLA DE
// PASOS clara: eliges un instrumento (pestañas), y enciendes/apagas notas
// pulsando celdas (filas = altura, columnas = pasos del compás). Con el ratón,
// sin escribir código. De la rejilla editada se GENERA código Sonic Pi en forma
// de BUILDING BLOCKS reutilizables (define + bucles), igual que el exportador.
// Se puede oír (Web Audio), ver el código, guardarlo y descargarlo.
//
// Trazabilidad: REQ-F-10 (editor low-code, código editable).

const SYNTHS = ["pretty_bell", "pluck", "fm", "piano", "prophet", "saw", "tb303", "dsaw"];
const LANE_TRACKS = ["vocals", "guitar", "bass", "piano", "winds"];
const DEFAULT_SYNTH = { vocals: "pretty_bell", guitar: "pluck", bass: "fm", piano: "piano", winds: "prophet" };
const LANE_LABEL = {
  vocals: "Voz", guitar: "Guitarra", bass: "Bajo", piano: "Piano", winds: "Vientos", drums: "Batería",
};
const LANE_COLOR = {
  vocals: "#7ee8fa", guitar: "#ffb347", bass: "#6db5e8",
  piano: "#2ee6a8", winds: "#e8c468", drums: "#a07ad1",
};
const WAVEFORM = {
  pretty_bell: "sine", pluck: "triangle", fm: "sine", piano: "triangle",
  prophet: "sawtooth", saw: "sawtooth", tb303: "square", dsaw: "sawtooth",
};
const DRUM_ROWS = [["kick", "Bombo"], ["snare", "Caja"], ["hihat", "Charles"]];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const STEP_BEAT = 0.5; // un paso = corchea
const STEPS_PER_BAR = 8;
const BARS_PER_PAGE = 4;
const BEATS_PER_BAR = 4;

const noteName = (midi) => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
const r3 = (x) => Math.round(x * 1000) / 1000;

// ---- Generación de código Sonic Pi en building blocks desde la rejilla. -----

function collapse(seq) {
  const out = [];
  let i = 0;
  while (i < seq.length) {
    let j = i;
    while (j < seq.length && seq[j] === seq[i]) j += 1;
    out.push([seq[i], j - i]);
    i = j;
  }
  return out;
}

function melodicBlocks(track, synth, cells) {
  // cells: Set("step:midi") → eventos {beat, midi}
  const events = [...cells].map((k) => {
    const [step, midi] = k.split(":").map(Number);
    return { beat: step * STEP_BEAT, midi };
  }).sort((a, b) => a.beat - b.beat || a.midi - b.midi);
  if (!events.length) return { defs: [], thread: [] };

  const bars = new Map();
  let maxBar = 0;
  for (const e of events) {
    const bar = Math.floor(e.beat / BEATS_PER_BAR);
    const off = r3(e.beat - bar * BEATS_PER_BAR);
    if (!bars.has(bar)) bars.set(bar, []);
    bars.get(bar).push({ off, midi: e.midi });
    maxBar = Math.max(maxBar, bar);
  }

  const defs = new Map(); // signature -> name
  const bodies = [];
  const seq = [];
  for (let bar = 0; bar <= maxBar; bar += 1) {
    const evs = (bars.get(bar) ?? []).slice().sort((a, b) => a.off - b.off || a.midi - b.midi);
    if (!evs.length) { seq.push("rest"); continue; }
    const root = evs[0].midi;
    const rel = evs.map((e) => [e.off, e.midi - root]);
    const sig = JSON.stringify(rel);
    if (!defs.has(sig)) {
      const name = `${track}_p${defs.size + 1}`;
      defs.set(sig, name);
      bodies.push([name, rel]);
    }
    seq.push(`call:${defs.get(sig)}:${root}`);
  }

  const defLines = [];
  for (const [name, rel] of bodies) {
    defLines.push(`define :${name} do |root, amp|`);
    let cursor = 0;
    for (const [off, relm] of rel) {
      if (off > cursor + 1e-6) { defLines.push(`  sleep ${r3(off - cursor)}`); cursor = off; }
      const sign = relm >= 0 ? "+" : "-";
      defLines.push(`  play root ${sign} ${Math.abs(relm)}, release: ${STEP_BEAT}, amp: amp`);
    }
    if (cursor < BEATS_PER_BAR - 1e-6) defLines.push(`  sleep ${r3(BEATS_PER_BAR - cursor)}`);
    defLines.push("end", "");
  }

  const thread = [`# --- ${track} ---`, "in_thread do", `  use_synth :${synth}`];
  for (const [op, count] of collapse(seq)) {
    if (op === "rest") { thread.push(`  sleep ${r3(BEATS_PER_BAR * count)}`); continue; }
    const [, name, root] = op.split(":");
    if (count > 1) {
      thread.push(`  ${count}.times do`, `    ${name} ${root}, 0.7`, "  end");
    } else {
      thread.push(`  ${name} ${root}, 0.7`);
    }
  }
  thread.push("end", "");
  return { defs: defLines, thread };
}

function drumBlocks(steps) {
  const beats = [...steps].map(Number).sort((a, b) => a - b).map((s) => s * STEP_BEAT);
  if (!beats.length) return { defs: [], thread: [] };
  const bars = new Map();
  let maxBar = 0;
  for (const b of beats) {
    const bar = Math.floor(b / BEATS_PER_BAR);
    const off = r3(b - bar * BEATS_PER_BAR);
    if (!bars.has(bar)) bars.set(bar, new Set());
    bars.get(bar).add(off);
    maxBar = Math.max(maxBar, bar);
  }
  const defs = new Map();
  const bodies = [];
  const seq = [];
  for (let bar = 0; bar <= maxBar; bar += 1) {
    const hits = [...(bars.get(bar) ?? [])].sort((a, b) => a - b);
    if (!hits.length) { seq.push("rest"); continue; }
    const sig = JSON.stringify(hits);
    if (!defs.has(sig)) {
      const name = `drums_p${defs.size + 1}`;
      defs.set(sig, name);
      bodies.push([name, hits]);
    }
    seq.push(`call:${defs.get(sig)}`);
  }
  const defLines = [];
  for (const [name, hits] of bodies) {
    defLines.push(`define :${name} do |amp|`);
    let cursor = 0;
    for (const off of hits) {
      if (off > cursor + 1e-6) { defLines.push(`  sleep ${r3(off - cursor)}`); cursor = off; }
      defLines.push("  sample :drum_snare_hard, amp: amp");
    }
    if (cursor < BEATS_PER_BAR - 1e-6) defLines.push(`  sleep ${r3(BEATS_PER_BAR - cursor)}`);
    defLines.push("end", "");
  }
  const thread = ["# --- drums ---", "in_thread do"];
  for (const [op, count] of collapse(seq)) {
    if (op === "rest") { thread.push(`  sleep ${r3(BEATS_PER_BAR * count)}`); continue; }
    const [, name] = op.split(":");
    if (count > 1) thread.push(`  ${count}.times do`, `    ${name} 0.8`, "  end");
    else thread.push(`  ${name} 0.8`);
  }
  thread.push("end", "");
  return { defs: defLines, thread };
}

function modelToSonicPi(model) {
  const header = [
    `# ${model.title || "cancion"} — editor de bloques (Fuertes Emociones)`,
    "# Patrones reutilizables (define) llamados en bucles desde cada instrumento.",
    `use_bpm ${Math.round(model.bpm * 100) / 100}`,
    "",
  ];
  let defs = [];
  let threads = [];
  for (const lane of model.lanes) {
    const { defs: d, thread } = melodicBlocks(lane.track, lane.synth, lane.cells);
    defs = defs.concat(d);
    threads = threads.concat(thread);
  }
  if (model.drumSteps && model.drumSteps.size) {
    const { defs: d, thread } = drumBlocks(model.drumSteps);
    defs = defs.concat(d);
    threads = threads.concat(thread);
  }
  if (defs.length) defs = ["# === Building blocks (patrones reutilizables) ==="].concat(defs);
  return header.concat(defs, threads).join("\n");
}

// ---- Construcción del modelo desde el análisis ------------------------------

function buildModel(analysis) {
  const lanes = [];
  for (const track of LANE_TRACKS) {
    const notes = analysis.notesByTrack.get(track) ?? [];
    if (!notes.length) continue;
    const cells = new Set();
    let min = 127;
    let max = 0;
    for (const n of notes) {
      const beat = (n.start * (analysis.tempo || 120)) / 60;
      const step = Math.round(beat / STEP_BEAT);
      cells.add(`${step}:${n.midi}`);
      min = Math.min(min, n.midi);
      max = Math.max(max, n.midi);
    }
    lanes.push({ track, synth: DEFAULT_SYNTH[track], cells, min, max });
  }
  const drumSteps = new Set();
  const kindByStep = new Map();
  (analysis.drumOnsets ?? []).forEach((time, i) => {
    const beat = (time * (analysis.tempo || 120)) / 60;
    const step = Math.round(beat / STEP_BEAT);
    drumSteps.add(step);
    kindByStep.set(step, analysis.drumKinds?.[i] ?? "snare");
  });
  return { bpm: analysis.tempo || 120, title: analysis.info?.title ?? "", lanes, drumSteps, kindByStep };
}

// ---- Widget ------------------------------------------------------------------

export function createBlocks3D({ getSongId }) {
  const root = document.createElement("div");
  root.id = "blocks";
  root.innerHTML = `
    <div class="bx-tabs"></div>
    <div class="bx-bar">
      <label>Synth <select class="bx-synth"></select></label>
      <button class="bx-up" title="Subir el carril 1 semitono">▲ semitono</button>
      <button class="bx-down" title="Bajar el carril 1 semitono">▼ semitono</button>
      <button class="bx-clear" title="Vaciar el carril">🧹 Vaciar</button>
      <span class="bx-spring"></span>
      <button class="bx-prev" title="Compases anteriores">◀</button>
      <span class="bx-page">1</span>
      <button class="bx-next" title="Compases siguientes">▶</button>
    </div>
    <div class="bx-grid-wrap"><div class="bx-grid"></div></div>
    <div class="bx-bar">
      <button class="bx-play" title="Oír (Web Audio local)">▶ Oír</button>
      <button class="bx-stop" title="Parar">⏹</button>
      <button class="bx-gen" title="Generar código Sonic Pi">⟳ Código</button>
      <button class="bx-save" title="Guardar como script Sonic Pi">💾 Guardar</button>
      <button class="bx-dl" title="Descargar .rb">⬇ .rb</button>
      <span class="bx-status"></span>
    </div>
    <pre class="bx-code" hidden></pre>`;

  const tabsEl = root.querySelector(".bx-tabs");
  const synthSel = root.querySelector(".bx-synth");
  const gridEl = root.querySelector(".bx-grid");
  const pageEl = root.querySelector(".bx-page");
  const statusEl = root.querySelector(".bx-status");
  const codeEl = root.querySelector(".bx-code");
  for (const s of SYNTHS) {
    const opt = document.createElement("option");
    opt.value = s; opt.textContent = s;
    synthSel.appendChild(opt);
  }

  let model = null;
  let activeTab = 0; // índice de carril; el último es batería si existe
  let page = 0;

  function lanesWithDrums() {
    const list = model ? [...model.lanes] : [];
    if (model && model.drumSteps.size) list.push({ track: "drums", drums: true });
    return list;
  }

  function buildTabs() {
    tabsEl.replaceChildren();
    lanesWithDrums().forEach((lane, i) => {
      const btn = document.createElement("button");
      btn.className = `bx-tab${i === activeTab ? " active" : ""}`;
      btn.textContent = LANE_LABEL[lane.track] ?? lane.track;
      btn.style.borderColor = LANE_COLOR[lane.track] ?? "#888";
      btn.addEventListener("click", () => { activeTab = i; page = 0; buildTabs(); renderGrid(); });
      tabsEl.appendChild(btn);
    });
  }

  function currentLane() {
    return lanesWithDrums()[activeTab] ?? null;
  }

  function renderGrid() {
    gridEl.replaceChildren();
    const lane = currentLane();
    if (!lane) { gridEl.textContent = "carga una canción"; return; }
    const isDrums = lane.drums;
    const stepStart = page * BARS_PER_PAGE * STEPS_PER_BAR;
    const stepEnd = stepStart + BARS_PER_PAGE * STEPS_PER_BAR;
    pageEl.textContent = `compases ${page * BARS_PER_PAGE + 1}–${(page + 1) * BARS_PER_PAGE}`;
    synthSel.parentElement.style.visibility = isDrums ? "hidden" : "visible";
    if (!isDrums) synthSel.value = lane.synth;
    const color = LANE_COLOR[lane.track] ?? "#888";

    // Filas: batería = 3 piezas; melódico = rango de notas (acotado).
    let rows;
    if (isDrums) {
      rows = DRUM_ROWS.map(([kind, label]) => ({ kind, label }));
    } else {
      const lo = Math.min(lane.min, lane.max);
      const hi = Math.max(lane.min, lane.max);
      const mid = Math.round((lo + hi) / 2);
      const top = Math.min(108, Math.max(hi, mid + 9));
      const bottom = Math.max(24, Math.min(lo, mid - 9));
      rows = [];
      for (let m = top; m >= bottom; m -= 1) rows.push({ midi: m, label: noteName(m) });
    }

    const cols = stepEnd - stepStart;
    gridEl.style.gridTemplateColumns = `54px repeat(${cols}, 1fr)`;
    // Cabecera: número de paso / beat.
    gridEl.appendChild(cell("bx-corner", ""));
    for (let s = 0; s < cols; s += 1) {
      const head = cell("bx-step-head", (s % STEPS_PER_BAR === 0) ? `${Math.floor((stepStart + s) / STEPS_PER_BAR) + 1}` : "");
      if (s % STEPS_PER_BAR === 0) head.classList.add("bar-start");
      gridEl.appendChild(head);
    }
    for (const r of rows) {
      gridEl.appendChild(cell("bx-row-label", r.label));
      for (let s = 0; s < cols; s += 1) {
        const step = stepStart + s;
        const c = document.createElement("div");
        c.className = "bx-cell";
        if (step % STEPS_PER_BAR === 0) c.classList.add("bar-start");
        if ((step % STEPS_PER_BAR) % 2 === 0) c.classList.add("beat");
        const on = isDrums
          ? (model.drumSteps.has(step) && (model.kindByStep.get(step) ?? "snare") === r.kind)
          : lane.cells.has(`${step}:${r.midi}`);
        if (on) { c.classList.add("on"); c.style.background = color; }
        c.addEventListener("click", () => toggleCell(lane, step, r, c, color));
        gridEl.appendChild(c);
      }
    }
  }

  function cell(cls, text) {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = text;
    return el;
  }

  function toggleCell(lane, step, r, c, color) {
    if (lane.drums) {
      const has = model.drumSteps.has(step) && (model.kindByStep.get(step) ?? "snare") === r.kind;
      if (has) { model.drumSteps.delete(step); model.kindByStep.delete(step); }
      else { model.drumSteps.add(step); model.kindByStep.set(step, r.kind); }
      renderGrid();
      return;
    }
    const key = `${step}:${r.midi}`;
    if (lane.cells.has(key)) { lane.cells.delete(key); c.classList.remove("on"); c.style.background = ""; }
    else { lane.cells.add(key); c.classList.add("on"); c.style.background = color; }
  }

  // Controles de carril.
  synthSel.addEventListener("change", () => { const l = currentLane(); if (l && !l.drums) l.synth = synthSel.value; });
  root.querySelector(".bx-up").addEventListener("click", () => transpose(1));
  root.querySelector(".bx-down").addEventListener("click", () => transpose(-1));
  root.querySelector(".bx-clear").addEventListener("click", () => {
    const l = currentLane();
    if (!l) return;
    if (l.drums) { model.drumSteps.clear(); model.kindByStep.clear(); } else { l.cells.clear(); }
    renderGrid();
  });
  function transpose(delta) {
    const l = currentLane();
    if (!l || l.drums) return;
    const moved = new Set();
    for (const k of l.cells) {
      const [step, midi] = k.split(":").map(Number);
      moved.add(`${step}:${Math.max(24, Math.min(108, midi + delta))}`);
    }
    l.cells = moved;
    l.min = Math.max(24, Math.min(108, l.min + delta));
    l.max = Math.max(24, Math.min(108, l.max + delta));
    renderGrid();
  }
  root.querySelector(".bx-prev").addEventListener("click", () => { page = Math.max(0, page - 1); renderGrid(); });
  root.querySelector(".bx-next").addEventListener("click", () => { page += 1; renderGrid(); });

  // Generación / guardado.
  function generate() {
    if (!model) return "";
    const code = modelToSonicPi(model);
    codeEl.textContent = code;
    codeEl.hidden = false;
    statusEl.textContent = `${code.split("\n").length} líneas`;
    return code;
  }
  root.querySelector(".bx-gen").addEventListener("click", generate);
  root.querySelector(".bx-save").addEventListener("click", async () => {
    const id = getSongId?.();
    if (!id) { statusEl.textContent = "carga una canción"; return; }
    try {
      const resp = await fetch(`/api/songs/${id}/sonicpi/scripts/${encodeURIComponent("bloques")}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: generate() }),
      });
      if (!resp.ok) throw new Error(resp.status);
      statusEl.textContent = "guardado «bloques»";
    } catch (e) { statusEl.textContent = `error: ${e.message}`; }
  });
  root.querySelector(".bx-dl").addEventListener("click", () => {
    const blob = new Blob([generate()], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${getSongId?.() || "bloques"}.rb`;
    link.click();
    URL.revokeObjectURL(link.href);
  });

  // Audición Web Audio local de la rejilla editada.
  let previewCtx = null;
  function stopPreview() {
    if (previewCtx) { previewCtx.close().catch(() => {}); previewCtx = null; }
    statusEl.textContent = "";
  }
  function playPreview() {
    stopPreview();
    if (!model) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    previewCtx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    const spb = 60 / (model.bpm || 120); // segundos por beat
    const t0 = ctx.currentTime + 0.12;
    let count = 0;
    for (const lane of model.lanes) {
      const type = WAVEFORM[lane.synth] ?? "sine";
      for (const k of lane.cells) {
        if (count >= 3000) break;
        const [step, midi] = k.split(":").map(Number);
        count += 1;
        const when = t0 + step * STEP_BEAT * spb;
        const dur = STEP_BEAT * spb * 0.9;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.22, when + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        osc.connect(g).connect(master);
        osc.start(when); osc.stop(when + dur + 0.05);
      }
    }
    for (const step of model.drumSteps) {
      if (count >= 3500) break;
      count += 1;
      const when = t0 + step * STEP_BEAT * spb;
      const kind = model.kindByStep.get(step) ?? "snare";
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      if (kind === "kick") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(120, when);
        osc.frequency.exponentialRampToValueAtTime(45, when + 0.12);
        g.gain.setValueAtTime(0.5, when);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
        osc.connect(g).connect(master); osc.start(when); osc.stop(when + 0.16);
      } else {
        osc.type = "highpass" in osc ? "square" : "square";
        osc.frequency.value = kind === "hihat" ? 8000 : 1800;
        g.gain.setValueAtTime(0.18, when);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
        osc.connect(g).connect(master); osc.start(when); osc.stop(when + 0.08);
      }
    }
    statusEl.textContent = `▶ sonando (${count} notas)`;
  }
  root.querySelector(".bx-play").addEventListener("click", playPreview);
  root.querySelector(".bx-stop").addEventListener("click", stopPreview);

  function setSong(analysis) {
    stopPreview();
    model = buildModel(analysis);
    activeTab = 0;
    page = 0;
    codeEl.hidden = true;
    statusEl.textContent = "";
    buildTabs();
    renderGrid();
  }

  // Mantiene la firma previa (el bucle de app.js llama tick()); ya no hay render 3D.
  function tick() {}

  return { element: root, setSong, tick };
}
