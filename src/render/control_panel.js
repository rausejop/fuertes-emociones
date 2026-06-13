// Panel CRUD granular: cada parámetro del grafo tiene controles visibles de
// Crear, Leer, Actualizar y Borrar, más Importar/Exportar configuración.
// Toda edición va al backend por la API; el refresco llega por WebSocket.
// Trazabilidad: REQ-F-10 (controles globales), REQ-NF-02 (CRUD granular en caliente).

import { patchNode } from "./app_context.js";

const READ_ONLY_KEYS = new Set(["@id", "@type"]);

async function createNode(node) {
  const response = await fetch("/api/nodes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(node),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? `POST: ${response.status}`);
  }
}

async function deleteNode(nodeId) {
  const response = await fetch(`/api/nodes/${nodeId}`, { method: "DELETE" });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? `DELETE: ${response.status}`);
  }
}

export function createControlPanel({ context, onImported }) {
  const root = document.createElement("aside");
  root.id = "panel";
  root.hidden = true;

  let documentState = { "@graph": [] };
  let errorTimer = null;

  function showError(message) {
    const box = root.querySelector("#panel-error");
    box.textContent = message;
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => (box.textContent = ""), 5000);
  }

  function fieldEditor(nodeId, key, value) {
    const row = document.createElement("label");
    row.className = "field";
    const caption = document.createElement("span");
    caption.textContent = key.replace(/^fe:/, "");
    row.appendChild(caption);

    let input;
    const send = (parsed) => patchNode(nodeId, { [key]: parsed }).catch((e) => showError(e.message));

    if (typeof value === "boolean") {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = value;
      input.addEventListener("change", () => send(input.checked));
    } else if (typeof value === "number") {
      input = document.createElement("input");
      const fractional = key.includes("olume") || (value >= 0 && value <= 1);
      input.type = "number";
      input.step = fractional ? "0.05" : "1";
      input.value = String(value);
      input.addEventListener("change", () => send(Number(input.value)));
    } else if (typeof value === "string") {
      input = document.createElement("input");
      input.type = "text";
      input.value = value;
      input.addEventListener("change", () => send(input.value));
    } else {
      input = document.createElement("textarea");
      input.rows = 2;
      input.value = JSON.stringify(value);
      input.addEventListener("change", () => {
        try {
          send(JSON.parse(input.value));
        } catch {
          showError(context.t("invalidJson"));
        }
      });
    }
    row.appendChild(input);
    return row;
  }

  function nodeCard(node) {
    const card = document.createElement("details");
    card.className = "node-card";
    const summary = document.createElement("summary");
    const idCode = document.createElement("code");
    idCode.textContent = node["@id"];
    const typeEm = document.createElement("em");
    typeEm.textContent = node["@type"];
    summary.append(idCode, " ", typeEm);
    card.appendChild(summary);

    for (const [key, value] of Object.entries(node)) {
      if (READ_ONLY_KEYS.has(key)) continue;
      card.appendChild(fieldEditor(node["@id"], key, value));
    }

    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = context.t("delete");
    remove.addEventListener("click", () => deleteNode(node["@id"]).catch((e) => showError(e.message)));
    card.appendChild(remove);
    return card;
  }

  function render() {
    const draft = root.querySelector("#new-node")?.value;
    // Esqueleto estático sin interpolación; los textos (estado editable del
    // grafo) se asignan después con textContent para evitar XSS.
    root.innerHTML = `
      <h2></h2>
      <div class="panel-actions">
        <button id="btn-export"></button>
        <button id="btn-import"></button>
        <input id="import-file" type="file" accept=".jsonld,application/json" hidden>
      </div>
      <div class="panel-create">
        <textarea id="new-node" rows="3" spellcheck="false"></textarea>
        <button id="btn-create"></button>
      </div>
      <div id="panel-error"></div>
      <h3></h3>
      <div id="node-list"></div>
    `;
    root.querySelector("h2").textContent = context.t("panel");
    root.querySelector("#btn-export").textContent = context.t("exportConfig");
    root.querySelector("#btn-import").textContent = context.t("importConfig");
    root.querySelector("#btn-create").textContent = context.t("createNode");
    root.querySelector("#new-node").value =
      draft ?? '{"@id": "fe:custom/1", "@type": "fe:CustomNode", "fe:value": 1}';
    root.querySelector("h3").textContent =
      `${context.t("nodes")} (${documentState["@graph"].length})`;

    const list = root.querySelector("#node-list");
    for (const node of documentState["@graph"]) list.appendChild(nodeCard(node));

    root.querySelector("#btn-export").addEventListener("click", async () => {
      const response = await fetch("/api/config/export");
      const blob = new Blob([JSON.stringify(await response.json(), null, 2)], {
        type: "application/ld+json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "configuracion.jsonld";
      link.click();
      URL.revokeObjectURL(link.href);
    });

    const fileInput = root.querySelector("#import-file");
    root.querySelector("#btn-import").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const response = await fetch("/api/config/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: await file.text(),
        });
        if (!response.ok) {
          const detail = await response.json().catch(() => ({}));
          throw new Error(detail.detail ?? `import: ${response.status}`);
        }
        if (onImported) onImported();
      } catch (error) {
        showError(error.message);
      }
    });

    root.querySelector("#btn-create").addEventListener("click", () => {
      try {
        createNode(JSON.parse(root.querySelector("#new-node").value)).catch((e) =>
          showError(e.message),
        );
      } catch {
        showError(context.t("invalidJson"));
      }
    });
  }

  function refresh(stateDocument) {
    documentState = stateDocument;
    if (!root.hidden) render();
  }

  // Mantiene la copia local del grafo al día con los eventos del WebSocket.
  function applyEvent(event) {
    const graph = documentState["@graph"];
    const node = event.node ?? {};
    switch (event.op) {
      case "create":
        graph.push(node);
        break;
      case "update":
      case "recalculate": {
        const index = graph.findIndex((existing) => existing["@id"] === node["@id"]);
        if (index >= 0) graph[index] = node;
        break;
      }
      case "delete": {
        const index = graph.findIndex((existing) => existing["@id"] === node["@id"]);
        if (index >= 0) graph.splice(index, 1);
        break;
      }
      default:
        return; // reload: el orquestador recarga el documento completo
    }
    if (!root.hidden) render();
  }

  function setOpen(open) {
    root.hidden = !open;
    if (open) render();
  }

  context.onChange(() => {
    if (!root.hidden) render();
  });

  return { element: root, refresh, applyEvent, setOpen, isOpen: () => !root.hidden };
}
