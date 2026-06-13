// Pantalla de Preparación del concierto: gestionar la biblioteca de canciones
// (añadir por URL con procesado completo, renombrar, borrar), elegir cuáles
// forman el setlist y comenzar el concierto.
// Trazabilidad: REQ-F-10 (gestión de la lista y selección del concierto).

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok && response.status !== 204) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? `${method} ${path}: ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

export function createPrepScreen({ onStart }) {
  const overlay = document.createElement("div");
  overlay.id = "prep";
  overlay.innerHTML = `
    <div id="prep-card">
      <h1 data-en-text="Concert setup">Preparación del concierto</h1>
      <h2 class="prep-section" data-en-text="1 · URLs to process">1 · URLs a procesar</h2>
      <p class="prep-hint" data-en-text="Add a URL and it is processed in the background (download, stem separation, analysis and lyrics: takes a few minutes).">Añade una URL y se procesará entera en segundo plano
      (descarga, separación de pistas, análisis y letra: tarda varios minutos).</p>
      <form id="prep-add">
        <input id="prep-url" type="url" placeholder="https://www.youtube.com/watch?v=..." required>
        <input id="prep-title" type="text" placeholder="Título (opcional)" data-en-placeholder="Title (optional)">
        <button type="submit" data-en-text="＋ Process">＋ Procesar</button>
      </form>
      <div id="prep-processing"></div>
      <h2 class="prep-section" data-en-text="2 · Processed songs — choose the concert">2 · Canciones procesadas — elige el concierto</h2>
      <div id="prep-list"></div>
      <div id="prep-error"></div>
      <button id="prep-start" disabled data-en-text="🎸 Start concert">🎸 Comenzar concierto</button>
    </div>`;
  document.body.appendChild(overlay);

  const list = overlay.querySelector("#prep-list");
  const processingList = overlay.querySelector("#prep-processing");
  const errorBox = overlay.querySelector("#prep-error");
  const startButton = overlay.querySelector("#prep-start");
  let songs = [];
  let pollTimer = null;

  function showError(message) {
    errorBox.textContent = message;
    setTimeout(() => (errorBox.textContent = ""), 6000);
  }

  function readySetlist() {
    return songs.filter((song) => song.inConcert && song.status === "lista");
  }

  function deleteButton(song) {
    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "✕";
    remove.title = "Borrar canción del disco";
    remove.addEventListener("click", () =>
      api("DELETE", `/api/songs/${song.id}`).then(refresh).catch((e) => showError(e.message)),
    );
    return remove;
  }

  function render() {
    if (overlay.querySelector("input:focus")) return; // no pisar al usuario editando

    // Sección 1: URLs en proceso (o con error), con su estado en vivo.
    processingList.replaceChildren();
    const processing = songs.filter((song) => song.status !== "lista");
    if (processing.length === 0) {
      const empty = document.createElement("p");
      empty.className = "prep-hint";
      empty.textContent = "— ninguna en proceso —";
      processingList.appendChild(empty);
    }
    for (const song of processing) {
      const isError = song.status.startsWith("error");
      // Latido: si updatedAt no se refresca, el procesado está colgado.
      const lastBeat = Date.parse(song.updatedAt ?? "") || 0;
      const stalled = !isError && lastBeat > 0 && Date.now() - lastBeat > 90000;

      const row = document.createElement("div");
      row.className = "prep-row prep-row-tall";

      const info = document.createElement("div");
      info.className = "prep-info";
      const name = document.createElement("span");
      name.className = "prep-name";
      name.textContent = song.title;
      const bar = document.createElement("div");
      bar.className = "prep-bar";
      const fill = document.createElement("div");
      fill.style.width = `${song.progress ?? 0}%`;
      if (isError || stalled) fill.classList.add("bad");
      bar.appendChild(fill);
      info.append(name, bar);

      const status = document.createElement("span");
      status.className = `prep-status ${isError || stalled ? "bad" : "busy"}`;
      status.textContent = stalled
        ? `⚠ sin actividad — ${song.status}`
        : `${song.progress ?? 0}% · ${song.status}`;

      row.append(info, status);
      if (isError || stalled) {
        const retry = document.createElement("button");
        retry.textContent = "↻";
        retry.title = "Reintentar el procesado";
        retry.addEventListener("click", () =>
          api("POST", `/api/songs/${song.id}/retry`).then(refresh).catch((e) => showError(e.message)),
        );
        row.append(retry);
      }
      row.append(deleteButton(song));
      processingList.appendChild(row);
    }

    // Sección 2: canciones procesadas, con selección para el concierto.
    list.replaceChildren();
    for (const song of songs.filter((entry) => entry.status === "lista")) {
      const row = document.createElement("div");
      row.className = "prep-row";

      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = Boolean(song.inConcert);
      check.title = "Incluir en el concierto";
      check.addEventListener("change", () =>
        api("PATCH", `/api/songs/${song.id}`, { inConcert: check.checked })
          .then(refresh)
          .catch((e) => showError(e.message)),
      );

      const title = document.createElement("input");
      title.type = "text";
      title.value = song.title;
      title.addEventListener("change", () =>
        api("PATCH", `/api/songs/${song.id}`, { title: title.value })
          .then(refresh)
          .catch((e) => showError(e.message)),
      );

      row.append(check, title, deleteButton(song));
      list.appendChild(row);
    }
    const ready = readySetlist();
    startButton.disabled = ready.length === 0;
    startButton.textContent =
      ready.length > 0 ? `🎸 Comenzar concierto (${ready.length})` : "🎸 Comenzar concierto";
  }

  async function refresh() {
    try {
      songs = (await api("GET", "/api/songs")).songs;
      render();
    } catch (error) {
      showError(error.message);
    }
  }

  overlay.querySelector("#prep-add").addEventListener("submit", (event) => {
    event.preventDefault();
    const url = overlay.querySelector("#prep-url").value.trim();
    const title = overlay.querySelector("#prep-title").value.trim() || undefined;
    api("POST", "/api/songs", { url, title })
      .then(() => {
        overlay.querySelector("#prep-url").value = "";
        overlay.querySelector("#prep-title").value = "";
        return refresh();
      })
      .catch((e) => showError(e.message));
  });

  startButton.addEventListener("click", () => {
    const setlist = readySetlist();
    if (setlist.length === 0) return;
    clearInterval(pollTimer);
    overlay.hidden = true;
    onStart(setlist);
  });

  refresh();
  pollTimer = setInterval(refresh, 3000); // estado del procesado en vivo

  return {
    open() {
      overlay.hidden = false;
      refresh();
      clearInterval(pollTimer);
      pollTimer = setInterval(refresh, 3000);
    },
  };
}
