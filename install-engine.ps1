[CmdletBinding()]
param(
  [ValidateSet('Standard','Minimal','CUDA')][string]$ComputeProfile='Standard',
  [switch]$Docking,
  [string]$Target=(Join-Path $env:LOCALAPPDATA 'Peptide Studio\Compute'),
  [switch]$UseExistingEnvironment
)
$ErrorActionPreference='Stop'
$source=Join-Path $PSScriptRoot 'compute-engine'
if (!(Test-Path -LiteralPath (Join-Path $source 'studio_queue.py'))) { throw "Suite compute sources missing from $source" }
$null=New-Item -ItemType Directory -Path $Target -Force
$marker=Join-Path $Target 'suite-engine.version'
if (!(Test-Path -LiteralPath $marker) -and (Test-Path -LiteralPath (Join-Path $Target 'studio_queue.py'))) {
  throw 'This folder already has an unmanaged compute engine. Choose it in Scheduler settings to use its existing queue.'
}
function Install-PeptideDependencies([string]$Directory,[string[]]$Packages) {
  $envPath=Join-Path $Target $Directory
  $python=Join-Path $envPath 'Scripts\python.exe'
  if (!(Test-Path -LiteralPath $python)) {
    if ($UseExistingEnvironment) {throw "Compute environment missing in $envPath"}
    & py -3.11 -m venv $envPath
    if ($LASTEXITCODE) {throw "Could not create $Directory with Python 3.11."}
  }
  if (!$UseExistingEnvironment) {
    & $python -m pip install --disable-pip-version-check @Packages
    if ($LASTEXITCODE) {throw "Could not prepare $Directory. Check the Python installation and network connection."}
  }
}
$packages=@('-r',(Join-Path $source 'requirements.txt'))
if ($ComputeProfile -eq 'Minimal') { $packages=@('psutil>=5.9','paramiko>=3.5','numpy>=2.0') }
if ($ComputeProfile -eq 'CUDA') { $packages+='openmm[cuda12]==8.6.1' }
Install-PeptideDependencies '.venv' $packages
if ($Docking) { Install-PeptideDependencies '.dockenv' @('-r',(Join-Path $source 'requirements-dock.txt')) }
# Only tracked engine sources are shipped. Queue data, accounts, and device
# settings live under runs and are never replaced on a suite upgrade.
'updating' | Set-Content -Encoding ASCII -LiteralPath $marker
foreach($entry in Get-ChildItem -LiteralPath $source -Force){
  if ($entry.Name -like 'test_*.py' -or $entry.Name -in @('runs','bin','.venv','.dockenv','.git','__pycache__')) {continue}
  Copy-Item -LiteralPath $entry.FullName -Destination $Target -Recurse -Force
}
$python=Join-Path $Target '.venv\Scripts\python.exe'
& $python -I -B -c "import sys;sys.path.insert(0,sys.argv[1]);import studio_queue,studio_panel,studio_dispatch;print('Built-in compute engine ready.',len(studio_queue.catalog()),'task types.')" $Target
if ($LASTEXITCODE) {throw 'Compute engine import check failed.'}
(Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json')|ConvertFrom-Json).version |
  Set-Content -Encoding ASCII -LiteralPath $marker
