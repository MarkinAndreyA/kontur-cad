[CmdletBinding()]
param([string]$Python, [string]$Wheels, [switch]$Download, [switch]$DownloadMcp, [switch]$BuildIndex)
$ErrorActionPreference = 'Stop'
if (-not $Python) {
    $bundled = Join-Path $HOME '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
    if (Test-Path -LiteralPath $bundled) { $Python = $bundled } else { $Python = 'python.exe' }
}
$options = @('install')
if ($Wheels) { $options += @('--wheels', (Resolve-Path -LiteralPath $Wheels).Path) }
if ($Download) { $options += '--download' }
if ($DownloadMcp) { $options += '--download-mcp' }
if ($BuildIndex) { $options += '--index' }
& $Python -I -B -X utf8 (Join-Path $PSScriptRoot 'setup.py') @options
if ($LASTEXITCODE -ne 0) { throw 'Kontur installation failed. Check prerequisites and integrity.' }
