"""Motor de grafo JSON-LD: almacén reactivo de estado con CRUD y recálculo en cascada.

Cada nodo de estado es un objeto JSON-LD con ``@id`` y ``@type`` obligatorios
bajo el ``@context`` del documento (REQ-NF-01). Las referencias entre nodos se
expresan como ``{"@id": "..."}``; al actualizar un nodo, los dependientes
transitivos reciben un evento ``recalculate`` (REQ-NF-02), con protección
frente a ciclos. La validación semántica se hace parseando el documento
completo con RDFLib.

Trazabilidad: REQ-NF-01 (Arquitectura JSON-LD), REQ-NF-02 (CRUD reactivo).
"""

from __future__ import annotations

import copy
import json
import logging
import threading
from collections.abc import Callable
from typing import Any

logger = logging.getLogger(__name__)

# Las 7 pistas (htdemucs_6s + "winds" derivada). Se define aquí, en el núcleo
# ligero, para que el servidor del concierto NO arrastre el stack de audio/IA
# (soundfile, torch, demucs…) solo por esta constante. `extractor` la reexporta.
SEVEN_STEMS = ("vocals", "guitar", "bass", "drums", "piano", "winds", "others")

JsonNode = dict[str, Any]
Subscriber = Callable[[str, JsonNode], None]

VOCAB = "https://fuertes-emociones.local/vocab#"
DEFAULT_CONTEXT: dict[str, Any] = {"@vocab": VOCAB, "fe": VOCAB}


class GraphValidationError(ValueError):
    """Nodo o documento JSON-LD inválido (ruta de contingencia de specs.txt §10).

    Trazabilidad: REQ-NF-01.
    """


class UnknownNodeError(KeyError):
    """Operación sobre un ``@id`` que no existe en el grafo.

    Trazabilidad: REQ-NF-02.
    """


def _collect_references(value: Any, refs: set[str]) -> None:
    """Acumula en ``refs`` los ``@id`` referenciados dentro de un valor anidado.

    Trazabilidad: REQ-NF-02 (grafo de dependencias entre nodos).
    """
    if isinstance(value, dict):
        if set(value) == {"@id"} and isinstance(value["@id"], str):
            refs.add(value["@id"])
            return
        for key, item in value.items():
            if key != "@id":
                _collect_references(item, refs)
    elif isinstance(value, list):
        for item in value:
            _collect_references(item, refs)


