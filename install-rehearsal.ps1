<#
.SYNOPSIS
Rehearses the Windows installer offline under a disposable profile directory.
.DESCRIPTION
Requires Node.js, the Electron runtime and an installed prior suite build.
Only the application payload of the previous installation is copied. No real
shortcut, chart database, project, worker or task is opened. This exercises
file and shortcut handling without provisioning a new Windows user account.
#>
[CmdletBinding()]
param([ValidatePattern('^\d+\.\d+\.\d+$')][string]$Previous='0.42.0')
$ErrorActionPreference='Stop'
$installer=Join-Path $PSScriptRoot 'install.ps1'
$manage=Join-Path $PSScriptRoot 'maintenance.ps1'
$release=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package.json') -Raw | ConvertFrom-Json).version
$location='Programs\Peptide Studio Designer'
$previousDir=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) "$location\$Previous"
if ($release -notmatch '^\d+\.\d+\.\d+$' -or [version]$Previous -ge [version]$release) {
  throw 'Select a baseline installation older than the current release.'
}
if (!(Test-Path -LiteralPath (Join-Path $previousDir 'resources\app\package.json'))) {
  throw 'Install a previous build or specify its version with -Previous.'
}
if (!(Select-String -LiteralPath $installer -Pattern '\[string\]\$ProfileRoot' -Quiet)) {
  throw 'This installer does not support isolated profile tests.'
}
$temp=(Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath.TrimEnd('\')
$id='Peptide-check-'+[guid]::NewGuid().ToString('N')
$sandbox=Join-Path $temp $id
$null=New-Item -ItemType Directory -Path $sandbox
$base=Join-Path $sandbox "LocalAppData\$location"
$old=Join-Path $base $Previous
$new=Join-Path $base $release
function Assert-RehearsalLinks([string]$Expected) {
  $rows=@(& $manage -Action List -ProfileRoot $sandbox)
  $marked=@($rows | Where-Object { $_.StartMenu -or $_.Desktop })
  if ($marked.Count -ne 1 -or !$marked[0].Desktop -or !$marked[0].StartMenu -or
      $marked[0].Version -ne $Expected) { throw "Expected both launchers to target $Expected." }
}
function Confirm-RehearsalPackage([string]$Folder,[string]$Package,[switch]$Create) {
  $script=Join-Path $Folder 'resources\app\portable-verify.mjs'
  $opts=@($Package)
  if ($Create) { $opts=@('--example',$Package) }
  $result=& node $script @opts
  if ($LASTEXITCODE) { throw 'Could not verify the offline project.' }
  $checked=$result | ConvertFrom-Json
  if (!$checked.verified -or !$checked.siteVerified -or !$checked.observationVerified -or
      !$checked.layouts -or $checked.revision -ne 1) { throw 'Incomplete project restoration.' }
  return $checked
}
try {
  foreach ($directory in @('Desktop','Programs','Documents','AppData\Peptide Studio Designer',
      'LocalAppData\Peptide Studio\Compute\runs','LocalAppData\Peptide Studio\Studies')) {
    $null=New-Item -ItemType Directory -Path (Join-Path $sandbox $directory) -Force
  }
  # Install on empty paths and create the fixture from the actual installed modules.
  $null=& $installer -ProfileRoot $sandbox -SkipCompute
  Assert-RehearsalLinks $release
  $package=Join-Path $sandbox 'Documents\synthetic.pscheck'
  $proof=Confirm-RehearsalPackage $new $package -Create
  $files=@($package)
  foreach ($relative in @('AppData\Peptide Studio Designer\workspace.json',
      'AppData\Peptide Studio Designer\scheduler-location.json',
      'LocalAppData\Peptide Studio\Studies\example.db',
      'LocalAppData\Peptide Studio\Compute\runs\checkpoint.bin',
      'Desktop\Unrelated.lnk')) {
    $file=Join-Path $sandbox $relative
    [IO.File]::WriteAllText($file,'{"fixture":"'+[guid]::NewGuid().ToString('N')+'"}')
    $files+=$file
  }
  $original=@(Get-FileHash -LiteralPath $files)
  $oldMain=Join-Path $new 'resources\app\main.cjs'
  $oldHash=(Get-FileHash -LiteralPath $oldMain).Hash
  $null=& $installer -ProfileRoot $sandbox -NextLaunch -SkipCompute
  Assert-RehearsalLinks "$release-next"
  if ((Get-FileHash -LiteralPath $oldMain).Hash -ne $oldHash) {throw 'Staging modified the original app.'}
  $nextCheck=Confirm-RehearsalPackage (Join-Path $base "$release-next") $package
  $null=& $manage -Action Use -Version $release -ProfileRoot $sandbox
  Assert-RehearsalLinks $release
  $null=& $manage -Action Use -Version "$release-next" -ProfileRoot $sandbox
  Assert-RehearsalLinks "$release-next"
  $null=New-Item -ItemType Directory -Path $old
  foreach ($item in Get-ChildItem -LiteralPath $previousDir) {
    if ($item.Name -eq 'previous-shortcuts') { continue }
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected baseline files are unsupported.' }
    Copy-Item -LiteralPath $item.FullName -Destination $old -Recurse -Force
  }
  $null=& $manage -Action Use -Version $Previous -ProfileRoot $sandbox
  Assert-RehearsalLinks $Previous
  # Retire the fresh test build before upgrading to ensure missing files cannot be masked.
  $retired=& $manage -Action Remove -Version $release -ProfileRoot $sandbox
  if (Test-Path -LiteralPath $new) { throw 'Retiring the unused build failed.' }
  $null=& $installer -ProfileRoot $sandbox -SkipCompute
  Assert-RehearsalLinks $release
  $blocked=$false
  try { $null=& $manage -Action Remove -Version $release -ProfileRoot $sandbox }
  catch { if ($_.Exception.Message -notlike 'Switch both shortcuts*') { throw }; $blocked=$true }
  if (!$blocked) { throw 'Removal was allowed for the active shortcuts.' }
  $after=Confirm-RehearsalPackage $new $package
  $null=& $manage -Action Use -Version $Previous -ProfileRoot $sandbox
  Assert-RehearsalLinks $Previous
  $extra=Join-Path $new 'saved-example.psdesign'
  [IO.File]::WriteAllText($extra,'preserve me')
  $backup=& $manage -Action Remove -Version $release -ProfileRoot $sandbox
  if ((Test-Path -LiteralPath $new) -or [IO.File]::ReadAllText((Join-Path $backup 'saved-example.psdesign')) -ne 'preserve me') {
    throw 'Failed to preserve unexpected user files in the retired build.'
  }
  Assert-RehearsalLinks $Previous
  $again=Confirm-RehearsalPackage $retired $package
  foreach ($check in @($nextCheck,$after,$again)) {
    if ($proof.package -ne $check.package -or $proof.report -ne $check.report -or
        $proof.coordinates -ne $check.coordinates) { throw 'The CPU report or original revision changed.' }
  }
  foreach ($record in $original) {
    if ($record.Hash -ne (Get-FileHash -LiteralPath $record.Path).Hash) {
      throw 'An unrelated file or saved project changed.'
    }
  }
  [pscustomobject]@{Fresh=$release;Upgrade="$Previous to $release";Rollback=$Previous;Removed=$release;
    SavedFiles=$original.Count;Revision=$proof.revision;Layouts=$proof.layouts;Report=$proof.report}
} finally {
  $actual=(Resolve-Path -LiteralPath $sandbox).ProviderPath
  if ($actual -ne $sandbox -or [IO.Path]::GetDirectoryName($actual) -ne $temp -or
      [IO.Path]::GetFileName($actual) -ne $id -or
      ((Get-Item -LiteralPath $actual -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Unexpected location for the isolated test directory $sandbox"
  }
  Remove-Item -LiteralPath $actual -Recurse -Force
}
