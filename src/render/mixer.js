// Mezclador profesional por CANALES ORQUESTALES FUNCIONALES: una tira por cada
// uno de los 6 canales fijos (melódico, contrapunto, armónico, bajo, color,
// enlace), que SE VEN SIEMPRE. Cada tira agrupa los stems que la canción mapea a
// ese canal y aplica su fader / mute / EQ de 3 bandas a TODOS ellos a la vez
// (así se mezcla por función, no por pista suelta). Cada control edita los nodos
// fe:AudioTrack por la API CRUD; el audio reacciona al volver por WebSocket.
// Trazabilidad: REQ-F-10 (controles de canal), REQ-NF-02 (CRUD en caliente).

import { patchNode } from "./app_context.js";
import { eqBandsFromProfile } from "./audio_engine.js";

const EQ_BANDS = [
  ["fe:eqHighDb", "H", "high"],
  ["fe:eqMidDb", "M", "mid"],
  ["fe:eqLowDb", "L", "low"],
];

const fmtHz = (hz) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : String(Math.round(hz)));

export function createMixer() {
  const root = document.createElement("section");
  root.id = "mixer";
  let strips = new Map(); // channelId -> { controls, stems }
  let stemToChannel = new Map(); // stem -> channelId
  let current = { channels: [], language: "es", spectra: null };

  // Banda de frecuencias agregada de un canal: el rango que cubren sus stems
  // (de la detección espectral fe:SpectralProfile). p. ej. "120–2400 Hz".
  // Perfil espectral agregado de un canal (mín. grave, máx. agudo, centroide
  // medio de sus stems), o null si no hay detección.
  function channelProfile(channel) {
    const spectra = current.spectra;
    if (!spectra) return null;
    let low = Infinity;
    let high = -Infinity;
    let centroidSum = 0;
    let count = 0;
    for (const stem of channel.stems) {
      const s = spectra.get(stem);
      if (!s) continue;
      if (s.low < low) low = s.low;
      if (s.high > high) high = s.high;
      centroidSum += s.centroid ?? 0;
      count += 1;
    }
    if (!count || !Number.isFinite(low) || !Number.isFinite(high)) return null;
    return { low, high, centroid: centroidSum / count };
  }

  function channelBand(channel) {
    const p = channelProfile(channel);
    return p ? `${fmtHz(p.low)}–${fmtHz(p.high)} Hz` : "";
  }

  // Descomposición multibanda agregada del canal: por banda, la energía máxima
  // entre sus stems (la "suma de distintas frecuencias" del canal).
  function channelBands(channel) {
    const spectra = current.spectra;
    if (!spectra) return null;
    let bands = null;
    for (const stem of channel.stems) {
      const s = spectra.get(stem);
      if (!s?.bands?.length) continue;
      if (!bands) bands = s.bands.slice();
      else bands = bands.map((value, index) => Math.max(value, s.bands[index] ?? 0));
    }
    return bands;
  }

  // Dibuja un espectro (8 bandas) como barras de ecualizador en miniatura.
  function drawSpectrumBars(canvas, bands) {
    const ctx = canvas.getContext("2d");
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    if (!bands || !bands.length) return;
    const gap = 1;
    const barW = (width - gap * (bands.length - 1)) / bands.length;
    bands.forEach((energy, index) => {
      const h = Math.max(1, energy * (height - 2));
      const x = index * (barW + gap);
      const hue = 210 - (index / (bands.length - 1)) * 180; // graves azul → agudos cálido
      ctx.fillStyle = `hsl(${hue}, 70%, ${40 + energy * 25}%)`;
      ctx.fillRect(x, height - h, barW, h);
    });
  }
  // Espectro estático (perfil medio de la canción) como respaldo inicial.
  function drawSpectrum(canvas, channel) {
    drawSpectrumBars(canvas, channelBands(channel) ?? []);
  }

  // Espectro EN VIVO: lee los analizadores FFT del audio y redibuja cada canal
  // (energía máxima entre sus stems). Lo llama el bucle de app.js cada frame.
  function tick(audio) {
    if (!audio?.frequencyBands) return;
    for (const [channelId, controls] of strips) {
      const channel = controls.channel;
      let bands = null;
      for (const stem of channel?.stems ?? []) {
        const live = audio.frequencyBands(stem);
        if (!live) continue;
        bands = bands ? bands.map((v, i) => Math.max(v, live[i])) : live.slice();
      }
      if (bands && controls.spectrum) drawSpectrumBars(controls.spectrum, bands);
    }
  }

  function buildStrip(channel) {
    const strip = document.createElement("div");
    strip.className = "strip";

    const name = document.createElement("span");
    name.className = "strip-name";
    name.style.color = channel.color;
    name.textContent = current.language === "en" ? channel.en : channel.es;
    name.title = channel.stems.join(", ");
    strip.appendChild(name);

    // Banda de frecuencias detectada del instrumento/sección.
    const band = document.createElement("span");
    band.className = "strip-band";
    band.textContent = channelBand(channel);
    strip.appendChild(band);

    // Descomposición multibanda como espectro gráfico (ecualizador en miniatura).
    const spectrum = document.createElement("canvas");
    spectrum.className = "strip-spectrum";
    spectrum.width = 52;
    spectrum.height = 22;
    strip.appendChild(spectrum);
    drawSpectrum(spectrum, channel);

    const controls = { eq: {}, stems: channel.stems, channel, spectrum };
    const patchAll = (patch) => {
      for (const stem of channel.stems) patchNode(`fe:track/${stem}`, patch).catch(console.error);
    };

    // Frecuencias adaptativas de las 3 bandas, del rango real del canal.
    const eqBands = eqBandsFromProfile(channelProfile(channel));

    for (const [field, label, bandKey] of EQ_BANDS) {
      const row = document.createElement("label");
      row.className = "eq-row";
      const tag = document.createElement("span");
      const hz = eqBands ? ` ${fmtHz(eqBands[bandKey])}` : "";
      tag.textContent = `${label}${hz}`;
      const knob = document.createElement("input");
      knob.type = "range";
      knob.min = "-12";
      knob.max = "12";
      knob.step = "1";
      knob.value = "0";
      const freqTitle = eqBands ? ` @ ${eqBands[bandKey]} Hz` : "";
      knob.title = `${label}${freqTitle}: 0 dB`;
      knob.addEventListener("input", () => {
        knob.title = `${label}${freqTitle}: ${knob.value} dB`;
        patchAll({ [field]: Number(knob.value) });
      });
      row.append(tag, knob);
      strip.appendChild(row);
      controls.eq[field] = knob;
    }

    const fader = document.createElement("input");
    fader.type = "range";
    fader.className = "fader";
    fader.min = "0";
    fader.max = "1.5";
    fader.step = "0.02";
    fader.value = "1";
    fader.addEventListener("input", () => patchAll({ "fe:volume": Number(fader.value) }));
    strip.appendChild(fader);
    controls.fader = fader;

    const toggle = document.createElement("button");
    toggle.className = "channel-toggle on";
    toggle.textContent = "ON";
    toggle.addEventListener("click", () => {
      const mute = toggle.classList.contains("on");
      patchAll({ "fe:muted": mute });
    });
    strip.appendChild(toggle);
    controls.toggle = toggle;

    return { strip, controls };
  }

  // Reconstruye las 6 tiras a partir de los canales resueltos de la canción
  // (cada uno con sus stems) y el idioma. Se llama al cargar canción y al
  // cambiar de idioma.
  function setChannels(channels, language, spectra = current.spectra) {
    current = { channels, language, spectra };
    root.replaceChildren();
    strips = new Map();
    stemToChannel = new Map();
    for (const channel of channels) {
      const { strip, controls } = buildStrip(channel);
      strips.set(channel.id, controls);
      for (const stem of channel.stems) stemToChannel.set(stem, channel.id);
      root.appendChild(strip);
    }
  }

  // Sincroniza la UI con el estado del grafo: un nodo de pista refleja la tira de
  // su canal funcional (cualquier stem del canal sirve, van siempre a la par).
  function applyNode(node) {
    if (node?.["@type"] !== "fe:AudioTrack") return;
    const channelId = stemToChannel.get(node["fe:instrument"]);
    if (!channelId) return;
    const controls = strips.get(channelId);
    if (!controls) return;
    if (typeof node["fe:volume"] === "number" && document.activeElement !== controls.fader) {
      controls.fader.value = String(node["fe:volume"]);
    }
    if (typeof node["fe:muted"] === "boolean") {
      controls.toggle.classList.toggle("on", !node["fe:muted"]);
      controls.toggle.classList.toggle("off", node["fe:muted"]);
      controls.toggle.textContent = node["fe:muted"] ? "OFF" : "ON";
    }
    for (const [field, knob] of Object.entries(controls.eq)) {
      if (typeof node[field] === "number" && document.activeElement !== knob) {
        knob.value = String(node[field]);
      }
    }
  }

  function setLanguage(language) {
    if (language !== current.language) setChannels(current.channels, language);
  }

  return { element: root, setChannels, setLanguage, applyNode, tick };
}
