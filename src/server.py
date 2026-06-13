"""Servidor FastAPI local: UI estática, API CRUD del grafo JSON-LD y canal WebSocket.

El motor de grafo (``GraphEngine``) es la fuente de verdad del estado. La API
REST expone el CRUD granular y el import/export de configuración; el canal
``/ws/state`` empuja cada evento del grafo (create/update/recalculate/delete/
reload) a los clientes conectados para la propagación en caliente al frontend.

Trazabilidad: REQ-NF-01, REQ-NF-02 (canal de estado y CRUD), REQ-F-10 (UI e import/export).
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.types import Scope

from src.core import library
from src.core.graph_engine import (
    GraphEngine,
    GraphValidationError,
    UnknownNodeError,
    build_default_state,
)

RENDER_DIR = Path(__file__).resolve().parent / "render"
CURRENT_MILESTONE = "M5"
STEM_NAMES = {"vocals", "guitar", "bass", "drums", "piano", "winds", "others"}


class NoCacheStaticFiles(StaticFiles):
    """StaticFiles que desactiva la caché del navegador para el frontend.

    Evita que el navegador sirva JS/HTML antiguos desde la caché de disco tras
    una actualización (los módulos ES se cachean por ruta y no revalidan).

    Trazabilidad: REQ-F-10.
    """

    async def get_response(self, path: str, scope: Scope) -> Any:
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        return response


class StateBroadcaster:
    """Distribuye eventos del grafo a las colas de los WebSockets conectados.

    ``publish`` se invoca siempre dentro del bucle de eventos (vía
    ``call_soon_threadsafe`` desde el suscriptor del motor), por lo que el
    acceso al conjunto de colas no necesita bloqueo adicional.

    Trazabilidad: REQ-NF-02 (propagación en caliente backend→frontend).
    """

    def __init__(self) -> None:
        self._queues: set[asyncio.Queue[dict[str, Any]]] = set()

    def register(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        """Da de alta la cola de un cliente WebSocket.

        Trazabilidad: REQ-NF-02.
        """
        self._queues.add(queue)

    def unregister(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        """Da de baja la cola de un cliente desconectado.

        Trazabilidad: REQ-NF-02.
        """
        self._queues.discard(queue)

    def publish(self, event: dict[str, Any]) -> None:
        """Encola el evento en todos los clientes conectados.

        Trazabilidad: REQ-NF-02.
        """
        for queue in tuple(self._queues):
            queue.put_nowait(event)


def create_app() -> FastAPI:
    """Construye la aplicación: estado por defecto, API CRUD, WebSocket y UI estática.

    Trazabilidad: REQ-F-10, REQ-NF-01, REQ-NF-02.
    """
    engine = GraphEngine()
    build_default_state(engine)
    broadcaster = StateBroadcaster()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        loop = asyncio.get_running_loop()

        def forward(op: str, node: dict[str, Any]) -> None:
            loop.call_soon_threadsafe(broadcaster.publish, {"op": op, "node": node})

        unsubscribe = engine.subscribe(forward)
        try:
            yield
        finally:
            unsubscribe()

    app = FastAPI(
        title="Fuertes Emociones — Visualizador 3D", version="0.2.0", lifespan=lifespan
    )
    app.state.engine = engine

    @app.get("/health")
    def health() -> dict[str, str]:
        """Endpoint de salud usado por los tests de arranque y el orquestador.

        Trazabilidad: REQ-NF-03 (verificación de arranque en escritorio).
        """
        return {"status": "ok", "milestone": CURRENT_MILESTONE}

    # ------------------------------------------------------------- API CRUD

    @app.get("/api/nodes")
    def list_nodes() -> dict[str, Any]:
        """Devuelve el documento JSON-LD completo del estado.

        Trazabilidad: REQ-NF-01, REQ-NF-02 (Read).
        """
        return engine.to_document()

    @app.post("/api/nodes", status_code=201)
    def create_node(node: dict[str, Any]) -> dict[str, Any]:
        """Crea un nodo JSON-LD nuevo en el grafo.

        Trazabilidad: REQ-NF-02 (Create).
        """
        try:
            return engine.create(node)
        except GraphValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.get("/api/nodes/{node_id:path}")
    def read_node(node_id: str) -> dict[str, Any]:
        """Lee un nodo por su ``@id``.

        Trazabilidad: REQ-NF-02 (Read).
        """
        try:
            return engine.read(node_id)
        except UnknownNodeError as exc:
            raise HTTPException(status_code=404, detail=f"nodo desconocido: {node_id}") from exc

    @app.patch("/api/nodes/{node_id:path}")
    def update_node(node_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Actualiza un nodo y desencadena el recálculo en cascada de dependientes.

        Trazabilidad: REQ-NF-02 (Update + recálculo).
        """
        try:
            return engine.update(node_id, payload)
        except UnknownNodeError as exc:
            raise HTTPException(status_code=404, detail=f"nodo desconocido: {node_id}") from exc
        except GraphValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.delete("/api/nodes/{node_id:path}", status_code=204)
    def delete_node(node_id: str) -> None:
        """Elimina un nodo si ningún otro lo referencia.

        Trazabilidad: REQ-NF-02 (Delete).
        """
        try:
            engine.delete(node_id)
        except UnknownNodeError as exc:
            raise HTTPException(status_code=404, detail=f"nodo desconocido: {node_id}") from exc
        except GraphValidationError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    # ----------------------------------------------------- import / export

    @app.get("/api/config/export")
    def export_config() -> dict[str, Any]:
        """Devuelve el documento JSON-LD completo para guardarlo como ``.jsonld``.

        Trazabilidad: REQ-F-10 (Exportar Configuración).
        """
        return engine.to_document()

    @app.post("/api/config/import")
    def import_config(document: dict[str, Any]) -> dict[str, int]:
        """Reemplaza todo el estado desde un documento JSON-LD validado.

        Trazabilidad: REQ-F-10 (Importar Configuración).
        """
        try:
            engine.load_document(document)
        except GraphValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return {"nodes": len(engine.read_all())}

    # ------------------------------------------------- biblioteca de canciones

    @app.get("/api/songs")
    def get_songs() -> dict[str, Any]:
        """Lista las canciones del disco con su estado de procesado.

        Trazabilidad: REQ-F-10 (gestión de la lista de canciones).
        """
        return {"songs": library.list_songs()}

    @app.post("/api/songs", status_code=201)
    def add_song(payload: dict[str, Any]) -> dict[str, Any]:
        """Registra una canción por URL y lanza el procesado completo.

        Trazabilidad: REQ-F-01, REQ-F-10 (Create).
        """
        try:
            return library.create_song(str(payload.get("url", "")), payload.get("title"))
        except library.SongLibraryError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.patch("/api/songs/{song_id}")
    def edit_song(song_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Actualiza título o pertenencia al concierto.

        Trazabilidad: REQ-F-10 (Update).
        """
        try:
            return library.update_song(song_id, payload)
        except library.SongLibraryError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/songs/{song_id}/retry")
    def retry_song(song_id: str) -> dict[str, Any]:
        """Relanza el procesado de una canción que terminó en error.

        Trazabilidad: REQ-F-01, specs.txt §10.
        """
        try:
            return library.retry_song(song_id)
        except library.SongLibraryError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.delete("/api/songs/{song_id}", status_code=204)
    def remove_song(song_id: str) -> None:
        """Borra la canción y todo su directorio.

        Trazabilidad: REQ-F-10 (Delete).
        """
        try:
            library.delete_song(song_id)
        except library.SongLibraryError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/songs/{song_id}/analysis")
    def get_song_analysis(song_id: str) -> dict[str, Any]:
        """Documento JSON-LD del análisis de una canción concreta.

        Trazabilidad: REQ-F-02, REQ-F-03, REQ-NF-01.
        """
        path = library.song_dir(song_id) / "analysis.jsonld"
        if not path.exists():
            raise HTTPException(status_code=404, detail="análisis no disponible para esta canción")
        document: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        return document

    @app.get("/api/songs/{song_id}/stems/{stem_name}")
    def get_song_stem(song_id: str, stem_name: str) -> FileResponse:
        """Sirve una pista WAV de la canción para el motor Web Audio.

        Trazabilidad: REQ-F-01 (consumo de pistas por el frontend).
        """
        clean = stem_name.removesuffix(".wav")
        if clean not in STEM_NAMES:
            raise HTTPException(status_code=404, detail=f"pista desconocida: {stem_name}")
        path = library.song_dir(song_id) / "stems" / f"{clean}.wav"
        if not path.exists():
            raise HTTPException(status_code=404, detail="pista no generada")
        return FileResponse(path, media_type="audio/wav")

    @app.get("/api/songs/{song_id}/stems-status")
    def stems_status(song_id: str) -> dict[str, Any]:
        """Devuelve qué pistas están sustituidas (original a salvo).

        Trazabilidad: REQ-F-10.
        """
        from src.core import stem_swap

        return {"replaced": stem_swap.replaced_stems(song_id)}

    @app.put("/api/songs/{song_id}/stems/{stem}/replace")
    async def replace_stem_endpoint(song_id: str, stem: str, request: Request) -> dict[str, str]:
        """Sustituye una pista por el WAV del cuerpo de la petición.

        Trazabilidad: REQ-F-10.
        """
        from src.core import stem_swap

        try:
            stem_swap.replace_stem(song_id, stem, await request.body())
            return {"stem": stem, "status": "reemplazada"}
        except stem_swap.StemSwapError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/api/songs/{song_id}/stems/{stem}/restore")
    def restore_stem_endpoint(song_id: str, stem: str) -> dict[str, str]:
        """Restaura el original de una pista sustituida.

        Trazabilidad: REQ-F-10.
        """
        from src.core import stem_swap

        try:
            stem_swap.restore_stem(song_id, stem)
            return {"stem": stem, "status": "restaurada"}
        except stem_swap.StemSwapError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/songs/{song_id}/cover")
    def get_song_cover(song_id: str) -> FileResponse:
        """Sirve la carátula del disco de la canción (cover.jpg) si existe.

        Trazabilidad: REQ-F-09 (ficha con carátula).
        """
        for name in ("cover.jpg", "cover.png", "cover.jpeg"):
            path = library.song_dir(song_id) / name
            if path.exists():
                return FileResponse(path)
        raise HTTPException(status_code=404, detail="sin carátula")

    @app.get("/api/songs/{song_id}/midi")
    def get_song_midi(song_id: str) -> Response:
        """Exporta la canción completa a un fichero MIDI (descarga).

        Trazabilidad: REQ-F-03, REQ-F-10 (exportación).
        """
        from src.core.midi_export import export_song_midi

        path = library.song_dir(song_id) / "analysis.jsonld"
        if not path.exists():
            raise HTTPException(status_code=404, detail="análisis no disponible para esta canción")
        data = export_song_midi(path)
        return Response(
            content=data,
            media_type="audio/midi",
            headers={"Content-Disposition": f'attachment; filename="{song_id}.mid"'},
        )

    @app.get("/api/songs/{song_id}/sonicpi")
    def get_song_sonicpi(song_id: str) -> Response:
        """Exporta la canción como código Sonic Pi editable (.rb).

        Trazabilidad: REQ-F-10, REQ-F-03.
        """
        from src.core.sonicpi_export import export_song_sonicpi

        path = library.song_dir(song_id) / "analysis.jsonld"
        if not path.exists():
            raise HTTPException(status_code=404, detail="análisis no disponible para esta canción")
        code = export_song_sonicpi(path)
        return Response(
            content=code,
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{song_id}.rb"'},
        )

    @app.get("/api/songs/{song_id}/sonicpi/generate")
    def generate_song_sonicpi(song_id: str) -> dict[str, str]:
        """Devuelve el código Sonic Pi generado en línea (para el editor).

        Trazabilidad: REQ-F-10, REQ-F-03.
        """
        from src.core.sonicpi_export import export_song_sonicpi

        path = library.song_dir(song_id) / "analysis.jsonld"
        if not path.exists():
            raise HTTPException(status_code=404, detail="análisis no disponible para esta canción")
        return {"code": export_song_sonicpi(path)}

    @app.get("/api/songs/{song_id}/sonicpi/scripts")
    def list_sonicpi_scripts(song_id: str) -> dict[str, Any]:
        """Lista los scripts Sonic Pi guardados de la canción.

        Trazabilidad: REQ-F-10.
        """
        from src.core import sonicpi_store

        return sonicpi_store.script_payload(song_id)

    @app.get("/api/songs/{song_id}/sonicpi/scripts/{name}")
    def get_sonicpi_script(song_id: str, name: str) -> dict[str, str]:
        """Devuelve el código de un script guardado.

        Trazabilidad: REQ-F-10.
        """
        from src.core import sonicpi_store

        try:
            return {"name": name, "code": sonicpi_store.load_script(song_id, name)}
        except sonicpi_store.SonicPiStoreError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.put("/api/songs/{song_id}/sonicpi/scripts/{name}")
    def save_sonicpi_script(song_id: str, name: str, payload: dict[str, Any]) -> dict[str, str]:
        """Crea o actualiza un script Sonic Pi.

        Trazabilidad: REQ-F-10.
        """
        from src.core import sonicpi_store

        try:
            saved = sonicpi_store.save_script(song_id, name, str(payload.get("code", "")))
            return {"name": saved}
        except sonicpi_store.SonicPiStoreError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.delete("/api/songs/{song_id}/sonicpi/scripts/{name}", status_code=204)
    def delete_sonicpi_script(song_id: str, name: str) -> None:
        """Borra un script Sonic Pi guardado.

        Trazabilidad: REQ-F-10.
        """
        from src.core import sonicpi_store

        try:
            sonicpi_store.delete_script(song_id, name)
        except sonicpi_store.SonicPiStoreError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/songs/{song_id}/lyrics")
    def get_song_lyrics(song_id: str) -> dict[str, Any]:
        """Devuelve las líneas de letra editables de la canción.

        Trazabilidad: REQ-F-02, REQ-F-10.
        """
        from src.core import lyrics_store

        try:
            return {"lines": lyrics_store.read_lines(song_id)}
        except lyrics_store.LyricsError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.put("/api/songs/{song_id}/lyrics")
    def save_song_lyrics(song_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Graba en disco la letra editada (corrected.txt + analysis.jsonld).

        Trazabilidad: REQ-F-02, REQ-F-10.
        """
        from src.core import lyrics_store

        raw = payload.get("lines")
        if isinstance(raw, str):
            lines = raw.splitlines()
        elif isinstance(raw, list):
            lines = [str(x) for x in raw]
        else:
            raise HTTPException(status_code=422, detail="se esperaba 'lines' (texto o lista)")
        try:
            saved = lyrics_store.save_lines(song_id, lines)
        except lyrics_store.LyricsError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return {"saved": saved}

    # -------------------------------------------------------- canal de estado

    @app.websocket("/ws/state")
    async def state_channel(websocket: WebSocket) -> None:
        """Empuja los eventos del grafo al cliente hasta que se desconecte.

        Trazabilidad: REQ-NF-02 (propagación en caliente sin recarga).
        """
        await websocket.accept()
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        broadcaster.register(queue)
        try:
            while True:
                event = await queue.get()
                await websocket.send_json(event)
        except WebSocketDisconnect:
            pass
        finally:
            broadcaster.unregister(queue)

    app.mount("/", NoCacheStaticFiles(directory=RENDER_DIR, html=True), name="render")
    return app