class GraphEngine:
    """Almacén de nodos JSON-LD con CRUD, suscriptores y cascada de recálculo.

    Seguro frente a hilos: todas las mutaciones se serializan con un RLock,
    de modo que el hilo de audio y el servidor pueden operar concurrentemente.

    Trazabilidad: REQ-NF-01, REQ-NF-02.
    """

    def __init__(self, context: dict[str, Any] | None = None) -> None:
        self._context: dict[str, Any] = copy.deepcopy(context or DEFAULT_CONTEXT)
        self._nodes: dict[str, JsonNode] = {}
        self._subscribers: list[Subscriber] = []
        self._lock = threading.RLock()

    # ------------------------------------------------------------------ CRUD

    def create(self, node: JsonNode) -> JsonNode:
        """Crea un nodo nuevo; falla si el ``@id`` ya existe o el nodo es inválido.

        Trazabilidad: REQ-NF-02 (Create).
        """
        node_id = self._require_valid(node)
        with self._lock:
            if node_id in self._nodes:
                raise GraphValidationError(f"ya existe un nodo con @id '{node_id}'")
            stored = copy.deepcopy(node)
            self._nodes[node_id] = stored
        self._notify("create", stored)
        return copy.deepcopy(stored)

    def read(self, node_id: str) -> JsonNode:
        """Devuelve una copia del nodo identificado por ``node_id``.

        Trazabilidad: REQ-NF-02 (Read).
        """
        with self._lock:
            node = self._nodes.get(node_id)
            if node is None:
                raise UnknownNodeError(node_id)
            return copy.deepcopy(node)

    def read_all(self) -> list[JsonNode]:
        """Devuelve copias de todos los nodos del grafo.

        Trazabilidad: REQ-NF-02 (Read).
        """
        with self._lock:
            return [copy.deepcopy(node) for node in self._nodes.values()]

    def update(self, node_id: str, payload: JsonNode) -> JsonNode:
        """Fusiona ``payload`` en el nodo y propaga ``recalculate`` a sus dependientes.

        El ``@id`` es inmutable. La cascada recorre los dependientes
        transitivos en anchura con protección frente a ciclos.

        Trazabilidad: REQ-NF-02 (Update + recálculo en cascada).
        """
        with self._lock:
            node = self._nodes.get(node_id)
            if node is None:
                raise UnknownNodeError(node_id)
            if "@id" in payload and payload["@id"] != node_id:
                raise GraphValidationError("el @id de un nodo es inmutable en una actualización")
            node.update(copy.deepcopy(payload))
            updated = copy.deepcopy(node)
            dependents = self._transitive_dependents(node_id)
        self._notify("update", updated)
        for dependent_id in dependents:
            self._notify("recalculate", self.read(dependent_id))
        return updated

    def delete(self, node_id: str) -> None:
        """Elimina un nodo; se rechaza si otros nodos aún lo referencian.

        Trazabilidad: REQ-NF-02 (Delete con integridad referencial).
        """
        with self._lock:
            if node_id not in self._nodes:
                raise UnknownNodeError(node_id)
            referrers = [
                other_id
                for other_id, other in self._nodes.items()
                if other_id != node_id and node_id in self._references_of(other)
            ]
            if referrers:
                raise GraphValidationError(
                    f"no se puede borrar '{node_id}': referenciado por {sorted(referrers)}"
                )
            node = self._nodes.pop(node_id)
        self._notify("delete", node)

    # ------------------------------------------------------- reactividad

    def subscribe(self, callback: Subscriber) -> Callable[[], None]:
        """Registra un suscriptor de eventos (op, nodo); devuelve la función de baja.

        Trazabilidad: REQ-NF-02 (observadores de eventos).
        """
        with self._lock:
            self._subscribers.append(callback)

        def unsubscribe() -> None:
            with self._lock:
                if callback in self._subscribers:
                    self._subscribers.remove(callback)

        return unsubscribe

    def _notify(self, op: str, node: JsonNode) -> None:
        """Notifica a todos los suscriptores; un suscriptor caído no rompe el CRUD.

        Trazabilidad: REQ-NF-02.
        """
        for callback in tuple(self._subscribers):
            try:
                callback(op, copy.deepcopy(node))
            except Exception:
                logger.exception("Suscriptor falló procesando el evento '%s'", op)

    def _references_of(self, node: JsonNode) -> set[str]:
        """Devuelve los ``@id`` que un nodo referencia en sus propiedades.

        Trazabilidad: REQ-NF-02.
        """
        refs: set[str] = set()
        for key, value in node.items():
            if key != "@id":
                _collect_references(value, refs)
        return refs

    def _transitive_dependents(self, node_id: str) -> list[str]:
        """Dependientes transitivos en orden BFS, cada nodo visitado una sola vez.

        Trazabilidad: REQ-NF-02 (cascada con protección frente a ciclos).
        """
        reverse: dict[str, set[str]] = {}
        for other_id, other in self._nodes.items():
            for ref in self._references_of(other):
                reverse.setdefault(ref, set()).add(other_id)
        ordered: list[str] = []
        visited: set[str] = {node_id}
        frontier: list[str] = [node_id]
        while frontier:
            current = frontier.pop(0)
            for dependent in sorted(reverse.get(current, set())):
                if dependent not in visited:
                    visited.add(dependent)
                    ordered.append(dependent)
                    frontier.append(dependent)
        return ordered

    # ------------------------------------------------- documento y validación

    def to_document(self) -> dict[str, Any]:
        """Serializa todo el estado como documento JSON-LD (``@context`` + ``@graph``).

        Trazabilidad: REQ-NF-01, REQ-F-10 (exportación).
        """
        with self._lock:
            return {
                "@context": copy.deepcopy(self._context),
                "@graph": [copy.deepcopy(node) for node in self._nodes.values()],
            }

    def load_document(self, document: Any) -> None:
        """Reemplaza el estado completo desde un documento JSON-LD validado.

        Si el documento es inválido (estructura o semántica RDF), el estado
        anterior se conserva intacto (contingencia de specs.txt §10).

        Trazabilidad: REQ-NF-01, REQ-F-10 (importación).
        """
        if not isinstance(document, dict) or not isinstance(document.get("@graph"), list):
            raise GraphValidationError("el documento debe ser un objeto JSON-LD con '@graph'")
        validated: dict[str, JsonNode] = {}
        for node in document["@graph"]:
            node_id = self._require_valid(node)
            if node_id in validated:
                raise GraphValidationError(f"@id duplicado en el documento: '{node_id}'")
            validated[node_id] = copy.deepcopy(node)
        with self._lock:
            previous_nodes = self._nodes
            previous_context = self._context
            self._nodes = validated
            if isinstance(document.get("@context"), dict):
                self._context = copy.deepcopy(document["@context"])
            try:
                self.validate()
            except GraphValidationError:
                self._nodes = previous_nodes
                self._context = previous_context
                raise
        self._notify(
            "reload",
            {"@id": "fe:graph/reload", "@type": "fe:GraphReload", "fe:nodeCount": len(validated)},
        )

    def validate(self) -> int:
        """Parsea el documento completo con RDFLib; devuelve el número de triples.

        Trazabilidad: REQ-NF-01 (criterio de aceptación: validación RDFLib).
        """
        import rdflib

        document = self.to_document()
        try:
            graph = rdflib.Graph()
            graph.parse(data=json.dumps(document), format="json-ld")
        except Exception as exc:
            raise GraphValidationError(f"el documento JSON-LD no es RDF válido: {exc}") from exc
        with self._lock:
            node_count = len(self._nodes)
        if len(graph) < node_count:
            raise GraphValidationError(
                f"el grafo RDF ({len(graph)} triples) no refleja los {node_count} nodos"
            )
        return len(graph)

    @staticmethod
    def _require_valid(node: Any) -> str:
        """Exige que el nodo sea un objeto con ``@id`` y ``@type`` de tipo cadena.

        Trazabilidad: REQ-NF-01.
        """
        if not isinstance(node, dict):
            raise GraphValidationError("un nodo JSON-LD debe ser un objeto")
        node_id = node.get("@id")
        node_type = node.get("@type")
        if not isinstance(node_id, str) or not node_id:
            raise GraphValidationError("todo nodo requiere '@id' de tipo cadena no vacía")
        if not isinstance(node_type, str) or not node_type:
            raise GraphValidationError(f"el nodo '{node_id}' requiere '@type' de tipo cadena")
        return node_id


