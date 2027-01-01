# Peptide Studio 0.42.0 preview verification

Designer 0.42.0 and Investigator 0.29.0, Windows 11 Home x64 build 26300. This is an unsigned local engineering build.

| Check | Observed result |
| --- | --- |
| Setup SHA-256 | `c2e401257b889bf1943c6915c7b55f303c22762dbdc576386edaee14b735a2ee` |
| Runtime | Electron 42.11.18, Three.js 0.180.0, Node 24.14.0 |
| Source tests | 845 passed, zero failures and zero skipped |
| Embedded payload | 803 files, all verified against the external manifest and again after installation |
| Installation | A fresh temporary profile installed and uninstalled cleanly. Setup refused the simulated low-space condition. |
| Upgrade | 597 files matched the local 0.41.0 baseline. Desktop and Start shortcuts switched together. Removing the old index blocked rollback. Restoring it enabled rollback. |
| Interrupted installation | Tested an empty staging directory, failure after the first shortcut change, interruption between folder moves and a damaged replacement with the prior folder still present. Recovery returned to a complete verified build. |
| File handling | A locked file blocked replacement. A missing installation marker failed verification. Setup refused to claim an altered unmarked folder and accepted an exact match. Repair restored missing and altered files and preserved changed and additional files in a recovery folder. |
| Data preservation | Nine synthetic files remained byte-identical, including examples of queue, checkpoint, chart, workspace, campaign and preference files. These are preservation checks. They do not execute or migrate running jobs. |
| Data compatibility | The installed 0.41.0-next and 0.42.0 readers reopened a synthetic two-tab workspace, coordinates, sketch, observation, selections, preferences, chart scan and residue link. The saved two-stage campaign decoded with its dependency. The old reader reopened the fixture after 0.42 access and from a separate backup. |
| Offline UI | Loaded the packaged renderer in the pinned Electron runtime with a disposable test profile. Checked the tour, saved example, two review packages, plot views, export without coordinates, Agent review and keyboard navigation. Investigator detected a changed finding and unavailable coordinates, remeasured contacts and reopened the linked model. |
| Chemistry | A separate Python reader verified both synthetic assay reports, including the group assignments. The packaged compute kit and public Scheduler matched all 43 selected worker and requirements files. |
| Local install | Verified both shortcuts and the 0.41.0-next rollback reference. No existing compute environment was replaced. |

## Scope

The integration tests used synthetic records and local files. They did not exercise live external providers, GPU jobs, cloud or SSH workers. The offline UI check used a development test harness added to a temporary copy of the packaged app. The installation rehearsal used a temporary profile under the same Windows account. A power interruption was simulated using stopped file operations.

Open items include code signing, distribution rights, separate standard-user testing, full queue migration and device qualification, numerical validation and independent human acceptance. Neither the installer checks nor example scores establish scientific or clinical performance.

## Repeat from a trusted source checkout

Use the Windows preview guide for prerequisites. Run the following from the Designer directory. The migration check requires the indicated old and new builds.

```powershell
node --test --test-concurrency=3
python -I -B setup\rehearse.py
$setup = '..\outputs\Peptide-Studio-0.42.0\Peptide-Studio-0.42.0-Setup.exe'
.\setup\check-payload.ps1 -Setup $setup -ExpectedHash 'c2e401257b889bf1943c6915c7b55f303c22762dbdc576386edaee14b735a2ee'
$base = Join-Path $env:LOCALAPPDATA 'Programs\Peptide Studio Designer'
node setup\check-migration.mjs "$base\0.41.0-next\resources\app" "$base\0.42.0\resources\app"
```

The digest above identifies this exact preview. For a new local build record its own expected digest and compare the file manifest before testing it.
