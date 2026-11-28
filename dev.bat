@echo off
chcp 65001 >nul
title EasyKLERP - Local Development Launcher
cd /d "%~dp0"

echo ===================================================
echo   Starting EasyKLERP (FastAPI + Vite)
echo ===================================================

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment .venv not found.
    echo Run: python -m venv .venv ^&^& .\.venv\Scripts\pip install -r api\requirements.txt
    pause
    exit /b 1
)

echo [1/2] Launching FastAPI Backend on http://127.0.0.1:8000 ...
start "EasyKLERP Backend (FastAPI)" cmd /k "chcp 65001 >nul && cd /d %~dp0 && .\.venv\Scripts\uvicorn api.index:app --reload --host 127.0.0.1 --port 8000"

echo [2/2] Launching Vite Frontend on http://localhost:5173 ...
start "EasyKLERP Frontend (Vite)" cmd /k "chcp 65001 >nul && cd /d %~dp0 && npm run dev"

echo.
echo ===================================================
echo   Both servers launched in separate windows!
echo   - Backend:  http://127.0.0.1:8000/api/health
echo   - Frontend: http://localhost:5173
echo ===================================================
