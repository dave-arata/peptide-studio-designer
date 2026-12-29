# Peptide Studio suite roadmap

[Designer guide](README.md) · [Designer feature checklist](ROADMAP.md) · [Compute Scheduler guide](https://github.com/dave-arata/peptide-studio-compute-scheduler#readme)

Start with a measurement in Investigator, examine a structure in Designer, and review the calculation in Compute Scheduler. Use Research Campaigns to link calculations into a repeatable workflow. A separately deployed fixed study keeps its own queue and coordinator.

Checked items describe implemented features. Open items include acceptance tests still to run. Future versions are proposed milestones. Investigator, Designer and Compute Scheduler share one installation and window. The background worker continues when you close the window.

## Where to start

| I want to… | Start here | What I need |
| --- | --- | --- |
| Review an image, expression measurement or variant | **Investigator** → Patient → Imaging & anatomy or Proteins & NGS | The bundled study library works offline. Use de-identified research excerpts for local imports. |
| Compare a gene or variant with a structure | **Proteins & NGS** → Peptide Explorer → open a model | Check the accession, construct, chain and numbering. Keep the chart above the model or expand either pane. |
| Review paired antibody chains | **Proteins & NGS** → Antibody pairs → Review in Designer | The original reference version and numbering scheme. Use **Tools → Antibody reference library** to inspect stored models. |
| Connect a legacy pin to a structure | **Legacy Investigator** → Pinned observations → Link to Designer | A verified reference sequence, accession, isoform and residue position. Review and open a copy, then use the Investigator link button in Designer to return. |
| Build or edit a peptide, protein or antibody | **Designer** → open a structure or start from a sequence | Local editing works offline. An Investigator peptide draft opens as an idealized model in a new tab. |
| Run a calculation from a design | **Designer** → Tools → Compute Scheduler | Review the source revision, settings and destination. Release held jobs when ready. |
| Transfer a project to another installation | **File** or **Proteins & NGS** → Portable project | Include the source to replay supported edits without the original file. Verify the package before opening a copy. |
| Compare receptor shapes and scores | **Tools → Receptor ensembles and rescoring** | Select a seed and rank for an experimental overlay. Use Docking → Poses to package a result for Investigator. |
| Prepare a ligand or compare chemical states | **Docking → Ligands → Prepare ligand states & ring conformers** | Select a compound. Review states before docking. For the validation panel open **Tools → Ligand states and site preparation**. |
| Compare Boltz-2 predictions | **Tools → Boltz-2 prediction and ranking** | Use the paired study here or open **Docking → Poses → Rank poses with Boltz-2** on a saved Vina search. |
| Review changes in docking contacts | **Investigator → Portable project → Docking poses** | Choose two to four verified poses linked to the same observation. |
| Inspect ligand geometry and pose recovery | **Tools → Ligand geometry and ranking** | Review the five-complex panel. Compare paired errors per seed and export the full table. |
| Compare rigid and flexible pose ranking | **Tools → Receptor flexibility and ranking** | Read the bundled study offline or use Scheduler for a local CPU replay. |
| Manage devices, jobs and checkpoints | **Compute Scheduler** → Tasks, Queue, History or Settings | The docked pane and detachable suite window use the same queue. |
| Plan dependent jobs | **Designer** → File → Research Campaigns, or **Scheduler** → Campaigns | Use the built-in Scheduler. Save a draft or review and launch a run. |
| Check an unattended study | **Research Campaigns** → Run queue, Analyses and reports, or Validation and messages | A separately configured coordinator, workers, study plan and storage. The standard Scheduler installation starts with an empty queue. |

## Proposed releases in order

Peptide Studio includes Designer 0.34.0, Investigator 0.21.0, Compute Scheduler and Research Campaigns in one window. A single Peptide Studio shortcut opens the suite. Earlier Investigator projects can be imported read-only. The manual comparison uses 0.20.0 as its baseline. These are proposed milestones. Version numbers indicate order. Dates are open. The [manual comparison](BIOLUMINATE-GAPS.md) gives the source pages and existing implementation for each gap. Open **File → Suite roadmap** and search for a version, tool, Maestro or BioLuminate. All page references below use the printed numbers in the BioLuminate 1.0 manual.

### Designer 0.21.0 and Investigator 0.8.0 · Compare structures in one workspace

- [x] **Maestro project table (p. 9).** Save a multi-entry workspace, import CSV or TSV properties, plot values and reorder tabs. Each entry keeps its own identity, revisions, tasks and links.
- [x] **Scene layers (BioLuminate, pp. 10–24).** Show multiple entries and named atom sets with independent visibility, labels, colors and representations. Hide, remove or delete separately. Combine sets, expand by bonds, restrict to visible atoms and adjust the near and far clipping planes.
- [x] **Easy-Scaffold.** Set priorities, orientation and tolerances. Inspect misses and compare four grids. Place any standard amino acid, review sequence drafts and open an idealized model alongside the template.
- [x] **Investigator links in Designer.** Verify the source entry and revision, resolve duplicate observations and identify the reference in comparisons.
- [x] **Background agent.** Send work to an isolated snapshot. Keep simultaneous edits, verify the source title and select contacts directly.
- [x] **Release test.** Open three structures with overlapping residue numbers, reorder tabs, change two layers, save and reopen. Check coordinates, selection, styles, sketch, task, pin, keyboard navigation and visible structures.
The plan for a separate Investigator revision chooser was superseded by the shared entry table and comparison tools in the combined app.

### Designer 0.22.0 and Investigator 0.9.0 · Inspect any residue from a plot

- [x] **Protein quality (BioLuminate, ch. 3).** Link a Ramachandran plot, sequence, per-chain quality table and 3D selection. Show reference contours, glycine and proline, missing angles and outliers. Support zoom, region selection, chart images and table export.
- [x] **Residue properties (BioLuminate, ch. 4).** Plot solvent exposure, polar and nonpolar area, hydropathy and rotatable bonds. Report the selection context, charge source, units and missing values. Pin a point and its source in Investigator.
- [x] **Inspection (BioLuminate, pp. 12–24).** Add hydrogen bond filters, crystallographic symmetry mates, metadata labels, B-factor tubes, principal-axis orientation, rocking and high-resolution figures. Distinguish crystal contacts from assembly contacts.
- [x] **Preparation (companion tools, p. 2).** Preview changes to waters, hydrogens, bonds, protonation and tautomer choices on a copy. Preserve unresolved choices in a report and flag unsupported inputs before submission.
- [x] **Release test.** Select an outlier from each view and verify the same entry, chain, residue and insertion code in all views and the exported report. Reopen the pin and check that missing data stayed missing.
- [x] **Patient charts.** Keep registered scans, biopsies, expression, variants, lab results and pins together. Open PDB structures and review candidate residue matches in the Designer pane.

### Designer 0.23.0 and Investigator 0.10.0 · Compare corresponding sites

- [x] **Alignment (Maestro and Prime, p. 2).** Review sequence, structure, binding-site and selected-atom matches across renumbered entries. Save matched atoms, exclusions and the reference frame. Show gaps and ambiguous matches.
- [x] **Consensus molecules (BioLuminate, ch. 5).** Find related structures among up to twelve open entries and inspect recurrent waters, ions and ligands after alignment. Show each supporting entry and count eligible structures separately from missing observations.
- [x] **Easy-Scaffold.** Check block layouts against known structures at atomic resolution. Show missed contacts and false matches by grid size in Investigator. Keep each measurement linked to its source atoms.
- [x] **Release test.** Reorder and renumber a reference set, omit one water record and add an unmatched chain. Verify the alignment, support counts, exclusions and per-region results after reopening.
- [x] **Investigator workspace.** Drag either pane to the edge or use the divider arrows. Restore the split from the keyboard. Show biopsy locations as depth-aware spheres tied to native voxels and the selected slice.
- [x] **Peptide Explorer.** Open one browser from a chart finding, a new model or a Scheduler task. Prefill the gene and offer a local match for its substitution. Compare public entries by ligand, inhibitor keyword, reported mutations and binding data. Ask the configured agent to compare the displayed page.
- [x] **Reference models.** Check a reviewed human accession, reference amino acid and sequence digest before queueing local modeling. Verify the output before opening the changed residue. The reference-based path passed a complete test. Full sequence prediction requires a separate local ColabFold installation.
- [ ] **Additional engine test.** Reproduce a single-sequence ColabFold job on a machine with its parameters installed. Check the saved model and job provenance after reopening.

### Designer 0.24.0 and Investigator 0.11.0 · Review templates and local edits

- [x] **Investigator.** Check registration transforms between scan series before sharing biopsy locations. Show an explicit warning for incompatible coordinate frames.
- [x] **Homology modeling (BioLuminate, ch. 11).** Search or import protein templates. Review sequence alignment, coverage, gaps and model quality. Model one chain and explicitly omit unaligned target positions.
- [x] **Editing (BioLuminate, ch. 12).** Add custom residue and fragment definitions, unequal-length loop swaps and donor comparison. Provide a shared refinement review for side chains and loops with clear limits for unsupported chemistry.
- [x] **Release test.** Compare the edited copy with its parent. Verify that atoms outside the declared edit region retain their coordinates, that uncertain regions are labeled and that undo restores the parent.
- [x] **Integrated compute.** Open the queue, task catalog, history, backups and device settings in the suite. Preserve existing queue paths on upgrades. Test a fresh engine without the legacy desktop executable.
- [x] **Workspace.** Keep Agent and Scheduler at full height while resizing Investigator. Test both tools on a wide display and switch them on a smaller display. Start new sketches at 0.5 Å where possible and check Fly controls while moving.

### Designer 0.25.0 and Investigator 0.12.0 · Compare variants and surface changes

- [x] **Investigator.** Compare paired specimens over time. Keep assay units, variant coverage and missing measurements visible when navigating to a residue.

- [x] **Template follow-up.** Evaluate multichain template handling, chain assignment and missing loop reconstruction against held-out experimental structures.
- [x] **Variant scans (BioLuminate, chs. 13–14).** Link conservation, structure filters, homolog alignments, refinement status and per-variant plots. Add a paired-site disulfide review for proposed additions and removals.
- [x] **Reactive residues (BioLuminate, ch. 6).** Review editable motif annotations alongside solvent exposure, B-factors and 3D markers. Record which rule flagged each site.
- [x] **Aggregation review (BioLuminate, ch. 7).** Group exposed hydrophobic patches and compare membership across copies. Show geometric descriptors separately from any experimentally validated prediction.
- [x] **Release test.** Select a changed patch, trace every contributing residue to its parent and recover the same list in the exported table. Keep failed variants and unknown properties visible.
- [x] **Workspace.** Detach and return the left Agent without losing drafts. Keep Scheduler on the right, independent of the Investigator divider. Switch PDB results while preserving a separate chat for each record.

The fixed CPU panel passed two distinct and two deliberately ambiguous chain tests. Eight of ten masked short segments met the 2 Å first-ranked Cα RMSD criterion. Both six-residue trials missed it. Keep longer-loop recovery and multichain assembly modeling open for separate validation.

### Designer 0.26.0 and Investigator 0.13.0 · Review antibody models and references

- [x] **Investigator.** Link paired sequences to their specimen, library and numbering scheme. Keep identifiers local when looking up public templates.

- [x] **Antibody database (BioLuminate, §15.3).** Manage versioned structure, framework and loop libraries. Search by annotation, inspect CDR clusters and record the template and numbering scheme for each model.
- [x] **Modeling and humanization (BioLuminate, §§15.1–15.2).** Connect paired sequences to framework and loop review. Compare several human references, review proposed changes together and retain model quality and uncertainty by region.
- [x] **Release test.** Restore a paired-chain comparison from its saved library version. Verify insertion codes, CDR boundaries, donor identity and results. Flag an unavailable reference instead of silently substituting another.
- [x] **Scheduler.** Check all three numbering columns against the input and retain failed chain calls in the downloadable table.

The release test replayed a saved 1FDL comparison with 3HFM after its donor was removed from a later library. A separate local fixture verified author insertion 82A. Missing source files, altered panel releases and modified result rows were rejected. Cluster membership reflects CDR sequence similarity. Human reference differences are for review only.

### Designer 0.27.0 and Investigator 0.14.0 · Explore motion and peptide helicity

- [x] **Investigator.** Link observations to time ranges. Distinguish specimen collection dates from simulated time and retain uncertainty for sparse observations.

- [x] **Normal modes (BioLuminate, ch. 8).** Add a Scheduler calculation and interactive mode list with displacement playback. Label the motion as an illustration of a mode and keep it distinct from a time trajectory.
- [x] **Peptide helicity (BioLuminate, ch. 9).** Compare per-residue and whole-sequence helical fractions across ensembles. Link the summary to frames and report missing intervals and variation between runs.
- [x] **Release test.** Replay the same report on another installation. Verify the selected mode, frame counts and summary values. Confirm that changing playback speed leaves the measurements unchanged.

Release check on Windows. The installed reader restored mode 3 of 6 from the CPU calculation on 1UBQ (76 Cα sites, 850 contacts). A synthetic two-replica helicity report restored four and two measured frames, the selected 14 ps frame, a mean of 0.375 and a sample SD of 0.53033. Both reports reopened without the source workspace. Playback speed left the measurements unchanged. Full trajectory playback still requires a verified source. Both new calculations run locally through Scheduler.

### Designer 0.28.0 and Investigator 0.15.0 · Evaluate complex recovery

- [x] **Investigator.** Compare experimental complex records with modeled contacts and flag ambiguous partner assignments.

- [x] **Partner docking (BioLuminate, ch. 10).** Extend the local search with global and symmetric dimer or trimer review, residue constraints and antibody non-CDR masks. Show cluster populations, representative poses and violations.
- [x] **Independent evaluation.** Freeze unbound inputs before testing unfamiliar antibody families and ligand scaffolds. Report recovery, failures and uncertainty by complex. Keep coordinate transfer and new pose prediction separate.
- [x] **Release test.** Reproduce a blinded report with all planned cases accounted for. Trace each representative to its members and check that related structures never cross the evaluation split.

Release check. A clean Scheduler queue reproduced the frozen report byte for byte. All seven complexes and 21 seeded searches are present. No first-ranked pose for the four held-out complexes met the 2 Å criterion (0/12). The ligand track uses an ideal conformer and preselected pocket. The antibody track tests global rigid-body search. Known-placement controls are reported separately. Shared source IDs, family and scaffold labels, and similar input sequences are checked across the two partitions. [Protocol and limitations](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/recovery-study).

### Designer 0.29.0 and Investigator 0.16.0 · Establish what scores can predict

- [x] **Investigator.** Export a de-identified comparison of measured outcomes and model predictions with units, confidence intervals and a record of exclusions.

- [x] **Scientific validation (BioLuminate, chs. 4, 7 and 13).** Evaluate residue energy terms, aggregation predictions, mutation stability and binding changes against independent observations. Check reported ligand parameter and convergence status, replicate uncertainty and confidence calibration across successes and failures.
- [x] **Pocket and scaffold review.** Compare pocket assessments (SiteMap reference, p. 2) and user-supplied reference candidates against held-out examples. Report false matches and exclusions. Require a separate evidence review before molecular proposals or affinity ranking.
- [x] **Investigator.** Report errors in the original units, assay limitations, family-level uncertainty and where evidence is insufficient. Show descriptive measurements even when ranking is unavailable.
- [x] **Release test.** Reproduce an independent comparison with a simple baseline. Check that a failed benchmark, incompatible units or insufficient examples leave unsupported claims disabled.

Release check. The reference comparisons use published measurements or geometric controls. All seven remain on hold. Missing parameter checks and convergence attestations prevent eligibility. The alias-only export keeps excluded cases. The Scheduler replay reproduced the original five retained poses for each seed and recovered two of twelve top poses with revised search settings, both on one previously examined ligand complex. [Full audit and interpretation](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/comparison-study).

- [ ] **Further validation.** Check simulation parameters and convergence directly from source files. Repeat the revised protocol on a new frozen panel before considering a change to routine docking defaults.

### Designer 0.30.0 and Investigator 0.17.0 · Reproduce a project on a second computer

- [x] **Scheduler and Research Campaigns.** Restore monitoring of a tracked SSH worker after a coordinator restart without relaunching it. Distinguish a dropped connection from a lost worker. A rehearsal with a local worker and simulated SSH transport covered 384 seconds offline, one verified result and one successor.
- [x] **Portable projects.** Include an optional source, sketch, Investigator links and one verified Scheduler inspection or surface archive. Restore into a separate tab. The synthetic revision, two links and 12 layouts matched on two Windows computers.
- [x] **Assistant checks.** Simulate model changes, an unavailable model, provider limits, cancellation and retry on both installations. Test a live Antigravity default and explicit model with a synthetic prompt and local cancellation on the laptop.
- [ ] **Second live assistant check.** Repeat with a configured provider on the second computer. A live quota limit was not deliberately triggered.
- [x] **Release test.** Install into a clean isolated Windows profile directory. Reproduce the CPU report offline and verify revision 1. Rehearse keyboard navigation at 150% app zoom and verify upgrade, shortcut rollback and reversible retirement without loss of saved files.
- [x] **Independent docking study.** Freeze the scoring changes before evaluating four new ligand complexes. All three methods scored 0/12 at rank one. The [report](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/flex-study) separates failed sampling and failed ranking. Routine docking is unchanged.

### Designer 0.31.0 and Investigator 0.18.0 · Ligand geometry and ranking

- [x] **Ligand geometry.** Generate multiple conformers without using deposited poses. Report symmetry-aware and named-atom errors, local convergence and failure reasons. Cross-check all 1,612 distance calculations with RDKit.
- [x] **Evidence.** Compare six methods on five new receptor–ligand pairs. Report errors and missing outcomes by complex and seed. Keep known receptor geometry checks separate from prediction.
- [x] **Docking.** Make Vinardo available for regular searches. Preserve Vina as the default. Record the scoring selection and prevent comparisons between incompatible score scales.
- [x] **Portability.** Support relaxation and numbering archives and replay supported preparation, ligand and numbering edits. Verify a dedicated worker across a real SSH disconnect and coordinator restart.
- [ ] **Environment checks.** Repeat with a clean OS account and physical network interruption on dedicated equipment. This release used an isolated installation and disconnected only the disposable monitor session.

The [ligand study](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/geometry-study) recovered 5/15 first poses with Vinardo and consensus, from two of five complexes. The single-conformer smooth search converged 480/480 times and recovered no first poses. Keep this panel for development going forward.

### Designer 0.32.0 and Investigator 0.19.0 · Receptor ensembles and pose evidence

- [x] **Receptor context.** Audit nearby partners, metals, cofactors, water, missing heavy atoms and observed chain breaks. Restore excluded protein partners or build a supported biological assembly on a copy. Compare shifted side chains in aligned receptor tabs.
- [x] **Receptor flexibility.** Compare matched searches on unbound and alternative experimental conformations for five new proteins. Test removal of the partner chains at the transthyretin interface.
- [x] **Ranking.** Separate search from scoring with equal-effort pairs and fixed-pose Vinardo rescoring. Preserve the original ranks, geometry checks, symmetry errors and protein-level uncertainty. Inspect an overlay without merging the answer into the prediction.
- [x] **Investigator.** Verify a single pose and scoring record against its source revision and linked site. Reopen on a copy and exclude unrelated clinical and queue records.

In the [receptor study](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/context-study), mixed-receptor consensus reduced average first-pose error from 6.66 Å to 5.89 Å relative to repeated Vina searches on one receptor. No method recovered a correct first pose. Twelve mixed pools lacked any pose within 2 Å. The current evidence does not support automated compound ranking.

### Designer 0.33.0 and Investigator 0.20.0 · Ligand states and binding-site preparation

- [x] **Sampling.** Prepare mapped conformers, protonation alternatives and tautomers in Scheduler. Review charge, seed and shape selection in Docking. On the earlier five-protein panel, separate backbone and side-chain geometry effects and measure shape coverage with known answers.
- [x] **Binding site.** Compare aligned waters, inspect metal contacts and flag receptor gaps. On the frozen panel, measure conserved-water and zinc proximity, isolated MMFF94s interaction terms, pose strain and local versus whole-protein alignment error. Keep the interaction terms diagnostic.
- [x] **Independent evaluation.** Separate answers from inputs, seal all predictions before evaluation, and replay 36 searches across four new proteins. Compare first-place and top-five recovery, strain, geometry and uncertainty across proteins. The alternative strategies lost one first-place recovery. Keep them optional.
- [x] **Investigator.** Compare two to four verified poses for one observation. Review contact changes and preparation assumptions, export only selected records and reopen them offline.

### Designer 0.34.0 and Investigator 0.21.0 · Boltz-2 and contact comparison

- [x] **Prediction and ranking.** Prepare public Chai-1 and Boltz-2 inputs in Scheduler. Use a separate Boltz-2 runtime for local or Linux inference. Run both physics settings with a shared budget. Allow notebook export and result import. Fit a predicted receptor to a completed Vina search, check ligand identity and symmetry, and preserve the original scores alongside the new order.
- [x] **Sampling controls.** Repeat chemical states with matched seeds, compare 16 and 48 embeddings, vary assumed state weights and check the effect of water and zinc clearance on the fixed pose pool. All four clearance rules recovered 1 of 12 first poses. Keep the current default.
- [x] **Investigator.** Rotate two to four contact views together, follow links to individual atoms, change the reference pose, and retain the observation, receptor revision and available preparation records.
- [x] **Paired study.** Freeze five additional public complexes, input hashes and the 2 Å cutoff. Score after recording every prediction, including failed attempts. Monitor a detached Linux study and export the results.
- [ ] **Acceptance.** Finish the ten CPU predictions, report successes and failures by family, and test native Windows, CUDA and a live Colab session. Direct pose recovery does not establish whether agreement improves Vina ranking.

### Proposed follow-up · Designer 0.35 and Investigator 0.22

- [ ] **Generalization.** Test ranking on untouched Vina searches with a rule fixed in advance. Report first and top-five recovery versus the original order. Check kinase DFG states separately. Test linear, cyclic and modified peptides in distinct panels. Document possible training overlap.
- [ ] **Preparation.** Compare dedicated hydrated and zinc-aware docking with matched dry searches. Track receptor gaps, calibrate state weighting across charges on development data and repeat on additional flexible rings.
- [ ] **Investigator.** Carry verified cofold model identity and cross-model agreement into portable contact comparisons. Distinguish predicted contact changes from experimental evidence.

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

## Release history and outstanding checks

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

### Designer 0.20.1 · Agent actions and archive search

- [x] **Agent.** Run a sequence of actions and adjust fields in an open dialog. Check the review switch, stale selections, stop handling and command coverage for File and Tools. Use mock responses for external providers.
- [x] **PDB.** Open the shared archive from the new-tab menu. Verify live pagination, a search, coordinates in a new tab and a cached import through Scheduler.
- [x] **Project table preview.** Filter, group and plot properties of open tabs. Export filtered rows, switch tabs and compare with the right reference after reordering the table.
- [ ] **Live provider checks.** Confirm multi-step control with each configured service on a non-sensitive test project with consent.

## Release checks for every version

Run these checks in disposable profiles with synthetic inputs. Record the build, operating system, worker type and any skipped checks. Report a hardware test separately from a simulated or packaged-worker test.

| Component | Minimum check |
| --- | --- |
| Designer | Run `npm.cmd test` and `npm.cmd run proof`. Reopen a previous-version project and verify selection, coordinates, undo history and task links. |
| Investigator | Run `npm.cmd run build`, `npm.cmd test` and the Electron desktop proof. Check the study catalog, a local project and an invalid import. |
| Compute Scheduler | Run `test_scheduler.py` in its configured Python environment. Release a held CPU inspection from the detached pane and verify the same job ID and report in the standalone app. Test SSH and cloud recovery separately where configured. |
| Research Campaigns | Use an isolated test plan. Check pause persistence, archive integrity, restart behavior and blocked stages without changing an active deployment. |
