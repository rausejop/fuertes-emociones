---
name: jsonld-graph-engine
description: Trabajar con el motor de estado JSON-LD del proyecto (src/core/graph_engine.py) - CRUD de nodos, suscripciones reactivas, cascada de recálculo, validación RDFLib e import/export .jsonld. Usar al añadir estado nuevo, depurar reactividad o exponer parámetros en la API/UI.
---

# Motor de grafo JSON-LD reactivo (REQ-NF-01 / REQ-NF-02)

## Contexto
Todo el estado de la app vive como nodos JSON-LD (`@id` + `@type` obligatorios,
contexto `fe:` = `https://fuertes-emociones.local/vocab#`) dentro de un
`GraphEngine` thread-safe (RLock). Las referencias entre nodos son objetos
`{"@id": "..."}`; al actualizar un nodo, sus dependientes transitivos reciben
eventos `recalculate` (BFS con protección frente a ciclos).

## Implementación
- `src/core/graph_engine.py` — `GraphEngine` (create/read/update/delete,
  `subscribe`, `to_document`, `load_document`, `validate` con RDFLib) y
  `build_default_state`.
- `src/core/io_manager.py` — `export_configuration` / `import_configuration`
  a ficheros `.jsonld`; errores controlados `ConfigurationIOError` y estado
  previo intacto ante documentos corruptos.
- `src/server.py` — API REST (`/api/nodes...`, `/api/config/export|import`) y
  WebSocket `/ws/state` que empuja cada evento del grafo a los clientes.
  El puente motor→bucle asyncio se hace en el `lifespan` con
  `loop.call_soon_threadsafe` (el motor notifica de forma síncrona desde
  cualquier hilo).

## Estado por defecto: 21 nodos (varios tests cuentan ese número)
- `fe:config/app` (`fe:AppConfiguration`): theme, language, syncOffsetMs,
  playbackRate, shadows.
- `fe:config/audience` (`fe:AudienceConfig`): count.
- `fe:config/tablature` (`fe:TablatureConfig`): fontSize, stringColors[6].
- `fe:config/lyrics` (`fe:LyricsConfig`): panelVisible, showBand, showSong, align,
  fontFamily, bandColor, songColor (panel fijo grupo/canción superpuesto).
- `fe:track/{instrumento}` ×7 (`fe:AudioTrack`): volume, muted, speedCoefficient,
  eqLowDb/eqMidDb/eqHighDb.
- `fe:scene/stage` (`fe:StageScene`): referencia a config y a las 7 pistas.
- `fe:stave/{track}` ×7 (`fe:StaveConfig`): labelEs, labelEn, color, order.
- `fe:i18n/{es,en}` ×2 (`fe:LabelMap`): mapa de etiquetas de UI (i18n ES/EN).

Tipos de evento del grafo (en `op`): create, update, recalculate, delete, reload.

## SEVEN_STEMS vive AQUÍ (no en extractor)
`SEVEN_STEMS` (la tupla canónica de 7 pistas) se define en `graph_engine.py`, en
el núcleo LIGERO, y `src/audio/extractor.py` la reexporta. Motivo: que el
servidor del concierto no importe `extractor`→`soundfile`/torch solo por una
constante (clave para el distribuible ligero; ver skill `desktop-distributable`).
NO volver a poner `from src.audio.extractor import SEVEN_STEMS` en el núcleo.

## Datos de análisis por canción (no son estado por defecto)
El `analysis.jsonld` de cada canción añade tipos propios: `fe:SongInfo` (ficha:
título, artista, álbum, año, compositor, sello, significado, historia, anécdotas,
tracklist, fuentes, cover, audience, channelMap, trackLabels), `fe:BandMember`
(roster: name/role/track/model/kind/pose/instrument/pos), `fe:NoteEvent`,
`fe:BeatGrid`, `fe:OnsetGrid`(+onsetKinds), `fe:Envelope`×7, `fe:SpectralProfile`×7,
`fe:ChordEvent`, `fe:KeyEstimate`, `fe:LyricLine`. Esquema HOMOGÉNEO entre
canciones; solo cambian los DATOS (regla del proyecto: nada hardcodeado).

## Reglas no obvias
- El `@id` es inmutable en `update`; borrar un nodo referenciado se rechaza
  (HTTP 409 en la API). Códigos: 404 desconocido, 422 inválido, 409 referenciado.
- `load_document` valida con RDFLib ANTES de confirmar; si falla, restaura el
  estado anterior (rollback).
- Las rutas de la API usan `{node_id:path}` para que los `@id` con `/` y `:`
  (p. ej. `fe:config/app`) funcionen como path params.
- Si añades un nodo al estado por defecto, actualiza las aserciones de conteo
  en `tests/test_graph_reactivity.py` (== 21) o los tests fallan.
- El frontend NO muta el estado en local: edita el nodo por la API y reacciona
  cuando el cambio vuelve por WebSocket (fuente de verdad única).

## Ejemplo de uso
```python
from src.core.graph_engine import GraphEngine, build_default_state
engine = GraphEngine(); build_default_state(engine)
engine.subscribe(lambda op, node: print(op, node["@id"]))
engine.update("fe:config/app", {"fe:theme": "light"})  # update + recalculate(fe:scene/stage)
```
Verificación: `uv run pytest tests/test_graph_reactivity.py -q`.
