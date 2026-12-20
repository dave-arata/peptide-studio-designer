[CmdletBinding()]
param([switch]$Launch)
$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$runtime = Join-Path $source 'node_modules\electron\dist'
if (!(Test-Path -LiteralPath (Join-Path $runtime 'electron.exe'))) {
  throw 'Run npm ci --include=dev and node node_modules/electron/install.js in designer first.'
}
$name = 'Peptide Studio - Designer'
$version = (Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw | ConvertFrom-Json).version
$base = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Peptide Studio Designer'
$target = Join-Path $base $version
$exe = Join-Path $target "$name.exe"
if ((Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })) {
  throw 'Close Peptide Studio Designer before reinstalling this build.'
}
$code = Join-Path $target 'resources\app'
$three = Join-Path $code 'node_modules\three'
$threeSrc = Join-Path $source 'node_modules\three'
$null = New-Item -Path $target -ItemType Directory -Force
foreach ($item in Get-ChildItem -LiteralPath $runtime) {
  if ($item.Name -eq 'electron.exe') {
    Copy-Item -LiteralPath $item.FullName -Destination $exe -Force
  } elseif ($item.Name -ne 'resources') {
    Copy-Item -LiteralPath $item.FullName -Destination $target -Recurse -Force
  }
}
$null = New-Item -Path (Join-Path $three 'build') -ItemType Directory -Force
foreach ($item in @('LICENSE','package.json','build\three.module.js','build\three.core.js')) {
  Copy-Item -LiteralPath (Join-Path $threeSrc $item) -Destination (Join-Path $three $item) -Force
}
foreach ($item in @('package.json','index.html','app.js','project.js','model.js','viewport.js','cif.js','interface.js',
    'main.cjs','preload.cjs','ui.css','ui.js','peptide.ico','examples','LICENSE','README.md','ROADMAP.md')) {
  Copy-Item -LiteralPath (Join-Path $source $item) -Destination $code -Recurse -Force
}
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @('Programs','Desktop')) {
  $link = Join-Path ([Environment]::GetFolderPath($folder)) "$name.lnk"
  $shortcut = $shell.CreateShortcut($link)
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $target
  $shortcut.IconLocation = (Join-Path $code 'peptide.ico') + ',0'
  $shortcut.Description = 'Build and inspect peptide, protein and antibody structures'
  $shortcut.Save()
  Write-Output $link
}
Write-Output $exe
if ($Launch) {Start-Process -FilePath $exe -WorkingDirectory $target -WindowStyle Normal}
