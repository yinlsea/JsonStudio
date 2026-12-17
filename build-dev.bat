@echo off
setlocal
cd /d "%~dp0"
REM pnpm install --frozen-lockfile
REM pnpm check
SET CARGO_TARGET_DIR="F:\A_Software\jsonstudio-target"
pnpm tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'
pause