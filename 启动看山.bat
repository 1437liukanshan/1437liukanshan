@echo off
cd /d "%~dp0"
for %%F in (*.exe) do start "" "%%~fF" --no-sandbox --user-data-dir="%~dp0profile"
exit /b 0
