$ErrorActionPreference='Stop'
$root = Join-Path $env:LOCALAPPDATA 'Peptide Studio Designer\relax'
$python = Join-Path $root 'Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) {
  & py -3.11 -m venv $root
  if ($LASTEXITCODE) { throw 'Install Python 3.11 with the Windows py launcher first.' }
}
& $python -I -m pip install --only-binary=:all: --index-url https://pypi.org/simple openmm==8.6.1
if ($LASTEXITCODE) { throw 'OpenMM installation failed.' }
& $python -I -c "import openmm; print(openmm.__version__)"
if ($LASTEXITCODE) { throw 'OpenMM import failed.' }
