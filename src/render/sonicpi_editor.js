// Editor de Sonic Pi: muestra el código generado de la canción, editable, con
// guardar / cargar / borrar versiones y descarga del .rb. Fase de código (el
// editor 3D de bloques y la ejecución in-app son fases posteriores).
// Trazabilidad: REQ-F-10 (código editable: crear/guardar/editar/borrar).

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

export function createSonicPiEditor({ getSongId }) {
  const root = document.createElement("div");
  root.id = "sonicpi";
  root.innerHTML = `
    <div class="sp-toolbar">
      <select id="sp-scripts"><option value="">(generado)</option></select>
      <button id="sp-generate" title="Regenerar desde la canción">⟳ Generar</button>
      <button id="sp-load" title="Cargar versión seleccionada">Cargar</button>
      <input id="sp-name" type="text" placeholder="nombre…" spellcheck="false">
      <button id="sp-save" title="Guardar con ese nombre">💾 Guardar</button>
      <button id="sp-delete" class="danger" title="Borrar versión seleccionada">✕</button>
      <button id="sp-download" title="Descargar .rb para abrir en Sonic Pi">⬇ .rb</button>
    </div>
    <textarea id="sp-code" spellcheck="false" placeholder="Pulsa ⟳ Generar para volcar la canción a Sonic Pi…"></textarea>
    <div id="sp-status"></div>
    <div class="sp-swap">
      <span>Sustituir pista por WAV (p. ej. render de Sonic Pi):</span>
      <select id="sp-stem">
        <option value="vocals">voz</option><option value="guitar">guitarra</option>
        <option value="bass">bajo</option><option value="drums">batería</option>
        <option value="piano">piano</option><option value="winds">vientos</option>
        <option value="others">otros</option>
      </select>
      <input id="sp-wav" type="file" accept="audio/wav,.wav">
      <button id="sp-replace">Sustituir</button>
      <button id="sp-restore" class="danger">Restaurar</button>
      <span id="sp-swap-status"></span>
    </div>`;

  const sel = root.querySelector("#sp-scripts");
  const code = root.querySelector("#sp-code");
  const nameInput = root.querySelector("#sp-name");
  const statusEl = root.querySelector("#sp-status");

  function flash(message, bad = false) {
    statusEl.textContent = message;
    statusEl.className = bad ? "bad" : "ok";
    setTimeout(() => (statusEl.textContent = ""), 4000);
  }

  async function refreshList() {
    const id = getSongId?.();
    sel.replaceChildren();
    const gen = document.createElement("option");
    gen.value = "";
    gen.textContent = "(generado)";
    sel.appendChild(gen);
    if (!id) return;
    try {
      const { scripts } = await api("GET", `/api/songs/${id}/sonicpi/scripts`);
      for (const name of scripts) {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
      }
    } catch {
      /* sin scripts aún */
    }
  }

  root.querySelector("#sp-generate").addEventListener("click", async () => {
    const id = getSongId?.();
    if (!id) return flash("carga una canción primero", true);
    try {
      const { code: generated } = await api("GET", `/api/songs/${id}/sonicpi/generate`);
      code.value = generated;
      flash("código generado desde la canción");
    } catch (e) {
      flash(e.message, true);
    }
  });

  root.querySelector("#sp-load").addEventListener("click", async () => {
    const id = getSongId?.();
    const name = sel.value;
    if (!id || !name) return flash("selecciona una versión guardada", true);
    try {
      const data = await api("GET", `/api/songs/${id}/sonicpi/scripts/${encodeURIComponent(name)}`);
      code.value = data.code;
      nameInput.value = name;
      flash(`cargado «${name}»`);
    } catch (e) {
      flash(e.message, true);
    }
  });

  root.querySelector("#sp-save").addEventListener("click", async () => {
    const id = getSongId?.();
    const name = (nameInput.value || sel.value || "mi-version").trim();
    if (!id) return flash("carga una canción primero", true);
    try {
      const { name: saved } = await api(
        "PUT",
        `/api/songs/${id}/sonicpi/scripts/${encodeURIComponent(name)}`,
        { code: code.value },
      );
      await refreshList();
      sel.value = saved;
      flash(`guardado «${saved}»`);
    } catch (e) {
      flash(e.message, true);
    }
  });

  root.querySelector("#sp-delete").addEventListener("click", async () => {
    const id = getSongId?.();
    const name = sel.value;
    if (!id || !name) return flash("selecciona una versión guardada", true);
    try {
      await api("DELETE", `/api/songs/${id}/sonicpi/scripts/${encodeURIComponent(name)}`);
      await refreshList();
      flash(`borrado «${name}»`);
    } catch (e) {
      flash(e.message, true);
    }
  });

  const swapStatus = root.querySelector("#sp-swap-status");
  async function refreshSwap() {
    const id = getSongId?.();
    if (!id) return;
    try {
      const { replaced } = await api("GET", `/api/songs/${id}/stems-status`);
      swapStatus.textContent = replaced.length ? `sustituidas: ${replaced.join(", ")}` : "";
    } catch {
      /* ignora */
    }
  }
  root.querySelector("#sp-replace").addEventListener("click", async () => {
    const id = getSongId?.();
    const stem = root.querySelector("#sp-stem").value;
    const file = root.querySelector("#sp-wav").files?.[0];
    if (!id || !file) return flash("elige una canción y un WAV", true);
    try {
      const resp = await fetch(`/api/songs/${id}/stems/${stem}/replace`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: await file.arrayBuffer(),
      });
      if (!resp.ok) throw new Error((await resp.json()).detail ?? resp.status);
      await refreshSwap();
      flash(`«${stem}» sustituida (recarga la canción para oírla)`);
    } catch (e) {
      flash(e.message, true);
    }
  });
  root.querySelector("#sp-restore").addEventListener("click", async () => {
    const id = getSongId?.();
    const stem = root.querySelector("#sp-stem").value;
    if (!id) return;
    try {
      await api("POST", `/api/songs/${id}/stems/${stem}/restore`);
      await refreshSwap();
      flash(`«${stem}» restaurada (recarga la canción)`);
    } catch (e) {
      flash(e.message, true);
    }
  });

  root.querySelector("#sp-download").addEventListener("click", () => {
    const blob = new Blob([code.value], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${(getSongId?.() || "cancion")}.rb`;
    link.click();
    URL.revokeObjectURL(link.href);
  });

  return {
    element: root,
    refreshList: () => {
      refreshList();
      refreshSwap();
    },
  };
}
