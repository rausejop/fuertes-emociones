// Panel de Ajustes: público, tablatura (colores por cuerda y tamaño de letra)
// y partitura (texto y color de cada pentagrama). Cada control edita su nodo
// JSON-LD por la API; la UI y el render reaccionan vía WebSocket.
// Trazabilidad: REQ-F-10, REQ-NF-02 (parámetros con CRUD granular).

import { patchNode } from "./app_context.js";
import { isWidgetVisible, setWidgetVisible, resetWidgetPositions } from "./widget.js";

const STRING_LABELS = ["E", "A", "D", "G", "B", "e"]; // grave a aguda
const STAVE_TRACKS = ["vocals", "guitar", "winds", "piano", "bass", "drums", "others"];
const WIDGETS = [
  ["w-mixer", "Mezclador", "Mixer"],
  ["w-score", "Partitura de orquesta", "Orchestra score"],
  ["w-basschords", "Carrusel de acordes", "Chord carousel"],
  ["w-classictab", "Tablatura clásica", "Classic tab"],
  ["w-fretboard", "Mástil — acorde actual", "Fretboard — current chord"],
  ["w-sonicpi", "Editor Sonic Pi", "Sonic Pi editor"],
  ["w-blocks", "Editor de bloques", "Block editor"],
  // Tablaturas individuales por instrumento (se muestran según la canción).
  ["w-tab-vocals", "Tab: Voz", "Tab: Voice"],
  ["w-tab-guitar", "Tab: Guitarra", "Tab: Guitar"],
  ["w-tab-bass", "Tab: Bajo", "Tab: Bass"],
  ["w-tab-piano", "Tab: Piano", "Tab: Piano"],
  ["w-tab-winds", "Tab: Vientos/Cuerdas", "Tab: Winds/Strings"],
  ["w-tab-drums", "Tab: Batería", "Tab: Drums"],
];

