@echo off
rem ============================================================
rem  Fuertes Emociones - Visualizador Musical 3D
rem  Arranca el servidor local y abre Chrome en la URL correcta.
rem  Todo local y gratuito: sin APIs de pago ni servicios cloud.
rem ============================================================
setlocal
cd /d "%~dp0"

set "URL=http://127.0.0.1:8765/"
set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe;%PATH%"

where uv >nul 2>nul
if errorlevel 1 (
    echo [ERROR] uv no encontrado. Instalalo con:  winget install astral-sh.uv
    pause
    exit /b 1
)

echo Sincronizando entorno Python 3.12 (la primera vez puede tardar)...
uv sync
if errorlevel 1 (
    echo [ERROR] Fallo uv sync. Revisa la salida anterior.
    pause
    exit /b 1
)

echo Cerrando instancias previas del servidor (evita zombies en el puerto 8765)...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -gt 4 } | ForEach-Object { Stop-Process -Id $_ -Force }" >nul 2>nul

echo Arrancando servidor en %URL% ...
start "Fuertes Emociones - Servidor" cmd /k "uv run python -m src.main --no-gui"

rem Espera a que el servidor responda antes de abrir el navegador.
timeout /t 4 /nobreak >nul

if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%URL%"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%URL%"
) else if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" (
    start "" "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" "%URL%"
) else (
    echo Chrome no encontrado; abriendo el navegador por defecto...
    start "" "%URL%"
)

echo.
echo Listo. Para parar, cierra la ventana "Fuertes Emociones - Servidor".
exit /b 0
