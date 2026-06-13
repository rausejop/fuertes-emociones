"""Importación y exportación de la configuración completa a ficheros ``.jsonld``.

Trazabilidad: REQ-F-10 (botones Importar/Exportar Configuración), REQ-NF-01.
"""

from __future__ import annotations

import json
from pathlib import Path

from src.core.graph_engine import GraphEngine, GraphValidationError


class ConfigurationIOError(RuntimeError):
    """Fallo controlado de lectura/escritura de configuración (specs.txt §10).

    Trazabilidad: REQ-F-10.
    """


def export_configuration(engine: GraphEngine, path: Path) -> Path:
    """Vuelca el estado completo del grafo a un documento ``.jsonld`` en disco.

    Fuerza la extensión ``.jsonld`` y devuelve la ruta final escrita.

    Trazabilidad: REQ-F-10 (Exportar Configuración).
    """
    if path.suffix.lower() != ".jsonld":
        path = path.with_suffix(".jsonld")
    document = engine.to_document()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(document, indent=2, ensure_ascii=False), encoding="utf-8")
    except OSError as exc:
        raise ConfigurationIOError(f"No se pudo escribir la configuración en {path}: {exc}") from exc
    return path


def import_configuration(engine: GraphEngine, path: Path) -> int:
    """Restaura todo el estado del grafo desde un fichero ``.jsonld`` validado.

    Ante JSON corrupto o JSON-LD inválido lanza ``ConfigurationIOError`` y el
    estado previo del motor queda intacto. Devuelve el número de nodos cargados.

    Trazabilidad: REQ-F-10 (Importar Configuración), REQ-NF-01.
    """
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ConfigurationIOError(f"No se pudo leer la configuración de {path}: {exc}") from exc
    try:
        document = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ConfigurationIOError(f"JSON corrupto en {path}: {exc}") from exc
    try:
        engine.load_document(document)
    except GraphValidationError as exc:
        raise ConfigurationIOError(f"JSON-LD inválido en {path}: {exc}") from exc
    return len(engine.read_all())
