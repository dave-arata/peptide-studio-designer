[CmdletBinding()]
param([switch]$Launch,[ValidateSet('Standard','Minimal','CUDA')][string]$ComputeProfile='Standard',[switch]$Docking,[switch]$SkipCompute)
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
# Keep the selected workspace on upgrades, including device settings, task history and jobs.
$computeConfig=Join-Path $env:APPDATA 'Peptide Studio Designer\scheduler-location.json'
$managed=Join-Path $env:LOCALAPPDATA 'Peptide Studio\Compute'
if (!$SkipCompute) {
  $location=if (Test-Path -LiteralPath $computeConfig) {(Get-Content -LiteralPath $computeConfig -Raw | ConvertFrom-Json).root} else {$managed}
  & (Join-Path $source 'install-engine.ps1') -ComputeProfile $ComputeProfile -Docking:$Docking
  if ($location -ne $managed) { Write-Output "Keeping your selected compute workspace $location" }
}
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
    'quality.js','packing.js','peptide.js','reports.js','engineering.js','tools.js','tool-api.js','comparison.js','workbench.js','editing.js','insights.js',
    'neighborhood.js','bookmarks.js','bookmarks.png','preflight.js','neighborhood.png','numbering-fixtures.json',
    'runtime.cjs','numbering.py','relax.py','handoff.py','setup-relax.ps1','setup-numbering.ps1',
    'agent-window.cjs','agent-structure.js','scaffold-amino.js','workspace.js','entry-properties.js','scene-layers.js','scene-layers.css','project-table.css','scene-layers.png','scaffold-sequence.png',
    'agent-bridge.js','agent-catalog.json','agent-controls.js','agent-effects.js','agent-loop.js','agent-icon.png','project-table.js','pdb-archive.cjs','pdb-context.js',
    'task-editor.js','task-editor.css','task-fields.js','compute-settings.js','compute-settings.css',
    'ligand.js','pockets.js','dock-model.js','docking.js','docking.css','pocket-worker.js','partner.js','partner-model.js','loop.js','benchmark.js','benchmark.css','surface.js','surface-mesh.js','surface-controls.js','surface.css','area.js','area.css','pose-review.js','receptor-set.js',
    'loop-tool.js','loop-ensemble.js','loop-tool.css','pair-review.js','pair-review.css','loop-ensemble.png','loop-ranked.png','loop-sampling-study.png','pair-review.png',
    'antibody-regions.js','fab.js','fab-workbench.js','fab.css',
    'variant-batch.js','variant-batch.css','investigator.cjs','diagnosis.js',
    'pane.js','pane.html','pane.css','pane-state.js','playback.js','playback.css','playback.png','trajectory.js','ensemble.js',
    'scaffold.js','scaffold-model.js','scaffold-scene.js','scaffold.css','layout-engine.js','layout-core.js','layout-worker.js',
    'antigravity.cjs','check-layout.mjs','EASY-SCAFFOLD.md','BIOLUMINATE-GAPS.md','scaffold-example.png','pose-transfer',
    'patient-split.js','patient-map-spheres.js','explorer.js','patient-registration.js','studio-dock.js',
    'antibody-library.png','patient-antibody.png','antibody-library.js','antibody-library.css','antibody-comparison.js','antibody-compare-worker.js','antibody-store.cjs','antibody-vault.js','patient-antibody.js','patient-antibody-model.js',
    'chain-matching.js','patient-pairs.js','explorer-chat.cjs','variant-review.js','variant-review-model.js','variant-review-worker.js','variant-review.css',
    'template-model.js','template-studio.js','template-studio.css','template-alignment.png','suite-dock.png',
    'correspondence.js','correspondence-model.js','correspondence-worker.js','correspondence.css',
    'grid-review.js','grid-review-worker.js','grid-review-model.js','grid-review.css',
    'patient.js','patient-store.cjs','patient.css','patient-model.js','patient-map.js','patient-map-volume.js','patient-map.css',
    'residue-plots.js','residue-plots.css','residue-plots-model.js','residue-plots-contours.js',
    'inspection.js','inspection-model.js','inspection.css','patient-imaging.png',
    'main.cjs','preload.cjs','cad-preview.png','hitman.png','side-chain-recovery.png','assistant.cjs','hitman.js','hitman.css','cad-model.js','cad.js','cad.css','ui.css','ui.js','peptide.ico','examples','LICENSE','README.md','ROADMAP.md','SUITE-ROADMAP.md','suite-roadmap.js','cpu-study','independent-study','external-study','cpu_study.py','independent_study.py','independent_study.mjs','evidence.js','evidence-model.js','assays.js','evidence.css','evidence-review.png','assay-comparison.png','campaigns.js','campaign-plan.js','campaigns.css','research-campaigns.png','molecule-browser.png','reference-map.js','observation.cjs','observation.js','observation-link.js','observation.css','observation-review.png',
    'antibody-workbench.png','batch-variants.png','surface.png','receptor-comparison.png','workspace.png','replica-table.png','fluctuation-map.png','edit-sequence.png','variants.png','pockets.png','dock-results.png')) {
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
  $schedulerLink = Join-Path ([Environment]::GetFolderPath($folder)) 'Peptide Studio Compute Scheduler.lnk'
  $scheduler = $shell.CreateShortcut($schedulerLink)
  $scheduler.TargetPath = $exe
  $scheduler.WorkingDirectory = $target
  $scheduler.Arguments = '--scheduler'
  $scheduler.IconLocation = (Join-Path $code 'peptide.ico') + ',0'
  $scheduler.Description = 'Open the queue, devices and task history in Peptide Studio'
  $scheduler.Save()
  Write-Output $schedulerLink
  $chartLink = Join-Path ([Environment]::GetFolderPath($folder)) 'Peptide Studio - Investigator.lnk'
  $chart = $shell.CreateShortcut($chartLink)
  $chart.TargetPath = $exe
  $chart.WorkingDirectory = $target
  $chart.Arguments = '--investigator'
  $chart.IconLocation = (Join-Path $code 'peptide.ico') + ',0'
  $chart.Description = 'Open patient charts above the Designer workspace'
  $chart.Save()
  Write-Output $chartLink
  $campaignLink = Join-Path ([Environment]::GetFolderPath($folder)) 'Peptide Studio - Research Campaigns.lnk'
  $planner = $shell.CreateShortcut($campaignLink)
  if ((Test-Path -LiteralPath $campaignLink) -and $planner.Arguments -ne '--campaigns') {
    $campaignLink = Join-Path ([Environment]::GetFolderPath($folder)) 'Peptide Studio - Campaign Editor.lnk'
    $planner = $shell.CreateShortcut($campaignLink)
  }
  $planner.TargetPath = $exe
  $planner.WorkingDirectory = $target
  $planner.Arguments = '--campaigns'
  $planner.IconLocation = (Join-Path $code 'peptide.ico') + ',0'
  $planner.Description = 'Plan reusable stages and monitor verified results in Compute Scheduler'
  $planner.Save()
  Write-Output $campaignLink
  Write-Output $link
}
Write-Output $exe
if ($Launch) {Start-Process -FilePath $exe -WorkingDirectory $target -WindowStyle Normal}
