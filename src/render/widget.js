// Sistema de widgets: cada panel flotante tiene controles de ventana
// (✕ cerrar, ▼ minimizar/alternar, ▲ maximizar/restaurar). Los cerrados se
// recuperan con el botón ▦ del topbar o desde Configuración > Widgets.
// Trazabilidad: REQ-F-10 (controles globales de UI).

const closedWidgets = new Set();

function restoreButton() {
  return document.getElementById("restore-widgets");
}

function updateRestoreButton() {
  const button = restoreButton();
  if (button) button.hidden = closedWidgets.size === 0;
}

function notifyVisibility() {
  document.dispatchEvent(new CustomEvent("widget-visibility"));
}

// Muestra u oculta un widget por id; al mostrarlo se restaura completo
// (sin minimizar ni maximizar), para que siempre reaparezca visible.
export function setWidgetVisible(id, visible) {
  const widget = document.getElementById(id);
  if (!widget) return;
  widget.hidden = !visible;
  if (visible) {
    widget.classList.remove("min", "max");
    closedWidgets.delete(widget);
  } else {
    closedWidgets.add(widget);
  }
  updateRestoreButton();
  notifyVisibility();
}

export function isWidgetVisible(id) {
  const widget = document.getElementById(id);
  return Boolean(widget) && !widget.hidden;
}

function controlButton(symbol, action, title, titleEn) {
  const button = document.createElement("button");
  button.dataset.w = action;
  button.textContent = symbol;
  button.title = title;
  button.dataset.enTitle = titleEn; // traducción al inglés (data-en-title)
  return button;
}

// `name` puede ser una cadena (ES) o {es, en} para localizar el título.
export function widgetBar(name = "") {
  const bar = document.createElement("div");
  bar.className = "widget-bar";
  const es = typeof name === "object" ? name.es : name;
  const en = typeof name === "object" ? name.en : null;
  if (es) {
    const label = document.createElement("span");
    label.className = "widget-name";
    label.textContent = es;
    if (en) label.dataset.enText = en;
    bar.appendChild(label);
  }
  bar.append(
    controlButton("✥", "move", "Mover (mantén pulsado y arrastra)", "Move (press and drag)"),
    controlButton("▼", "min", "Minimizar", "Minimize"),
    controlButton("▲", "max", "Maximizar / Restaurar", "Maximize / Restore"),
    controlButton("✕", "close", "Cerrar", "Close"),
  );
  return bar;
}

// Restablece la posición original (definida por CSS) de todos los widgets
// quitando el posicionamiento en línea aplicado al arrastrarlos.
export function resetWidgetPositions() {
  for (const widget of document.querySelectorAll(".widget")) {
    widget.style.left = "";
    widget.style.top = "";
    widget.style.right = "";
    widget.style.bottom = "";
    widget.style.transform = "";
    widget.style.margin = "";
  }
}

// Arrastre: al mantener pulsado el botón ✥ de la barra, el widget sigue al ratón
// y se queda en esa posición (en memoria) hasta cerrar el programa; un botón de
// Configuración o reiniciar restauran las posiciones originales.
function initWidgetDrag() {
  let drag = null;
  document.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest('[data-w="move"]');
    if (!handle) return;
    const widget = handle.closest(".widget");
    if (!widget) return;
    event.preventDefault();
    const rect = widget.getBoundingClientRect();
    drag = { widget, offX: event.clientX - rect.left, offY: event.clientY - rect.top };
    // Fija el widget por left/top (anula right/bottom y el transform de centrado).
    widget.style.transform = "none";
    widget.style.margin = "0";
    widget.style.right = "auto";
    widget.style.bottom = "auto";
    widget.style.left = `${rect.left}px`;
    widget.style.top = `${rect.top}px`;
    widget.classList.add("dragging");
    handle.setPointerCapture?.(event.pointerId);
  });
  document.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const x = Math.max(0, Math.min(window.innerWidth - 40, event.clientX - drag.offX));
    const y = Math.max(0, Math.min(window.innerHeight - 24, event.clientY - drag.offY));
    drag.widget.style.left = `${x}px`;
    drag.widget.style.top = `${y}px`;
  });
  const end = () => {
    if (drag) drag.widget.classList.remove("dragging");
    drag = null;
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
}

// Envuelve un elemento existente en un contenedor de widget con su barra.
// `name` puede ser cadena (ES) o {es, en} para que el nombre se traduzca.
export function makeWidget(id, element, name = "") {
  const wrap = document.createElement("div");
  wrap.className = "widget";
  wrap.id = id;
  wrap.append(widgetBar(name), element);
  document.body.appendChild(wrap);
  return wrap;
}

// Delegación global de los botones min/max/close de todos los widgets.
export function initWidgets() {
  initWidgetDrag();
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-w]");
    if (!button || button.dataset.w === "move") return;
    const widget = button.closest(".widget");
    if (!widget) return;
    switch (button.dataset.w) {
      case "close":
        setWidgetVisible(widget.id, false);
        break;
      case "min":
        // Alterna: minimiza, o restaura si ya estaba minimizado.
        widget.classList.toggle("min");
        widget.classList.remove("max");
        break;
      case "max":
        // Siempre restaura primero; si ya estaba normal, maximiza.
        if (widget.classList.contains("min") || widget.classList.contains("max")) {
          widget.classList.remove("min", "max");
        } else {
          widget.classList.add("max");
        }
        break;
      default:
        break;
    }
  });
  restoreButton()?.addEventListener("click", () => {
    for (const widget of [...closedWidgets]) setWidgetVisible(widget.id, true);
  });
}
