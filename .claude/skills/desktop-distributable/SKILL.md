---
name: desktop-distributable
description: Construir el distribuible de escritorio Windows con PyInstaller (fuertes_emociones.spec + scripts/build_dist.py) - empaqueta el concierto (FastAPI/uvicorn + frontend + WebView2) excluyendo el stack pesado de IA. Usar al generar el .exe, depurar el bundle congelado o tocar rutas de assets/datos en modo frozen.
---

# Distribuible de escritorio (PyInstaller) — REQ-NF-03

## Contexto
`uv run python scripts/build_dist.py` genera `dist/FuertesEmociones/` (onedir):
1. `pyinstaller fuertes_emociones.spec --noconfirm --clean`.
2. Copia `data/songs` JUNTO al `.exe` (carpeta escribible que el launcher reapunta).
3. Escribe `LEEME.txt`.
Flags: `--skip-pyinstaller` (solo recopiar canciones) · `--no-songs`.
PyInstaller es gratuito (cumple specs.txt §0: cero coste, todo open source).

## Qué se empaqueta y qué NO
- SÍ: el CONCIERTO — servidor FastAPI/uvicorn + frontend `src/render/` +
  ventana WebView2 (pywebview/pythonnet) + rdflib + numpy. App ≈ 69 MB.
- NO: el stack de PROCESADO (torch, demucs, librosa, faster-whisper, scipy,
  numba, llvmlite, yt-dlp, soundfile…) — `excludes` en el `.spec`. Procesar
  canciones NUEVAS requiere el entorno `uv sync` (limitación en el LEEME.txt).

## Piezas
- `fuertes_emociones.spec` — `Analysis(['app_launch.py'])`; `Tree("src/render")`
  para los assets; `collect_submodules('uvicorn')` + hiddenimports websockets/h11;
  `collect_all('rdflib')` + `copy_metadata('rdflib')` + plugins JSON-LD;
  `collect_all('webview'/'clr_loader'/'pythonnet')`; `console=True`.
- `app_launch.py` — entry CONGELADO. Si `sys.frozen`, reapunta
  `library.LIBRARY_DIR` a `<exe>/data/songs` (escribible/persistente, NO el bundle
  de solo lectura) antes de arrancar. `RENDER_DIR` se resuelve dentro del bundle.
- `src/main._run_gui` — abre WebView2; si falla (equipo sin WebView2 o problema
  de pythonnet), cae al NAVEGADOR del sistema (`webbrowser.open`).

## Regla NO obvia que hace posible el build ligero
El servidor NO debe importar el stack de audio en carga. `graph_engine.py`
define `SEVEN_STEMS` (núcleo ligero) y `extractor.py` lo REEXPORTA; antes
`graph_engine` hacía `from src.audio.extractor import SEVEN_STEMS`, que arrastraba
`soundfile`→audio→torch y hacía CRASHEAR el `.exe` al arrancar
(`ModuleNotFoundError: soundfile`). Las demás libs pesadas ya eran import perezoso
dentro de `library.process_song`. Si vuelves a importar audio en el núcleo, el
distribuible se rompe.

## Verificación del .exe (no solo en dev)
`FuertesEmociones.exe --no-gui` (argparse funciona en el congelado) y comprobar:
`/health`, index, `/api/songs`, `/analysis`, `/stems/*.wav`, `/api/config/export`
+ `import` (confirma el plugin JSON-LD de rdflib), y concierto E2E con Playwright
(0 errores). Tamaños: app 69 MB · exe ~13 MB · ~1,07 GB con las 4 canciones.
