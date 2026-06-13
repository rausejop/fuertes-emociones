"""Benchmark de rendimiento del motor reactivo (criterios de aceptación medibles).

REQ-NF-02: la propagación edición→recálculo debe caber en el presupuesto de un
frame (p95 < 16 ms) con un grafo poblado y dependientes en cascada.
Los FPS y la latencia de audio (REQ-NF-03) se miden en el navegador real
durante la verificación de hito y se registran en CLAUDE.md.

Trazabilidad: REQ-NF-02, REQ-NF-03.
"""

from __future__ import annotations

import logging
import statistics
import time

from src.core.graph_engine import GraphEngine, build_default_state

logger = logging.getLogger(__name__)

FRAME_BUDGET_S = 0.016  # criterio de aceptación REQ-NF-02 (p95 < 16 ms)
EXTRA_NODES = 300
UPDATE_ITERATIONS = 200


def test_update_propagation_latency_under_frame_budget() -> None:
    """p95 de latencia de update (incluida la cascada y notificación) < 16 ms.

    El grafo se puebla con 300 nodos extra que dependen de la pista editada,
    de modo que cada update dispara la cascada completa de recálculo.

    Trazabilidad: REQ-NF-02 (criterio de aceptación).
    """
    engine = GraphEngine()
    build_default_state(engine)
    for index in range(EXTRA_NODES):
        engine.create(
            {
                "@id": f"fe:bench/{index:04d}",
                "@type": "fe:BenchNode",
                "fe:source": {"@id": "fe:track/vocals"},
                "fe:value": index,
            }
        )

    received: list[int] = [0]
    engine.subscribe(lambda _op, _node: received.__setitem__(0, received[0] + 1))

    latencies: list[float] = []
    for iteration in range(UPDATE_ITERATIONS):
        start = time.perf_counter()
        engine.update("fe:track/vocals", {"fe:volume": 0.5 + (iteration % 50) / 100.0})
        latencies.append(time.perf_counter() - start)

    p50 = statistics.median(latencies)
    p95 = statistics.quantiles(latencies, n=20)[18]
    worst = max(latencies)
    logger.info(
        "REQ-NF-02: latencia update+cascada con %d dependientes — p50=%.3fms p95=%.3fms max=%.3fms "
        "(%d eventos notificados)",
        EXTRA_NODES,
        p50 * 1000,
        p95 * 1000,
        worst * 1000,
        received[0],
    )
    assert received[0] >= UPDATE_ITERATIONS * (EXTRA_NODES + 1)  # update + recalculates
    assert p95 < FRAME_BUDGET_S
