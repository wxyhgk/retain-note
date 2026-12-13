# Windows PowerShell entry point for retainnote.mjs (bin\retainnote is a POSIX
# script PowerShell cannot run). Node is found as in retainnote.cmd:
# RETAINNOTE_NODE, then the desktop app's bundled node.exe, then PATH.
# The CLI writes UTF-8; a console left at a legacy code page (936/gb2312) makes
# PowerShell decode that output as mojibake, so ask for UTF-8 first.
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$node = $env:RETAINNOTE_NODE
if (-not $node) {
	$bundled = Join-Path $PSScriptRoot '..\..\node.exe'
	if (Test-Path $bundled) { $node = $bundled }
}
if (-not $node) { $node = 'node' }
& $node (Join-Path $PSScriptRoot 'retainnote.mjs') @args
exit $LASTEXITCODE
