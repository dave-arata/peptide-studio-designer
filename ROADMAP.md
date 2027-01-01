# Peptide Studio – Designer
## Product roadmap and prioritized feature checklist

[Launch checklist and proposed milestones](SUITE-ROADMAP.md#launch-roadmap) · [RDKit release plan](SUITE-ROADMAP.md#rdkit-in-peptide-studio) · [RDKit coverage](#rdkit-coverage) · [Competitive comparison](SUITE-ROADMAP.md#competitive-comparison)

The [unified checklist](SUITE-ROADMAP.md) sets current priorities. The [unified 1.0.0 candidate](RELEASE-CANDIDATE.md) includes the offline campaign editor and [release evidence](SUITE-ROADMAP.md#release-decision). Sign-off for public distribution is pending.

Designer is a free, open-source desktop CAD application for **peptides, proteins and antibodies**. All three use the same project, coordinate model, editing tools and comparison workspace. The integrated Compute Scheduler owns long jobs and remote devices. Opening, editing and saving a local structure must work offline without a Scheduler, paid service or user account.

**First milestone.** Open a peptide, a multichain protein and an antibody in separate project tabs. Move between the sequence and a 3D site, change one residue on a copy, inspect local geometry, compare against the original, undo and recover the work after restarting. An antibody scientist should be able to identify the two variable domains, inspect a loop and select an interface in this first workflow.

The boxes below are acceptance criteria. Check a box only when the complete item passes a repeatable test. Partial implementations belong in release notes. The first milestone below records the original design goal.

## Designer 0.42.0 and Investigator 0.29.0 · Windows preview

- Use the [Windows setup and recovery guide](WINDOWS-PREVIEW.md) for a local install and rollback. Code signing and separate standard-user tests remain open.
- **File → Suite roadmap → Five-minute tour** uses bundled examples. **Compare → Assay series → Open offline example** loads a verified saved result directly.
- [RDKit inventory and support](RDKIT-SUPPORT.md) and [independent assay check](ASSAY-REVIEW-CHECK.md) record the current software evidence.

## Designer 0.41.0 and Investigator 0.28.0 · Assay review

- Open **Compare → Assay series → Try grouped split**. Set aside whole groups of related structures before inspecting the scores. Review each assignment and exclusion, then save the split as a CSV.
- **Share** can carry up to eight linked Scheduler searches, original atom matches, plot data, fingerprints and ranking settings. Preview the redacted contents before exporting a v2 review. Saved v1 reports remain readable.
- Follow the [assay guide](ASSAY-SERIES.md) or run the [offline review exercise](examples/assay-review/README.md). The examples use synthetic measurements. Independent human review remains open.

## Designer 0.40.0 and Investigator 0.27.0 · Recovery and trajectory review

- Paired recovery review reopens a saved evaluation offline and recomputes the first-attempt counts from individual rows. A separate Python reader checks the same file without Designer or Scheduler. The bundled six-target example contains synthetic measurements.
- The comparison overview reviews the seven retrospective reference panels by endpoint. It distinguishes cross-assay agreement from modeled affinity and lists measured pose recovery separately from forecast accuracy. Original simulation records and prospective validation remain outstanding.

- Track trajectory features reads completed Designer dynamics on the local CPU. Its chart links each sampled time to the original coordinates with a verified atom map and alignment. Saved reports retain gaps and failed measurements. Pocket charts compare aligned free volume before and after atom omission. Each chart can open the verified frame and its sphere, the linked preparation and simulation, or a helicity setup with the same sampling. The offline ring and replay checks exercise consistency across the geometry tools. Independent validation remains pending.

- Pharmacophore builder supports 2D fingerprints, one-pose 3D feature matching and reviewed two-way transfers with Easy-Scaffold.
- 3D properties & charges links per-site charge and surface overlays to atom tables, shape measurements and five descriptor families. Methods and unavailable values accompany the export.
- Compare poses & shapes preserves input-frame errors alongside ligand fits, per-atom distances, torsions, feature matches and volume overlap. The local pair comparison is available from Commands, Docking and Conformer lab.
- Conformer lab reviews up to 16 source records, prepares checked states on a local Scheduler worker and links each shape to geometry, cluster, energy and convergence data.
- Blinded complex recovery separates lower-ranked hits, absent retained hits and failed measurements. Inspect individual seeds and export per-track totals.
- The paired evaluation planner saves a checksum-bound target register, exclusions, overlap notes, comparison budget and pose recovery criterion. Check inputs through Predict complex, then use Evaluation plan.
- The Scheduler tests cover a synthetic paired job and tagged history. Real targets, model execution and independent reproduction remain open in [V01–V07](SUITE-ROADMAP.md).

## Designer 0.39.0 and Investigator 0.26.0 · Peptide chemistry

- View bond geometry, explicit links, D and L residues, termini, definitions and limits on simulation preparation.
- Preview a single peptide from FASTA or HELM. Unsupported conversions retain the source and explain the information loss.
- Review layout constraints and overlap, keep the source sketch with the draft and inspect the same model after reopening a workspace.
- Annotate a bound ligand, inspect functional groups and record a reviewed match. Use the sketch overlay to review core atoms, allowed attachments and exit directions.
- Cut and rejoin mapped pieces, compare R-groups, inspect reaction atom maps and check a small sample before sending a capped library to Scheduler.
- Return to the starting scaffold geometry to add a Campaigns inspection. Review the saved sketch, region occupancy, angles and local packing. Compare Cα RMSF across matched simulations, inspect per-run variation and locate a residue in Designer.
- Review structure variations, verify the sample in Scheduler and resume a capped batch. See the [combined checklist](SUITE-ROADMAP.md) for the acceptance checks.

## Designer 0.38.0 and Investigator 0.25.0 · Protein and compound comparisons

- Compare observed sequences, coverage and geometry across open models. Inspect antibody pairs and developability flags. Pin a verified source revision to an Investigator chart.
- Inspect CDR-H3 search and ranking outcomes separately. Return to a measured loop or open a saved partner pose and its contact sites.
- Search the current ligand, compare stereoisomers, inspect similarity contributions, pin a common-core alignment and draft a campaign from selected compounds.
- See the [user guide](README.md) and the [release checks](SUITE-ROADMAP.md#designer-0380-and-investigator-0250--protein-and-compound-comparisons) for tested workflows and outstanding limits.

## Designer 0.37.0 and Investigator 0.24.0 · Molecular identity and workspace controls

- Use Commands to search grouped tools and find actions for a selected residue or ligand. Reuse task parameters with local presets.
- Review a coordinate export and open deposited models, assemblies or crystal neighbors in their own entries.
- Inspect preparation issues, reverse proposals and return to an atom from a plot or an Investigator pin.
- Draw a molecule, check its identity, review chemistry changes and compare a pair of structures. Run library registration in Scheduler.
- Review [laptop performance](SCALE-RESULTS.md) and the [first-use protocol](USABILITY.md). See the [suite checklist](SUITE-ROADMAP.md#launch-roadmap) for limits and remaining tests.

## Designer 0.36.0 and Investigator 0.23.0 · Reusable pipelines

- Connect declared outputs by type, branch tasks, set skip and approval conditions and preview job limits.
- Reuse unchanged, verified results while preserving the original run. Review input lineage and restart requirements in Runs.
- Export portable templates, remap files and devices, and inspect local queue data or a saved coordinator dashboard.
- Preview RDKit library imports, map CSV columns, quarantine invalid rows and resume verified batches with a source ledger.

See the [suite checklist](SUITE-ROADMAP.md#launch-roadmap) for local test results and remaining remote checks.

## Designer 0.35.0 and Investigator 0.22.0 · Campaigns and direct complex prediction

- [x] **Investigator.** Edit and recover a campaign without selecting a patient. Open the same tab from docked and detached Scheduler windows. Compare two local inspections and correct a missing input.
- [x] **Designer.** Check a sequence and ligand directly, then save a physics-enabled prediction as a campaign stage. Preserve the saved docking workflow for optional reranking.
- [ ] **Live prediction.** Test fresh models with real weights on each supported device. See B08 in the [suite checklist](SUITE-ROADMAP.md#launch-roadmap) for the remaining checks.

## Designer 0.34.0 and Investigator 0.21.0 · Boltz-2 and contact comparison

- [x] **Prediction and ranking.** Prepare public Chai-1 and Boltz-2 inputs in Scheduler. Use a separate Boltz-2 runtime for local or Linux inference. Run both physics settings with a shared budget. Allow notebook export and result import. Fit a predicted receptor to a completed Vina search, check ligand identity and symmetry, and preserve the original scores alongside the new order.
- [x] **Sampling controls.** Repeat chemical states with matched seeds, compare 16 and 48 embeddings, vary assumed state weights and check the effect of water and zinc clearance on the fixed pose pool. All four clearance rules recovered 1 of 12 first poses. Keep the current default.
- [x] **Investigator.** Rotate two to four contact views together, follow links to individual atoms, change the reference pose, and retain the observation, receptor revision and available preparation records.
- [x] **Paired study.** Freeze five additional public complexes, input hashes and the 2 Å cutoff. Score after recording every prediction, including failed attempts. Export completed results.
- [x] **Compute Scheduler.** Show independent workers in Tasks, Queue and History. Show progress, input status and elapsed time when available. Preserve the last count after a connection loss.
- [ ] **Acceptance.** Report successes and failures by family and test native Windows, CUDA and a live Colab session. Direct pose recovery does not establish whether agreement improves Vina ranking.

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
| **0.39.0** | Inspect peptide chemistry and sketch constraints. | Preserve closed and modified topology and decline lossy exports. |
| **0.38.0** | Compare variants, antibody loops and compound series. | Reopen the measured sites and review a reproducible subset in Campaigns. |
| **0.37.0** | Draw and inspect a molecule, open an assembly and find the source of a measurement. | Round-trip coordinates, link atom selection and compare identity policies. |
| **0.36.0** | Branch and reuse campaigns, import libraries and open coordinator snapshots. | Reuse two verified results with zero new jobs. Recover an interrupted import and reconcile every row. |
| **0.35.0** | Build a campaign inside Investigator or request a complex directly. | Recover an offline draft and keep physics enabled for new direct predictions. |
| **0.34.0** | Compare Boltz-2 with and without physics potentials. | Preserve original pose ranks, receptor identity and atom-level links. |
| **0.33.0** | Review ligand states, site geometry and receptor alignment. | Reproduce a sealed panel and verify pose records for one Investigator observation. |
| **0.32.0** | Compare alternative receptors, partner chains and fixed-pose scoring. | Keep independent reference coordinates out of searches and preserve original pose ranks. |
| **0.31.0** | Compare conformer sampling and docking scores across new complexes. | Verify symmetry and convergence separately from pose recovery. |

See the [release history](SUITE-ROADMAP.md#proposed-releases-in-order) for the earlier checks and the [1.0 roadmap](SUITE-ROADMAP.md#roadmap-to-10) for upcoming work. The [manual comparison](BIOLUMINATE-GAPS.md) records the 0.20 baseline. The numbered items below describe the longer-term design goals.

**Every release** keeps selection, preview and undo local. Send long calculations through Compute Scheduler with the original revision, settings and input identities. Check each supported worker type separately. Research Campaigns should be able to repeat a supported task without needing the editor open.

## Verified in the Windows 0.1.0 preview

- [x] Run Designer and Scheduler in the suite while keeping queue workers independent of the window.
- [x] Open the Fab complex, ubiquitin and Trp-cage in three independent tabs. Branch, reorder and restore projects with their cameras, edit histories and selections.
- [x] Read PDB, a PDB-compatible subset of mmCIF, and single-record FASTA. Fetch legacy PDB files by accession. Save a versioned project and reload its geometry.
- [x] Render cartoon, backbone, stick and sphere views. Orbit, pan, zoom, fly with WASD or arrows, drag to look, boost, rise, descend, pick atoms and focus on a selection.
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

- [ ] **01. Single desktop suite.** One Peptide Studio installer and shortcut open Designer, Investigator, Campaigns and Compute Scheduler. Closing the window leaves supported background jobs running. Test clean installation, upgrade and rollback under R01–R02.
- [ ] **02. Preserve molecular identity.** Model assemblies, chains, sequence positions, author residue numbers, insertion codes, alternate locations, atoms, bonds, stereochemistry, modifications and coordinate sets. Give items persistent IDs. Keep original data intact and expose any ambiguity or loss.
- [ ] **03. Tabs and files.** New, open, duplicate, reorder and close multiple projects. Preserve camera, selections, representation, unsaved status and undo history per tab. Add versioned native projects, autosave, crash recovery and atomic writes. Support PDB and [PDBx/mmCIF](https://mmcif.wwpdb.org/), FASTA, database retrieval and loss-aware export.
- [ ] **04. Interactive 3D viewport.** Cartoon, backbone, sticks, spheres and surface. Pick atoms, residues, chains and regions. Frame the selection or whole assembly. Isolate a radius, clip a section, hide water, label sites and color by chain, chemistry, confidence or secondary structure.
- [ ] **05. Two control schemes.** Default CAD orbit with pan, zoom and pivot. FPS fly mode uses WASD or arrows, click-drag to look, Space up, Ctrl down and Shift for speed. A click selects. Esc cancels or releases capture. F frames selection. Support remapping, sensitivity and trackpads. Stop moving on focus loss. Typing and shortcuts never steer the camera.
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

**Development order.** Use the [suite release sequence](SUITE-ROADMAP.md#roadmap-to-10) to plan work. Test each shared tool with a peptide, a multichain protein and an antibody. Keep the original structure and the revision sent to Scheduler recoverable.

## RDKit coverage

Use the [suite release plan](SUITE-ROADMAP.md#rdkit-in-peptide-studio) for milestones and [the upgrade checklist](SUITE-ROADMAP.md#launch-roadmap) for status. In **Save & share → Suite roadmap**, filter to **Remaining work** and search **RDKit** plus an ID, release or feature. The table below maps capabilities to those same items so there is only one set of checkboxes.

### What to reuse from Designer 0.39.0

Python filenames below refer to the bundled worker sources under `compute-engine/`. The installer places the worker in its own runtime directory.

| Available today | Boundary that matters for planning | Source |
| --- | --- | --- |
| Commands → Search & compare compounds | Local 64-record preview, property panels, fingerprint comparison, atom contributions, common-core alignment, framework groups and representative selection. | `series.js`, `series-workspace.js`, `studio_series.py` |
| Scheduler → Compound search and comparison | Stream CSV or SDF. Retain at most 512 ranked hits. Send checked preview rows as a verified local input to Campaigns. | `studio_series.py`, `studio_subset.py` |
| Peptide formats and structural alerts | Bounded graph checks and conversion previews, rule catalog matches, custom SMARTS and traceable atom assignments. | `peptide-formats.js`, `studio_peptide_formats.py`, `studio_chem_alerts.py` |
| Designer ligand library | Load a multi-record V2000 SDF, edit placement, retain supported SD fields and export MOL/SDF. The general reader does not cover V3000 or query structures. | [Ligand handling](ligand.js) |
| Predict complex and Campaigns | Accept a molecular string or a ligand alongside a protein. This covers input for a specific job. The editor and compound browser can provide reviewed copies. | [Prediction](boltz-review.js) and [Campaigns](campaigns.js) |
| Open → New molecule | Draw and validate a single graph, compare a pair, inspect stereo, try preparation steps and export a reviewed record. A single 3D preview does not replace conformer sampling. | `chem-editor.js`, `studio_chem_editor.py` |
| Scheduler → Molecular library | Eight optional identity policies preserve every source row in registration.csv. Preview and stream SDF or SMILES CSV with gzip support, remove canonical duplicates or combine fragments at one marked site. Resume verified batches and review the source ledger. The table includes molecular weight, calculated logP, polar surface area and heavy-atom count. | `studio_library.py` |
| Docking → Ligands → Prepare ligand states & ring conformers | One reviewed V2000 ligand with 2–256 atoms, up to eight states and five shapes per state on the local CPU. Includes rule-based ionization alternatives, RDKit tautomers, ETKDGv3 and MMFF94s. No pH-dependent populations. | [Controls](ligand-states.js), `studio_ligand_states.py` and `studio_microstates.py` |
| Pose and assay comparisons | A graph-based pose comparator handles symmetry with a 4,096-map limit. Other workflows have different matching rules. A rank comparison already accepts paired values. Check the method on each route before sharing a result. | `studio_pose.py` and `studio_library.py` |

**Study-only work.** Murcko frameworks, Morgan similarity and common-core searches now accept arbitrary project or file records. A project script, a benchmark panel or an internal calculation does not count as a complete general-purpose action.

### Capability inventory

The development environment inspected for this plan contained **RDKit 2026.09.3** with **217** entries in its 2D descriptor registry. A worker can have a different version or different optional modules. Discover its registry at run time and record descriptor versions. The number of available properties can change with the build.

The 26 rows below account for **129 module and package names** from the local Python distribution. Count each immediate module or package under `rdkit.Chem` and each other top-level family under `rdkit` once. Use Python and native extension files, excluding package initializers and caches. Subpackages roll up under their parent names. This is a family-level planning audit. K51 and K68 require checking individual public operations, optional builds and changes between releases. Legacy wrappers and test helpers can share a maintained equivalent or a regression test.

| Research area | RDKit names to check | Work beyond today's tools | Suite IDs |
| --- | --- | --- | --- |
| Worker and runtime | `rdBase`, `RDConfig`, `RDLogger`, `RDPaths`, `RDRandom`, `AllChem` | A docking environment exists. Record available extensions, warnings, seeds and compatible workers. | K01–K06 |
| Files and record streams | `Suppliers`, `FastSDMolSupplier`, `PropertyMol`, `rdMolProcessing`, `rdmolfiles`, `ChemUtils` | Extend SDF and SMILES input with row recovery, parallel reads and property retention. Test each conversion direction separately. | K02–K06, K10, K56 |
| Graphs and topology | `rdchem`, `rdmolops`, `Graphs`, `Randomize`, `rdDetermineBonds` | Extend the ligand viewer with direct graph editing, graph traversal, bond-order review and identity checks after atom reordering. | K07–K12 |
| 2D drawings | `Draw`, `rdDepictor`, `rdCoordGen`, `rdAbbreviations`, `TemplateAlign` | Reuse aligned depictions from research exports. Add live editing, legends, atom links and figure sheets. | K07–K09, K21, K47 |
| Interchange | `rdMolInterchange`, `rdSLNParse`, `rdChemDraw` | Add structured JSON and optional specialist formats. Record which metadata and query features survive export. | K10, K56 |
| Stereochemistry | `rdCIPLabeler`, `EnumerateStereoisomers`, `rdEnumerateStereoisomers` | Expand the existing checks into editable, inspectable assignments, ambiguity review and controlled enumeration. | K13, K16 |
| Cleanup and identity | `MolStandardize`, `SaltRemover`, `RegistrationHash`, `rdMolHash`, `inchi`, `rdinchi`, `MolKey` | Generalize the current tautomer and duplicate checks. Make grouping rules visible and preserve the raw records. | K14–K16, K35 |
| Queries and indexes | `rdqueries`, `rdGeneralizedSubstruct`, `rdTautomerQuery`, `rdSubstructLibrary`, `FragmentMatcher` | Make query editing, atom highlights, chirality controls and saved searches available throughout the suite. | K17–K19 |
| Descriptors | `Descriptors`, `rdMolDescriptors`, `Crippen`, `EState`, `Fragments`, `GraphDescriptors`, `Lipinski`, `MolSurf`, `QED`, `SpacialScore`, `SATIS` | Extend the property table with discoverable descriptors, atom typing, provenance and error reporting. | K11, K25, K41 |
| Fingerprint search | `Fingerprints`, `rdFingerprintGenerator`, `MACCSkeys`, `AtomPairs`, `DataStructs` | Provide preset and advanced representations, bit provenance, similarity, count vectors and bulk comparison. | K19–K21 |
| Additional similarities | `Avalon`, `rdMHFPFingerprint`, `Fraggle`, `ReducedGraphs`, `rdReducedGraphs` | Evaluate specialist methods and explain which data and comparisons each supports. | K57 |
| Scaffold and core analysis | `Scaffolds`, `MCS`, `fmcs`, `rdFMCS`, `rdRascalMCES` | Reuse study-specific comparisons. Group legacy common-core interfaces under the supported implementation and retain method differences. | K22–K23 |
| Clustering and diverse selections | `SimDivFilters`, `DataManip` | Add distance matrices, representative sampling, visual clustering and reproducible selections. | K21, K24 |
| Molecular series | `rdRGroupDecomposition`, `rdMMPA` | Compare substituents and matched pairs with mapped atoms, unmatched entries and linked measurements. | K30, K44–K45 |
| Fragment tools | `BRICS`, `Recap`, `FragmentCatalog`, `rdfragcatalog`, `BuildFragmentCatalog`, `MolCatalog`, `rdMolCatalog` | Manual and BRICS cuts, first-level RECAP, labeled reassembly, site tables and R-groups. Full catalog API coverage is pending. | K27–K30 |
| Reactions and enumeration | `rdChemReactions`, `rdMolEnumerator`, `rdDeprotect`, `SimpleEnum`, `EnumerateHeterocycles` | Reaction review, conversion checks and capped mapped-site combinations are available. Single-step built-in reactions, heterocycle and deprotection rules, positional variation, link nodes and repeating units have bounded previews and batches. Arbitrary user reaction execution remains outside this workflow. | K31–K32 |
| Functional groups and alerts | `FunctionalGroups`, `FilterCatalog`, `rdfiltercatalog` | Combine named and custom catalogs. Link each flag to the matched atoms and rule version. | K33–K34 |
| Embedding and energies | `DistanceGeometry`, `rdDistGeom`, `ChemicalForceFields`, `ForceField`, `rdForceFieldHelpers` | Conformer lab supports bounded batches, coordinate anchors, geometric restraints and separate MMFF94, MMFF94s and UFF runs. It reports failures, actual iterations and convergence. | K35–K37 |
| Geometry and motion | `Geometry`, `Numerics`, `rdMolTransforms`, `rdMolAlign`, `TorsionFingerprints`, `rdtrajectory` | Original-frame RMSD, explicit atom maps, symmetry, least squares, TFD and O3A are available for single 3D pairs. Scheduler reads bounded frame batches from completed Designer trajectories and reopens verified chart points. Other trajectory formats remain open. | K36, K38, K42–K43, K56 |
| Shape and surface | `Descriptors3D`, `rdFreeSASA`, `rdShapeAlign`, `rdShapeHelpers`, `rdGaussianShape`, `Subshape` | Pair comparison includes weighted overlap, shape Tanimoto, directional protrusion, USR, USRCAT and feature sites. The 3D inspector adds area, inertia, PBF and vector descriptors. Specialist Gaussian and subshape methods remain open. | K39–K41, K58 |
| Feature models | `ChemicalFeatures`, `rdChemicalFeatures`, `rdMolChemicalFeatures`, `Features`, `FeatMaps`, `FeatFinderCLI`, `Pharm2D`, `Pharm3D` | Gobbi Pharm2D and editable 3D patterns support site matching, distance limits, exclusions and a reviewed Easy-Scaffold exchange. Custom definitions and specialist feature-map scoring remain open. | K39–K40, K58 |
| Charges and fields | `rdPartialCharges`, `rdMIF`, `rdEHTTools` | Inspect Gasteiger and supported MMFF charge models. Calculated fields and approximate electronic results remain open. | K41, K59 |
| Libraries and databases | `Dbase`, `MolDb`, `VLib`, `rdSynthonSpaceSearch` | Use Scheduler and Campaigns for streams and filters. Keep database and combinatorial search adapters optional. | K03–K04, K19, K61–K64 |
| Statistics and models | `ML` | Map clustering, scoring, information theory, data transforms and descriptor analysis to reproducible comparisons. Review legacy algorithms individually. | K24, K46, K66–K67 |
| Data exchange and extensions | `PandasPatcher`, `PandasTools`, `Contrib` | Check optional dependencies, dataset rights, reference results and experimental status before exposing each adapter. | K63, K65–K68 |
| Compatibility and maintenance | `DSViewer`, `PyMol`, `ShowMols`, `sping`, `utils`, `Data`, `TestRunner`, `conftest` | Map viewing utilities to native views or explicit adapters. Cover legacy renderers, support data, logging and test helpers in packaging and regression checks. | K09, K51–K54, K67–K68 |

### How to verify an upgrade

1. Compare the installed module and descriptor inventories with the previous supported build. Record added, changed, unavailable and removed operations. Consult the [Python API index](https://www.rdkit.org/docs/api-docs.html), [module index](https://www.rdkit.org/docs/py-modindex.html), [RDKit Book](https://www.rdkit.org/docs/RDKit_Book.html) and [compatibility notes](https://www.rdkit.org/docs/BackwardsIncompatibleChanges.html).
2. For each family, identify the actual command, supported inputs and outputs, optional packages, limits and a repeatable success and failure example. Review the [C++ interface](https://www.rdkit.org/docs/GettingStartedInC%2B%2B.html) and [PostgreSQL cartridge](https://www.rdkit.org/docs/Cartridge.html) independently of the Python installation.
3. Check identity, stereo, mapping and units before numerical comparisons. Publish the tolerance and explain expected differences between versions. Reopen previous results without silently regenerating them.
4. Assign a release and a checklist ID to every uncovered user operation. Mark the item complete in the suite checklist only when the installed application can reproduce the result with the stated limitations.
