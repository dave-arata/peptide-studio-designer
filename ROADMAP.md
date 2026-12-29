# Peptide Studio – Designer
## Product roadmap and prioritized feature checklist

[Combined suite roadmap and acceptance tests](SUITE-ROADMAP.md)

Designer is a free, open-source desktop CAD application for **peptides, proteins and antibodies**. All three use the same project, coordinate model, editing tools and comparison workspace. The integrated Compute Scheduler owns long jobs and remote devices. Opening, editing and saving a local structure must work offline without a Scheduler, paid service or user account.

**First milestone.** Open a peptide, a multichain protein and an antibody in separate project tabs. Move between the sequence and a 3D site, change one residue on a copy, inspect local geometry, compare against the original, undo and recover the work after restarting. An antibody scientist should be able to identify the two variable domains, inspect a loop and select an interface in this first workflow.

The boxes below are acceptance criteria. Check a box only when the complete item passes a repeatable test. Partial implementations belong in release notes. The first milestone below records the original design goal.

## Designer 0.34.0 and Investigator 0.21.0 · Boltz-2 and contact comparison

- [x] **Prediction and ranking.** Prepare public Chai-1 and Boltz-2 inputs in Scheduler. Use a separate Boltz-2 runtime for local or Linux inference. Run both physics settings with a shared budget. Allow notebook export and result import. Fit a predicted receptor to a completed Vina search, check ligand identity and symmetry, and preserve the original scores alongside the new order.
- [x] **Sampling controls.** Repeat chemical states with matched seeds, compare 16 and 48 embeddings, vary assumed state weights and check the effect of water and zinc clearance on the fixed pose pool. All four clearance rules recovered 1 of 12 first poses. Keep the current default.
- [x] **Investigator.** Rotate two to four contact views together, follow links to individual atoms, change the reference pose, and retain the observation, receptor revision and available preparation records.
- [x] **Paired study.** Freeze five additional public complexes, input hashes and the 2 Å cutoff. Score after recording every prediction, including failed attempts. Monitor a detached Linux study and export the results.
- [ ] **Acceptance.** Finish the ten CPU predictions, report successes and failures by family, and test native Windows, CUDA and a live Colab session. Direct pose recovery does not establish whether agreement improves Vina ranking.

## Designer 0.33.0 · Ligand states and site preparation

- [x] Enumerate and inspect mapped chemical states and conformers of a user ligand through Scheduler. Pass selected coordinates to docking and preserve their preparation history.
- [x] Review nearby metals, receptor discontinuities and matched waters across receptor tabs. Export the context table.
- [x] Compare equal-budget searches on held-out targets, inspect global and local errors, show separate predicted and experimental layers and export pose-level results.
- [x] Preserve the current ranking after a negative test. Reserve dedicated water and zinc search models and population-aware ranking for subsequent validation.

## Designer 0.32.0 · Receptor context and pose review

- [x] Audit local components and incomplete sites. Suggest movable side chains from aligned receptor comparisons.
- [x] Compare alternative receptor structures with paired fixed-coordinate rescoring. Verify a deployed biological assembly and a chain-removal control.
- [x] Export per-pose rankings, physical checks and receptor provenance. Open separate prediction and experimental layers from the bundled study.
- [x] Include a single verified docking result and mapped Investigator observation in a portable project.
- [x] Evaluate ligand states and site diagnostics on new data in 0.33. First-place recovery fell from 2/12 to 1/12.

## Designer 0.31.0 · Ligand geometry and ranking

- [x] Compare ideal and independently generated ligand shapes. Show convergence, paired error, symmetry corrections and failures per seed.
- [x] Evaluate Vina, Vinardo and consensus on a new five-complex panel. Keep study controls separate from ordinary jobs. Retain the scoring function with each search.
- [x] Verify 806 returned poses independently with RDKit. Expose the contact checks performed after scoring.
- [x] Extend portable archives and edit replay. Reconnect a real remote worker after interrupting only its disposable SSH stream.
- [x] Validate complete pocket assemblies and alternative receptor conformations on new data (0.32, one multichain interface).

## Designer 0.30.0 · Investigator 0.17.0 and portable projects

- [x] Verify a project, linked observation, site, sketch and one selected Scheduler archive. Restore a separate copy and repeat a CPU report on a second Windows computer.
- [x] Test monitor reattachment during a simulated SSH outage and coordinator restart while retaining one remote launch.
- [x] Compare fixed-pose reranking and discrete receptor motion on a new ligand panel. All methods missed the primary endpoint. Keep experimental methods out of routine docking.
- [x] Rehearse keyboard restoration at increased zoom, fresh installation, upgrade, rollback and reversible retirement.
- [ ] Repeat live assistant requests under a signed-in provider on the second Windows host. Offline checks passed on both.
- [ ] Test an ensemble of ligand conformers, optimizer convergence and ranking separately on the next untouched panel.

## Designer 0.29.0 · Investigator 0.16.0 and prediction review

