// Contexto de aplicación: tema (Oscuro/Claro) e idioma (ES/EN) gobernados por
// el grafo JSON-LD. Los conmutadores NO cambian la UI directamente: editan el
// nodo fe:config/app vía CRUD y el cambio vuelve por WebSocket, garantizando
// que todo cliente y el backend comparten el mismo estado (hiperreactividad).
// Las etiquetas se reindexan desde los nodos fe:LabelMap del contexto activo.
// Trazabilidad: REQ-F-10 (conmutadores e i18n), REQ-NF-01, REQ-NF-02.

export async function patchNode(nodeId, payload) {
  const response = await fetch(`/api/nodes/${nodeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail ?? `PATCH ${nodeId}: ${response.status}`);
  }
  return response.json();
}

export class AppContext {
  constructor(stateDocument) {
    this.labelMaps = new Map();
    this.config = {};
    this.listeners = new Set();
    for (const node of stateDocument?.["@graph"] ?? []) this.ingestNode(node);
  }

  ingestNode(node) {
    if (node["@type"] === "fe:LabelMap") {
      this.labelMaps.set(node["fe:language"], node["fe:labels"] ?? {});
      return true;
    }
    if (node["@type"] === "fe:AppConfiguration") {
      this.config = { ...this.config, ...node };
      return true;
    }
    return false;
  }

  // Aplica un evento del canal de estado; notifica si afecta a tema/idioma/etiquetas.
  applyEvent(event) {
    const node = event?.node ?? {};
    if (this.ingestNode(node)) this.notify();
  }

  get language() {
    return this.config["fe:language"] ?? "es";
  }

  get theme() {
    return this.config["fe:theme"] ?? "dark";
  }

  // Reindexado instantáneo de etiquetas desde el mapa del idioma activo.
  t(key) {
    const labels = this.labelMaps.get(this.language) ?? {};
    return labels[key] ?? key;
  }

  async setLanguage(language) {
    await patchNode("fe:config/app", { "fe:language": language });
  }

  async setTheme(theme) {
    await patchNode("fe:config/app", { "fe:theme": theme });
  }

  async toggleLanguage() {
    await this.setLanguage(this.language === "es" ? "en" : "es");
  }

  async toggleTheme() {
    await this.setTheme(this.theme === "dark" ? "light" : "dark");
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener(this);
  }
}
