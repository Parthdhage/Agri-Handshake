@echo off
setlocal
cd /d "%~dp0"
call npm ci
if errorlevel 1 exit /b 1
pushd backend
call npm ci
if errorlevel 1 exit /b 1
popd
pushd frontend
call npm ci
if errorlevel 1 exit /b 1
popd
echo Installed root, backend and frontend dependencies. See README.md for the four-terminal local startup.
