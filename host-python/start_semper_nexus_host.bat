@echo off
rem Starts the Semper Nexus local host (semper_nexus_host.py) for GunnyBot Explain and Ask GunnyBot.
rem
rem Double-click this file. It looks for semper_nexus_host.py next to this
rem file, then in your Downloads folder, finds Python (Anaconda included),
rem and starts the helper. Keep this window open while you use Semper Nexus;
rem closing it stops the helper.
rem
rem Python is looked for the same way as the PowerShell command on the Semper Nexus setup panel:
rem python.exe or py.exe on PATH, skipping the Microsoft Store placeholder
rem under WindowsApps, then the registry keys Python installs write (PEP 514).
setlocal
title Semper Nexus local host

set "SCRIPT=%~dp0semper_nexus_host.py"
if exist "%SCRIPT%" goto findpython
set "SCRIPT=%USERPROFILE%\Downloads\semper_nexus_host.py"
if exist "%SCRIPT%" goto findpython
echo semper_nexus_host.py was not found.
echo Save it in the same folder as this file, or in your Downloads folder,
echo then double-click this file again.
goto end

:findpython
set "PY="
rem $PATH: keeps where.exe out of the current folder. A double-clicked file
rem runs from its own folder, usually Downloads, where a planted python.exe
rem would otherwise be found first.
for /f "delims=" %%P in ('where $PATH:python.exe $PATH:py.exe 2^>nul ^| findstr /v /i "WindowsApps"') do (
  if not defined PY set "PY=%%P"
)
if defined PY goto run
for %%K in (HKCU HKLM) do (
  for /f "tokens=2,*" %%A in ('reg query "%%K\Software\Python" /s /v ExecutablePath 2^>nul ^| findstr /i /c:"ExecutablePath"') do (
    if not defined PY if exist "%%B" set "PY=%%B"
  )
)
if defined PY goto run
for %%K in (HKCU HKLM) do (
  for /f "tokens=2,*" %%A in ('reg query "%%K\Software\Python" /s /ve 2^>nul ^| findstr /i /c:"REG_SZ"') do (
    if not defined PY if exist "%%B\python.exe" set "PY=%%B\python.exe"
  )
)
if defined PY goto run
echo Python was not found. Install Python 3.9 or later, or Anaconda, from Software Center.
goto end

:run
echo Starting Semper Nexus local host with "%PY%"
echo A Semper Nexus tab opens in your browser at http://127.0.0.1:8767
echo Keep this window open while you use Semper Nexus.
echo.
"%PY%" -I "%SCRIPT%"

:end
echo.
pause
