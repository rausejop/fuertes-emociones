"""Tests del motor de grafo JSON-LD: CRUD, reactividad, validación RDFLib e import/export.

Trazabilidad: REQ-NF-01 (JSON-LD validado), REQ-NF-02 (CRUD reactivo),
REQ-F-10 (Importar/Exportar Configuración).
"""

from __future__ import annotations

import logging
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from src.core.graph_engine import (
    GraphEngine,
    GraphValidationError,
    UnknownNodeError,
    build_default_state,
)
from src.core.io_manager import (
    ConfigurationIOError,
    export_configuration,
    import_configuration,
)
from src.server import create_app

logger = logging.getLogger(__name__)


def _engine_with_default_state() -> GraphEngine:
    engine = GraphEngine()
    build_default_state(engine)
    return engine


# --------------------------------------------------------------------- CRUD


def test_crud_roundtrip() -> None:
    """Create, Read, Update y Delete funcionan sobre nodos JSON-LD válidos.

    Trazabilidad: REQ-NF-02.
    """
    engine = GraphEngine()
    node = {"@id": "fe:test/a", "@type": "fe:TestNode", "fe:value": 1}
    created = engine.create(node)
    assert created["fe:value"] == 1
    assert engine.read("fe:test/a")["@type"] == "fe:TestNode"

    updated = engine.update("fe:test/a", {"fe:value": 2})
    assert updated["fe:value"] == 2

    engine.delete("fe:test/a")
    with pytest.raises(UnknownNodeError):
        engine.read("fe:test/a")


def test_node_requires_id_and_type() -> None:
    """Nodos sin @id o sin @type se rechazan (todo es un nodo JSON-LD válido).

    Trazabilidad: REQ-NF-01.
    """
    engine = GraphEngine()
    with pytest.raises(GraphValidationError):
        engine.create({"@type": "fe:TestNode"})
    with pytest.raises(GraphValidationError):
        engine.create({"@id": "fe:test/sin-tipo"})


def test_duplicate_and_immutable_id_rejected() -> None:
    """No se permiten @id duplicados ni cambiar el @id al actualizar.

    Trazabilidad: REQ-NF-01, REQ-NF-02.
    """
    engine = GraphEngine()
    engine.create({"@id": "fe:test/a", "@type": "fe:TestNode"})
    with pytest.raises(GraphValidationError):
        engine.create({"@id": "fe:test/a", "@type": "fe:TestNode"})
    with pytest.raises(GraphValidationError):
        engine.update("fe:test/a", {"@id": "fe:test/otro"})


def test_delete_referenced_node_is_refused() -> None:
    """Borrar un nodo referenciado por otros viola la integridad y se rechaza.

    Trazabilidad: REQ-NF-02.
    """
    engine = _engine_with_default_state()
    with pytest.raises(GraphValidationError):
        engine.delete("fe:config/app")  # referenciado por fe:scene/stage


# -------------------------------------------------------------- reactividad


def test_update_cascades_to_transitive_dependents() -> None:
    """Actualizar un nodo emite 'update' y 'recalculate' para dependientes transitivos.

    Trazabilidad: REQ-NF-02 (recálculo en cascada).
    """
    engine = GraphEngine()
    engine.create({"@id": "fe:n/a", "@type": "fe:T", "fe:value": 1})
    engine.create({"@id": "fe:n/b", "@type": "fe:T", "fe:source": {"@id": "fe:n/a"}})
    engine.create({"@id": "fe:n/c", "@type": "fe:T", "fe:source": {"@id": "fe:n/b"}})

    events: list[tuple[str, str]] = []
    engine.subscribe(lambda op, node: events.append((op, node["@id"])))

    engine.update("fe:n/a", {"fe:value": 2})
    logger.info("REQ-NF-02: eventos de cascada = %s", events)
    assert events[0] == ("update", "fe:n/a")
    assert ("recalculate", "fe:n/b") in events
    assert ("recalculate", "fe:n/c") in events


def test_cyclic_references_do_not_hang() -> None:
    """Un ciclo de referencias se recorre una sola vez (sin bucle infinito).

    Trazabilidad: REQ-NF-02 (protección frente a ciclos).
    """
    engine = GraphEngine()
    engine.create({"@id": "fe:n/a", "@type": "fe:T"})
    engine.create({"@id": "fe:n/b", "@type": "fe:T", "fe:source": {"@id": "fe:n/a"}})
    engine.update("fe:n/a", {"fe:source": {"@id": "fe:n/b"}})

    events: list[tuple[str, str]] = []
    engine.subscribe(lambda op, node: events.append((op, node["@id"])))
    engine.update("fe:n/a", {"fe:value": 1})

    recalculated = [node_id for op, node_id in events if op == "recalculate"]
    assert recalculated.count("fe:n/b") == 1
    assert "fe:n/a" not in recalculated


