# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec — distribuible de escritorio de «Fuertes Emociones».

Empaqueta el CONCIERTO (servidor FastAPI/uvicorn + frontend + ventana WebView2)
para reproducir canciones YA procesadas. El stack pesado de procesado (torch,
demucs, librosa, faster-whisper, scipy…) se EXCLUYE: solo se importa de forma
perezosa al procesar canciones nuevas, algo que el distribuible no hace (eso
requiere el entorno de desarrollo con `uv sync`). Resultado: un onedir ligero.

Construir:  uv run pyinstaller fuertes_emociones.spec --noconfirm
Las canciones (data/songs) se copian junto al .exe con scripts/build_dist.py.
"""

from PyInstaller.building.datastruct import Tree
from PyInstaller.utils.hooks import collect_all, collect_submodules, copy_metadata

datas = []
binaries = []
hiddenimports = []

# --- uvicorn / FastAPI / websockets: cargan submódulos por nombre dinámicamente.
hiddenimports += collect_submodules("uvicorn")
hiddenimports += [
    "websockets", "websockets.legacy", "websockets.legacy.server",
    "wsproto", "h11", "anyio", "starlette", "fastapi",
]

# --- rdflib: el parser/serializador JSON-LD se registra por entry points.
for pkg in ("rdflib",):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h
datas += copy_metadata("rdflib")
hiddenimports += [
    "rdflib.plugins.parsers.jsonld",
    "rdflib.plugins.serializers.jsonld",
]

# --- pywebview + pythonnet (backend EdgeChromium / WinForms en Windows).
for pkg in ("webview", "clr_loader", "pythonnet", "proxy_tools"):
    try:
        d, b, h = collect_all(pkg)
        datas += d
        binaries += b
        hiddenimports += h
    except Exception:
        pass
hiddenimports += ["clr", "webview.platforms.edgechromium", "webview.platforms.winforms"]

# --- Excluir el stack pesado de procesado (no se usa en el concierto).
excludes = [
    "torch", "torchaudio", "torchvision", "demucs", "scipy", "numba", "llvmlite",
    "faster_whisper", "librosa", "sklearn", "scikit_learn", "ctranslate2",
    "onnxruntime", "yt_dlp", "soundfile", "audioread", "soxr", "samplerate",
    "matplotlib", "IPython", "notebook", "pandas", "tkinter", "PyQt5", "PySide6",
    "PyQt6", "cv2", "sympy", "networkx",
]

a = Analysis(
    ["app_launch.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
)

# Frontend estático (Three.js, módulos JS, index.html, applause.ogg, vendor…).
a.datas += Tree("src/render", prefix="src/render")

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="FuertesEmociones",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
    icon=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="FuertesEmociones",
)
