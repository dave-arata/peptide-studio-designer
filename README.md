# Peptide Studio – Designer 0.5.1

Desktop CAD for peptides, proteins and antibodies. This is a local engineering preview. [Roadmap and acceptance tests](ROADMAP.md) · [Example sources and CDR mappings](examples/README.md)

![D1.3 Fab bound to lysozyme, with heavy chain residue 100 selected in the 3D view, sequence and inspector](workspace.png)

## Try the three starting projects

Open **Peptide Studio - Designer** from the Windows desktop or Start menu. The editor works independently of [Compute Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler). A local Scheduler connection is optional.

1. **Antibody.** The first tab shows the D1.3 Fab bound to lysozyme. Pick **H** in Chains, select CDR3 and click **Focus**. The inspector shows coordinates, angles and neighbors. **Interface** colors residues across chain boundaries in magenta. Toggle it off to return to annotated loop highlighting. **Export → Interface contacts** writes one row per residue pair. The role columns distinguish heavy–light from antibody–antigen contacts.
2. **Protein.** Switch to **Ubiquitin**. Click a residue or search by motif or residue number. Use **File → Duplicate project** for a branch. In **Design** choose a substitution, inspect a **Preview** and switch between available side-chain orientations. Click Preview again to cancel or **Apply mutation** to commit. **Compare** overlays the preceding geometry. Undo and redo affect only the current project. Backbone rotation changes downstream coordinates and can have a large effect.
3. **Peptide.** Open **Trp-cage** or **New peptide**. Enter a single FASTA record or sequence using the 20 standard amino acids. Choose an idealized helix, strand or extended chain. Inspect short chains as sticks. For a measurement, select **Measure** and pick two atoms for distance, three for angle or four for signed torsion. A fifth pick starts over. Press Esc or toggle Measure to stop.

Click **Annotate** for chain roles and up to three ordered, non-overlapping CDR ranges per chain. Endpoints are inclusive author residue numbers, with insertion codes where present. The bundled Fab comes annotated.

### Inspect a local environment

Pick a residue or ligand, select a radius from 2 to 15 Å and click **Isolate**. The stick view includes whole residues with an occupied heavy atom within that distance of a compatible heavy atom of the center. Hidden chains, water and ligand visibility still apply. Selecting another site within the neighborhood leaves the center fixed. Click **Show all** to restore the previous camera and representation. The filter affects the view only. Coordinate export, Scheduler and analysis still receive the full structure.

![Neighborhood around Asp100 of the D1.3 heavy chain within 7 angstroms](neighborhood.png)

### Save a selection or camera

Ctrl-click to toggle individual residues. Shift-click to add a range on the same chain. Press **F** to frame it. Open **Selections & views** above the sequence, give the selection or camera a name and click **Save**. Click a saved entry to recall it. The orange site stays the editing target. Additional sites are cyan. A missing site disables recall for the affected revision. Save the project to keep the entries.

![Three peptide sites selected together, with a saved selection and camera](bookmarks.png)

## Engineering tools

