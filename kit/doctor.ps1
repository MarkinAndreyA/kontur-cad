[CmdletBinding()]
param([switch]$SDK, [switch]$Offline)
$ErrorActionPreference = 'Stop'
$options = @('doctor')
if ($SDK) { $options += '--sdk' }
if ($Offline) { $options += '--offline' }
& (Join-Path $PSScriptRoot '.venv\Scripts\python.exe') -I -B -X utf8 (Join-Path $PSScriptRoot 'setup.py') @options
if ($LASTEXITCODE -ne 0) { throw 'Kontur diagnostics failed.' }
