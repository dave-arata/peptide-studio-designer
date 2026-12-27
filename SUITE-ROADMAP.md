# Peptide Studio suite roadmap

[Designer guide](README.md) · [Designer feature checklist](ROADMAP.md) · [Compute Scheduler guide](https://github.com/dave-arata/peptide-studio-compute-scheduler#readme)

Start with a measurement in Investigator, examine a structure in Designer, and review the calculation in Compute Scheduler. Use Research Campaigns to link calculations into a repeatable workflow. A separately deployed fixed study keeps its own queue and coordinator.

Checked items describe implemented features. Open items include acceptance tests still to run. Future versions are proposed milestones. Each application can be installed and updated separately.

## Where to start

| I want to… | Start here | What I need |
| --- | --- | --- |
| Review an image, expression measurement or variant | **Investigator** → Study library or local projects | The bundled study library works offline. Use de-identified research excerpts for local imports. |
| Connect a pin to a structure | **Investigator** → Pinned observations → Link to Designer | A verified reference sequence, accession, isoform and residue position. Review and open a copy, then use the Investigator link button in Designer to return. |
| Build or edit a peptide, protein or antibody | **Designer** → open a structure or start from a sequence | Local editing works offline. An Investigator peptide draft opens as an idealized model in a new tab. |
| Run a calculation from a design | **Designer** → Tools → Compute Scheduler | Select a local Scheduler installation. Review the frozen revision, settings and destination, then release the held job. |
| Manage devices, jobs and checkpoints | **Compute Scheduler** → Tasks, Queue, History or Settings | The standalone app, docked pane and detached window share the selected installation's queue. |
| Plan dependent jobs | **Designer** → File → Research Campaigns, or **Scheduler** → Campaigns | Designer 0.17.1 and the matching Scheduler. Save a draft or review and launch a run. |
| Check an unattended study | **Research Campaigns** → Run queue, Analyses and reports, or Validation and messages | A separately configured coordinator, workers, study plan and storage. The standard Scheduler installation starts with an empty queue. |

## Implemented milestones

### Designer

- [x] **0.1–0.4** · Work in separate project tabs, navigate by sequence or 3D selection, branch and undo edits, compare structures and review geometry. Assign antibody chains and loops. Send revision-specific jobs to Scheduler.
- [x] **0.5–0.7** · Dock or detach Scheduler, review protein assembly preparation, replay trajectories and compare replicas. Edit sequences and torsions, preview repairs and review supported cofactor presets.
- [x] **0.8–0.10** · Manage ligands, measure pockets, inspect molecular surfaces and compare rigid or flexible docking poses. Review protein partner placements and experimental pose-recovery controls.
- [x] **0.11–0.12** · Compare single substitutions, map antibody numbering and CDR boundaries independently, inspect graft proposals and open the selected changes on a copy.
- [x] **0.13–0.15** · Predict anchored loops on a local or SSH CPU. Compare runs, preserve each seed's original order, pin an alternative and inspect the overall ranking. See the [loop](examples/loop-validation.md), [guided search](examples/h3-validation.md) and [ranking](examples/rank-validation.md) test designs.

### Investigator

- [x] **0.1** · Explore a synthetic case, its specimen records, schematic views and local drafts. Keep example observations separate from imported research material.
- [x] **0.2** · Explore the offline MRI and molecular study library with source records. Follow a point across three image planes. Queue a held display-volume histogram and return to the study to review it. Open a peptide draft in Designer without sending case notes.

### Compute Scheduler

- [x] **Standalone and embedded** · Review held submissions, release, pause or cancel supported work, inspect history, repeat a task and retrieve outputs. Distinguish device availability, active jobs and live versus last measured throughput.
- [x] **Local and SSH** · Choose a compatible worker or allow automatic placement. Set idle rules per device. Eligible CUDA simulations can move at a verified portable checkpoint. A continuation keeps its replica identity.
- [x] **Optional Colab integration** · A separately configured installation supports an explicitly launched T4 dynamics session with local checkpoint backups. Recovery requires a verified backup and confirmed shutdown. The public Scheduler ships with local and SSH support. Opening the pane does not allocate cloud compute.

### Research Campaigns

- [x] **Study-specific deployment** · Run a frozen plan on assigned workers, track simulated, archived and analyzed time separately, inspect validation conditions and reopen reports from the coordinator.
- [x] **Recovery** · Retain intentional pauses through restarts, retry interrupted work, verify archived blocks and block dependent stages when approvals are missing, stale or unsuccessful. Closing the monitor leaves workers running.

## Current release checklist

### Designer 0.16.0 and the matching Scheduler worker

- [x] Add a long-loop search for eligible 12–18 residue segments with compatible flanks. Preserve Classic and Guided searches. Test hidden-coordinate independence, closure, diversity, rigid transformations and fallback to Guided on other inputs.
- [x] **Held-out comparison.** [Nine new CDR-H3 structures](examples/sampling-validation.md) completed both searches at matched starts. Median closest error fell from 3.60 to 2.60 Å and first-pick error from 5.15 to 4.28 Å. No model reached 2 Å. Both uncertainty intervals include zero. Retain failures and report bound and unbound cases separately.
- [x] **Desktop round trip.** Submit Guided and Long-loop multi-seed jobs in an isolated Scheduler. Verify ranking, visible overlays, keyboard shortcuts, export and selection. Reproduce the recorded 5IT2 first-pick error from the benchmark window.
- [ ] **Live worker check.** Repeat on a real SSH CPU while editing a copy. Confirm the report opens against the original revision and preserves seed and rank identity.

### Investigator 0.3.0 local projects

- [x] Add a versioned project model with samples, study groups, processing methods, notes and pinned observations. Preview RNA and variant CSV or TSV tables and supported VCF excerpts. Track excluded records and reject duplicate observations.
- [x] Compare compatible samples by gene or exact allele. Preserve missing measurements and export the comparison with sample codes, methods and units or genome build.
- [x] **Project round trip.** Check B minus A and missing values on two synthetic tables. Verify CSV fields. In the desktop app compare two public samples, pin a row, import a table, add a note and reopen after archive and restore.
- [x] **MRI and reporting.** Measure a line on a study slice, save its endpoints in a local project and reopen it in the viewer. Prepare a printable report with molecular measurements, MRI views and source details. Recover the previous save as a separate project.
- [x] **Input safeguards.** Try mismatched units, unnormalized read counts, different reference builds and a malformed project. Confirm that incompatible comparisons are blocked and the last good project remains accessible.

### Designer 0.17.0 and Investigator 0.4.0 · Connect observations to revisions

- [x] **Portable links.** Review outgoing fields and save a versioned reference, exact site, structure revision and optional Scheduler ID. Keep notes, source records and computer configuration out of the link.
- [x] **Reviewed mapping.** Match the supplied sequence, require isoform confirmation and an explicit chain, author number and insertion choice. Show repeated matches. Open a copy and preserve the source.
- [x] **Acceptance test.** Two synthetic chains carried the same author number and insertion. The desktop test selected B:42:A, completed an isolated inspection, reopened it from task history and returned to the original pin and sample pair. A changed reference was rejected. With both source tabs removed, the portable link requested a matching project and reconnected it. A separate disposable Investigator profile verified restoring a missing project from backup.
- [ ] **Cross-machine check.** Repeat the portable link transfer on a separate physical computer with a newly configured queue. Confirm that a missing task stays unavailable until its original queue is reconnected.

### Designer 0.17.1 and Compute Scheduler · Reusable research campaigns

- [x] Build plans from the Scheduler task catalog, save and exchange version 1 drafts, select outputs and prerequisites, and review validation rules, estimates, budgets and permitted computers. Keep fixed studies separate.
- [x] Follow each stage in the read-only Scheduler monitor. Show the worker, verified checkpoint, analysis progress, and reasons for delays.
- [x] **Recovery test on Windows.** Stop an isolated OpenMM CPU worker and restart the coordinator. Verify one automatic continuation, a deliberate pause across another restart, and continuous frames at 1 through 10 ps. Reject a damaged archive block, restore it, and confirm exactly one dependent analysis.
- [x] Filter suggested molecules offline, inspect a chain-colored preview, and use the complete PDB in Designer or a Scheduler task.

### Designer 0.18.0 and Investigator 0.5.0 · Evaluate predictions against observations

- [x] **Equal CPU time.** Compare Guided and Long loop under the same per-seed cap. Keep failures, confidence estimates and seed-to-seed distances separate. On nine previously studied H3 loops both methods selected models on six. Neither achieved 2 Å first-pick accuracy. [Methods and results](cpu-study/README.md)
- [x] **New complexes.** Freeze structural inputs, thresholds, groups and seeds before scoring. Retain all 30 checks including misses and record the initial integration failures separately. [Assembly, packing and docking](independent-study/README.md)
- [x] **Reviewed assays.** Import replicates, detection limits, units and qualifiers in Investigator. Freeze a prediction table in Designer, distinguish simulations from modeled and measured outputs, and show exclusions before interpreting errors. Affinity ranking remains disabled pending a separate validation study.
- [x] **Desktop acceptance.** Save, reopen and export an eleven-row synthetic assay table. Two of six planned predictions could be compared. Censoring, incompatible units and a below-limit result held three other groups. A failed calculation stayed in the report. A changed input was rejected. Check the validation report returned by an isolated Scheduler job.

### Designer 0.19.0 and Investigator 0.6.0 · Work from the selected site or observation

- [x] **Designer.** Search tools with Ctrl+K or right-click a site to see appropriate commands. Preview and undo a torsion edit. Inspect the original and proposed geometry together. Use available task editors for long calculations.
- [x] **Cancer Hitman.** Review actions, reject stale selections and keep chats separate by project, model and provider. Exercise the offline guide and workflow plugins. Test provider adapters with simulated replies and check the installed Codex executable.
- [x] **Investigator.** Open actions for the selected observation, inspect group-level probability errors and restore a verified case package. Keep project records out of the assistant launch.
- [x] **Editor evaluation.** Check 192 sites across 16 deposited structures, including three supplementary Fab examples. Retain failures. Compare a constant 55% reference with grouped recovery in Investigator. The [protocol](external-study/README.md) excludes ligand coordinates. This is a side-chain check.
- [x] **Two computers.** Reproduce the synthetic Investigator comparison on a separate computer. Confirm identical exported rows and hashes after saving and reopening. Repeat the nine-structure CPU study on a physical SSH worker and verify both task identities in a two-stage campaign. The [repeat](cpu-study/remote-comparison.json) had nine pairs across five groups and no first pick within 2 Å by either method.

### Designer 0.20.0 and Investigator 0.7.0 · Sketch and reproduce

- [x] **Easy-Scaffold.** Select a site and press Ctrl+Shift+K. Use 30, 10, 5 or 1 Å cells. Paint target regions, edit exact dimensions, compare connected geometric layouts and review which targets are missing. See [controls and scoring](EASY-SCAFFOLD.md).
- [x] **Google account.** Add the official Antigravity browser sign-in and status controls. Verify CLI installation, signed-out detection, and simulated Chat and Agent responses. Keep login and cloud tests separate from offline desktop tests.
- [x] **Portable results.** Reproduce a twelve-layout example on a second Windows computer. Replay a project and sketch offline, detect a changed report and show the source hash, seed, grid, revision and scores in Investigator. Restore a selected check from a version 2 case and read a version 1 case.
- [x] **Group sensitivity.** Compare case and group weighting in probability ranges. Report resampled uncertainty, missing ranges and the effect of omitting each family. The unequal-groups example is synthetic.
- [x] **Overlay checks.** Compare three unbound and bound structures with the binding-site coordinates held out of alignment. Report error and refit sensitivity [by complex](pose-transfer/README.md). This tests coordinate transfer, with no de novo prediction.
- [x] **Campaign routing.** Close the test SSH session during each stage of an isolated two-stage CPU campaign. Verify one launch, a second connection and original task identity for each stage. Test damaged results and interrupted downloads separately with simulated transport.

## Next priorities in order

### Easy-Scaffold · From a sketch to a testable proposal

- [ ] Add orientation, tolerances and mandatory or optional regions with an explanation for each miss. Compare coverage across grid scales.
- [ ] Introduce atom-level review against known structures and measure false matches before considering any molecular design method. Keep expensive jobs in Scheduler.

### 1. Extend independent evaluation

- [ ] Expand from site-level checks to independent complex recovery across unfamiliar antibody families and ligand scaffolds. Freeze unbound starting structures and report uncertainty by complex.
- [ ] Validate probability estimates against enough successful and failed cases to test calibration. Keep exploratory scores separate from independent affinity evidence.
- [ ] Check live model choices, provider limits and cancellation with consent on a synthetic project. Repeat on a second Windows installation.

### 2. Suite release candidate · Reproduce a project on a second computer

- [ ] Test a coordinator restart during an unreachable SSH job and reconnect after a longer outage. Keep recovery of an unavailable worker distinct from a dropped monitor connection.
- [ ] Extend the check package to include opt-in source projects, sketches and verified Scheduler archives. Keep machine details and unrelated records out. Reproduce the entire project on another installation.
- [ ] **Acceptance test.** Install from a clean Windows profile, restore a synthetic project without network access, reproduce a local CPU report and verify the original revision. Repeat the main workflow by keyboard at increased display scaling. Check upgrade, rollback and removal without losing saved work.

## Release checks for every version

Run these checks in disposable profiles with synthetic inputs. Record the build, operating system, worker type and any skipped checks. Report a hardware test separately from a simulated or packaged-worker test.

| Component | Minimum check |
| --- | --- |
| Designer | Run `npm.cmd test` and `npm.cmd run proof`. Reopen a previous-version project and verify selection, coordinates, undo history and task links. |
| Investigator | Run `npm.cmd run build`, `npm.cmd test` and the Electron desktop proof. Check the study catalog, a local project and an invalid import. |
| Compute Scheduler | Run `test_scheduler.py` in its configured Python environment. Release a held CPU inspection from the detached pane and verify the same job ID and report in the standalone app. Test SSH and cloud recovery separately where configured. |
| Research Campaigns | Use an isolated test plan. Check pause persistence, archive integrity, restart behavior and blocked stages without changing an active deployment. |
