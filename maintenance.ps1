<#
.SYNOPSIS
Lists installed Peptide Studio builds, switches the two suite shortcuts, or retires an inactive build.
.DESCRIPTION
Run .\maintenance.ps1 to list builds. Close the app, then use
.\maintenance.ps1 -Action Use -Version 0.29.0 to switch both launchers.
Use .\maintenance.ps1 -Action Remove -Version 0.30.0 only after switching away.
Removal moves the complete build to the reported recovery folder on the same volume.
It preserves any files saved there and does not reclaim disk space. Restore the build
by moving that folder back under its original version name when the app is closed.
Compute services, task history, chart databases and projects are left in place.
Switching the app does not convert projects to an earlier file format.
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [ValidateSet('List','Use','Remove')][string]$Action='List',
  [ValidatePattern('^\d+\.\d+\.\d+(-next)?$')][string]$Version,
  [string]$ProfileRoot
)
$ErrorActionPreference='Stop'
$name='Peptide Studio - Designer'
if ($ProfileRoot) {
  $profilePath=(Resolve-Path -LiteralPath $ProfileRoot).ProviderPath
  $local=Join-Path $profilePath 'LocalAppData'
} else {
  $local=[Environment]::GetFolderPath('LocalApplicationData')
}
$base=Join-Path $local 'Programs\Peptide Studio Designer'
if (!(Test-Path -LiteralPath $base -PathType Container)) {
  if ($Action -eq 'List') { return }
  throw 'No Peptide Studio installation was found.'
}

function Assert-StudioPath([string]$Path) {
  $item=Get-Item -LiteralPath $Path -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "Select a normal directory or file. Redirected path found at $Path"
  }
}
function Test-StudioBuild([string]$Directory) {
  $label=[IO.Path]::GetFileName($Directory)
  if ($label -notmatch '^\d+\.\d+\.\d+(-next)?$' -or [IO.Path]::GetDirectoryName($Directory) -ne $base) { return $false }
  Assert-StudioPath $Directory
  foreach ($relative in @("$name.exe",'resources','resources\app','resources\app\package.json',
                           'resources\app\main.cjs','resources\app\peptide.ico')) {
    $file=Join-Path $Directory $relative
    if (!(Test-Path -LiteralPath $file)) { return $false }
    Assert-StudioPath $file
  }
  $meta=Get-Content -LiteralPath (Join-Path $Directory 'resources\app\package.json') -Raw | ConvertFrom-Json
  return ($meta.name -eq 'peptide-studio-designer' -and $meta.version -eq ($label -replace '-next$','') -and
          $meta.productName -eq $name -and $meta.main -eq 'main.cjs')
}

foreach ($p in @($local,(Split-Path -Parent $base),$base)) { Assert-StudioPath $p }
$shell=New-Object -ComObject WScript.Shell
$links=foreach ($folder in 'Desktop','Programs') {
  $dir=if ($ProfileRoot) { Join-Path $profilePath $folder } else { [Environment]::GetFolderPath($folder) }
  $path=Join-Path $dir 'Peptide Studio.lnk'
  $prior=$null
  $target=$null
  if (Test-Path -LiteralPath $path) {
    Assert-StudioPath $path
    $link=$shell.CreateShortcut($path)
    $target=$link.TargetPath
    if ($Action -eq 'Use' -and ($link.Arguments -or !$target -or
        [IO.Path]::GetFileName($target) -ne "$name.exe" -or
        !(Test-StudioBuild ([IO.Path]::GetDirectoryName($target))))) {
      throw "The shortcut $path does not point to a verified suite build."
    }
    $prior=[IO.File]::ReadAllBytes($path)
  }
  [pscustomobject]@{Path=$path;Target=$target;Prior=$prior}
}
if ($Action -eq 'List') {
  Get-ChildItem -LiteralPath $base -Directory | Where-Object { Test-StudioBuild $_.FullName } |
    Sort-Object { [version]($_.Name -replace '-next$','') } -Descending | ForEach-Object {
      $exe=Join-Path $_.FullName "$name.exe"
      [pscustomobject]@{Version=$_.Name;Desktop=$links[0].Target -eq $exe;StartMenu=$links[1].Target -eq $exe}
    }
  return
}
if (!$Version) { throw 'Supply a version from the installed builds list.' }
$build=Join-Path $base $Version
if (!(Test-Path -LiteralPath $build -PathType Container) -or !(Test-StudioBuild $build)) {
  throw 'Choose a verified installed suite version.'
}
$exe=Join-Path $build "$name.exe"
$active=Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {
  $_.Path -and ($_.Path -eq $exe -or
    ($Action -eq 'Use' -and $_.Path.StartsWith("$base\",[StringComparison]::OrdinalIgnoreCase)))
}
if ($active) { throw 'Close the affected Peptide Studio window before changing its installation.' }
if ($Action -eq 'Remove') {
  if ($links.Target -contains $exe) { throw 'Switch both shortcuts to another installed version before removal.' }
  $recovery=Join-Path $base ('Removed-'+$Version+'-'+[guid]::NewGuid().ToString('N'))
  $absolute=(Resolve-Path -LiteralPath $build).ProviderPath
  if ($absolute -ne $build -or [IO.Path]::GetDirectoryName($absolute) -ne $base -or
      [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($recovery)) -ne $base -or
      (Test-Path -LiteralPath $recovery)) { throw 'Unexpected installation or recovery location.' }
  if ($PSCmdlet.ShouldProcess($absolute,"Retire this version into $recovery")) {
    [IO.Directory]::Move($absolute,$recovery)
    Write-Output $recovery
  }
  return
}
if (!$PSCmdlet.ShouldProcess($exe,'Switch the desktop and Start menu shortcuts')) { return }
$changed=@()
try {
  foreach ($entry in $links) {
    $shortcut=$shell.CreateShortcut($entry.Path)
    $shortcut.TargetPath=$exe
    $shortcut.WorkingDirectory=$build
    $shortcut.Arguments=''
    $shortcut.IconLocation=(Join-Path $build 'resources\app\peptide.ico')+',0'
    $shortcut.Description='Designer, Investigator, Compute Scheduler and Research Campaigns'
    $changed+=$entry
    $shortcut.Save()
    $check=$shell.CreateShortcut($entry.Path)
    if ($check.TargetPath -ne $exe -or $check.Arguments -or $check.WorkingDirectory -ne $build) {
      throw "Could not verify $($entry.Path)"
    }
  }
} catch {
  foreach ($entry in $changed) {
    if ($null -ne $entry.Prior) { [IO.File]::WriteAllBytes($entry.Path,$entry.Prior) }
    elseif (Test-Path -LiteralPath $entry.Path -PathType Leaf) { Remove-Item -LiteralPath $entry.Path }
  }
  throw
}
Write-Output $exe
