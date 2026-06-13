"""Aplica la letra oficial corregida manteniendo la sincronía de Whisper.

Alinea palabra a palabra (difflib sobre texto normalizado) la transcripción
automática —que tiene tiempos por palabra— con la letra corregida de
``data/songs/<id>/corrected.txt``; las palabras sin pareja heredan tiempos
interpolados entre vecinas. Después reconstruye las líneas corregidas y las
exporta al ``analysis.jsonld`` de esa canción.

Uso: ``uv run python scripts/apply_corrected_lyrics.py <song-id>``

Trazabilidad: REQ-F-02 (letra correcta con desfase mínimo).
"""

from __future__ import annotations

import argparse
import difflib
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.audio.tracking import LyricLine, lyrics_to_jsonld  # noqa: E402
from src.core import library  # noqa: E402
from src.core.graph_engine import GraphEngine  # noqa: E402
from src.core.io_manager import export_configuration, import_configuration  # noqa: E402

Word = tuple[float, float, str]  # (inicio_s, duración_s, palabra)


def normalize(word: str) -> str:
    """Minúsculas, sin acentos ni puntuación, para comparar palabras.

    Trazabilidad: REQ-F-02.
    """
    decomposed = unicodedata.normalize("NFKD", word.lower())
    return "".join(c for c in decomposed if c.isalnum())


def align_words(reference: list[Word], corrected: list[str]) -> list[Word]:
    """Asigna tiempos de las palabras de referencia a las palabras corregidas.

    Las palabras emparejadas heredan el tiempo exacto; el resto se interpola
    linealmente entre las vecinas asignadas.

    Trazabilidad: REQ-F-02.
    """
    a = [normalize(w) for _t, _d, w in reference]
    b = [normalize(w) for w in corrected]
    assigned: list[Word | None] = [None] * len(corrected)

    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for op, a0, a1, b0, b1 in matcher.get_opcodes():
        if op == "equal":
            for offset in range(a1 - a0):
                t, d, _w = reference[a0 + offset]
                assigned[b0 + offset] = (t, d, corrected[b0 + offset])
        elif op == "replace":
            for offset in range(min(a1 - a0, b1 - b0)):
                t, d, _w = reference[a0 + offset]
                assigned[b0 + offset] = (t, d, corrected[b0 + offset])

    # Interpolación de huecos entre vecinas con tiempo asignado.
    for index, value in enumerate(assigned):
        if value is not None:
            continue
        prev_index = next((i for i in range(index - 1, -1, -1) if assigned[i]), None)
        next_index = next((i for i in range(index + 1, len(assigned)) if assigned[i]), None)
        if prev_index is None and next_index is None:
            assigned[index] = (0.0, 0.3, corrected[index])
            continue
        if prev_index is None:
            t_next = assigned[next_index][0]  # type: ignore[index]
            assigned[index] = (max(0.0, t_next - 0.3), 0.3, corrected[index])
            continue
        prev_t, prev_d, _ = assigned[prev_index]  # type: ignore[misc]
        start = prev_t + prev_d
        if next_index is None:
            assigned[index] = (round(start, 3), 0.3, corrected[index])
        else:
            t_next = assigned[next_index][0]  # type: ignore[index]
            gap = max(t_next - start, 0.05)
            span = gap / (next_index - prev_index)
            position = index - prev_index - 1
            assigned[index] = (round(start + position * span, 3), round(min(span, 0.6), 3), corrected[index])

    # Monotonicidad: el tiempo de una palabra nunca puede ir antes que el de la
    # anterior (una letra avanza). Corrige los desórdenes que difflib introduce
    # con las frases repetidas (líneas colapsadas o saltos hacia atrás).
    result = [value for value in assigned if value is not None]
    last_t = 0.0
    monotonic: list[Word] = []
    for start_s, duration, word in result:
        fixed_start = max(start_s, last_t)
        monotonic.append((round(fixed_start, 3), duration, word))
        last_t = fixed_start
    return monotonic


def main(song_id: str) -> int:
    """Reconstruye las líneas corregidas con tiempos alineados y las exporta.

    Trazabilidad: REQ-F-02.
    """
    directory = library.song_dir(song_id)
    state_path = directory / "analysis.jsonld"
    corrected_path = directory / "corrected.txt"
    if not state_path.exists():
        print(f"ERROR: no existe el analisis de '{song_id}' en {state_path}")
        return 1
    if not corrected_path.exists():
        print(f"ERROR: falta la letra corregida en {corrected_path}")
        return 1

    engine = GraphEngine()
    import_configuration(engine, state_path)
    old_lines = sorted(
        (node for node in engine.read_all() if node["@type"] == "fe:LyricLine"),
        key=lambda node: float(node["fe:startS"]),
    )
    reference: list[Word] = [
        (float(w["t"]), float(w["d"]), str(w["w"]))
        for node in old_lines
        for w in node.get("fe:words", [])
    ]
    if not reference:
        print("ERROR: el analisis no tiene palabras con tiempos; ejecutar --lyrics-only antes.")
        return 1

    corrected_lines = [
        line.strip()
        for line in corrected_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    flat_words: list[str] = []
    line_of_word: list[int] = []
    for line_index, line in enumerate(corrected_lines):
        for word in line.split():
            flat_words.append(word)
            line_of_word.append(line_index)

    timed = align_words(reference, flat_words)

    grouped: dict[int, list[Word]] = {}
    for word_index, timed_word in enumerate(timed):
        grouped.setdefault(line_of_word[word_index], []).append(timed_word)

    new_lines: list[LyricLine] = []
    for line_index, text in enumerate(corrected_lines):
        words = grouped.get(line_index, [])
        if not words:
            continue
        start = words[0][0]
        end = words[-1][0] + words[-1][1]
        new_lines.append(
            LyricLine(start_s=round(start, 3), end_s=round(end, 3), text=text, words=tuple(words))
        )

    for node in old_lines:
        engine.delete(node["@id"])
    for node in lyrics_to_jsonld(new_lines):
        engine.create(node)
    triples = engine.validate()
    exported = export_configuration(engine, state_path)
    print(
        f"Letra corregida aplicada: {len(old_lines)} lineas Whisper -> "
        f"{len(new_lines)} lineas oficiales ({triples} triples) en {exported}"
    )
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Aplica letra corregida a una canción")
    parser.add_argument("song_id", help="id de la canción en data/songs/")
    args = parser.parse_args()
    raise SystemExit(main(args.song_id))
