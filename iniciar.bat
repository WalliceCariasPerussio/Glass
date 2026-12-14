@echo off
rem Abre o Glass para Windows (servidor + página do PC + placa de vídeo). Fica na bandeja, perto do relógio.
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run app
