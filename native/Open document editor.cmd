@echo off
"%~dp0vn_example.exe" "%~dp0assets" paragraph --edit
if errorlevel 1 pause
