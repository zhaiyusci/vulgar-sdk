@echo off
"%~dp0vn_example.exe" "%~dp0assets" block --edit
if errorlevel 1 pause