- [x] Compare frozen forecasts with measured outcomes in original units. Preserve failed cases, group related observations, show paired uncertainty and export an alias-only table.
- [x] Review seven examples spanning residue interactions, stability, aggregation, binding, cavity detection, scaffold shape and pose recovery. Hold all seven for insufficient evidence.
- [x] Replay the seven-complex search from a local CPU queue. Separate sampling failures from ranking failures and audit the reference placement after scoring.
- [ ] Validate revised docking on new complexes. Separate the contributions of sample count, scoring, pocket geometry and receptor flexibility.

## Designer 0.28.0 · Investigator 0.15.0 and complex recovery

- [x] Compare contact maps, review ambiguous chain assignments and locate the two residues in Designer.
- [x] Add global partner search, cyclic dimer and trimer review, CDR-only contact rewards and soft distance limits.
- [x] Show the full trial membership of each representative and account for unassigned endpoints.
- [x] Replay seven complexes from frozen inputs, log all 21 attempts, keep transfer controls separate and report error per seed.

The 12 held-out first-ranked placements all missed the 2 Å cutoff. Keep scoring exploratory pending independent validation.

## Designer 0.27.0 · Investigator 0.14.0 and one suite launcher

- [x] Queue Cα normal modes, inspect displacement against the input trace and vary display amplitude independently of speed.
- [x] Review helicity by residue, frame and replica. Preserve unavailable intervals and source identity in portable reports.
- [x] Keep specimen collection dates distinct from production time and mark sparse observations.
- [x] Open the editor, charts, Scheduler and campaigns from one Peptide Studio shortcut. Keep background workers independent.

## Designer 0.26.0 · Investigator 0.13.0 and paired antibody references

- [x] Create and search immutable versions of paired structures, framework segments and CDR sequence groups.
- [x] Compare both chains under IMGT, Kabat or Chothia. Show observed coverage, insertions, missing sites, independent chain fits and region-level uncertainty.
- [x] Compare up to four human framework references per chain and inspect aligned differences together.
- [x] Link a specimen and sequencing library to paired sequences while keeping chart identifiers out of public template searches.
- [x] Reopen the saved version after a donor is removed from a later version. Detect changed results and unavailable sources. Verify assignment exports from Scheduler.

## Designer 0.25.0 · Investigator 0.12.0 and variant comparison

- [x] Review two specimen collections with assay, depth, unit and missing-value context retained while locating a site.
- [x] Compare sites, homologs, scan status, disulfide candidates, motif rules and exposed hydrophobic patches. Verify the exported member list against both structures.
- [x] Rebuild ten masked short segments through Scheduler. Reject ambiguous chain assignments. Retain all failures in the denominator.
- [x] Detach and dock the left Agent independently of the right Scheduler. Preserve the conversation and draft.
- [x] Ask about a selected PDB entry, switch entries and return to the original thread without mixing records.

## Designer 0.24.0 · Investigator 0.11.0 and local refinement

- [x] Search or import a single-chain template. Align the target, review residue coverage and uncertainty, and open a new model with target numbering and explicit gaps.
- [x] Save reusable residue and fragment definitions, compare donor loops of different lengths and undo a swap on a copy.
- [x] Run a bounded side-chain or loop refinement through the built-in Scheduler. Verify the snapshot and region before applying results to a copy.
- [x] Review scan transforms, approve or revoke shared biopsy markers and identify incompatible coordinate frames.
- [x] Give Scheduler and Agent independent full-height docks. Retain earlier launch switches through the combined application.
- [x] Default to a 0.5 Å grid where capacity permits. Test camera pitch and simultaneous Fly movement.

## Designer 0.23.0 · Investigator 0.10.0 and site comparison

- [x] Compare corresponding sites across open entries and inspect support for aligned waters, ligands and ions. Verify coordinates and source revisions on reopening.
- [x] Review Easy-Scaffold contact errors at 1, 5, 10 and 30 Å and navigate from Investigator to the measured atoms.
- [x] Restore either pane from the divider, locate findings in the native 3D volume and use one Peptide Explorer across the suite.
- [x] Check a single missense substitution, run the reference-based Scheduler job and reopen its model at the changed residue.
- [ ] Independently exercise the optional full prediction engine with local ColabFold weights.

## Designer 0.22.0 · Investigator and linked inspection

- [x] Choose a local research chart, examine a registered image and open a model from an RNA or NGS finding.
- [x] Follow an outlier between a plot, sequence, per-chain report and 3D view. Export a point and verify its source before reopening.
- [x] Inspect symmetry and hydrogen contacts, orient the camera and review preparation choices on a separate copy.
- [x] Confirm live background selection and focus on a bundled structure.

## Designer 0.21.0 · Multi-entry workspaces

- [x] Save projects together, import properties and follow revision-specific Investigator records.
- [x] Render multiple entries and named atom sets, combine and expand selections, and clip the scene.
- [x] Compare Easy-Scaffold requirements, orientations and tolerances across grids. Place all 20 residue templates and return an idealized sequence draft to Designer.
- [x] Work in another tab while the agent uses a snapshot. Preserve competing edits in separate tabs and select ligand contacts directly.

## Designer 0.20.1 · Workspace update

