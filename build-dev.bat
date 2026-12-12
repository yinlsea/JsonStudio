@echo off
setlocal
cd /d "%~dp0"
REM pnpm install --frozen-lockfile
REM pnpm check
pnpm tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'