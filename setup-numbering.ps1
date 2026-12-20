# Optional local CPU helper for Designer. No admin privileges or global packages.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Peptide Studio Designer\tools'
$python = Join-Path $root 'Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    & py -3.11 -m venv $root
    if ($LASTEXITCODE -ne 0) { throw 'Install 64-bit Python 3.11 with the Windows py launcher first.' }
}
function Invoke-NumberingPip {
    & $python -I -m pip --disable-pip-version-check @args
    if ($LASTEXITCODE -ne 0) { throw 'Numbering dependency setup did not complete.' }
}
# Install only the CPU wheel from the PyTorch index. Resolve transitive
# dependencies exclusively through PyPI. Never install CUDA or change drivers.
Invoke-NumberingPip install --no-compile --only-binary :all: --index-url https://download.pytorch.org/whl/cpu --no-deps 'torch==2.16.0+cpu'
Invoke-NumberingPip install --no-compile --only-binary :all: --index-url https://pypi.org/simple 'anarcii==2.0.8' 'torch==2.16.0+cpu'
Invoke-NumberingPip check
& $python -I -c "import anarcii, torch; assert torch.version.cuda is None"
if ($LASTEXITCODE -ne 0) { throw 'The CPU numbering engine failed its import check.' }
Write-Output 'Designer antibody numbering is ready.'
