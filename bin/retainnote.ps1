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
$cli = Join-Path $PSScriptRoot 'retainnote.mjs'
# Legacy PowerShell strips JSON quotes and splits quoted values at spaces.
# Quote the whole argument for Windows; double embedded quotes and any
# backslashes immediately before a quote (including the closing one).
if ($PSVersionTable.PSVersion -lt [version]'7.3' -or $PSNativeCommandArgumentPassing -eq 'Legacy') {
	for ($i = 0; $i -lt $args.Count; $i++) {
		$args[$i] = '"' + ([string]$args[$i] -replace '(\\*)"', '$1$1""' -replace '(\\+)$', '$1$1') + '"'
	}
}
if ($MyInvocation.ExpectingInput) {
	# Windows PowerShell defaults to ASCII when piping text to a native program.
	$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
	$input | & $node $cli @args
} else {
	& $node $cli @args
}
exit $LASTEXITCODE
