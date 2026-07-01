@echo off
title ship-tool

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not on your PATH.
  echo Install it from https://nodejs.org/
  pause
  exit /b 1
)

node "%~dp0bin\ship-tool.js" %*
if errorlevel 1 pause
