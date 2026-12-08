@echo off
cd /d "%~dp0"
start "kotoba-tabi server" /min python -m http.server 8770 --bind 127.0.0.1
timeout /t 2 >nul
start "" msedge "http://localhost:8770/"
