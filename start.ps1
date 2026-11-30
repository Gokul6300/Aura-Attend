# AuraAttend Daily Startup Script (Windows PowerShell)
Write-Host "Starting AuraAttend Docker services..." -ForegroundColor Cyan
docker compose up -d postgres redis backend frontend

Write-Host "Launching Local AI Webcam Worker on port 8090..." -ForegroundColor Cyan
$workerCmd = "cd '$PSScriptRoot\ai_worker'; if (Test-Path .\mini\Scripts\Activate.ps1) { .\mini\Scripts\Activate.ps1 }; `$env:BACKEND_API_URL='http://localhost:8000'; `$env:REDIS_URL='redis://localhost:6379/0'; `$env:CAMERA_SOURCES='CAM_101=0'; python worker.py"
Start-Process powershell -ArgumentList "-NoExit", "-Command", $workerCmd

Start-Sleep -Seconds 3
Start-Process "http://localhost:5173"