1. **Review** lists issues with links to affected sites and a revision history. Check missing standard heavy atoms, chirality, breaks, disulfides and severe contacts. The contact screen excludes atoms one or two bonds apart, incompatible alternate conformations and zero occupancy. Unusual chemistry, metals and incomplete topology need separate inspection. Export review results or the edit history as CSV. Returning to an earlier revision preserves redo until a new edit branches the history.
2. **Design** accepts a manual χ1 angle or a local side-chain packing search. Packing compares the input with three starting orientations. Optional bounded torsion refinement considers up to four angles, using an angular restraint and a squared overlap penalty below 85% of the sum of atomic radii. The displayed overlap in Å² is geometric. **Tools → Minimize in OpenMM** queues a CPU task in Compute Scheduler using [OpenMM](https://docs.openmm.org/latest/api-python/generated/openmm.openmm.LocalEnergyMinimizer.html) and Amber ff14SB in vacuum with the other heavy atoms fixed. Use a complete single chain of up to 250 standard residues without hydrogens, heterogens, alternate locations or crosslinks. Try Lys on a new AKLYAE peptide. The temporary calculation adds hydrogens at pH 7. Only the selected side-chain heavy coordinates are applied, after review. Inspect geometry afterwards. Before and after potential energies in kJ/mol describe this calculation alone.
3. **Tools → Number antibody chains** queues [ANARCII](https://github.com/oxpig/ANARCII) on the local CPU. Inspect the IMGT, Kabat and Chothia position table, export CSV, then apply the selected assignments. [IMGT regions](https://www.imgt.org/IMGTScientificChart/Numbering/IMGTIGVLsuperfamily.html) define the six loop intervals even when other numbering columns are displayed. Check missing residues, chain breaks and insertions before accepting. This tool operates on observed sequences with 70–1,500 standard residues per chain. Run numbering again after changing a sequence. The examples cover three Fabs, a single-domain antibody and two negative controls.
4. **Tools → Peptide chemistry** supports L-to-D inversion at suitable sites, N-terminal acetylation and C-terminal amidation on generated chains, disulfide formation and head-to-tail closure. The closure tools require compatible prepositioned atoms. They do not generate a loop or pull the termini together. Use a native project for modified residues and review exported PDB connectivity independently.

## Run a calculation in Compute Scheduler

Open **Tools → Compute Scheduler** and connect to the trusted local Scheduler folder containing `studio_link.py` and its configured `.venv`. Designer runs the Python code in the selected installation. Choose a task type and check its parameters.

| Designer option | Task in Scheduler | Result |
| --- | --- | --- |
| Structure inspection | Structure inspection | Report and contact table on the CPU |
| Number antibody chains | Antibody numbering | CPU ANARCII assignments to review, export or apply |
| Minimize in OpenMM | Side-chain minimization | CPU energy change and a side-chain coordinate preview |
| Protein preparation | Protein preparation | Solvated system, atom correspondence and preparation report |
| Molecular dynamics | Dynamics | CPU or CUDA trajectory blocks, checkpoints and run protocol |

### Scheduler pane

Open **Scheduler** in the toolbar. The arrow in the pane header detaches it. Use **Dock** or close the detached window to return it to Designer. The pane and standalone application read the same Scheduler installation. Closing Designer leaves the dispatcher running.

| View | What you can do |
| --- | --- |
| **Tasks** | Check the activity, GPU and availability of every configured local, SSH and optional cloud source. Select a computer to inspect a job, check its progress or open a log. |
| **Queue** | Hold or release tasks, change priority, move eligible calculations, duplicate jobs and edit unstarted standalone submissions. Show completed tasks or pause new dispatches. |
| **History** | Search by name, type, input or detail. Include events, open results, repeat a saved task, use it as a template or play a completed Designer simulation. |
| **Outputs** or **Backups** | Open the locally recorded results or checkpoints supplied by the connected Scheduler. |
| **Settings** | Test a connection, add an SSH computer, change automatic assignment and idle rules per computer, or change the installation. A Scheduler with a Colab integration also offers its account controls. |

The **ns/day** column reports simulation throughput. **Live** comes from an active calculation. **Last** is an earlier observation on that device and may reflect a different system size or simulation protocol. A dash means that no measurement is available. Inactive computers can still be reachable. SSH reachability checks run in the background while the pane is open. No notebook is allocated by opening the pane.

While the pane has focus, use Ctrl+1 for Tasks, Ctrl+4 for Queue, Ctrl+2 for History and Ctrl+3 for Outputs or Backups. Ctrl+N opens the task catalog, Ctrl+F searches History and F5 refreshes the view.

**Add task** opens the full catalog from the connected Scheduler. Select a task type, enter settings, choose a computer and optionally select **Hold until I release it**. A standalone task can start immediately. **From design** instead freezes the active molecular revision for a supported design tool. Every revision-linked submission starts **Held**. Review the source and press **Release**. **Automatic** considers compatible local and SSH computers enabled in Scheduler settings. Inspection, side-chain minimization, preparation and dynamics can use SSH. Antibody numbering requires the optional local CPU environment. A remote worker receives the necessary molecular files. Use only trusted computers and permitted structures.

For portable CUDA dynamics, choose **Fastest** to rank available GPUs by measured throughput. The dispatcher can switch an active run after two minutes when measurements predict at least a 20% gain and progress is below 95%. Without comparative timings it waits for evidence. Some installations provide relative calibration from a common workload. A manual move waits for a safe checkpoint. Subsequent frames use the saved coordinates, velocities and box with new stochastic streams. This is a continuation of one replica. Do not count the segment as independent evidence or expect bitwise agreement.

The public Scheduler supports local and SSH execution. If a configured Scheduler also offers a free Colab T4, select one CUDA replica, a 20 ps checkpoint interval and up to 25 ns of production. Confirm the launch explicitly. On an interrupted runtime, Scheduler can continue from the last verified local backup on an eligible computer after confirming shutdown. Work since that backup may be repeated. An uncertain shutdown leaves the task held.

Return to the original revision and choose **Tasks for this revision** to retrieve a job. The dialog refreshes while open. For minimization, select the original residue first. Apply coordinates or numbering only after review. A different revision has its own task history. Undoing to the original revision restores access. Identical submissions reuse the existing job. Retrying a failed, cancelled or interrupted task creates a new ID. The complete attempt history is in Scheduler.

A task freezes the PDB, full-precision site map, units, revision identity and settings under Scheduler's local `runs/studio-queue` directory. Keep this directory private. The worker checks the frozen inputs at execution. Designer verifies the returned report against the stored result digest. Changes to the live project cannot redirect results. Standalone duplicates in Scheduler are separate calculations.

### Prepare a chain or intact protein complex

1. Choose **Protein preparation**. For an interface, select **All protein chains · intact complex**. Review the PDB components and pH. A single-chain calculation omits the partners. For example, chain H alone in the Fab project keeps 218 residues and drops 343.
2. Release preparation and review the resulting map of original, missing, excluded and added atoms. All-chain mode checks chain and residue identities, backbone continuity, disulfides and interchain contacts. It retains the supplied standard protein assembly and replaces water during solvation. Resolve missing internal residues, ambiguous sites, modified residues, ligands and metals before using this mode. The supplied coordinate model determines which partners are present.
3. Choose **Molecular dynamics** on the same revision, scope and pH. Review the prepared system before checking the acceptance box. Select the compute source and run settings, queue dynamics and release the task. New solvent and ions are outside the protein atom map.

### Replay a simulation

![Trajectory playback at 2 ps with the original structure in orange and the Scheduler docked at right](playback.png)

Open **Scheduler → History** and choose a completed Designer dynamics job. Start playback, select a replica and use the slider, step controls or playback speed to inspect the run. Frame zero represents the minimized system. The reference overlay shows the submitted revision. Alignment removes rigid-body motion from the displayed frame. Disable alignment to see recorded coordinates. Click an atom to follow its displacement, then Shift-click a second atom to track separation. Save a PNG or close playback to return to editing.

The viewer reads bounded pages from the local trajectory, validates the system and timeline, and displays up to 48,000 matched heavy atoms. Solvent, added hydrogens and unmapped sites are excluded. A coordinate difference reports geometry only. Neither the overlay nor the short workflow test establishes convergence, affinity or clinical activity.

The topology gate checks atom identities, residue order, backbone continuity and file integrity. It blocks unsupported changes, explicit links or modifications, ambiguous protein sites and unexpected heavy-atom changes. A terminal oxygen and regenerated hydrogens can be accepted. This check cannot establish correct protonation, stereochemistry or model suitability. Review the prepared coordinates independently. Zero equilibration is for testing the workflow only.

### Engine installation

Use the full Windows [Scheduler setup](https://github.com/dave-arata/peptide-studio-compute-scheduler#scientific-tools) for OpenMM tasks. Run `.\setup-numbering.ps1` once for the optional CPU ANARCII environment. Opening, editing, packing, comparing, saving and exporting structures work offline without either installation. The legacy standalone relaxation setup is unnecessary for Scheduler jobs.

### Compare an edited structure with its parent

Use **Tools → Compare structures** for a numerical comparison. Select the original input, the geometry before the last structural edit, or another open tab. Choose all chains or one chain for the fit. Matching uses the chain, author residue number and insertion code. Check that these identifiers describe corresponding sites, especially across tabs. There is no sequence alignment.

For a local fit, select one chain and choose a custom inclusive author range, a marked CDR or a numbered variable domain or framework region. In the Fab example, **Chain H → CDR3** fits 10 Cα sites. Choose **Outside fit** to see how the rest of the structure moves after aligning those sites. The CSV keeps all shared rows and marks which ones set the fit.

The fit uses at least three non-collinear, unambiguous Cα pairs. It removes rigid translation and rotation without reflecting or editing either model. Cα RMSD summarizes only the sites used in the fit. The table gives the displacement at each matched Cα and the RMSD of shared, identically named side-chain heavy atoms for unchanged residue types. Exchanging symmetry-equivalent atom labels can raise this value. Skipped sites include positions present in only one model and ambiguous or missing Cα atoms. Contact changes count unique interchain pairs within 4 Å among shared sites. Select a site to focus it in 3D. Export the full table with the fit mask and both reference labels.

After applying antibody numbering, select a mapped residue to see its IMGT, Kabat and Chothia positions in the inspector. A sequence change clears that chain’s automatic numbering and leaves the old loop ranges marked for review. Undo restores the earlier assignment.

## Navigation

| Action | Control |
| --- | --- |
| Orbit around the pivot | Left drag in Orbit |
| Pan, zoom or fit | Right or middle drag, mouse wheel, Fit |
| Frame a site | Select and press F in the viewport, double-click the site or click Focus |
| Fly | Choose Fly, focus the viewport and drag to look. WASD moves relative to the camera. Space rises, Ctrl descends and Shift accelerates. Adjust Speed in the flight guide. |
| Release navigation | Esc or switch keyboard focus |
| Create, open, save and save as | Ctrl+N, Ctrl+O, Ctrl+S and Ctrl+Shift+S |
| Undo, redo, find | Ctrl+Z, Ctrl+Y, Ctrl+F |
| Switch and rearrange projects | Ctrl+Tab or Ctrl+Shift+Tab, drag a tab to reorder |
| Close a project | Tab × or Ctrl+W outside focused Fly mode |

## Data and recovery

- **Open** supports PDB, ENT, a coordinate subset of PDBx/mmCIF, single-record FASTA and Designer projects. **PDB** sends just the requested four-character accession to RCSB for a legacy PDB file. All other editing and viewing works offline.
- **Save** creates a version 1 `.psdesign` file containing the input, ordered edit history, history position, annotations and view. Keep a copy when moving between releases. Changes to the appearance alone enter workspace recovery but do not set the molecular edit indicator. Use Save to keep those changes in a named project.
- Workspace recovery stores a **plaintext** local copy of all open inputs under `%APPDATA%\Peptide Studio Designer\workspace.json`. It updates after a short pause and on normal exit. The workspace reopens next launch. Explicitly save important work. Recovered tabs prompt for a file location on the next Save. Closing a dirty tab prompts to save or discard. Closing the final tab opens the peptide example. A preview is temporary.
- The default file limits are 12 MB per coordinate or sequence file and 96 MB per project. The editor targets up to 100,000 atoms. Long histories have a replay limit of 5,000 operations or 40 million initial atoms times operations, whichever comes first. The combined recovery limit is 240 MB.
- **Export** writes a PDB coordinate file, the viewport as a PNG or all interchain contacts as CSV. Exported PDBs do not contain the Designer history or manual CDRs. Keep the project and input as primary records. Inspect import warnings. The error log is `designer.log` next to the workspace.

## Scientific scope

Coordinates use Å and angles use degrees. PDB/mmCIF import displays the first coordinate model and does not expand a biological assembly. This mmCIF subset requires PDB-compatible author IDs and fields, including single-character chains. Unsupported structures may be rejected. mmCIF secondary structure stays in the project. Within this subset, ligand and nonstandard component bonds can come from _chem_comp_bond. Unambiguous site-specific modifications can be exported as MODRES. Check warnings for alternate locations, missing sites, aromatic or stereochemical detail and ambiguous author IDs. There is no mmCIF export. Edited PDB files omit stale sequence and secondary-structure records.

The inspector reports the closest heavy atom pair per visible neighbor within 4 Å, including covalent neighbors. Interface analysis finds unique cross-chain residue pairs within 4 Å using non-hetero heavy atoms, shared atoms and the highest mean occupancy alternate per residue, excluding zero occupancy. The interface table covers all chains even when some are hidden. Contacts alone do not establish hydrogen bonds or affinity.

A preview counts heavy-atom pairs below 2 Å between that residue and other residues, excluding direct bonds. This simple warning can miss clashes and flag coordinated metals. A zero count does not certify a good structure. Side-chain templates replace hydrogens on the edited residue and use up to three nominal χ1 orientations. Gly, Ala and Pro use fixed templates. The builder and mutations produce unrelaxed starting geometries. The strand option has no sheet registration. Check stereochemistry, protonation, connectivity, packing and relaxation independently before using any output for research. No calibrated stability, binding, folding or developability predictions are included.

## Build and test

Use a current Node.js 24 installation and npm. From the designer directory run the following in PowerShell.

```powershell
npm ci --include=dev
node node_modules/electron/install.js
npm test
npm start
```

The first install downloads the npm dependencies and Electron runtime. Runtime files and examples are local afterwards. To install a separate copy under `%LOCALAPPDATA%\Programs\Peptide Studio Designer\0.5.1` and create current-user desktop and Start menu shortcuts, close the installed app and run `.\install.ps1 -Launch`. The installed app uses the copied Electron runtime, independent of the source tree. For removal, close Designer, remove its two shortcuts and its version directory. Save any recovered work before removing its separate AppData folder.

Run `npm run proof` from source for a hidden Electron desktop test with isolated temporary recovery files and automated file picker responses. It exercises real rendering, edit controls, measurements, image, coordinate and contact exports, project save/open, reload and the builder. Desktop captures go in `preview/`. Append `-- --network-test` to also check the RCSB fetch with 1UBQ. Ordinary tests run offline. The isolated session contains only public examples and generated test models.

Run `npm run proof -- --pane` with a configured sibling Scheduler or the environment variables below to exercise the docked and detached panes, local PDB selection, held submission, editing, inspection and task history in a disposable queue. For an isolated desktop integration test, set `$env:DESIGNER_TEST_SCHEDULER` to a trusted Scheduler source directory with the full OpenMM installation. Install the optional CPU numbering environment. Run `npm run proof -- --engines --topology` to test actual CPU workers, review, 2 ps of CPU dynamics, pane detachment and trajectory playback in a disposable Scheduler copy. No live job is released. To check the Scheduler integration, run the following from the Designer source folder with the path to your configured Scheduler. The contract test uses a temporary queue and cache, exercises a held inspection, and checks that the same request cannot enqueue twice or read back a mismatched report.

```powershell
$scheduler = 'C:\path\to\peptide-studio-compute-scheduler'
& "$scheduler\.venv\Scripts\python.exe" -I -B .\test_handoff.py $scheduler
& "$env:LOCALAPPDATA\Peptide Studio Designer\tools\Scripts\python.exe" -I -B .\test_numbering.py
```

## Reference limits and credits

The [test fixtures](numbering-fixtures.json) identify each source and license. They include public PDB sequences and mapped positions adapted from [SAbDab2](https://doi.org/10.1093/nar/gkag1091) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). SAbDab2 also uses ANARCII, so matching positions checks consistency. Compared with IMGT annotations via RCSB, the ANARCII domain ends extend one residue farther in [3HFM L](https://www.rcsb.org/annotations/3HFM) and two in [1MEL A](https://www.rcsb.org/annotations/1MEL). The other three additional chain ends agree. Check domain boundaries independently before relying on them.

The source is licensed under the [MIT license](LICENSE). The included Windows icon is shared with Peptide Studio Compute Scheduler. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) supplies WebGL rendering. [Electron](https://github.com/electron/electron/blob/main/LICENSE) supplies the desktop runtime. Its license and Chromium notices ship beside the executable, with Three.js licensing in the application dependency tree. Archive data and annotation provenance are covered in [examples](examples/README.md). No proprietary modeling engines or private research data are bundled.
