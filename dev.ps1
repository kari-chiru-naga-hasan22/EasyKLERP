# EasyKLERP - PowerShell Local Dev Launcher
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "  Starting EasyKLERP (FastAPI + Vite)" -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan

if (-not (Test-Path "$Root\.venv\Scripts\python.exe")) {
    Write-Host "[ERROR] Virtual environment .venv not found." -ForegroundColor Red
    exit 1
}

Write-Host "[1/2] Launching FastAPI Backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root'; & '.\.venv\Scripts\uvicorn.exe' api.index:app --reload --host 127.0.0.1 --port 8000"

Write-Host "[2/2] Launching Vite Frontend on http://localhost:5173 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root'; npm run dev"

Write-Host "`nBoth servers launched successfully!" -ForegroundColor Cyan
Write-Host "- Backend:  http://127.0.0.1:8000/api/health" -ForegroundColor Yellow
Write-Host "- Frontend: http://localhost:5173`n" -ForegroundColor Yellow
