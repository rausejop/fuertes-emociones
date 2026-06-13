# Requisitos no funcionales (REQ-NF-01 … REQ-NF-03)

Fuente de verdad: `specs.txt` §2 (incluye los criterios de aceptación completos).

| ID | Requisito | Hito | Verificación |
|----|-----------|------|--------------|
| REQ-NF-01 | 100% del estado interno como nodos JSON-LD (`@context`, `@type`, `@id`) validados con RDFLib | M2 | `tests/test_graph_reactivity.py` |
| REQ-NF-02 | CRUD reactivo: propagación edición→recálculo dentro del presupuesto de frame (p95 < 16 ms) sin bloquear el audio | M2 / M5 | benchmark de latencia |
| REQ-NF-03 | Windows 11: 60 FPS estables y latencia de audio < 20 ms (WASAPI) | M0 (arranque) / M5 (medición) | `tests/test_performance_bench.py` |

Restricción transversal (specs.txt §0): sin APIs de pago, sin claves de API, sin
servicios cloud; todo el procesamiento es local y open source.
