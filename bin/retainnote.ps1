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
$structured = $args.Count -gt 0 -and $args[0] -ceq '--json-errors'
if (-not $structured -and ($args.Count -eq 0 -or $args[0] -cne '--text-errors')) { $args = @('--text-errors') + $args }
# Legacy PowerShell strips JSON quotes and splits quoted values at spaces.
# Quote the whole argument for Windows; double embedded quotes and any
# backslashes immediately before a quote (including the closing one).
if ($PSVersionTable.PSVersion -lt [version]'7.3' -or $PSNativeCommandArgumentPassing -eq 'Legacy') {
	for ($i = 0; $i -lt $args.Count; $i++) {
		$args[$i] = '"' + ([string]$args[$i] -replace '(\\*)"', '$1$1""' -replace '(\\+)$', '$1$1') + '"'
	}
}
# Windows PowerShell otherwise decorates redirected native stderr with the full
# script location and NativeCommandError. Forward only the original message and
# leave an explicit --json-errors call on the native stderr stream for scripts.
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$expectingInput = $MyInvocation.ExpectingInput
if ($structured) {
	if ($expectingInput) { $input | & $node $cli @args } else { & $node $cli @args }
} else {
	$ErrorActionPreference = 'Continue'
	$forward = {
		if ($_ -is [System.Management.Automation.ErrorRecord]) { [Console]::Error.WriteLine($_.ToString()) }
		else { $_ }
	}
	if ($expectingInput) { $input | & $node $cli @args 2>&1 | ForEach-Object $forward }
	else { & $node $cli @args 2>&1 | ForEach-Object $forward }
}
exit $LASTEXITCODE
