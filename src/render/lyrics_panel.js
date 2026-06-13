// Panel FIJO superpuesto en pantalla: solo el GRUPO (arriba) y la CANCIÓN
// (debajo), SIN moverse. La letra que se mueve estilo karaoke se proyecta en el
// telón 3D (scene_manager), no aquí. Configurable desde el nodo JSON-LD
// fe:config/lyrics (visibilidad, mostrar grupo/canción, alineación, tipo de letra
// y colores). Trazabilidad: REQ-F-02, REQ-F-10.

const DEFAULTS = {
  panelVisible: true,
  showBand: true,
  showSong: true,
  align: "center",
  fontFamily: "Segoe UI",
  bandColor: "#7ee8fa",
  songColor: "#e8e6e3",
};

export function createLyricsPanel() {
  const root = document.createElement("div");
  root.id = "lyrics-panel";
  const bandEl = document.createElement("div");
  bandEl.className = "lp-band";
  const songEl = document.createElement("div");
  songEl.className = "lp-song";
  root.append(bandEl, songEl);

  const config = { ...DEFAULTS };
  let band = "";
  let song = "";

  function applyStyle() {
    root.style.display = config.panelVisible ? "flex" : "none";
    root.style.textAlign = config.align;
    root.style.alignItems =
      config.align === "left" ? "flex-start" : config.align === "right" ? "flex-end" : "center";
    root.style.fontFamily = `'${config.fontFamily}', sans-serif`;
    bandEl.style.display = config.showBand ? "block" : "none";
    songEl.style.display = config.showSong ? "block" : "none";
    bandEl.style.color = config.bandColor;
    songEl.style.color = config.songColor;
    bandEl.textContent = band;
    songEl.textContent = song;
  }

  function setConfig(patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && value !== null) config[key] = value;
    }
    applyStyle();
  }

  function setSong(bandName, songTitle) {
    band = bandName || "";
    song = songTitle || "";
    applyStyle();
  }

  applyStyle();
  return { element: root, setConfig, setSong };
}
