@echo off
rem Windows entry point for retainnote.mjs: PowerShell and cmd.exe cannot run the
rem extensionless POSIX script (bin\retainnote), so this shim forwards to Node.
rem Node is found as the POSIX script finds it: RETAINNOTE_NODE first, then the
rem desktop app's bundled node.exe (resources\node.exe, beside retainnote\bin\),
rem then node on PATH. Kept to single lines (no parenthesized blocks) so the file
rem also parses when Git leaves it with LF endings.
setlocal
rem The CLI writes UTF-8; a legacy console code page (936) would show mojibake.
chcp 65001 >nul
if defined RETAINNOTE_NODE set "NODE=%RETAINNOTE_NODE%"
if not defined NODE if exist "%~dp0..\..\node.exe" set "NODE=%~dp0..\..\node.exe"
if not defined NODE set "NODE=node"
"%NODE%" "%~dp0retainnote.mjs" %*
exit /b %ERRORLEVEL%