- [x] Make Agent accessible in the tab bar. Execute supported steps automatically with a review option, a visible record and a Stop action.
- [x] Use the same browser for new-tab PDB imports, catalog suggestions and Scheduler task inputs. Include full archive search, related entries, previews and paging.
- [x] Start 0.21 with a sortable project table over the open tabs, a relative bar plot, CSV export and a reference comparison.

## Releases and remaining priorities

The project table now keeps the model, variant and experimental reference together. If a user clicks a point on a plot, Designer should find the right residue even after rows move or a structure gets renumbered. The same entry and residue identifiers will support template comparisons, antibody libraries and reports.

| Designer | Goal for the user | Related work |
| --- | --- | --- |
| **0.21.0** | Compare multiple structures in one project. Save scene layers and set Easy-Scaffold tolerances. | Investigator 0.8.0 links observations to entries. |
| **0.22.0** | Select any residue in a quality plot and inspect its geometry, contacts and surface properties in 3D. | Investigator 0.9.0 preserves selected measurements. |
| **0.23.0** | Align corresponding sites, compare recurring waters, ions and ligands, and check scaffold fits against atoms. | Investigator 0.10.0 reports support and mismatches. |
| 0.24.0 | Review protein templates, custom residues and local loop replacements. | Investigator 0.11.0 compares registered scans. |
| 0.25.0 | Compare variant scans, disulfides, reactive sites and surface patches. | Investigator 0.12.0 compares paired specimens. Retain parent links and failed cases. |
| 0.26.0 | Manage antibody templates and compare paired-chain models and human references. | Investigator 0.13.0 links specimen pairs to the library version and numbering scheme. |
| 0.27.0 | Animate normal modes and compare peptide helicity across runs. | Investigator 0.14.0 links collection windows to independently selected simulation intervals. |
| 0.28.0 | Compare global and symmetric partner docking results and test recovery on unfamiliar complexes. | Report clustered poses and independent failures. |
| 0.29.0 | Determine which pocket, scaffold and energy measurements support predictions. | Compare against held-out observations in Investigator. |
| 0.30.0 | Move an entire project between installations and recover interrupted campaigns. | Verify offline restoration and worker reconnection. |
| **0.34.0** | Compare Boltz-2 with and without physics potentials. | Preserve original pose ranks, receptor identity and atom-level links. |
| **0.33.0** | Review ligand states, site geometry and receptor alignment. | Reproduce a sealed panel and verify pose records for one Investigator observation. |
| **0.32.0** | Compare alternative receptors, partner chains and fixed-pose scoring. | Keep independent reference coordinates out of searches and preserve original pose ranks. |
| **0.31.0** | Compare conformer sampling and docking scores across new complexes. | Verify symmetry and convergence separately from pose recovery. |

