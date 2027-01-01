[CmdletBinding()]
param([switch]$Launch,[ValidateSet('Standard','Minimal','CUDA')][string]$ComputeProfile='Standard',[switch]$Docking,[switch]$SkipCompute,[string]$ProfileRoot,[switch]$NextLaunch)
$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$runtime = Join-Path $source 'node_modules\electron\dist'
if (!(Test-Path -LiteralPath (Join-Path $runtime 'electron.exe'))) {
  throw 'Run npm ci --include=dev and node node_modules/electron/install.js in designer first.'
}
$name = 'Peptide Studio - Designer'
$version = (Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw | ConvertFrom-Json).version
$studioLocal=$env:LOCALAPPDATA
$studioData=$env:APPDATA
if ($ProfileRoot) {
  if (!$SkipCompute -or $Launch) { throw 'Isolated rehearsal requires -SkipCompute and no -Launch.' }
  $ProfileRoot=[IO.Path]::GetFullPath($ProfileRoot)
  $studioLocal=Join-Path $ProfileRoot 'LocalAppData'
  $studioData=Join-Path $ProfileRoot 'AppData'
}
$base = Join-Path $studioLocal 'Programs\Peptide Studio Designer'
$target = Join-Path $base $version
if ($NextLaunch) {
  if ($Launch -or !$SkipCompute) {throw 'For a staged app update, use -NextLaunch -SkipCompute without -Launch.'}
  if ($version -notmatch '^\d+\.\d+\.\d+$') {throw 'Expected a numbered suite build.'}
  # Two slots share the same profile. A running window keeps all its original
  # resources, including modules it has not loaded yet.
  $alternate = Join-Path $base "$version-next"
  $otherExe = Join-Path $alternate "$name.exe"
  if (!(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $otherExe })) {
    $target = $alternate
  }
  if (Test-Path -LiteralPath $target) {
    $existing = Get-Item -LiteralPath $target -Force
    if (!$existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'Expected a normal directory for the staged app.'
    }
    $prior = Get-Content -LiteralPath (Join-Path $target 'resources\app\package.json') -Raw | ConvertFrom-Json
    if ($prior.name -ne 'peptide-studio-designer' -or $prior.version -ne $version -or $prior.productName -ne $name) {
      throw 'The staging slot belongs to a different installation.'
    }
  }
}
$exe = Join-Path $target "$name.exe"
if ((Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })) {
  throw 'Close Peptide Studio Designer before reinstalling this build.'
}
$code = Join-Path $target 'resources\app'
# Keep the selected workspace on upgrades, including device settings, task history and jobs.
$computeConfig=Join-Path $studioData 'Peptide Studio Designer\scheduler-location.json'
$managed=Join-Path $studioLocal 'Peptide Studio\Compute'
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
foreach ($item in @('package.json','index.html','app.js','project.js','workspace-tools.js','workspace-tools.css','series.js','series-model.js','series.css','series-workspace.js',
    'conformer-lab.js','conformer-lab.css','conformer-view.js','conformer-view.css','pose-compare.js','pose-compare-model.js','pose-canvas.js','pose-compare.css','feature-track.js','feature-track-model.js','feature-track.css','pharmacophore.js','pharmacophore-model.js','pharmacophore-scaffold.js','pharmacophore.css','properties3d.js','properties3d-model.js','properties3d.css','pose-examples.js','variation-review.js','variation-review-model.js','variation-review.css','sketch-motion.js','sketch-motion-panel.js',
    'combination-review.js','combination-review-model.js','combination-review.css',
    'reaction-review.js','reaction-review-model.js','reaction-review.css','scaffold-campaign.js','sketch-comparison.js',
    'fragment-review.js','fragment-review-model.js','fragment-review.css','ligand-overlay.js','ligand-notes.js','peptide-review.js','peptide-review-model.js','peptide-review.css','peptide-formats.js','peptide-formats.css','chem-alerts.js','chem-alerts.css',
    'protein-panel.js','protein-panel-model.js','protein-panel-worker.js','protein-panel.css','loop-analysis.js','loop-analysis.css','loop-analysis-model.js','task-presets.js','workspace-chemistry.js','chem-editor.js','chem-editor-model.js','chem-editor.css','cif-io.js','cif-review.js','model.js','viewport.js','cif.js','interface.js',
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
    'portable-check.png','flex-review.png','assistant-check.cjs','maintenance.ps1','portable-model.js','portable-check.js','portable-check.css','portable-verify.mjs',
    'state-review.js','cofold-pilot.js','portable-overlay.js','boltz-review.js','evaluation-plan.js','evaluation-inputs.cjs','evaluation-panel.js','evaluation-replay.js','evaluation-review.js','evaluation-review.css','verify_evaluation.py','complex-inputs.js','boltz-review.css','boltz-review.png','state-review.css','state-reference.json','state-api.js','state-overlay.js','pose-overlay.js','state-positions.json','state-review.png','state-overlay.png','ligand-states.png','portable-comparison.js','ligand-states.js','portable-comparison.png',
    'context-overlay.js','context-positions.json','context-review.js','context-review.css','context-reference.json','context-api.js','context-review.png','context-overlay.png','portable-pose.png','dock-context.png','portable-pose.js','dock-context.js','dock-assembly.js',
    'geometry-review.png','portable-relaxation.png','geometry-review.js','geometry-review.css','geometry-reference.json','geometry-site-check.json','geometry-api.js',
    'flex-api.js','flex-review.js','flex-review.css','flex-reference.json',
    'comparison-model.js','comparison-studio.js','comparison-studio.css','comparison-study.json','comparison-study.png',
    'docking-audit.js','docking-audit.css','docking-audit-api.js','docking-audit-reference.json','docking-audit.png','docking-audit-inputs.png',
    'partner-clusters.png','patient-contacts.png','recovery-review.png','recovery-review.js','recovery-diagnostics.js','recovery-review.css','recovery-api.js','recovery-reference.json',
    'patient-contacts.js','patient-contacts-model.js','patient-contacts-worker.js',
    'motion-modes.png','patient-time.png','motion-api.js','motion-studio.js','motion-studio.css','patient-time-model.js','patient-time.js',
    'antibody-library.png','patient-antibody.png','antibody-library.js','antibody-library.css','antibody-comparison.js','antibody-compare-worker.js','antibody-store.cjs','antibody-vault.js','patient-antibody.js','patient-antibody-model.js',
    'chain-matching.js','patient-pairs.js','explorer-chat.cjs','variant-review.js','variant-review-model.js','variant-review-worker.js','variant-review.css',
    'template-model.js','template-studio.js','template-studio.css','template-alignment.png','suite-dock.png',
    'correspondence.js','correspondence-model.js','correspondence-worker.js','correspondence.css',
    'grid-review.js','grid-review-worker.js','grid-review-model.js','grid-review.css',
    'patient.js','patient-store.cjs','patient.css','patient-model.js','patient-map.js','patient-map-volume.js','patient-map.css',
    'residue-plots.js','residue-plots.css','residue-plots-model.js','residue-plots-contours.js',
    'inspection.js','inspection-model.js','inspection.css','patient-imaging.png',
    'workspace-panel.js','workspace-panel.css','inspector-grid.js','inspector-grid.css','panel-tools.css','property-selection.css','property-selection.js','contextual-help.js','contextual-help.css','chain-editor.css','chain-names.js','deposited-chains.js','preferences.js','preferences.css','priority-tools.js','priority-tools.css','tool-help.js','tool-help.css','menu-help.js','menu-help.css','measure-panel.js','measure-panel.css','suite-shell.css','suite-shell.js','pdb-coverage.cjs','recount_queue.py','record-review.js','record-review-model.js','record-review.css',
    'agent-chemistry.js','agent-methods.json','agent-drawer.js',
    'PRIVACY-AND-REPLAY.md','AGENT-TOOLS.md','RECORD-REVIEW.md','ASSAY-SERIES.md',
    'BETA-TOUR.md','WINDOWS-PREVIEW.md','BIOLUMINATE-GAPS.md','METHODS-AND-LIMITS.md','COMPETITIVE-REVIEW.md',
    'CHEMISTRY-ACCEPTANCE.md','SCHEDULER-ACCEPTANCE.md','RELEASE-CANDIDATE.md','SUPPORT.md','ASSAY-REVIEW-CHECK.md','assay-review-check.py','RDKIT-SUPPORT.md','rdkit-inventory.json',
    'assay-series.js','assay-series-search.js','assay-split.js','assay-series-model.js','assay-series.css',
    'main.cjs','preload.cjs','cad-preview.png','hitman.png','side-chain-recovery.png','assistant.cjs','provider-options.js','hitman.js','hitman.css','cad-model.js','cad.js','cad.css','ui.css','ui.js','peptide.ico','examples','LICENSE','README.md','ROADMAP.md','SUITE-ROADMAP.md','SIDEBAR-PLAN.md','SCALE-RESULTS.md','USABILITY.md','suite-roadmap.js','cpu-study','independent-study','external-study','cpu_study.py','independent_study.py','independent_study.mjs','evidence.js','evidence-model.js','assays.js','evidence.css','evidence-review.png','assay-comparison.png','campaigns.js','campaign-offline.js','campaign-catalog.js','campaign-drafts.js','campaign-plan.js','campaign-flow.js','campaign-portable.js','campaign-portable.cjs','campaign-portable.css','campaign-monitor.js','campaign-monitor.cjs','campaign-monitor.css','campaigns.css','research-campaigns.png','molecule-browser.png','reference-map.js','observation.cjs','observation.js','observation-link.js','observation.css','observation-review.png',
    'antibody-workbench.png','batch-variants.png','surface.png','receptor-comparison.png','workspace.png','replica-table.png','fluctuation-map.png','edit-sequence.png','variants.png','pockets.png','dock-results.png')) {
  Copy-Item -LiteralPath (Join-Path $source $item) -Destination $code -Recurse -Force
}
$samples=Join-Path $code 'setup'
$null=New-Item -ItemType Directory -Path $samples -Force
foreach ($proof in 'chemistry-acceptance.py','chemistry-acceptance.json','first-use') {
  Copy-Item -LiteralPath (Join-Path $source "setup\$proof") -Destination $samples -Recurse -Force
}
# Migrate only the known public Investigator 0.7 teaching pack, never the chart database.
$studies = Join-Path $studioLocal 'Peptide Studio\Studies'
$previous = Join-Path $studioLocal 'Programs\Peptide Studio Investigator\0.7.0\resources\app\dist\studies'
$manifest = Join-Path $previous 'checksums.json'
if (!(Test-Path -LiteralPath $studies) -and (Test-Path -LiteralPath $manifest -PathType Leaf)) {
  if ((Get-FileHash -LiteralPath $manifest).Hash -eq '131AE568AC8553B4849E8B4ECEFAFE0894C2F38741D51665395DAC01C79187FD') {
    $staging = "$studies-" + [guid]::NewGuid().ToString('N')
    $null = New-Item -Path $staging -ItemType Directory -Force
    $pack = (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).PSObject.Properties
    foreach ($entry in $pack) {
      $from = Join-Path $previous $entry.Name
      $to = Join-Path $staging $entry.Name
      $null = New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($to)) -Force
      Copy-Item -LiteralPath $from -Destination $to
      if ((Get-FileHash -LiteralPath $to).Hash -ne $entry.Value) { throw "Invalid public example $($entry.Name)" }
    }
    foreach ($note in 'checksums.json','mri\ATTRIBUTION.md','mri\manifest.json','omics\provenance.json') {
      Copy-Item -LiteralPath (Join-Path $previous $note) -Destination (Join-Path $staging $note)
    }
    [IO.Directory]::Move($staging,$studies)
    Write-Output "Verified public examples in $studies"
  } else { Write-Warning 'The example pack has a different manifest. The original files have been left in place.' }
}
# Preserve custom launchers and standalone campaign coordinators.
$shell = New-Object -ComObject WScript.Shell
$aliases = @{
  'Peptide Studio - Designer.lnk' = ''
  'Peptide Studio - Investigator.lnk' = '--investigator'
  'Peptide Studio - Research Campaigns.lnk' = '--campaigns'
  'Peptide Studio - Campaign Editor.lnk' = '--campaigns'
  'Peptide Studio Compute Scheduler.lnk' = '--scheduler'
}
function Test-SuiteShortcutTarget([string]$Path) {
  if (!$Path) { return $false }
  $parent = [IO.Path]::GetDirectoryName($Path)
  return ([IO.Path]::GetFileName($Path) -eq "$name.exe" -and
          [IO.Path]::GetDirectoryName($parent) -eq $base -and
          [IO.Path]::GetFileName($parent) -match '^\d+\.\d+\.\d+(-next)?$')
}
foreach ($folder in @('Programs','Desktop')) {
  $where = [Environment]::GetFolderPath($folder)
  if ($ProfileRoot) {
    $where=Join-Path $ProfileRoot $folder
    $null=New-Item -ItemType Directory -Path $where -Force
  }
  $link = Join-Path $where 'Peptide Studio.lnk'
  $shortcut = $shell.CreateShortcut($link)
  if ((Test-Path -LiteralPath $link) -and !(Test-SuiteShortcutTarget $shortcut.TargetPath)) {
    throw "The existing $link belongs to a different application."
  }
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $target
  $shortcut.Arguments = ''
  $shortcut.IconLocation = (Join-Path $code 'peptide.ico') + ',0'
  $shortcut.Description = 'Designer, Investigator, Compute Scheduler and Research Campaigns'
  $shortcut.Save()
  $check = $shell.CreateShortcut($link)
  if ($check.TargetPath -ne $exe -or $check.Arguments -or !(Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "Unable to verify $link"
  }
  Write-Output $link
  foreach ($file in $aliases.Keys) {
    $oldPath = Join-Path $where $file
    if (!(Test-Path -LiteralPath $oldPath -PathType Leaf)) { continue }
    $oldLink = $shell.CreateShortcut($oldPath)
    if ((Test-SuiteShortcutTarget $oldLink.TargetPath) -and $oldLink.Arguments -eq $aliases[$file]) {
      $backup = Join-Path $target "previous-shortcuts\$folder"
      $null = New-Item -Path $backup -ItemType Directory -Force
      $copy = Join-Path $backup $file
      Copy-Item -LiteralPath $oldPath -Destination $copy -Force
      if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $oldPath).Hash) {
        throw "Could not verify shortcut backup for $oldPath"
      }
      Remove-Item -LiteralPath $oldPath
    }
  }
}
Write-Output $exe
if ($NextLaunch) { Write-Output 'The shortcuts use the staged app after the current session exits.' }
if ($Launch) {Start-Process -FilePath $exe -WorkingDirectory $target -WindowStyle Normal}
