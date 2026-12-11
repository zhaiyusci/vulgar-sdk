@echo off
"%~dp0vn_example.exe" "%~dp0assets" formula --edit
if errorlevel 1 pause
