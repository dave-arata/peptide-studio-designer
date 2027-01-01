# Optional Boltz runtime only. No changes to Scheduler's Python, drivers or shell profile.
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('CPU','CUDA')][string]$Device = 'CPU',
    [string]$Python
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $env:LOCALAPPDATA -or $env:OS -ne 'Windows_NT') {
    throw 'This script is for Windows. See BOLTZ.md for Linux and notebook setup.'
}
$gpu = $Device -eq 'CUDA'
$folder = if ($gpu) { 'gpu' } else { 'cpu' }
$index = if ($gpu) { 'cu128' } else { 'cpu' }
$root = Join-Path $env:LOCALAPPDATA "Peptide Studio\Boltz\$folder"
$exe = Join-Path $root 'Scripts\python.exe'
$marker = Join-Path $root '.peptide-boltz-installing'
$pin = "torch==2.10.0 $index boltz-community==2.16.2"
$override = 'PEPTIDE_BOLTZ_' + $folder.ToUpperInvariant() + '_PYTHON'
if ([Environment]::GetEnvironmentVariable($override)) {
    Write-Warning "Scheduler uses $override in preference to this install. Check its value before starting a job."
}
function Invoke-BoltzPython {
    param([string]$Executable, [string[]]$Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Python exited with code $LASTEXITCODE. See the diagnostic above." }
}
function Test-BoltzRuntime {
    Invoke-BoltzPython $exe @('-I','-m','pip','check')
    $probe = @"
import sys, importlib.metadata as metadata
import torch
if torch.__version__.split('+')[0] != '2.10.0' or metadata.version('boltz-community') != '2.16.2':
    sys.exit('Incorrect package versions for this release')
if sys.argv[1] == 'cu128':
    if torch.version.cuda != '12.8' or not torch.cuda.is_available():
        sys.exit('The CUDA 12.8 build requires a supported NVIDIA device and driver')
    x = torch.ones((2, 2), device='cuda')
    if (x @ x).sum().item() != 8:
        sys.exit('CUDA device check failed')
    print(torch.cuda.get_device_name())
elif torch.version.cuda is not None:
    sys.exit('This device requires the CPU build of PyTorch')
import boltz.main
print('Verified', sys.executable, torch.__version__, metadata.version('boltz-community'))
"@
    Invoke-BoltzPython $exe @('-I','-B','-c',$probe,$index)
}
if (-not $PSCmdlet.ShouldProcess($root, "Install or check $pin")) { return }
$resume = (Test-Path -LiteralPath $marker -PathType Leaf) -and ((Get-Content -LiteralPath $marker -Raw).Trim() -eq $pin)
if ((Test-Path -LiteralPath $root) -and -not $resume) {
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
        throw "An existing directory blocks setup. Inspect $root before proceeding."
    }
    Write-Host "Checking existing runtime at $root without reinstalling."
    Test-BoltzRuntime
    return
}
$baseArgs = @()
if ($Python) {
    $Python = (Resolve-Path -LiteralPath $Python).Path
} else {
    if (-not (Get-Command py.exe -ErrorAction SilentlyContinue)) {
        throw 'Install 64-bit Python 3.11 or supply its python.exe path with -Python.'
    }
    $Python = 'py.exe'
    $baseArgs = @('-3.11')
}
Invoke-BoltzPython $Python ($baseArgs + @('-I','-c',"import struct, sys; sys.exit(0 if sys.version_info[:2] == (3,11) and struct.calcsize('P') == 8 else 'Use 64-bit Python 3.11')"))
# Conservative free-space budget. Count shared drives once and never clean another cache.
$budget = @{}
function Add-BoltzSpace {
    param([string]$Path, [int]$GiB)
    $drive = [IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Path))
    if ($drive -notmatch '^[A-Za-z]:\\$') { throw "Set a local drive for $Path." }
    $budget[$drive] = [int]$budget[$drive] + $GiB
}
if ($gpu) {
    Add-BoltzSpace $root 7
    Add-BoltzSpace ([IO.Path]::GetTempPath()) 5
} else {
    Add-BoltzSpace $root 4
    Add-BoltzSpace ([IO.Path]::GetTempPath()) 2
}
$cache = if ($env:BOLTZ_CACHE) { $env:BOLTZ_CACHE } else { Join-Path $env:USERPROFILE '.boltz' }
if ($cache -notmatch '^[A-Za-z]:[\\/]') { throw 'Use an absolute local path for BOLTZ_CACHE.' }
if (-not ((Test-Path -LiteralPath (Join-Path $cache 'boltz2_conf.ckpt') -PathType Leaf) -and
          (Test-Path -LiteralPath (Join-Path $cache 'boltz2_aff.ckpt') -PathType Leaf) -and
          (Test-Path -LiteralPath (Join-Path $cache 'mols') -PathType Container))) {
    Add-BoltzSpace $cache 10
}
foreach ($drive in $budget.Keys) {
    $free = [IO.DriveInfo]::new($drive).AvailableFreeSpace
    if ($free -lt ($budget[$drive] * 1GB)) {
        throw "Reserve $($budget[$drive]) GiB on $drive. Move BOLTZ_CACHE to a larger drive or use SSH or Colab."
    }
}
if (-not $resume) {
    New-Item -ItemType Directory -Path $root | Out-Null
    Set-Content -LiteralPath $marker -Encoding Ascii -Value $pin
}
Invoke-BoltzPython $Python ($baseArgs + @('-I','-m','venv',$root))
$install = @('-I','-m','pip','--isolated','install','--no-cache-dir','--disable-pip-version-check')
Invoke-BoltzPython $exe ($install + @('--upgrade','pip'))
Invoke-BoltzPython $exe ($install + @('--index-url',"https://download.pytorch.org/whl/$index",'torch==2.10.0'))
Invoke-BoltzPython $exe ($install + @('torch==2.10.0','boltz-community==2.16.2'))
Test-BoltzRuntime
Remove-Item -LiteralPath $marker
Write-Host "Select $Device in Peptide Studio. The first prediction downloads the model to $cache."