The [suite checklist](SUITE-ROADMAP.md#proposed-releases-in-order) defines a release test for each row. The [BioLuminate manual comparison](BIOLUMINATE-GAPS.md) links gaps to printed pages and current source. These are proposed targets. The numbered P0–P3 items below track broader goals across releases.

**Every release** keeps selection, preview and undo local. Send long calculations through Compute Scheduler with the original revision, settings and input identities. Check each supported worker type separately. Research Campaigns should be able to repeat a supported task without needing the editor open.

## Verified in the Windows 0.1.0 preview

- [x] Run Designer and Scheduler in the suite while keeping queue workers independent of the window.
- [x] Open the Fab complex, ubiquitin and Trp-cage in three independent tabs. Branch, reorder and restore projects with their cameras, edit histories and selections.
- [x] Read PDB, a PDB-compatible subset of mmCIF, and single-record FASTA. Fetch legacy PDB files by accession. Save a versioned project and reload its geometry.
- [x] Render cartoon, backbone, stick and sphere views. Orbit, pan, zoom, fly with WASD, drag to look, boost, rise, descend, pick atoms and focus on a selection.
- [x] Measure distances, angles and torsions. Link sequence search, structure, chain visibility and the residue inspector. Export coordinates, PNG images and interface contact tables.
- [x] Build idealized linear peptides, preview a residue substitution and check very close atom pairs. Apply, overlay, undo and redo substitutions and change backbone angles.
- [x] Assign chain roles and CDR ranges. Show the six reference-mapped loops in the Fab example. Verify its 110 cross-chain residue pairs within 4 Å against exhaustive distances.

**Test record.** 35 automated tests passed. The desktop test exercised file writes, reload, 3D rendering, preview and commit, a live 1UBQ fetch and example exports. The installed window was checked alongside Scheduler. A 52,855-atom file passed the model import and export check. Frame rate and concurrent simulation throughput are still unmeasured. See the [user guide](README.md) for data limits, assumptions and how to reproduce the checks.

## Windows 0.2.0 engineering preview

- [x] Track atom sites across serial renumbering and side-chain edits. Review geometry findings, navigate the revision list and export both reports.
- [x] Set χ1 and search local side-chain orientations. Review a CPU OpenMM minimization on a complete standard chain and apply just the selected side-chain coordinates.
- [x] Number observed antibody variable domains using the optional ANARCII helper. Check all six 1FDL loops, two negative controls and insertion mapping. Show imported positions in the residue inspector.
- [x] Apply D stereochemistry, terminal caps, disulfides and head-to-tail closure on supported inputs. Reject unsuitable closure geometry and replay edits after saving.
- [x] Submit a held inspection to the local Scheduler. Check duplicate handling, report identity and readback using an isolated CPU job.
- [x] Compare a revision with its input or another tab by fitting matched Cα atoms. Report site displacements and contact gains and losses. Validate rigid transforms, reflection rejection, missing sites and agreement with an independent fit.

## Windows 0.3.0 engineering preview

- [x] Test PDB and mmCIF linkage across alternate locations and edits. Preserve unrelated MODRES, ligand connectivity and alternate conformers. Warn on ambiguous links.
- [x] Check observed antibody positions against fixtures for 3HFM, 1MLC and 1MEL alongside 1FDL. Document domain endpoint discrepancies.
- [x] Fit one author range, framework region, CDR or numbered variable domain. Keep measurements for sites outside the alignment in the table and CSV.
- [x] Review the exported PDB before a Scheduler inspection and estimate single-chain preparation losses. Distinguish the preview from the submitted job.
- [x] Isolate a 2–15 Å neighborhood, inspect nearby residues and return to the previous view. Test the atom-distance screen against an exhaustive calculation.

## Windows 0.4.0 engineering preview

- [x] Select multiple sites, save named selections and camera views, restore them across recovery, duplication and reload.
- [x] Read component bonds and site-specific modifications from compatible mmCIF records. Warn on ambiguity and unsupported detail.
- [x] Route ANARCII numbering, side-chain minimization, structure inspection, protein preparation and dynamics through held local Compute Scheduler tasks. Keep revision-specific history and verify results before display.
- [x] Check the prepared protein against the original atom map. Require review before a local CPU or CUDA Dynamics submission. Verify that the worker uses the reviewed files.
- [x] Exercise the workflow with a small CPU preparation and a two-picosecond technical run. This verifies file and job handling only.

## Designer 0.5.0

- [x] Use the same Scheduler queue in a docked pane and a separate window, with controls for waiting, running and finished tasks.
- [x] Select compatible local or SSH sources and transfer portable dynamics from a verified checkpoint. Keep source selection outside molecular identity.
- [x] Replay a completed Designer simulation against the frozen source revision. Step through saved frames, toggle alignment, overlay coordinates and follow a distance without changing the project.
- [x] Prepare supported multichain standard protein assemblies. Review atom changes, disulfides and interchain contacts. Reject unresolved chemistry.
- [x] Exercise the portable restart on a small two-chain system and preserve the original frames across a change of worker.

## Designer 0.5.1

- [x] Use the full connected Scheduler catalog in either window, including presets, conditional fields, PDB selection, held submission, edit, duplicate, repeat and template workflows.
- [x] Show all compute sources, distinguish availability from activity and label live and last measured throughput.
- [x] Manage connection settings and per-device scheduling policies. Browse task history, events, logs and backups through the connected Scheduler.
- [x] Test a real inspection from the integrated queue and verify access to its results from the detached window.

## Designer 0.6.0

- [x] Fit structures using saved selections from either tab. Test substitutions, insertion codes, reordered chains and incomplete matches. Export the exact fit mask.
- [x] Reuse selections in trajectory analysis. Compare contact occupancy and Cα RMSF per replica and time block through Scheduler. Show sample counts, between-run SD and sampling cautions. Verify known synthetic motions and contacts.
- [x] Open results from history, export CSV, locate residues in the 3D view and apply maps with a shared scale. Exercise the workflow with two short OpenMM CPU replicas in a disposable queue.
- [x] Check explicit nonbonded Na⁺ and Cl⁻ in intact protein complexes. Verify identity, occupancy, charge, particle parameters and absence of bonds. Map these sites separately from the trajectory protein. Test actual solvation and minimization.
- [x] Start with one explicit ligand/cofactor and metal combination. The ATP⁴⁻ ± Mg²⁺ preset is described under 0.7.0.

## Designer 0.7.0

- [x] Compare matched jobs by chain, author number and insertion code across substitutions. Check the fit, measured region, partner mask, production times and protocol. Show B minus A, individual replica values and between-run spread.
- [x] Add autocorrelation-based effective sample size, classical split R̂, drift, periodic image cautions and explicit flags for insufficient data. Test against synthetic correlated traces and disagreeing runs.
- [x] Add a separate CHARMM36 preparation path for ATP⁴⁻ with optional nonbonded Mg²⁺. Check the graph, charges, stereochemistry, parameter coverage, atom mapping and retained oxygen neighbors on a modified 1HCK fragment.
- [x] Cluster aligned trajectory samples, report replica membership and open a recorded representative for each group. Export assignments with sample times.
- [x] Preview FASTA edits, substitutions, insertions, deletions, terminal extensions, chain splitting and joining. Preserve the fold on simple terminal changes. Show the revised sequence and model before application.
- [x] Move and rotate connected selections, edit φ, ψ, ω and available χ1–χ4 angles, protect saved regions, overlay the input and restore revisions through undo, redo and project reload.
- [x] Screen backbone angles, peptide planes, φ/ψ and χ1 in the geometry report. Propose alternate selection, missing oxygen and side-chain reconstruction, terminal OXT and clash repacking. Require preview before application.

## Designer 0.8.0

- [x] Import and export V2000 SDF and MOL, retain a project ligand library, inspect chemical records and add, replace or remove a ligand with undo and replay.
- [x] Find candidate pockets in a background worker, measure free space in a box, show lining residues and nearest contacts, save boxes and export contact data and figures.
- [x] Review selected receptor chains and exclusions, reject ambiguous or incomplete sites, export receptor heavy atoms and open structure repair or intact protein preparation.
- [x] Submit rigid-receptor small-molecule searches through Compute Scheduler. Preserve the project revision, ligand, grid, chain selection and seeds. Queue individual ligands or a held batch and reopen saved settings.
- [x] Compare supplied and predicted poses in the receptor frame, overlay poses, inspect contacts and open a reversible complex in a separate tab. Export SDF and score tables.
- [x] Exercise the full desktop workflow with a synthetic ethanol fixture, two real CPU Vina searches, a batch submission and recovery checks. Check that changing a box or receptor invalidates the previous measurement.

## Designer 0.9.0

- [x] Vina flexible side chains, aligned receptor tabs, frozen jobs, pose-specific receptor coordinates and symmetry-aware reference RMSD.
- [x] Protein, peptide and antibody partner docking with chain groups, guided and local rigid searches, optional distance limits, recovery controls, contact and clash review.
- [x] Experimental BRD4 panel with 18 rigid and two flexible searches. At 2 Å, rank 1 recovered 2/6 redocking and 0/12 cross-docking searches. Top five recovered 2/6 and 4/12. The panel does not support ranking new compounds by score alone.
- [x] Perturbation recovery on 1FDL. Two of five top placements fell within 2 Å mobile Cα RMSD. Both retained a clash. This is one bound complex, not a blind validation.
- [x] Anchored loop editing and masked-coordinate checks. Three 1FDL windows gave 0.61, 2.80 and 1.04 Å Cα RMSD. One had a clash.
- [x] ADP³⁻ preparation, magnesium shell review, and uncertainty intervals on independent replica comparisons.

## Designer 0.10.0

- [x] Inspect a probe-expanded molecular surface, change its opacity, color and scope, pick residues and restore saved views. Check the 25,000-atom preview limit.
- [x] Send a frozen coordinate revision to Scheduler for a CPU surface-area calculation. Check single spheres, overlapping caps, chain burial, alternate locations, totals and a packaged SSH worker. Inspect and export residue areas in Designer.
- [x] Compare one ligand across aligned receptor tabs with matching settings and engine versions. Review every seed, first recovered rank, heavy-atom clashes and missing data. Verify rigid and flexible jobs in disposable queues.
- [x] Review 215 poses from the BRD4 and CDK2 panels. Preserve experimental references separately from generated inputs and allow replay without automatic submission. CDK2 had 0/8 searches within 2 Å at any rank.
- [x] Keep compound affinity ranking on hold. Pose recovery measures geometry. A separate potency benchmark would be required to evaluate ranking.

## Designer 0.11.0

- [x] Select mutable residues, keep all other sites fixed, choose substitutions, and preview the number of variants and an upper bound on atom-pair checks before queueing.
- [x] Dispatch up to 384 independent single substitutions in one held CPU task through Scheduler. Verify the frozen parent, batch and returned results. Check the packaged SSH worker in isolation.
- [x] Select a result to overlay parent and variant, inspect contact gains, losses and close pairs in 3D, export a report, and open an undoable copy in its own tab.
- [x] Review paired CDK2 sampling and starting-geometry controls, alongside local optimization of the original top poses and experimental references. Keep affinity ranking disabled.
- [x] Receive a synthetic Investigator sequence in a separate Designer project without copying case records or launching a computation.

## Designer 0.12.0

- [x] Choose CDR boundaries independently from residue labels. Preserve author IDs, insertion codes, manual ranges and validated assignments through project replay.
- [x] Compare heavy or light chains in numbered projects or three offline Fab examples. Inspect donor backbone traces, region identity, missing positions and Cα displacements under one framework fit.
- [x] Review compatible loop sequence grafts, framework substitutions, humanization proposals and reversions. Block transfers across loop gaps and export review decisions.
- [x] Queue the selected single substitutions through Compute Scheduler, read the results on the parent revision, and open a separate undoable combined copy.
- [x] Connect the Investigator 0.2.0 desktop study library without importing medical records into a molecular project.

## Designer 0.13.0

- [x] Submit masked loop prediction from a CDR shortcut, a selection or an edited antibody copy. Route CPU searches through local or SSH Scheduler workers.
- [x] Sample anchored backbones, pack mobile side chains jointly, refine and retain distinct alternatives. Verify the worker on changed hidden coordinates and a small exhaustive packing control.
- [x] Open completed models from Scheduler history with revision checks. Overlay the parent, inspect displacement per residue and export PDB, CSV or PNG. Keep projects reversible.
- [x] Measure [loop recovery](examples/loop-validation.md) on all six 1JHL CDRs and a separate related-framework control. Review the limitations of longer loop recovery.
- [x] Inspect heavy/light contacts and verify geometric distances independently on five structures. Compare against 354 release-pinned [human V alleles](examples/germline-panel.md).

## Designer 0.14.0

- [x] Add guided backbone sampling for close anchors, soft H3 geometry preferences and a second refinement and repacking pass when severe clashes remain. Preserve the Classic search and saved revisions.
- [x] Compare first-ranked and closest retained models on [seven held-out H3 sequences](examples/h3-validation.md) with matched start counts, three seeds and a paired bootstrap interval. Include the 16-residue regression and separate the development control.
- [x] Run one, three or five seeds through a single local or SSH CPU task. Validate each result against its frozen input, expose failed seeds and retain seed provenance in projects and exports.
- [x] Open CDR-H3 directly, switch runs with keyboard controls, overlay their top models, inspect per-residue spread, repeat with new seeds and reopen experimental examples from the comparison table.

## Designer 0.15.0

- [x] Rank all retained models from three or five Guided runs using other seeds and the fixed protein environment. Retain the original order, seed, model number and geometry score.
- [x] Run the new scoring pass in Scheduler on local or SSH CPUs. Validate the returned ranking against the candidate pool and preserve the original search when ranking is disabled.
- [x] Compare the new pick with the first model from 0.14 and the minimum geometry penalty on [nine unused H3 sequences](examples/rank-validation.md), including three unbound Fabs. Check identical model pools, publish the primary results and repeat twice with new seeds.
- [x] Pin a model, isolate the loop, compare choices with keyboard shortcuts and review seed support, primary results and sensitivity checks in the prediction window.

## Designer 0.16.0

- [x] Add anchor-guided sampling and diversity filtering on eligible long loops. Preserve the two earlier methods. Hand off heavy calculations to held local or SSH CPU jobs.
- [x] [Compare both searches on a fresh 16–18 residue H3 panel](examples/sampling-validation.md) with equal starts and unchanged ranking. Publish retained models, failures, reference errors, CPU time and uncertainty.
- [x] Show separate closest and selected errors by structure, filter by bound state and open a test case with the same seeds from the prediction window.

## Designer 0.17.0

- [x] Review versioned Investigator references. Resolve repeated sequence matches and author insertion codes explicitly. Focus the selected residue in an independent copy.
- [x] Keep the link in project and recovery files. Verify the reference, structure and revision before export or reconnect. Support portable .pslink files and return receipts.
- [x] Queue exact-site inspections on a local or SSH CPU and select the original task ID from revision history. Check chain, site, radius and coordinate digest before displaying results.

## Designer 0.17.1 · Campaigns and structure selection

- [x] Create and reopen staged plans from the Scheduler catalog. Check estimates, destinations and prerequisites before launch. Monitor worker progress, file checks and approval requests in the same workspace.
- [x] Browse seven offline PDB examples and filter live RCSB results. Rotate a chain-colored preview and use the complete coordinates in a project or a task.

## Designer 0.18.0 · Evaluate predictions

- [x] Compare two loop searches at equal CPU budgets. Show selection accuracy, closest retained structures, failed seeds and probability calibration separately from seed agreement.
- [x] Review an independent panel of three complexes. Retain the results for assembly, packing and docking by complex. Route reruns through Scheduler.
- [x] Freeze grouped predictions and compare against reviewed Investigator 0.5.0 tables. Keep held measurements and failed predictions visible. Verify both source tables on reopening.

## Designer 0.19.0 · Selection tools and assistant

- [x] Recommend tools and presets in the inspector, viewport and sequence. Keep search and keyboard access available.
- [x] Preview supported torsions against the original coordinates and apply a single undoable change.
- [x] Load, inspect, disable and remove versioned workflow plugins. Reject unrecognized actions.
- [x] Separate Chat from reviewed Agent steps. Recheck selection, revision and available tools before each step. Provide an offline guide and adapters for Ollama, Gemini and Codex.
- [x] Review the [external editor check](external-study/README.md) and the [SSH repeat](cpu-study/remote-comparison.json) offline. Export a grouped test example for Investigator and provide a two-stage CPU campaign.
- [ ] Exercise live provider replies with consent and a non-sensitive project on each supported provider. Verify abort and quota handling against each live service.

## Designer 0.20.0 · Easy-Scaffold

- [x] Inspect an amino-acid grid, mark and resize spatial requirements, generate and compare block layouts, verify a saved sketch against its structure, and export a summary. [Feature roadmap](EASY-SCAFFOLD.md)
- [x] Add Google account sign-in through Antigravity CLI with a status check and keep the existing Gemini API integration available separately.
- [x] Verify the geometric report in Investigator 0.7.0 and repeat its synthetic sample independently on a second Windows computer.
- [x] Record coordinate-transfer regression checks and refit ranges for three pairs of structures.
- [ ] Verify sign-in and a real Agent response with the user’s Google account. Measure individual account usage limits only with permission.

## What we will compare

[BioLuminate](https://www.schrodinger.com/platform/products/bioluminate/) combines sequence analysis, mutation libraries, protein interactions, surface and aggregation analysis, fusion design and specialized antibody workflows. [Maestro](https://www.schrodinger.com/platform/products/maestro/) provides the underlying molecular workspace. [Schrödinger’s peptide offering](https://www.schrodinger.com/life-science/solutions/peptide-discovery/) also covers modified backbones, cyclization, conformations and property prediction. Record which [Prime](https://www.schrodinger.com/platform/products/prime/), [Glide](https://www.schrodinger.com/platform/products/glide/) and [PIPER](https://www.schrodinger.com/platform/products/piper/) capabilities were available in each comparison. Pricing alone cannot establish a scientific advantage.

| Workflow | Same starting input and end point for each application |
| --- | --- |
| Peptide | Build a 12-mer from sequence, change a residue, inspect a clash, cap the termini and make a cyclic copy. |
| Protein | Open a complex, locate a residue by chain and number, compare rotamers, preserve the ligand and export an annotated mutant. |
| Antibody | Open a Fab complex, assign heavy and light domains, map CDRs, inspect antigen contacts and compare a framework variant. |
| Compute | Prepare an immutable revision, launch a short local calculation, keep editing and overlay the result on the correct revision. |
| Reproducibility | Give a second researcher a project and reproduce the structure, measurements and settings on a clean machine. |

Collect completion rate, median active time, mistakes, recovery time, required expertise and cost for matched tasks. Use counterbalanced testing with new and experienced users. **Proposed targets** are at least 90% unassisted completion, 25% lower median active time than the measured baseline and zero silent structural changes. Report sample size, versions, machine and uncertainty. Validate structure quality and property predictions independently on held-out experimental systems. Publish failures and coverage. Claim an advantage only for workflows that pass.

## P0 · Architecture and first usable workspace

- [ ] **01. Independent desktop app.** Separate executable, shortcut, preferences and error logs. Run beside the Scheduler. Closing Designer must leave simulations and queues alone. First target Windows, then Linux and macOS.
- [ ] **02. Preserve molecular identity.** Model assemblies, chains, sequence positions, author residue numbers, insertion codes, alternate locations, atoms, bonds, stereochemistry, modifications and coordinate sets. Give items persistent IDs. Keep original data intact and expose any ambiguity or loss.
- [ ] **03. Tabs and files.** New, open, duplicate, reorder and close multiple projects. Preserve camera, selections, representation, unsaved status and undo history per tab. Add versioned native projects, autosave, crash recovery and atomic writes. Support PDB and [PDBx/mmCIF](https://mmcif.wwpdb.org/), FASTA, database retrieval and loss-aware export.
- [ ] **04. Interactive 3D viewport.** Cartoon, backbone, sticks, spheres and surface. Pick atoms, residues, chains and regions. Frame the selection or whole assembly. Isolate a radius, clip a section, hide water, label sites and color by chain, chemistry, confidence or secondary structure.
- [ ] **05. Two control schemes.** Default CAD orbit with pan, zoom and pivot. FPS fly mode uses WASD, click-drag to look, Space up, Ctrl down and Shift for speed. A click selects. Esc cancels or releases capture. F frames selection. Support remapping, sensitivity and trackpads. Stop moving on focus loss. Typing and shortcuts never steer the camera.
- [ ] **06. One selection across views.** Synchronize the chain tree, sequence strip, 3D view and inspector. Search by residue or motif. Add multi-select, named selections and visible keyboard hints. Make every major action available without memorizing shortcuts.
- [ ] **07. Inspection.** Measure distance, angle and torsion. Show neighboring residues, interchain contacts, hydrogen bonds, disulfides, clashes and missing atoms with definitions and units. Save annotations and export tables or a clean figure.
- [ ] **08. Reversible edits.** Preview, apply, cancel, undo and redo mutations and geometry edits. Branch a design, overlay parent and variant and list exactly what changed. Reject invalid geometry and label approximate coordinates.

**Exit test.** Switch among three unrelated structures with duplicate residue numbers. Fly into a site and return to orbit without a camera jump. Mutate one copy and undo. Reopen every project and verify unchanged chains, atom IDs and coordinates. Test the local 5,040-protein-atom benchmark and a solvated 52,855-atom stress case. Target 30 fps on the laptop during interaction, suspend inactive rendering and measure the impact on Scheduler throughput.

## P1 · First engineering release for all three modalities

- [ ] **09. Sequence builder.** Paste one-letter sequences or FASTA, edit segments, insert, delete, extend, split or join chains, choose initial secondary structure and set termini. Label generated geometry as an initial model.
- [ ] **10. Protein engineering.** Native residue substitutions, side-chain rotamers, backbone and side-chain torsion handles, local packing and constrained relaxation. Lock selected atoms and preserve other chains, ligands, cofactors and metals. Display sequence and structural differences side by side.
- [ ] **11. Antibody engineering.** Assign heavy, light, antigen and single-domain chains. Validate antibody numbering against independent references. Map IMGT, Kabat and Chothia with insertion codes. Annotate framework and CDRs including CDR-H3. Keep numbering and CDR definitions independently selectable. Provide paratope/epitope contact maps and manual correction when assignment is uncertain.
- [ ] **12. Chemical quality review.** Show chain breaks, bad contacts, Ramachandran and rotamer outliers, incorrect chirality, termini and protonation choices. Preview proposed repairs and all removed or replaced components before calculation. Block unsupported chemistry.
- [ ] **13. Design comparison.** Align on a chosen domain, core or pocket. Compare RMSD, per-residue displacement, solvent exposure and contact gains/losses. Store the alignment mask and reference revision. Export figures and annotated CSV.
- [ ] **14. Scheduler round trip.** Preview a versioned task, initially held for review. Submit a frozen structure, atom map, units, settings and revision ID. Resolve duplicate clicks to the same job. Show status, checkpoints and results. Verify results attach to revision A while edits continue on B.
- [ ] **15. First public release.** Clean repository, choose an open-source license, document dependency and data rights, publish source, reproducible builds, sample projects, tests and beginner tutorials. Exclude local credentials, device addresses, private datasets and simulation caches. Test install, update, removal and recovery offline.

**Exit test.** Complete a linear peptide design, a ligand-preserving protein mutation and a reference-checked antibody interface analysis. Compare the three with their parents, then complete one supported calculation without changing any original project.

## P2 · Advanced design tools

- [ ] **16. Peptide chemistry.** D-residues, N-methylation, noncanonical monomer library, caps, disulfides, head-to-tail and side-chain cyclization, staples and linkers. Validate valence, closure strain, chirality, parameters and cyclic sequence alignment.
- [ ] **17. Antibody design.** Sequence-to-Fab models with uncertainty, CDR loop ensembles, humanization and framework comparison, grafting with back-mutation review, heavy/light pairing, Fc, glycan and disulfide handling. Include Fab, full IgG, scFv and VHH examples.
- [ ] **18. Protein design.** Sequence alignment, conservation and homologs, loop and missing-domain modeling, interface redesign, enzyme pocket and cofactor geometry, disulfide and flexible/rigid linker design, domain fusions and multimer assembly.
- [ ] **19. Variant campaigns.** Residue scans, allowed substitutions, protected sites, library size estimates, deduplication, per-variant provenance and budgeted batches. Link sequence, 3D structure, assay values and calculated properties in a sortable table.
- [ ] **20. Ensembles and dynamics.** Sample conformers and loop states, cluster trajectories, compare replicas and show contact occupancy, RMSF and uncertainty. Represent simulation samples, proposed models and experimental coordinates distinctly.
- [ ] **21. Complex modeling.** Separate workflows for peptide–protein, antibody–antigen, protein–protein and small-molecule docking. Support restraints, flexible regions, ensemble targets and pose comparison. Validate redocking and cross-docking against held-out structures before ranking.

## P3 · Scientific performance and scale

- [ ] **22. Developability.** Report pI, charge versus pH, hydrophobic and charged patches, aggregation and solubility indicators, chemical liabilities and modification motifs. Add sequence and structure-based antibody assessments and peptide permeability models only with scoped validation.
- [ ] **23. Energetics.** Compare stability and binding changes with explicit reference states, controls, replicate agreement, convergence and uncertainty. Benchmark mutation scans and any free-energy method against held-out experimental values. Keep docking scores separate from affinity.
- [ ] **24. Experimental feedback.** Import assay units, replicates, qualifiers and detection limits. Compare predictions and observations by family and assay. Track decision history. Use sequence-family splits to prevent leakage and report calibration and out-of-domain warnings.
- [ ] **25. Extensibility.** Document file schemas, Python API, headless replay and plug-in interfaces. Add portable project bundles, comments, reviewable change sets and optional collaboration. Keep core editing available offline.

**Scientific release gate.** Publish task-specific comparisons with uncertainty. Check antibody numbering and insertions, loop RMSD after framework alignment, interface contacts, stereochemical quality, pose recovery, rank correlation and errors in reported units as appropriate. Compare against simple baselines as well as licensed alternatives where available. Do not infer experimental performance from a polished rendering.

## Implementation map

| Boundary | First implementation |
| --- | --- |
| Desktop and viewport | Build under `designer/` with a local desktop shell and a GPU-accelerated 3D viewport. Keep model edits independent of the renderer. Test picking, drag-to-look and smooth movement before optimizing visual effects. |
| Chemistry | A shared document model owns coordinates in Å, topology, edits and identity. Encapsulate builders, structure parsers and validation behind tested functions. Catch Å/nm conversion errors with known distances. |
| Task integration | Extend the existing `studio_queue.py` request interface and `studio_protocols.py` catalog through a versioned adapter. Keep `studio_dispatch.py`, device settings, authentication and database writes inside Scheduler. |
| Preparation | Review `studio_dynamics.py` before any handoff. Its imported-structure path can remove other chains and heterogens and replace nonstandard residues. A complex needs a preservation-aware path. |
| Analysis and exchange | Reuse compatible parts of `studio_pdb.py`, `studio_measurements.py` and `studio_trajectory.py`. Retain native mmCIF data during import. `studio_screening.py` provides rigid-receptor Vina searches. Evaluate macromolecular docking separately. |

**Development order.** Use the [proposed release sequence](#proposed-releases-after-0200) to plan work. Test each shared tool with a peptide, a multichain protein and an antibody. Keep the original structure and the revision sent to Scheduler recoverable.
