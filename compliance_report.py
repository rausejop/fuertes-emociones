"""Compila la matriz de trazabilidad escaneando las etiquetas de los docstrings.

Recorre ``src/`` y ``tests/`` buscando líneas ``Trazabilidad: REQ-...`` en los
docstrings de módulos, clases y funciones, y emite la matriz requisito→código
junto con los requisitos aún sin cobertura (pendientes de hitos futuros).

Trazabilidad: specs.txt §2 y §10 (matriz de trazabilidad y evidencias).
"""

from __future__ import annotations

import ast
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCAN_DIRS = ("src", "tests")
REQ_PATTERN = re.compile(r"REQ-(?:F|NF)-\d{2}")

ALL_REQUIREMENTS = [
    *(f"REQ-F-{i:02d}" for i in range(1, 11)),
    *(f"REQ-NF-{i:02d}" for i in range(1, 4)),
]


def extract_tags(path: Path) -> dict[str, list[str]]:
    """Devuelve un mapa requisito → ubicaciones etiquetadas dentro de un fichero.

    Trazabilidad: specs.txt §2.
    """
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found: dict[str, list[str]] = defaultdict(list)
    nodes: list[tuple[str, ast.AST]] = [(path.stem, tree)]
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            nodes.append((f"{path.stem}.{node.name}", node))
    for label, node in nodes:
        docstring = ast.get_docstring(node)  # type: ignore[arg-type]
        if not docstring or "Trazabilidad:" not in docstring:
            continue
        rel = path.relative_to(ROOT)
        for req in REQ_PATTERN.findall(docstring):
            found[req].append(f"{rel}::{label}")
    return found


def extract_js_tags(path: Path) -> dict[str, list[str]]:
    """Extrae los IDs de requisito etiquetados en los comentarios de un fichero JS.

    Trazabilidad: specs.txt §2 (los controladores Three.js también se rastrean).
    """
    found: dict[str, list[str]] = defaultdict(list)
    text = path.read_text(encoding="utf-8")
    if "Trazabilidad:" not in text:
        return found
    rel = path.relative_to(ROOT)
    for req in sorted(set(REQ_PATTERN.findall(text))):
        found[req].append(str(rel))
    return found


def build_matrix() -> dict[str, list[str]]:
    """Agrega las etiquetas de los ficheros Python y JavaScript del proyecto.

    Trazabilidad: specs.txt §2.
    """
    matrix: dict[str, list[str]] = defaultdict(list)
    for directory in SCAN_DIRS:
        for path in sorted((ROOT / directory).rglob("*.py")):
            for req, locations in extract_tags(path).items():
                matrix[req].extend(locations)
    for path in sorted((ROOT / "src" / "render").rglob("*.js")):
        if "vendor" in path.parts:
            continue
        for req, locations in extract_js_tags(path).items():
            matrix[req].extend(locations)
    return matrix


def main() -> int:
    """Imprime la matriz de trazabilidad y los requisitos sin cobertura.

    Trazabilidad: specs.txt §10 (evidencias de verificación).
    """
    matrix = build_matrix()
    print("MATRIZ DE TRAZABILIDAD")
    print("=" * 60)
    for req in ALL_REQUIREMENTS:
        locations = matrix.get(req, [])
        status = "CUBIERTO" if locations else "PENDIENTE"
        print(f"\n{req} [{status}]")
        for location in locations:
            print(f"  - {location}")
    unknown = sorted(set(matrix) - set(ALL_REQUIREMENTS))
    if unknown:
        print(f"\nAVISO: IDs no reconocidos en specs.txt: {', '.join(unknown)}")
    covered = sum(1 for req in ALL_REQUIREMENTS if matrix.get(req))
    print(f"\nCobertura: {covered}/{len(ALL_REQUIREMENTS)} requisitos con código etiquetado.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
