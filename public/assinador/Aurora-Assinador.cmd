@echo off
rem Opens the Aurora Assinador (aurora-assinador.ps1, in this same folder) with Windows PowerShell.
cd /d "%~dp0"
if not exist "aurora-assinador.ps1" (
  echo Coloque o arquivo aurora-assinador.ps1 na mesma pasta deste arquivo.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0aurora-assinador.ps1"