export function createSettingsPanel({ context, getSongId }) {
  const root = document.createElement("aside");
  root.id = "settings";
  root.hidden = true;
  const inputs = { stringColors: [], staves: new Map(), lyrics: {} };
  let stringColorsCache = [];
  let lyricsSongId = getSongId?.() ?? null;
  let cardsWrap = null; // contenedor en rejilla de tarjetas
  let host = root; // tarjeta actual donde se añaden los controles
  const nodeCache = new Map(); // @id -> último nodo visto (para repoblar tras rebuild)

  // Crea una TARJETA (sección con título) en la rejilla y la fija como destino.
  function startCard(titleKey) {
    const section = document.createElement("section");
    section.className = "settings-card";
    const heading = document.createElement("h3");
    heading.textContent = context.t(titleKey);
    section.appendChild(heading);
    cardsWrap.appendChild(section);
    host = section;
    return section;
  }

  function row(labelText, input) {
    const label = document.createElement("label");
    label.className = "settings-row";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    label.append(caption, input);
    return label;
  }

  function build() {
    root.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = context.t("settings");
    root.appendChild(title);
    cardsWrap = document.createElement("div");
    cardsWrap.className = "settings-cards";
    root.appendChild(cardsWrap);

    // ---- Escenario y reproducción (tarjeta)
    startCard("stage");

    const audienceInput = document.createElement("input");
    audienceInput.type = "number";
    audienceInput.min = "0";
    audienceInput.max = "999";
    audienceInput.step = "10";
    audienceInput.addEventListener("change", () => {
      patchNode("fe:config/audience", { "fe:count": Number(audienceInput.value) }).catch(console.error);
    });
    inputs.audience = audienceInput;
    host.appendChild(row(context.t("audience"), audienceInput));

    // Calidad gráfica (sombras): apagarlas sube los FPS con mucho público.
    const shadowsInput = document.createElement("input");
    shadowsInput.type = "checkbox";
    shadowsInput.addEventListener("change", () => {
      patchNode("fe:config/app", { "fe:shadows": shadowsInput.checked }).catch(console.error);
    });
    inputs.shadows = shadowsInput;
    host.appendChild(row(context.t("shadows"), shadowsInput));

    // Offset de sincronización audio/vídeo (ms): calibra el desfase visual.
    const offsetInput = document.createElement("input");
    offsetInput.type = "number";
    offsetInput.min = "-500";
    offsetInput.max = "500";
    offsetInput.step = "10";
    offsetInput.addEventListener("change", () => {
      patchNode("fe:config/app", { "fe:syncOffsetMs": Number(offsetInput.value) }).catch(console.error);
    });
    inputs.offset = offsetInput;
    host.appendChild(row(context.t("syncOffset"), offsetInput));

    // Botón para restablecer las posiciones de los widgets arrastrados.
    const resetBtn = document.createElement("button");
    resetBtn.textContent = context.t("resetLayout");
    resetBtn.addEventListener("click", () => resetWidgetPositions());
    host.appendChild(row(context.t("layout"), resetBtn));

    // ---- Widgets visibles: casilla por panel para reabrir los cerrados.
    startCard("widgets");
    inputs.widgets = new Map();
    for (const [id, labelEs, labelEn] of WIDGETS) {
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = isWidgetVisible(id);
      checkbox.addEventListener("change", () => setWidgetVisible(id, checkbox.checked));
      inputs.widgets.set(id, checkbox);
      host.appendChild(row(context.language === "en" ? labelEn : labelEs, checkbox));
    }

    // ---- Tablatura: tamaño de letra y color por cuerda
    startCard("tablature");

    const fontInput = document.createElement("input");
    fontInput.type = "number";
    fontInput.min = "8";
    fontInput.max = "22";
    fontInput.addEventListener("change", () => {
      patchNode("fe:config/tablature", { "fe:fontSize": Number(fontInput.value) }).catch(console.error);
    });
    inputs.fontSize = fontInput;
    host.appendChild(row(context.t("fontSize"), fontInput));

    const colorsWrap = document.createElement("div");
    colorsWrap.className = "string-colors";
    STRING_LABELS.forEach((name, index) => {
      const color = document.createElement("input");
      color.type = "color";
      color.title = name;
      color.addEventListener("change", () => {
        const updated = [...stringColorsCache];
        updated[index] = color.value;
        patchNode("fe:config/tablature", { "fe:stringColors": updated }).catch(console.error);
      });
      const tag = document.createElement("span");
      tag.textContent = name;
      const cell = document.createElement("label");
      cell.append(tag, color);
      colorsWrap.appendChild(cell);
      inputs.stringColors[index] = color;
    });
    host.appendChild(colorsWrap);

    // ---- Partitura: etiqueta y color de cada pentagrama
    startCard("score");

    for (const track of STAVE_TRACKS) {
      const wrap = document.createElement("div");
      wrap.className = "stave-row";
      const text = document.createElement("input");
      text.type = "text";
      text.addEventListener("change", () => {
        const field = context.language === "en" ? "fe:labelEn" : "fe:labelEs";
        patchNode(`fe:stave/${track}`, { [field]: text.value }).catch(console.error);
      });
      const color = document.createElement("input");
      color.type = "color";
      color.addEventListener("change", () => {
        patchNode(`fe:stave/${track}`, { "fe:color": color.value }).catch(console.error);
      });
      wrap.append(text, color);
      host.appendChild(wrap);
      inputs.staves.set(track, { text, color });
    }

    // ---- Letra en pantalla: panel fijo (grupo/canción/texto) configurable.
    buildLyricsSection();

    // ---- Exportar (todas las opciones de exportación agrupadas aquí).
    startCard("exports");
    const expRow = document.createElement("div");
    expRow.className = "export-buttons";

    const cfgBtn = document.createElement("button");
    cfgBtn.textContent = context.t("exportConfig");
    cfgBtn.addEventListener("click", async () => {
      const doc = await (await fetch("/api/config/export")).json();
      downloadBlob(JSON.stringify(doc, null, 2), "configuracion.jsonld", "application/ld+json");
    });

    const midiBtn = document.createElement("button");
    midiBtn.textContent = "⬇ MIDI (.mid)";
    midiBtn.addEventListener("click", () => {
      const id = getSongId?.();
      if (id) window.location.href = `/api/songs/${encodeURIComponent(id)}/midi`;
    });

    const sonicBtn = document.createElement("button");
    sonicBtn.textContent = "⬇ Sonic Pi (.rb)";
    sonicBtn.addEventListener("click", () => {
      const id = getSongId?.();
      if (id) window.location.href = `/api/songs/${encodeURIComponent(id)}/sonicpi`;
    });

    const importBtn = document.createElement("button");
    importBtn.textContent = context.t("importConfig");
    const importFile = document.createElement("input");
    importFile.type = "file";
    importFile.accept = ".jsonld,application/json";
    importFile.hidden = true;
    importBtn.addEventListener("click", () => importFile.click());
    importFile.addEventListener("change", async () => {
      const file = importFile.files?.[0];
      if (!file) return;
      await fetch("/api/config/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await file.text(),
      });
    });

    expRow.append(cfgBtn, midiBtn, sonicBtn, importBtn, importFile);
    host.appendChild(expRow);
  }

  // Sección "Letra en pantalla": visibilidad, grupo/canción, nº de líneas,
  // alineación, tipo de letra, colores y EDITOR con guardado en disco.
  function buildLyricsSection() {
    startCard("lyrics");
    const L = inputs.lyrics;

    const checkbox = (field, labelKey) => {
      const input = document.createElement("input");
      input.type = "checkbox";
      input.addEventListener("change", () => {
        patchNode("fe:config/lyrics", { [field]: input.checked }).catch(console.error);
      });
      host.appendChild(row(context.t(labelKey), input));
      return input;
    };
    L.panelVisible = checkbox("fe:panelVisible", "lyricsPanel");
    L.showBand = checkbox("fe:showBand", "lyricsShowBand");
    L.showSong = checkbox("fe:showSong", "lyricsShowSong");

    L.align = document.createElement("select");
    for (const [value, labelKey] of [["center", "alignCenter"], ["left", "alignLeft"], ["right", "alignRight"]]) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = context.t(labelKey);
      L.align.appendChild(opt);
    }
    L.align.addEventListener("change", () => {
      patchNode("fe:config/lyrics", { "fe:align": L.align.value }).catch(console.error);
    });
    host.appendChild(row(context.t("lyricsAlign"), L.align));

    L.font = document.createElement("select");
    for (const family of ["Segoe UI", "Georgia", "Arial", "Times New Roman", "Courier New", "Verdana", "Impact"]) {
      const opt = document.createElement("option");
      opt.value = family;
      opt.textContent = family;
      opt.style.fontFamily = `'${family}', sans-serif`;
      L.font.appendChild(opt);
    }
    L.font.addEventListener("change", () => {
      patchNode("fe:config/lyrics", { "fe:fontFamily": L.font.value }).catch(console.error);
    });
    host.appendChild(row(context.t("lyricsFont"), L.font));

    L.bandColor = document.createElement("input");
    L.bandColor.type = "color";
    L.bandColor.addEventListener("change", () => {
      patchNode("fe:config/lyrics", { "fe:bandColor": L.bandColor.value }).catch(console.error);
    });
    host.appendChild(row(context.t("lyricsBandColor"), L.bandColor));

    L.songColor = document.createElement("input");
    L.songColor.type = "color";
    L.songColor.addEventListener("change", () => {
      patchNode("fe:config/lyrics", { "fe:songColor": L.songColor.value }).catch(console.error);
    });
    host.appendChild(row(context.t("lyricsSongColor"), L.songColor));

    // Editor de la letra (una línea por renglón) + guardado en disco.
    const editLabel = document.createElement("div");
    editLabel.className = "settings-sub";
    editLabel.textContent = context.t("lyricsEdit");
    host.appendChild(editLabel);
    L.editor = document.createElement("textarea");
    L.editor.className = "lyrics-editor";
    L.editor.rows = 8;
    L.editor.spellcheck = false;
    host.appendChild(L.editor);
    L.saveBtn = document.createElement("button");
    L.saveBtn.textContent = context.t("lyricsSave");
    L.saveStatus = document.createElement("span");
    L.saveStatus.className = "lyrics-save-status";
    L.saveBtn.addEventListener("click", async () => {
      if (!lyricsSongId) return;
      const lines = L.editor.value.split("\n");
      const res = await fetch(`/api/songs/${encodeURIComponent(lyricsSongId)}/lyrics`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines }),
      });
      L.saveStatus.textContent = res.ok ? `✓ ${context.t("lyricsSaved")}` : "✗";
    });
    const saveRow = document.createElement("div");
    saveRow.className = "lyrics-save-row";
    saveRow.append(L.saveBtn, L.saveStatus);
    host.appendChild(saveRow);

    loadLyricsIntoEditor();
  }

  async function loadLyricsIntoEditor() {
    if (!lyricsSongId || !inputs.lyrics.editor) return;
    try {
      const res = await fetch(`/api/songs/${encodeURIComponent(lyricsSongId)}/lyrics`);
      if (!res.ok) return;
      const data = await res.json();
      inputs.lyrics.editor.value = (data.lines ?? []).join("\n");
    } catch (err) {
      console.error(err);
    }
  }

  function setSongId(id) {
    lyricsSongId = id;
    loadLyricsIntoEditor();
  }

  function downloadBlob(text, filename, type) {
    const blob = new Blob([text], { type });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // Sincroniza los controles con los nodos del grafo.
  function applyNode(node) {
    if (node?.["@id"]) nodeCache.set(node["@id"], node);
    switch (node?.["@type"]) {
      case "fe:AppConfiguration":
        if (inputs.shadows && typeof node["fe:shadows"] === "boolean") {
          inputs.shadows.checked = node["fe:shadows"];
        }
        if (
          inputs.offset &&
          typeof node["fe:syncOffsetMs"] === "number" &&
          document.activeElement !== inputs.offset
        ) {
          inputs.offset.value = String(node["fe:syncOffsetMs"]);
        }
        break;
      case "fe:AudienceConfig":
        if (document.activeElement !== inputs.audience) {
          inputs.audience.value = String(node["fe:count"] ?? 70);
        }
        break;
      case "fe:LyricsConfig": {
        const L = inputs.lyrics;
        if (!L.panelVisible) break;
        L.panelVisible.checked = node["fe:panelVisible"] !== false;
        L.showBand.checked = node["fe:showBand"] !== false;
        L.showSong.checked = node["fe:showSong"] !== false;
        if (typeof node["fe:align"] === "string") L.align.value = node["fe:align"];
        if (typeof node["fe:fontFamily"] === "string") L.font.value = node["fe:fontFamily"];
        if (typeof node["fe:bandColor"] === "string") L.bandColor.value = node["fe:bandColor"];
        if (typeof node["fe:songColor"] === "string") L.songColor.value = node["fe:songColor"];
        break;
      }
      case "fe:TablatureConfig": {
        if (typeof node["fe:fontSize"] === "number" && document.activeElement !== inputs.fontSize) {
          inputs.fontSize.value = String(node["fe:fontSize"]);
        }
        const colors = node["fe:stringColors"];
        if (Array.isArray(colors)) {
          stringColorsCache = [...colors];
          colors.forEach((value, index) => {
            const input = inputs.stringColors[index];
            if (input && document.activeElement !== input) input.value = value;
          });
        }
        break;
      }
      case "fe:StaveConfig": {
        const track = node["fe:track"]?.["@id"]?.split("/").pop();
        const controls = inputs.staves.get(track);
        if (!controls) break;
        const label = context.language === "en" ? node["fe:labelEn"] : node["fe:labelEs"];
        if (typeof label === "string" && document.activeElement !== controls.text) {
          controls.text.value = label;
        }
        if (typeof node["fe:color"] === "string" && document.activeElement !== controls.color) {
          controls.color.value = node["fe:color"];
        }
        break;
      }
      default:
        break;
    }
  }

  function setOpen(open) {
    root.hidden = !open;
  }

  function rebuild() {
    build();
    for (const node of nodeCache.values()) applyNode(node);
  }
  context.onChange(rebuild);
  build();

  // Mantiene las casillas de widgets al día cuando se cierran con ✕ o con ▦.
  document.addEventListener("widget-visibility", () => {
    if (!inputs.widgets) return;
    for (const [id, checkbox] of inputs.widgets) checkbox.checked = isWidgetVisible(id);
  });

  return { element: root, applyNode, setOpen, isOpen: () => !root.hidden, rebuild: build, setSongId };
}
