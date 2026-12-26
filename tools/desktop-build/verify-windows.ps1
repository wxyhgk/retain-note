# Install the actual release binary in a private folder, including a Unicode path.
# Keep the current user's app, shortcuts, registry entries and notebooks untouched.
param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference = 'Stop'
$setup = (Resolve-Path -LiteralPath $Installer).Path
$workspace = Join-Path ([IO.Path]::GetTempPath()) ('rn-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$location = Join-Path $workspace ('Retain Note ' + [char]0x7B14 + [char]0x8BB0)
function Invoke-SetupProcess([string]$Binary, [string]$Arguments) {
    $job = Start-Process -FilePath $Binary -ArgumentList $Arguments -WindowStyle Hidden -Wait -PassThru
    if ($job.ExitCode -ne 0) { throw "Setup exited with code $($job.ExitCode)" }
}
# /D and _?= must be last, without quotes, even when the path contains spaces.
New-Item -ItemType Directory -Path $workspace | Out-Null
$sentinel = Join-Path $location 'keep.md'
$server = Join-Path $location 'resources\retainnote\server.mjs'
$node = Join-Path $location 'resources\node.exe'
$uninstaller = Join-Path $location 'Uninstall.exe'
$app = Join-Path $location 'RetainNote.exe'
try {
    Invoke-SetupProcess $setup "/S /NOINTEGRATION /D=$location"
    foreach ($item in $app, $node, $server, $uninstaller) {
        if (!(Test-Path -LiteralPath $item -PathType Leaf)) { throw "Not installed: $item" }
    }
    & $node --check $server
    if ($LASTEXITCODE -ne 0) { throw 'Installed server failed syntax check' }
    # Leave argv[1] as a dummy so the server entry does not start its listener.
    & $node --input-type=module -e "import {pathToFileURL} from 'node:url'; const m=await import(pathToFileURL(process.argv[2])); if(typeof m.startProduction!=='function') process.exitCode=1" check-import $server
    if ($LASTEXITCODE -ne 0) { throw 'Installed server could not load its dependencies' }
    & $node (Join-Path $PSScriptRoot 'verify-tools.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Installed CLI or MCP check failed' }
    & $node (Join-Path $PSScriptRoot 'verify-exit.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Installed desktop did not release its processes' }
    $stage = Join-Path (Split-Path -Parent $setup) 'RetainNote'
    foreach ($file in 'resources\app.asar', 'resources\retainnote\agent-host.mjs',
        'resources\retainnote\node_modules\@blog\i18n\index.mjs',
        'resources\retainnote\node_modules\@milkdown\utils\src\composable\$command.ts') {
        $source = Join-Path $stage $file
        if ((Test-Path -LiteralPath $source) -and
            (Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath (Join-Path $location $file)).Hash) {
            throw "Installed file does not match the staged app: $file"
        }
    }
    Set-Content -LiteralPath $sentinel -Value 'preserve'
    $lock = [IO.File]::Open($app, 'Open', 'Read', 'None')
    try {
        $blocked = Start-Process -FilePath $setup -ArgumentList "/S /NOINTEGRATION /D=$location" -WindowStyle Hidden -Wait -PassThru
        if ($blocked.ExitCode -eq 0) { throw 'Installer ignored a running editor' }
    } finally {
        $lock.Dispose()
    }
    $checksum = (Get-FileHash -LiteralPath $server).Hash
    Set-Content -LiteralPath $server -Value 'old'
    Invoke-SetupProcess $setup "/S /NOINTEGRATION /D=$location"
    if ((Get-FileHash -LiteralPath $server).Hash -ne $checksum) { throw 'Update did not restore the payload' }
    if ((Get-Content -LiteralPath $sentinel) -ne 'preserve') { throw 'Update overwrote an unrelated file' }
    Write-Output 'Silent install and update passed'
    Invoke-SetupProcess $uninstaller "/S _?=$location"
    foreach ($item in $app, $node, $server) {
        if (Test-Path -LiteralPath $item) { throw "Uninstall left $item" }
    }
    if ((Get-Content -LiteralPath $sentinel) -ne 'preserve') { throw 'Uninstall removed an unrelated file' }
    Write-Output 'Uninstall kept user data'
} finally {
    $resolved = (Resolve-Path -LiteralPath $workspace).Path
    if ($resolved -eq $workspace -and (Split-Path -Leaf $resolved) -match '^rn-[0-9a-f]{8}$' -and
        !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