def test_unsubscribe_stops_notifications() -> None:
    """La función de baja del suscriptor detiene las notificaciones.

    Trazabilidad: REQ-NF-02.
    """
    engine = GraphEngine()
    events: list[str] = []
    unsubscribe = engine.subscribe(lambda op, _node: events.append(op))
    engine.create({"@id": "fe:n/a", "@type": "fe:T"})
    unsubscribe()
    engine.create({"@id": "fe:n/b", "@type": "fe:T"})
    assert events == ["create"]


# ------------------------------------------------------- validación RDFLib


def test_default_state_validates_as_rdf() -> None:
    """El estado por defecto produce un grafo RDF con al menos un triple por nodo.

    Trazabilidad: REQ-NF-01 (criterio de aceptación).
    """
    engine = _engine_with_default_state()
    triples = engine.validate()
    nodes = len(engine.read_all())
    logger.info("REQ-NF-01: %d triples RDF para %d nodos", triples, nodes)
    assert triples >= nodes == 21  # config(4) + 7 pistas + escenario + 7 pentagramas + 2 i18n


# ------------------------------------------------------------ import/export


def test_export_import_roundtrip(tmp_path: Path) -> None:
    """Exportar y reimportar la configuración restaura el ecosistema completo.

    Trazabilidad: REQ-F-10.
    """
    engine = _engine_with_default_state()
    engine.update("fe:config/app", {"fe:theme": "light", "fe:language": "en"})
    exported = export_configuration(engine, tmp_path / "config")
    assert exported.suffix == ".jsonld"

    restored = GraphEngine()
    count = import_configuration(restored, exported)
    assert count == 21
    config = restored.read("fe:config/app")
    assert config["fe:theme"] == "light"
    assert config["fe:language"] == "en"


def test_import_corrupt_json_keeps_previous_state(tmp_path: Path) -> None:
    """JSON corrupto o JSON-LD inválido no destruyen el estado previo.

    Trazabilidad: REQ-F-10, specs.txt §10 (esquemas dañados).
    """
    engine = _engine_with_default_state()
    corrupt = tmp_path / "corrupt.jsonld"
    corrupt.write_text("esto no es json {", encoding="utf-8")
    with pytest.raises(ConfigurationIOError):
        import_configuration(engine, corrupt)

    invalid = tmp_path / "invalid.jsonld"
    invalid.write_text('{"@graph": [{"sin_id": true}]}', encoding="utf-8")
    with pytest.raises(ConfigurationIOError):
        import_configuration(engine, invalid)

    assert len(engine.read_all()) == 21  # estado intacto


# ------------------------------------------------------------------ API HTTP


def test_api_crud_and_export() -> None:
    """La API REST expone el CRUD granular y el export devuelve el documento completo.

    Trazabilidad: REQ-NF-02, REQ-F-10.
    """
    client = TestClient(create_app())

    response = client.get("/api/nodes/fe:config/app")
    assert response.status_code == 200
    assert response.json()["fe:theme"] == "dark"

    response = client.patch("/api/nodes/fe:config/app", json={"fe:theme": "light"})
    assert response.status_code == 200
    assert response.json()["fe:theme"] == "light"

    response = client.post(
        "/api/nodes", json={"@id": "fe:test/nuevo", "@type": "fe:TestNode", "fe:value": 7}
    )
    assert response.status_code == 201
    assert client.delete("/api/nodes/fe:test/nuevo").status_code == 204

    assert client.get("/api/nodes/fe:no/existe").status_code == 404
    assert client.delete("/api/nodes/fe:config/app").status_code == 409  # referenciado

    document = client.get("/api/config/export").json()
    assert "@context" in document
    assert len(document["@graph"]) == 21


def test_websocket_pushes_update_and_recalculate() -> None:
    """Editar un nodo por la API empuja eventos en caliente por el WebSocket.

    Trazabilidad: REQ-NF-02 (propagación instantánea sin recarga).
    """
    with TestClient(create_app()) as client:
        with client.websocket_connect("/ws/state") as websocket:
            client.patch("/api/nodes/fe:config/app", json={"fe:syncOffsetMs": 25})
            first = websocket.receive_json()
            second = websocket.receive_json()

    assert first["op"] == "update"
    assert first["node"]["@id"] == "fe:config/app"
    assert first["node"]["fe:syncOffsetMs"] == 25
    assert second["op"] == "recalculate"
    assert second["node"]["@id"] == "fe:scene/stage"
