# Install on small disks of our own (a VHD each, %TEMP% on it too): one with room for the app
# but not for a second copy of it, and one too small, which must be refused before anything is written.
# Needs an administrator (GitHub's Windows machines are).
param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference = 'Stop'
$setup = (Resolve-Path -LiteralPath $Installer).Path

function Install-On([int]$Megabytes, [string]$Letter) {
    $image = Join-Path ([IO.Path]::GetTempPath()) ('rn-' + [guid]::NewGuid().ToString('N') + '.vhd')
    $script = "$image.txt"
    $temp = $env:TEMP; $tmp = $env:TMP
    try {
        Set-Content -LiteralPath $script -Encoding ascii -Value @(
            "create vdisk file=`"$image`" maximum=$Megabytes type=expandable", "select vdisk file=`"$image`"",
            'attach vdisk', 'create partition primary', 'format fs=ntfs quick', "assign letter=$Letter")
        diskpart.exe /s $script | Out-Null
        if ($LASTEXITCODE -or !(Test-Path "${Letter}:\")) { throw 'Could not make the small disk' }
        New-Item -ItemType Directory -Path "${Letter}:\temp" | Out-Null
        $env:TEMP = $env:TMP = "${Letter}:\temp"
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $job = Start-Process -FilePath $setup -ArgumentList "/S /NOINTEGRATION /D=${Letter}:\RetainNote" -WindowStyle Hidden -Wait -PassThru
        $files = @(Get-ChildItem -LiteralPath "${Letter}:\RetainNote" -Recurse -File -Force -ErrorAction SilentlyContinue).Count
        $free = [math]::Floor((Get-PSDrive $Letter).Free / 1MB)
        Write-Host "$Megabytes MB disk: exit $($job.ExitCode), $files files, $free MB left, $([int]$clock.Elapsed.TotalSeconds) s"
        [pscustomobject]@{ Exit = $job.ExitCode; Files = $files; Done = Test-Path "${Letter}:\RetainNote\Uninstall.exe" }
    } finally {
        $env:TEMP = $temp; $env:TMP = $tmp
        Set-Content -LiteralPath $script -Encoding ascii -Value @("select vdisk file=`"$image`"", 'detach vdisk')
        diskpart.exe /s $script | Out-Null
        Remove-Item -LiteralPath $image, $script -Force -ErrorAction SilentlyContinue
    }
}

$fits = Install-On 1500 'R'
if ($fits.Exit -ne 0 -or !$fits.Done) { throw 'The installer needs far more room than the app itself' }
$short = Install-On 700 'S'
if ($short.Exit -eq 0) { throw 'The installer said it installed on a disk too small for the app' }
if ($short.Files -ne 0) { throw 'The installer began writing on a disk too small for the app' }
Write-Output 'Small disks passed'
