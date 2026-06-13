"""Orquestador principal: arranca el servidor FastAPI local y la ventana pywebview.

Modo por defecto: servidor en un hilo de fondo + ventana de escritorio nativa
(WebView2 en Windows 11). Con ``--no-gui`` arranca solo el servidor, lo que
permite verificar el arranque en tests y entornos sin escritorio.

Trazabilidad: REQ-NF-03 (aplicación de escritorio Windows 11).
"""

from __future__ import annotations

import argparse
import threading
import time

import uvicorn

from src.server import create_app

HOST = "127.0.0.1"
PORT = 8765
_STARTUP_TIMEOUT_S = 15.0


def start_server_in_thread(host: str, port: int) -> tuple[uvicorn.Server, threading.Thread]:
    """Arranca uvicorn en un hilo daemon y devuelve el servidor y su hilo.

    El servidor se detiene poniendo ``server.should_exit = True``.

    Trazabilidad: REQ-NF-03.
    """
    config = uvicorn.Config(create_app(), host=host, port=port, log_level="warning")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, name="uvicorn-server", daemon=True)
    thread.start()
    return server, thread


def wait_until_started(server: uvicorn.Server, timeout_s: float = _STARTUP_TIMEOUT_S) -> bool:
    """Espera a que el servidor acepte conexiones; devuelve False si agota el tiempo.

    Trazabilidad: REQ-NF-03.
    """
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if server.started:
            return True
        time.sleep(0.05)
    return False


def main(argv: list[str] | None = None) -> int:
    """Punto de entrada de la aplicación de escritorio.

    Trazabilidad: REQ-NF-03.
    """
    parser = argparse.ArgumentParser(description="Visualizador musical 3D — Fuertes Emociones")
    parser.add_argument(
        "--no-gui",
        action="store_true",
        help="Arranca solo el servidor local (sin ventana), útil para verificación.",
    )
    args = parser.parse_args(argv)

    server, thread = start_server_in_thread(HOST, PORT)
    if not wait_until_started(server):
        server.should_exit = True
        thread.join(timeout=5)
        print(f"ERROR: el servidor no arrancó en {HOST}:{PORT}.")
        return 1

    url = f"http://{HOST}:{PORT}/"
    if args.no_gui:
        print(f"Servidor activo en {url} — Ctrl+C para salir.")
        try:
            while thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
    else:
        _run_gui(url, thread)

    server.should_exit = True
    thread.join(timeout=5)
    return 0


def _run_gui(url: str, thread: threading.Thread) -> None:
    """Abre la ventana de escritorio (WebView2); si falla, cae al navegador.

    En el ejecutable empaquetado WebView2/pywebview puede no inicializarse en
    algunos equipos; el fallback al navegador del sistema mantiene la app usable.

    Trazabilidad: REQ-NF-03.
    """
    try:
        import webview

        webview.create_window("Fuertes Emociones — Visualizador 3D", url)
        webview.start()
    except Exception as exc:  # noqa: BLE001 - fallback robusto en distribución
        import webbrowser

        print(f"AVISO: ventana nativa no disponible ({exc}); abriendo el navegador.")
        webbrowser.open(url)
        try:
            while thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