UI_LABELS: dict[str, dict[str, str]] = {
    "es": {
        "play": "▶ Reproducir",
        "pause": "❚❚ Pausa",
        "panel": "Configuración",
        "exportConfig": "Exportar configuración",
        "importConfig": "Importar configuración",
        "exports": "Exportar",
        "createNode": "Crear nodo",
        "delete": "Borrar",
        "ready": "listo",
        "loadingState": "cargando estado…",
        "loadingTracks": "cargando pistas",
        "noAnalysis": "listo (sin análisis: ejecutar scripts/analyze_song.py)",
        "volume": "volumen",
        "muted": "silencio",
        "nodes": "Nodos del grafo",
        "invalidJson": "JSON inválido",
        "chord": "Acorde",
        "next": "Próximos",
        "inS": "en",
        "bassChords": "Acordes",
        "settings": "Ajustes",
        "widgets": "Widgets visibles",
        "stage": "Escenario y reproducción",
        "audience": "Público (personas)",
        "shadows": "Sombras (calidad)",
        "syncOffset": "Offset sinc. A/V (ms)",
        "tablature": "Tablatura",
        "fontSize": "Tamaño de letra",
        "score": "Partitura (texto y color)",
        "applause": "👏 aplausos…",
        "lyrics": "Letra en pantalla",
        "lyricsPanel": "Mostrar panel de letra",
        "lyricsShowBand": "Mostrar grupo",
        "lyricsShowSong": "Mostrar canción",
        "lyricsAlign": "Alineación",
        "lyricsFont": "Tipo de letra",
        "lyricsBandColor": "Color del grupo",
        "lyricsSongColor": "Color de la canción",
        "lyricsEdit": "Editar letra",
        "lyricsSave": "Guardar en disco",
        "lyricsSaved": "letra guardada",
        "alignCenter": "Centrado",
        "alignLeft": "Izquierda",
        "alignRight": "Derecha",
        "layout": "Disposición",
        "resetLayout": "↺ Restablecer posiciones",
    },
    "en": {
        "play": "▶ Play",
        "pause": "❚❚ Pause",
        "panel": "Configuration",
        "exportConfig": "Export configuration",
        "importConfig": "Import configuration",
        "exports": "Export",
        "createNode": "Create node",
        "delete": "Delete",
        "ready": "ready",
        "loadingState": "loading state…",
        "loadingTracks": "loading tracks",
        "noAnalysis": "ready (no analysis: run scripts/analyze_song.py)",
        "volume": "volume",
        "muted": "muted",
        "nodes": "Graph nodes",
        "invalidJson": "invalid JSON",
        "chord": "Chord",
        "next": "Next",
        "inS": "in",
        "bassChords": "Chords",
        "settings": "Settings",
        "widgets": "Visible widgets",
        "stage": "Stage & playback",
        "audience": "Audience (people)",
        "shadows": "Shadows (quality)",
        "syncOffset": "A/V sync offset (ms)",
        "tablature": "Tablature",
        "fontSize": "Font size",
        "score": "Score (label and color)",
        "applause": "👏 applause…",
        "lyrics": "On-screen lyrics",
        "lyricsPanel": "Show lyrics panel",
        "lyricsShowBand": "Show band",
        "lyricsShowSong": "Show song",
        "lyricsAlign": "Alignment",
        "lyricsFont": "Font family",
        "lyricsBandColor": "Band color",
        "lyricsSongColor": "Song color",
        "lyricsEdit": "Edit lyrics",
        "lyricsSave": "Save to disk",
        "lyricsSaved": "lyrics saved",
        "alignCenter": "Center",
        "alignLeft": "Left",
        "alignRight": "Right",
        "layout": "Layout",
        "resetLayout": "↺ Reset positions",
    },
}


