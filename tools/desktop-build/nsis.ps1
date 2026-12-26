# Unpack the same NSIS toolchain as electron-builder, without a system install.
param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
$version = '3.0.4.1'
$checksum = 'VKMiizYdmNdJOWpRGz4trl4lD++BvYP2irAXpMilheUP0pc93iKlWAoP843Vlraj8YG19CVn0j+dCo/hURz9+Q=='
$folder = (New-Item -ItemType Directory -Path $Destination).FullName
$archive = Join-Path $folder 'nsis.7z'
Invoke-WebRequest "https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-$version/nsis-$version.7z" -OutFile $archive -UseBasicParsing
$digest = [Security.Cryptography.SHA512]::Create()
try {
    $actual = [Convert]::ToBase64String($digest.ComputeHash([IO.File]::ReadAllBytes($archive)))
    if ($actual -cne $checksum) { throw 'Incorrect NSIS checksum' }
} finally {
    $digest.Dispose()
}
tar.exe -xf $archive -C $folder
if ($LASTEXITCODE) { throw 'Could not unpack NSIS' }
(Resolve-Path -LiteralPath (Join-Path $folder 'makensis.exe')).Path
