@echo off
setlocal
pushd "%~dp0" || exit /b 1
echo Press Ctrl+C in this window to stop collection and exit CodeOrganism.
"%~dp0CodeOrganism.Host.exe" --open-browser
set "ExitCode=%errorlevel%"
popd
if not "%ExitCode%"=="0" pause
exit /b %ExitCode%