def build_default_state(engine: GraphEngine) -> None:
    """Puebla el grafo con el estado inicial: configuración, pistas, escenario e i18n.

    Trazabilidad: REQ-NF-01, REQ-F-10 (tema/idioma/etiquetas como nodos editables).
    """
    engine.create(
        {
            "@id": "fe:config/app",
            "@type": "fe:AppConfiguration",
            "fe:theme": "dark",
            "fe:language": "es",
            "fe:syncOffsetMs": 0,
            "fe:playbackRate": 1.0,
            "fe:shadows": True,
        }
    )
    engine.create(
        {
            "@id": "fe:config/audience",
            "@type": "fe:AudienceConfig",
            "fe:count": 70,
        }
    )
    engine.create(
        {
            "@id": "fe:config/tablature",
            "@type": "fe:TablatureConfig",
            "fe:fontSize": 11,
            "fe:stringColors": ["#b78aff", "#5ec8ff", "#6ef58c", "#ffe066", "#ffb347", "#ff5e7a"],
        }
    )
    # Panel de letra FIJO superpuesto (solo Grupo / Canción, estático; la letra que
    # se mueve va en el telón 3D). Todos sus parámetros son editables y viajan en el
    # import/export del grafo.
    engine.create(
        {
            "@id": "fe:config/lyrics",
            "@type": "fe:LyricsConfig",
            "fe:panelVisible": True,
            "fe:showBand": True,
            "fe:showSong": True,
            "fe:align": "center",
            "fe:fontFamily": "Segoe UI",
            "fe:bandColor": "#7ee8fa",
            "fe:songColor": "#e8e6e3",
        }
    )
    track_refs: list[dict[str, str]] = []
    for instrument in SEVEN_STEMS:
        node_id = f"fe:track/{instrument}"
        engine.create(
            {
                "@id": node_id,
                "@type": "fe:AudioTrack",
                "fe:instrument": instrument,
                "fe:volume": 1.0,
                "fe:muted": False,
                "fe:speedCoefficient": 1.0,
                "fe:eqLowDb": 0.0,
                "fe:eqMidDb": 0.0,
                "fe:eqHighDb": 0.0,
            }
        )
        track_refs.append({"@id": node_id})
    engine.create(
        {
            "@id": "fe:scene/stage",
            "@type": "fe:StageScene",
            "fe:configuration": {"@id": "fe:config/app"},
            "fe:tracks": track_refs,
            "fe:cameraPath": [],
        }
    )
    stave_defaults = [
        ("vocals", "Vocalista", "Vocalist", "#7ee8fa"),
        ("guitar", "Guitarra", "Lead guitar", "#ffb347"),
        ("winds", "Vientos", "Winds", "#e8c468"),
        ("piano", "Piano", "Piano", "#2ee6a8"),
        ("bass", "Bajo", "Bass", "#6db5e8"),
        ("drums", "Batería", "Drums", "#a07ad1"),
        ("others", "Otros", "Others", "#8d93a0"),
    ]
    for order, (track, label_es, label_en, color) in enumerate(stave_defaults):
        engine.create(
            {
                "@id": f"fe:stave/{track}",
                "@type": "fe:StaveConfig",
                "fe:track": {"@id": f"fe:track/{track}"},
                "fe:labelEs": label_es,
                "fe:labelEn": label_en,
                "fe:color": color,
                "fe:order": order,
            }
        )
    for language, labels in UI_LABELS.items():
        engine.create(
            {
                "@id": f"fe:i18n/{language}",
                "@type": "fe:LabelMap",
                "fe:language": language,
                "fe:labels": dict(labels),
            }
        )
