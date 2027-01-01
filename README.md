# Peptide Studio

Desktop CAD for peptides, proteins and antibodies. [Peptide Studio 1.0.0](RELEASE-CANDIDATE.md) is an unsigned Windows x64 release candidate. [Suite roadmap](SUITE-ROADMAP.md) · [Roadmap and acceptance tests](ROADMAP.md) · [BioLuminate manual comparison](BIOLUMINATE-GAPS.md) · [Example sources and CDR mappings](examples/README.md)

**Download one installer** · [Classic Windows wizard](https://github.com/dave-arata/peptide-studio-designer/releases/download/v1.0.0-rc.1/Peptide-Studio-1.0.0-Wizard.exe) · [Quick setup](https://github.com/dave-arata/peptide-studio-designer/releases/download/v1.0.0-rc.1/Peptide-Studio-1.0.0-Setup.exe) · [Checksums and release notes](https://github.com/dave-arata/peptide-studio-designer/releases/tag/v1.0.0-rc.1)

![D1.3 Fab bound to lysozyme, with heavy chain residue 100 selected in the 3D view, sequence and inspector](workspace.png)

Open **File → Suite roadmap** to search the combined checklist or show remaining work across Designer, Investigator, Compute Scheduler and Research Campaigns.

For the [RDKit upgrade plan](SUITE-ROADMAP.md#rdkit-in-peptide-studio), search **RDKit** with **Remaining work** selected. Add **0.37** for the drawing editor, **0.38** for compound searches, **0.39** for peptide chemistry or **Later** for specialist tools after 1.0. The [chemistry coverage table](ROADMAP.md#rdkit-coverage) separates current tools from proposed features.

## Peptide Studio 1.0.0

**Cancer Hitman** supports Claude and Kimi alongside Codex, Antigravity, Gemini and local Ollama. Open **Agent → Settings → Provider**, choose the model and select a reasoning level. Leave the default to let the provider decide. The [provider guide](RELEASE-CANDIDATE.md#cancer-hitman) describes account requirements and how requests leave your computer.

Designer, Investigator, Campaigns and Scheduler are versioned together. Start with the [five-minute tour](BETA-TOUR.md) or **Ctrl+Shift+G → CPU check**. In **Planning only** you can edit and export a campaign without installing Python. See [setup and recovery](WINDOWS-PREVIEW.md), [methods and limits](METHODS-AND-LIMITS.md), [chemistry acceptance](CHEMISTRY-ACCEPTANCE.md), [Scheduler acceptance](SCHEDULER-ACCEPTANCE.md) and [support](SUPPORT.md).

## Designer 0.42.0 and Investigator 0.29.0

Start with the [Windows preview guide](WINDOWS-PREVIEW.md). Open **File → Suite roadmap → Five-minute tour** or use **Compare → Assay series → Open offline example** to inspect a saved analysis without launching a worker. The [offline tour](BETA-TOUR.md), [RDKit support matrix](RDKIT-SUPPORT.md) and [independent software check](ASSAY-REVIEW-CHECK.md) are bundled in the app. The setup is an unsigned local preview.

## Designer 0.41.0 and Investigator 0.28.0

**Workspace.** One toolbar groups commands under File, Edit, Prepare, Predict, Compare, Run and Examples & validation. **File** brings together new projects, opening files, PDB search, saving, sharing and exports. Click **?** beside a menu command to read its purpose and options, or focus the command and press **F1**. Escape closes the guide first. Press the arrow keys to navigate or Escape to return. The scope strip names the active tab, revision and selection. Clear a selection to find a site by chain and number in the inspector. Hover over the small handle halfway down either edge or reach it with Tab. **Agent** opens from the left and **Compute** from the right. Drag either tab up or down to move it.

**File → Preferences** groups Workspace, Chain names, Display, Navigation, Agent and Compute. Display and navigation settings apply to new entries. Check **Also apply** to change the current view. Opening a saved project preserves its own view. Use **File → New peptide** or **Ctrl+N** to start a new chain.

**Chain names.** The chain list uses deposited molecule names when the PDB or mmCIF records identify the chain unambiguously. Click the pencil or press F2 in a chain row. Enter saves a local name, Escape cancels and Reset clears the override. Save the project to keep these names. Coordinates, numbering, chain IDs, roles and calculation inputs remain unchanged. Use the original IDs in commands.

**Select by property.** Use the funnel in row two for groups such as hydrophobic, aromatic or charged residues. Choose the whole model, a chain or your current selection. Check the match count before replacing, adding or removing sites. The groups use residue identities and can overlap. They do not calculate charge at a particular pH.

**Right sidebar.** Hover over an icon to see its name. The teal icon marks the active tool. Click any icon to switch the controls below the grid. With the grid focused, use the arrow keys to move and Enter or Space to choose. Home and End jump to the first and last tools. Use **Commands → Sidebar** (Ctrl+Shift+P) to search by name, including when the sidebar is hidden. Use **?** or **F1** in the sidebar for a guide to the current controls. Closing the guide leaves fields and previews intact. Collapse the grid with the chevron beside **?** to give the tool more space.

| Grid position | First row | Second row | Third row |
| --- | --- | --- | --- |
| 1 | **Inspect** shows contacts and geometry. | **Selections & views** stores sites and camera positions. | **Peptide chemistry** follows the selected residue and checks the chosen edit. |
| 2 | **Design** previews substitutions and adjusts torsions. | **Annotate chain** edits the chain role and CDR ranges. | **Peptide formats** checks sequences, FASTA and HELM. |
| 3 | **Structure review** lists geometry findings. Click a finding to locate it in 3D. | **Select by property** filters groups of residues, ligands, ions or water in the current entry. | **mmCIF & assemblies** reviews models, copies and export limits. |
| 4 | **Measure** picks atoms by name or in 3D. | **Molecular surface** adjusts atoms, colors, probe radius and opacity. | **Compare structures** fits a reference and locates changes by site. |
| 5 | **Find site** filters residues, ligands and water. Select a result to focus it while keeping the search open. | **Revision history** lists this project's edits. Select a revision to return to it. | **Solvent-accessible area** sets up a measurement and displays saved results. |

Use the back arrow to return to Inspect or Design. Where available, the diagonal arrow expands the tool and **Dock** returns it to the sidebar. Unfinished peptide and chain forms stay in memory while you switch tools. A chain draft belongs to the same tab, model and revision. Cancel discards the draft, and Reset restores the starting fields.

| Grid position | Fourth row | Fifth row |
| --- | --- | --- |
| 1 | **Scene layers** adjusts visibility, style, saved atom sets and clipping. | **Hydrogen bonds** filters candidate contacts by distance, angle and partner. |
| 2 | **Contacts and neighbors** isolates or selects a shell around a residue. | **Crystal and assembly contacts** shows neighboring copies around a selected site. |
| 3 | **Conformation** previews torsion changes and restores the original if cancelled. | **Atom and structure information** shows atom identifiers, occupancy and B factors. |
| 4 | **Find binding pockets** finds cavities, fits and saves a search box, and selects lining sites. | **Chain interfaces** filters contact pairs and exports the filtered list. |
| 5 | **Preview preparation** compares proposed changes with the original before making a copy. | **Repair geometry** previews changes and rescored geometry before applying a revision. |

Select a result in Compare structures or Solvent-accessible area to focus it in 3D. The list and filters stay open so you can step through several sites. Collapse the settings to see more results. Peptide formats remembers the input and checked conversions for each open tab. See the [sidebar checklist](SIDEBAR-PLAN.md) for proposed additions.

**Surface presets.** Save the current display settings under a local name and reuse them on another structure. Applying a preset leaves the active selection and the Show surface switch unchanged. **Calculate area** switches to the Solvent-accessible area panel with the chosen probe radius. Use **Queue held task** to submit the full model.

**Measure.** Choose atoms in the model or use the chain, residue and atom selectors and press **Add atom**. The second pick gives a distance, the third an angle and the fourth a dihedral. **Undo last** removes one pick. A fifth pick begins a new measurement. **Done** exits the tool.

**Chemistry.** Start with **Compare → Assay series → Example**. Inspect a measured series alongside structures, sort the results, examine substitutions, and review ties, excluded records and ranking metrics. Select **Try grouped split** for a 16-structure practice table. For a real CSV, enable **Plan split before viewing CSV** to keep scores hidden while grouping compounds by scaffold, target and family. Preview a portable review under **Share** to see which calculations a second user can check offline. See [Assay series](ASSAY-SERIES.md) or try the [offline review exercise](examples/assay-review/README.md). Use [Agent tools](AGENT-TOOLS.md) to pin a small set for local chemistry operations. A large collection belongs in Compute Scheduler.

**Investigator.** Choose **Review & share** on the chart to inspect one observation, compare contacts and save a selective record with optional coordinates and a reusable campaign outline. See [Record review](RECORD-REVIEW.md) and [Privacy and replay](PRIVACY-AND-REPLAY.md). In Peptide Explorer, filter an online search by biological assembly, distinct protein partners and aligned UniProt range. An entry can have several assemblies. Check the displayed chain against the relevant assembly and confirm the site has coordinates. These filters examine up to 300 broad hits and request a narrower search for larger result sets.

## Designer 0.40.0 and Investigator 0.27.0

### Paired evaluation

Open **Predict complex → Evaluation plan → Open PDB benchmark** to check three crystallographic protein–ligand pairs against the frozen CPU plan. This step runs locally without prediction weights. **Use PDB inputs** opens an editable draft. **Import panel** loads a self-contained set of reference structures. The [panel description](examples/paired-benchmark.md) includes selection criteria, excluded cases, known limitations and the file format. The three-target study is a pilot. Its chemistry checks and ligand RMSD measure different aspects of a prediction.

### Trajectory features

**Reading pocket volume.** Each unblocked point inside the sphere contributes one grid cell of volume. A point is blocked if it is within a matched protein heavy atom’s radius plus the probe radius. Omission repeats the count on the same grid and fit without changing the trajectory. The sphere can include space outside the protein. Compare consistent grid settings and inspect the region in 3D before interpreting a change. The count alone cannot establish ligand access, affinity or an effect of mutating a residue.

To see how far a side chain moves, open **Commands → Track trajectory features** and select a completed Designer dynamics task. Choose **Try a residue** for a starting example. From playback, select an atom, Shift-click a second atom and choose **Track features** to start with that distance instead.

1. Set the production window in picoseconds, replicas and sampling stride. A stride of 3 uses every third saved frame starting at the first saved time in the window. The first production frame follows equilibration.
2. Select a field and click atoms or **Residue** in the atom map. Numbers start at 1 in playback order. The map includes only protein heavy atoms shared by the input and prepared structure. For a signed torsion, enter four atoms in bond order. For contact, choose two disjoint groups. The nearest pair determines whether the groups are within the cutoff.
3. For shape, pocket and feature measurements, choose at least three noncollinear fit atoms on a stable part of the structure. **Fit all Cα** uses the mapped alpha carbons. A single rigid fit places the selected atoms in the submitted reference frame. Shape compares weighted volume overlap on a 0.25 Å grid and reports displacement as RMSD in Å. For a feature, name a group of atoms and set a tolerance. A match means the geometric center is within that distance of its original location. These measurements alone cannot establish a bond or predict affinity.
4. For **Pocket volume**, center a sphere on 1–32 mapped atoms or enter XYZ coordinates in Å. The center is fixed in the submitted structure after alignment. Choose **Try a side chain** to populate an example. To test the contribution of a specific residue, click **Omit** and use the **Residue** button for that row in the atom map. You can also leave the field blank for a single volume trace.
5. Choose **Queue tracking**. Scheduler reads the existing trajectory using its local CPU and RDKit environment. Choose **Charts** or **Open feature chart** in task history. Click a plotted point or move the slider and choose **Open frame**. Orange marks the measured atoms. **Track features** returns to the chart. Use **Reuse settings** to change the window or atom groups.
6. For an omitted group, the buttons below the chart switch between free space, free space after omission and the difference in Å³. **Focus pocket** centers the 3D view on the sphere. Turning off alignment hides it. **Preparation** and **Dynamics** open the original Scheduler records. **Set up helicity** transfers your sampling settings to the helicity tool. Check the settings before queuing a new job.
7. Compare the valid counts and means by replica. Contact and match means are fractions. Torsion uses circular statistics. Individual frames can be correlated, so the displayed standard deviation describes frame variation. Missing values stay blank. Distances use the saved coordinates without periodic wrapping. Inspect positions near periodic boundaries before interpreting large jumps.

**Save CSV** includes the frame rows and mapping records. **Save report** exports the complete JSON. Scheduler keeps the measurements available if the trajectory is archived. Returning to a frame requires its original files and a matching fingerprint.

### Pharmacophore builder

A pharmacophore is a spatial pattern of features you want a molecule to have. Open **Commands → Pharmacophore builder → Example**. The reference is salicylic acid. The probe is aspirin. In the example alignment, six sites match and the second donor is missing. Click **D2**, clear **Required**, then choose **Test probe** to see how that one change affects the result.

1. Load a 3D MOL or SDF, start from the displayed shape in Conformer lab, or open the builder from Compare poses & shapes. **Find sites** lets you choose a subset. Click an atom and choose **Add site** or **Exclude volume** to place a new center. Edit the coordinates or radius and select **Apply**.
2. Under **Distances**, choose two sites and set the allowed distance between the two assigned probe centers. The default suggestion extends 0.5 Å to each side of the reference distance. A missing optional endpoint leaves that pair untested. An optional-only pattern needs at least one match.
3. Use **Original** for positions already in the reference frame. Shape and feature fits move a separate copy. Each test checks just one pose. A missing donor, a center outside its tolerance, two sites competing for one center or a probe atom inside an exclusion can change the result. Reaching the assignment limit yields an inconclusive result. The separate 2D fingerprint uses bond paths over the whole ligand.
4. **Save pattern** writes reusable JSON with its reference, if present. **Open pattern** reloads the editable rules. **Table CSV** and **Full report** export measurements and an audit of the reviewed structures. Embedding failures and pruning in a linked Conformer lab job stay separate from matching.
5. To exchange regions, open **Easy-Scaffold → Pharmacophore**. Start from the sketch or open a saved pattern. Check the frame and conversion notes, then append the reviewed boxes. Donor, acceptor, nonpolar and exclusion regions transfer approximately. A box and sphere cover different space. Distance rules, charge sites and aromatic centers stay in the original pattern. One undo removes the entire addition.

### 3D properties & charges

Use **Commands → 3D properties & charges → Example** or **Conformer lab → Results → 3D properties**. Choose a 3D conformer with 2–96 heavy atoms, set the solvent probe radius and select **Calculate**. Selecting another structure or radius removes the old values unless an exact cached result is available. This single-conformer preview uses the local Scheduler chemistry runtime.

- **Atoms** links table rows and clickable atoms. Overlay Gasteiger, MMFF94, MMFF94s, Gasteiger minus MMFF94 or exposed area. Red indicates negative charge and blue positive charge. Darker teal shows more area. The scale is specific to the selected molecule. Site charges include attached hydrogen atoms. Exports also include individual heavy-atom charges.
- **Shape & inertia** includes principal moments, normalized ratios, radius of gyration and distance to the best-fit plane. The surface calculation uses FreeSASA with Lee–Richards, RDKit van der Waals radii and heavy atoms only. It describes an isolated ligand in this geometry.
- **Descriptor vectors** lists the available RDF, MORSE, WHIM, GETAWAY and 3D autocorrelation channels. Compare like indices and versions. Some families require coordinates that span three resolved axes. Missing parameters or unsuitable geometry leave measurements unavailable. Check **Conformer, methods & warnings**.
- **Measurements CSV** and **Full report** preserve the method, atom order, source coordinates, input checksum and warnings. Partial charges and descriptors alone do not demonstrate binding.

### Compare poses & shapes

Open **Commands → Compare poses & shapes → Example**. The teal reference and orange probe are the same molecule at different positions. The example shows why you can get **5.298 Å original RMSD** and **0.000 Å fitted RMSD** for the same pair. Toggle **Original** and **Fitted copy**. Selecting a row highlights that pair in 3D. Drag to rotate, Shift-drag to pan and scroll to zoom.

- In **Conformer lab → Results**, choose **Compare**. The current conformer is the reference. Other checked shapes appear next. Generated conformers have no receptor frame.
- In **Docking → Poses**, choose **Compare**. The selected pose is the probe. Use the docking input or a second pose in the overlay menu as the reference. Verify that the reference belongs in this receptor frame before interpreting a docking displacement.
- You can also open 3D V2000 MOL or SDF files. Choose a connected species with 2–96 heavy atoms. For an input with ordinary explicit hydrogens (up to 256 atoms total), choose **Make heavy copies**. Check original atom numbers under **Sources, checks & controls**. Input files stay intact.
- Choose **Original coordinates** for an unmoved pair in matching atom order. **Least squares** moves only a copy. **Symmetry-aware fit** checks complete graph matches, up to 1,024, and reports the best original-frame assignment separately. **Choose atom pairs** accepts clicks or one-based probe:reference pairs such as 1:1 2:2 3:3. A partial map measures only those atoms. **TFD** compares internal torsions. **O3A** overlays similar environments using MMFF94 and may cover a subset.
- Open **Shape & features → Example** to compare salicylic acid with acetylsalicylic acid. The table compares the inputs with two rigid fits. Choose the displayed alignment in **Show**. Dashed markers are unmatched. Matched sites share a type and fall within the center tolerance. Direction angles use heavy-atom geometry and do not predict hydrogen bonds. Volumes are approximate weighted heavy-atom occupancies, with directional differences reported as percentages. USR and USRCAT compare descriptors independent of translation and rotation.

Use **Measurements CSV** for a table or **Full report** for both input structures, RDKit version, hashes, settings, transforms and available measurements. **Save fitted SDF** writes a separate probe copy only when a fit is displayed. Geometry alone does not establish pose recovery or binding strength.

### Conformer lab

Open **Commands → Conformer lab → Example → Review states** for a three-molecule example. The same tool accepts checked records from **Search & compare compounds**, workspace ligands, pasted SMILES, and local CSV, MOL and SDF files. Check the state and atom numbers in the drawing before choosing **Queue on local CPU**. Up to 16 compounds, eight chemical states per input and 128 total candidate shapes are supported. State alternatives have no assigned pH-dependent populations.

Use **Generate** to sample new coordinates. **Minimize supplied** starts from the original 3D structure. Fixed atoms use one-based heavy atom numbers from the drawing. Soft distance, angle, torsion and position restraints act during minimization. Bounds and strengths are documented in the panel. The worker never substitutes a different force field.

Open **Results → Refresh** or select **Inspect conformers** in Scheduler. Drag to rotate, select atoms to measure a distance, angle or torsion and click chart points to change shapes. Compare the same shape before and after minimization. Use **Keep shape** and **Save SDF** for copies or **State CSV** for measurements. Relative energies are available within a single compatible, converged state. Position restraints with different starting references disable the relative-energy plot. Minimization energies cannot establish affinity.

Open **Blinded complex recovery** to see whether the first-ranked pose, a lower-ranked pose, or none of the saved poses passed the cutoff for each seed. The diagnostic CSV includes both development and held-out rows.

### Plan a paired prediction test

In **Predict complex**, check the sequence and ligand, then open **Evaluation plan**. Add a development record. Go back to prediction for each additional input. Supply a matching experimental protein PDB and bound ligand SDF or MOL for each held-out target. Choose **Excluded** to record an ineligible case without a valid structure. Keep patient details out of labels and notes.

Choose a CPU or CUDA device and one shared seed. **Freeze and save** creates a local .psplan file with the settings and checksums. The file omits sequences, structures and paths. Keep the original inputs. If the prediction window closes, reopen the plan and check the same inputs to reconnect them.

**Queue pair** creates a held Scheduler task for the first prediction with physics off and the first prediction with physics on. Local paired execution requires the matching installed Boltz-2 runtime, weights and molecule cache. Release the task in Scheduler to run. Return to **Refresh results** and **Per-case CSV**. Only the earliest attempt counts. Missing or invalid arms stay in the denominator. Keep the local history and plan for checking the source reports or refreshing the evaluation. For a configured Linux host, opt into **Run new pairs on the Linux CPU over SSH**. The local Scheduler retains the reference structures and performs the comparison. Keep the coordinator online to dispatch successive pairs. Remote tasks use one detached user service per pair, with no GPU access. A reconnect must find the original receipt. Failure to find it blocks a silent prediction retry.

From the Scheduler working directory, use its Python with **recount_queue.py PLAN.psplan OUTPUT** to regenerate a portable audit and CSV from the same queue. Add **--wait** to observe state changes for up to 72 hours. Add **--worker-checks** to retrieve matching supplemental geometry counts over the original configured SSH connection. Counts in each .chemistry.json record give centers checked, inverted, flattened, bonds checked and bonds outside range. The portable audit keeps its original scoring rule. A negative chemistry check remains visible even if the calculated RMSD meets the cutoff.

### Review paired results offline

1. From the frozen plan, choose **Refresh results → Review & save → Save results**. This records the displayed evaluation as a .psaudit file. Review all codes, family and series labels, notes and scope before sharing. The file includes those fields, attempt IDs, settings, fingerprints, counts and measurements. It omits raw sequences, coordinates, file paths and worker messages from the automated records. Anything you type into a note stays in that note.
2. On another computer, choose **Commands → Review paired results → Open results**. You can also use **File → Open**. Choose **Example** for the bundled synthetic study. Select **Full register** to include development cases and predeclared exclusions. The register, both recovery rates and their denominators stay fixed when filtering.
3. Click a case to inspect the first submission, retries, RMSD, contacts, clashes and any recorded time and memory. For ligand poses, 2.00001 Å is a miss at the 2 Å cutoff. A missing result is counted as a miss, even if a later attempt succeeded. Compare the changes among complete pairs separately from changes caused by missing data.
4. For an independent recount, use [verify_evaluation.py](verify_evaluation.py) with Python 3.9 or later. From the Designer source directory run `python verify_evaluation.py examples/paired-review.psaudit`. Replace the example path with the file to review. Add `--json` for a machine-readable result. No third-party libraries, model weights, or Scheduler installation are required. Run `node evaluation-example.mjs --write-example` to rebuild the synthetic example in a development checkout.

The verifier checks the supplied first-attempt rows against the frozen rules, counts recoveries, and recalculates the 95% Wilson intervals. Checksums can detect accidental edits. Independent verification of the source data still requires the original queue history, input files and coordinates.

### Inspect the comparison evidence

Open **Compare predictions and measurements → All panels**. Select a row for the endpoint, underlying sources and review limits. The binding example compares surface plasmon resonance (SPR) and microscale thermophoresis (MST). Six non-binders and one missing SPR measurement leave three pairs to compare. The pose panel shows both recovery and correct forecasts. A forecast can correctly anticipate a missed pose. **Save overview CSV** uses aliases and omits case labels, paths and free text.

## Designer 0.39.0 and Investigator 0.26.0

Open **Peptide chemistry** to check termini, stereochemistry, covalent links and ring closure. From Investigator, use **Check chemistry** on a stored sequence. The local RDKit preview checks whether a supported FASTA or single-chain HELM conversion preserves the molecular graph. When a conversion would lose information, the preview explains what would change. It handles up to 64 residues and 512 atoms.

Easy-Scaffold drafts retain a link to their reference structure. Inspect individual requirements and overlaps before returning to the model. The ligand editor records core atoms, attachment points and bond directions on the original structure. These notes describe design intent. They do not constrain the docking engine. Chemical alerts include the matching rule and source for review. A match alone cannot establish safety or activity.

### Follow a scaffold into Campaigns

Open **Peptide chemistry & topology → Compare geometry** on a peptide returned from Easy-Scaffold. Compare the initial and current peptide coordinates, locate occupied regions in 3D and inspect backbone angles. Use **Add inspection to Campaigns** at the original geometry for a local inspection draft. The review gate stays on. The staged peptide PDB carries the sketch, original coordinate identity and layout assumptions. Attach the PDB when exporting a portable campaign. Open it in Designer to recover the sketch. The reference protein stays in its own entry.

### Measure motion in a scaffold draft

Run Dynamics from the original draft and repeat after editing, keeping the simulation conditions and sampling times consistent. In **Peptide chemistry & topology → Simulated motion**, expand **Linked simulations** and choose **Queue Cα analysis** for each completed simulation. Release new held analyses in Scheduler. Refresh the panel and choose **View** for a single result or **Compare motion** for both.

The shared scale shows the root mean square fluctuation (RMSF) in ångströms after alignment. Change is the edited mean minus the starting mean. Use **Locate in 3D** on the edited structure, export per-run CSV values or save the full report with trajectory identifiers. No motion is inferred from a single snapshot. The numerical tests used synthetic coordinates.

### Compare compounds and review a library

1. In **Commands → Fragments & R-groups**, try **Example**. Pick bonds on the molecule or in the list. After replacing a piece, use **Verify join** to check the attachment labels, valence and stereochemistry. The 2D editor can preview a returned graph while keeping the previous drawing available.
2. In **Search & compare compounds**, check up to 32 rows and choose **R-groups**. Give one to four core structures in priority order. Review alternative matches, select a pair to see the changing atoms, and inspect any unmatched or unverified rows.
3. In the standalone fragment review, **Save site CSV** exports compatible single-ended branches. **Use as library core** opens the mapped core. Choose the CSV and set an attempt limit. **Multi-site library → Local example** demonstrates the workflow with four combinations and one duplicate. **Review in Scheduler** opens an editable Molecular library task. Inspect the settings and sample before starting the job.
4. Use **Reaction editor & atom mapping** to draw a record or inspect reaction SMILES, SMARTS, RXN or RD files. Check component roles, mapping, stereochemistry, bond changes and fingerprint differences. Unsupported conversions explain the risk of data loss.
5. Choose **Commands → Structure variations**. Select positional variation, link nodes, repeating units, heterocycles, deprotection or a built-in reaction template. Each has a **Local example**. Inspect up to six records, confirm the attempt limit and choose **Draft in Scheduler**. Review the task before submitting. Changing the input or chemistry engine requires a new review.

The [suite checklist](SUITE-ROADMAP.md) records the acceptance tests and remaining scientific checks.

## Designer 0.38.0 and Investigator 0.25.0

### Compare structures and revisit a finding

Open two related models. In **Commands**, search **Compare proteins**. Choose the reference and the comparison entry. **Sequence alignment** shows uncertain matches and gaps. **Variant comparison** lets you sort by coverage, changes or a recorded measurement. Choose a row to inspect the affected sites. Check the source and units before comparing measurements from different experiments.

For the bundled D1.3 Fab, choose **Antibody pair**. Confirm the heavy and light chains, numbering and loop coverage. Open **Loop & interface review** to compare the closest saved loop with the model the ranking method selected. Choose a structure ID to load the experimental example and select H3. Use **This structure’s results** for local job history. Displacement relative to a submitted structure is different from accuracy against an experimental reference.

**Developability** lists the residues behind each flag. An exposed patch is a reason to inspect a site. It does not establish aggregation, toxicity or clinical suitability. Open **Methods and limits** for the assumptions. Export a CSV alignment or a local JSON report. The report includes coordinates and sequences. Review it before sharing.

Choose **Pin in Investigator** and confirm the destination chart. The review link records the entry, revision, site indices and summary counts. It omits protein sequences and project titles. Reopen the matching project and use **Proteins & NGS** to locate the original sites. Changed source revisions must be reviewed again.

### Search and compare molecules locally

1. Select a ligand and search **Commands** for **Search & compare compounds**. You can also start in the drawing editor, docking library or Investigator. For an offline exercise, select **Examples** and **Search**. The ring query finds six of eight molecules, including two stereoisomers.
2. Inspect the highlighted atoms, similarity matrix and scaffolds. Use **Properties & filters** to choose up to 32 columns from the installed RDKit registry. A property missing from a molecule fails a filter on that property. Saved panels and queries stay on this computer.
3. With Morgan or Feature Morgan selected, choose **Map atom contributions** for a pair of molecules up to 128 atoms each. The map shows how the fingerprint similarity changes when environments containing each atom are removed. The changes can overlap. They do not measure binding energy.
4. Check two hits and choose **Compare pair**. Review the shared atom and bond patterns, choose a correspondence and select **Pin alignment**. Export the atom mapping before changing pairs. The preview offers up to 16 mappings.
5. Under **Diversity & common core**, try **MaxMin** with a subset size of two. Search again. Check the selected rows, then choose **Send to Campaigns**. This saves a local SDF and manifest and opens a draft. Review the input and costs before starting any job.

Interactive previews accept up to 64 records, 4,096 atoms in total and 2 MiB per input file. For a larger file, choose **Queue search**. Supply the local CSV or SDF, optionally gzip compressed. Scheduler runs the search on this computer’s CPU. It can reuse an optional fingerprint index and retains up to 512 hits for matrix and subset calculations. Inspect the report for input issues, truncation or timeouts. Indexes contain derived molecular data and are disabled for persistent storage by default.

## Designer 0.37.0 and Investigator 0.24.0

### Find a command

Press **Ctrl+Shift+P** or click **Commands**. Try “draw”, “assembly”, “neighbors” or “prediction”. Use arrow keys and Enter to run a command. **Ctrl+K** opens tools for the selection. Use **Sidebar** for the 25 tools beside the model, or **Examples & validation** for the benchmark workflows.

### Draw a molecule and review it

1. Choose **File → New molecule**. Draw an atom or ring, load a template or paste a SMILES string such as `CCO`. **Read** validates the input with the local RDKit runtime. Install the optional docking environment for these checks.
2. To examine a bound ligand, right-click it and choose **Edit molecule**. The original structure stays intact. Rotate the inset with the arrow keys and use **[** and **]** to step through mapped atoms. The atom table provides a keyboard alternative.
3. Use **Prepare** to try individual changes, compare with a reference or inspect possible stereoisomers. Review the atom and bond changes before keeping a preview. A canonical tautomer is a representation choice. It does not establish the population at a given pH.
4. **Build 3D copy** creates one proposed conformation. For multiple states or conformers, use **Docking → Ligands → Prepare ligand states & ring conformers** in Scheduler. Preview coordinates have no docking score or validated binding geometry.
5. Select **Export** to check possible losses before saving. **Add copy to Designer** adds a compatible V2000 copy to the current project library. Open **Docking** to place it or prepare a calculation. Use V3000 or chemical JSON for records that need richer features. Save the project to retain the library.

The editor handles one molecule up to 512 atoms and 1,024 bonds. It can look up an InChIKey against the current project library. If several records match, choose the correct library record. For a collection choose **Scheduler → Add task → Molecular library → Group by molecular identity**. The optional registration.csv explains related records under the selected policy. Duplicate filtering is a separate setting. Check source properties before sharing.

### Compare assemblies and revisit a measurement

Choose **Export → mmCIF & assemblies**. Review the original model or open a biological assembly or crystal neighborhood as a new entry. Source operators and identifiers determine which choices are available. Use **Tools → Preview preparation** for a list of unresolved sites and reversible proposals. The review leaves hydrogen placement, protonation and refinement decisions for the relevant preparation tools.

An unchanged imported mmCIF can be exported verbatim, including source metadata. Edited exports write a coordinate subset with a loss summary. Save a Designer project or workspace to retain edits, Investigator links and task references.

**Plots** can return to a selected atom while its entry remains open. Pin the measurement to Investigator for later. **Locate in Designer** checks the entry, model, revision and atom against the stored measurement. Reopen the source project if needed. Older pins remain readable.

**Scheduler → Add task** now includes personal presets. These store numeric settings, checkboxes and supported menu choices locally. Confirm files, identifiers and the destination for each task.

[Reference performance measurements](SCALE-RESULTS.md) · [First-use test protocol](USABILITY.md)

## Designer 0.36.0 and Investigator 0.23.0

### Reuse a pipeline

In **Investigator → Campaigns**, select a step and choose which input to vary. Enter one value per line or repeat a step. **Create branches** updates the plan. You can make later steps wait for all branches. A link to one branch still reads just that branch’s file. Review the job count, dependencies, budget, permitted workers, parallel limit and checkpoint retries before starting.

Open **Runs → Revise & reuse** to change one input without repeating unrelated verified work. Review which outputs will be reused before submitting. Expand **Inputs and verification** for the source jobs and result digest. Reused outputs remain in their original folders. Keep those folders until the revised run is complete.

**Save template** creates a portable .psbundle. Name the inputs, review all free text and attach only files you intend to share. On **Open template**, remap the files and workers. Importing does not submit tasks. **Monitor** reads the local queue cache or a saved dashboard.json. A snapshot cannot control its source computer.

### Check a molecule collection

1. In **Scheduler → Add task** or **Campaigns → Add stage**, choose **Molecular library**. Use **Check RDKit** to see the installed local build, optional Python modules and limits.
2. Select SMILES CSV or SDF, including .csv.gz or .sdf.gz. Use **Preview records** to inspect the first 12 rows. Check the ID and SMILES columns for CSV files. Extra columns are optional and may contain identifying information.
3. Keep **Stop** for strict input checks or choose **Quarantine** to continue past bad records. Set rows per checkpoint and review duplicate handling. A resumed task needs the same input, settings and RDKit build.
4. Open the completed output. Use compounds.csv for the four properties and compounds.sdf for accepted structures. Check records.csv for every input row, issues.csv for exclusions and summary.json for counts, hashes and units. The next stage’s input picker lists compatible declared outputs.

The Windows desktop and library tests used isolated local queues. Live remote recovery and chemistry builds still need verification on their destination computers.

### Try Campaigns offline

Open **Investigator → Campaigns**. You can work without selecting a patient. Choose **Compare two structures** to load local inspections of crambin and ubiquitin. Choose **Review plan**, confirm the inputs and destinations, then select **Start campaign**. In **Runs**, compare the residue counts (46 and 76) and open each stage’s output. **Use as new plan** lets you change inputs while keeping the original run.

**Run → Research Campaigns** and **Scheduler → Plans** open the same tab. The editor remembers unsaved changes on this computer. Use **Save draft** to retain a named plan in the selected compute workspace. To associate a plan with a case, use the scope control. The link stays local and switching patients leaves the association unchanged.

### Predict a protein–ligand complex

Choose **Tools → Predict complex with Boltz-2**. Select a protein chain or paste a sequence. Choose a ligand from the workspace, load a file or paste SMILES. **Check inputs** verifies the chemistry and shows what the selected device needs. Direct prediction starts with physics potentials enabled and needs no docking search. You can also turn potentials off or compare both settings.

Select **Queue prediction** to run on a ready device or **Add to campaign** to save the checked inputs while setup is pending. A local run requires the separate runtime and model weights. This release’s offline tests used saved predictions and simulated worker responses. Fresh inference remains to be tested.

![Predict complex with sample inputs and simulated device readiness](boltz-review.png)

The example shows simulated cache and memory values. Check the values on your own computer.

Open a completed complex in a new Designer tab to inspect geometry and short contacts. To measure agreement with an experiment, supply a matching protein PDB and bound ligand SDF or MOL together. The report aligns the receptor and shows ligand RMSD, the 2 Å cutoff, retained contacts and each atom’s contribution to the error. Without a reference, recovery remains unknown.

### Compare a prediction with a docking search

Open a completed Vina search under **Docking → Poses → Rank poses with Boltz-2**. Pick one receptor chain and a prediction source. Select both settings to see how physics potentials affect the order. The review aligns the protein first, then measures the ligand displacement without moving the ligand independently. A smaller distance means closer agreement with a prediction. It cannot establish potency or experimental accuracy. Inspect the best matches alongside their original Vina ranks. Use **Save CSV** for the full table.

Install the docking environment with the installer's `-Docking` option. See the [Boltz setup guide](compute-engine/BOLTZ.md) for CPU, CUDA, Linux SSH and manual Colab exchange. Only Linux CPU inference has been exercised on actual model weights so far. Existing Boltz-2 and Chai-1 models can be imported for compatible searches.

### Follow work in Compute Scheduler

Open **Compute Scheduler → Tasks** for device activity and progress. Select a device to inspect the current step. In **Queue**, select a running task to see its inputs and timing when available. **History** keeps completed results. A task marked **Monitored** was started independently and stays under its original worker's control. If updates stop, Scheduler displays **Offline** and keeps the last count.

Choose **Tools → Predict complex with Boltz-2 → Rank Vina poses** to compare a prediction with a compatible saved docking search. A [paired validation example](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/boltz-study) documents direct prediction against experimental structures. Agreement with a predicted pose must be evaluated separately for reranking.

### Follow a contact in Investigator

In **Proteins & NGS → Portable project → Docking poses**, compare two to four poses from one observation and receptor revision. Select a contact, click either atom to center it and drag or use the arrow keys to rotate the views together. Home resets the view. Changing the reference updates the contact comparison. Use this release or later to reopen a comparison with a saved reference choice. Missing preparation details remain unknown.

![Synchronized contact comparison in Investigator](portable-comparison.png)

## Designer 0.33.0 and Investigator 0.20.0

### Try another ligand shape or charge

In **Docking → Ligands**, select one compound and expand **Prepare ligand states & ring conformers**. Choose a seed, up to eight chemical states and up to five shapes per state. **Queue preparation** runs on a local CPU through Compute Scheduler. Review the atom mapping, charge, stereochemistry warnings and relative energies. Select the records you want and choose **Review docking**. Keep supplied coordinates to test those shapes. Generating new coordinates replaces the sampled geometry.

![Ligand preparation and review before docking](ligand-states.png)

Each alternative represents a hypothesis. Enumeration uses a limited set of protonation rules and RDKit tautomer generation. It cannot identify the most abundant state at a given pH. Compare conformer energies within the same chemical state. Raw docking scores can favor a change in charge even when that state is rare.

### Inspect the binding site and check the benchmark

The receptor review flags discontinuities and shows potential N, O and S contacts around calcium, magnesium and zinc. Use **Include other receptor tabs** to compare aligned water oxygen positions with the current receptor. Export the audit before deciding which receptor to use. Ordinary Vina searches omit those waters and ions.

**Tools → Ligand states and site preparation** opens the results offline. Select a protein, seed and pose. Switch between whole-protein and local receptor alignment for the error measurements. The 3D overlay always uses the whole-protein alignment, with the experimental ligand on its own layer. Export all 264 poses or queue the frozen CPU study again.

![Per-protein and per-seed pose recovery](state-review.png)

In [four held-out proteins](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/state-study), the original search recovered the experimental pose at rank one in 2 of 12 trials. Adding a ligand alternative recovered 1 of 12, with or without the extra site and strain screen. Each method recovered 3 of 12 within the top five. All first-place successes came from the same protein. The default ranking stays unchanged.

![Predicted and experimental poses in a shared receptor frame](state-overlay.png)

### Compare poses in Investigator

In **Portable project → Docking poses**, select two to four verified records for one observation. Review which contacts were retained, lost or gained relative to the first pose, inspect distances and preparation choices, and export just the selection. Check the source search before comparing scores. A nearby atom alone cannot establish a hydrogen bond. File verification checks consistency and cannot authenticate the sender.

![Selective pose comparison for one observation](portable-comparison.png)

## Designer 0.32.0 and Investigator 0.19.0

### Check the receptor before starting a search

Open **Docking**, choose a ligand, then position the search box. The context check covers the box and a rounded 4 Å margin. Review excluded chains, waters, metals, possible cofactors, missing atoms and discontinuous peptide links. Export the audit or use **Include nearby chains**. Review the preview before submitting.

For an unedited PDB with supported biological assembly instructions, open a new assembly copy. This preserves your ligand library and box. For mmCIF, complex transforms, unsupported links or edited structures, load the deposited assembly instead. Missing instructions cannot prove a site is complete. Water, metals and other nonprotein components remain excluded from this protein-only search.

Use **Select nearest** for nearby movable side chains. **Select shifted** compares matching residues in aligned receptor tabs and proposes up to two sites with at least 1 Å of side-chain movement after local backbone alignment. Inspect both sides of the pocket. A large shift can reflect poor coordinates or an alternate position.

![Docking controls with a receptor review](dock-context.png)

### Separate searching from scoring

For a rigid receptor with Vina, turn on **Rescore fixed Vina poses with Vinardo**. Scheduler preserves each Vina pose and ranks the same coordinates under Vinardo within each seed. The original order stays visible. This option is distinct from selecting Vinardo as the search method. Review ranks within their respective functions. A score difference between functions would have no useful interpretation.

In **Tools → Receptor ensembles and rescoring**, choose the bundled report for offline review. Compare repeated searches on the unbound receptor with an equal number of searches split between two receptor shapes. Try **Vina · Apo + alt. → 5Y0G → seed 149 → rank 3 → Open 3D overlay**. The prediction is orange. The experimental position is a separate blue scene layer. The two entries can be saved in a workspace without merging the atoms. The overlay requires the bundled coordinates or a matching replay.

![Paired receptor searches and per-pose scores](context-review.png)
![The third-ranked FABP4 pose in orange and the experimental ligand in blue](context-overlay.png)

No scoring method recovered a first-ranked pose within 2 Å on the new five-protein panel. The alternative receptor increased top-five recovery from 2/15 to 3/15. The extra GluA2 hit measured 1.999 Å. Review [data, methods, per-protein uncertainty and caveats](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/context-study) before interpreting a score. The benchmark does not establish prediction accuracy for a new drug or target.

### Carry one pose into Investigator

Choose **Docking → Poses → Save pose with Investigator site** or open **Portable project → Docking pose**. Choose the observation and pose to include. Check distances to the linked site, source revision, scoring method, seed and rank. Reopen the verified example on a copy. Verification detects inconsistent records and geometry. It does not authenticate the author or determine clinical significance.

Only the selected pose and selected observation are included with their provenance. The optional structure source may contain identifying text. Inspect it before sharing. No unrelated chart or task history is required.

![Investigator review of a single docking pose](portable-pose.png)

## Designer 0.31.0 and Investigator 0.18.0

### Compare six ways to recover a ligand pose

Open **Tools → Ligand geometry and ranking**. Select a row or move through seeds with the arrow keys. The chart connects each method's first-ranked pose with its closest pose among five. Choose **Atom names** or **Symmetry-aware** to see how equivalent atoms affect displacement. Expand the paired errors and the post-search receptor check. **Save CSV** includes all 90 paired method records. **Queue study · local CPU** reruns the panel with the optional docking environment and Vina 1.2.

![Comparison of first-ranked and retained poses on five new complexes](geometry-review.png)

The smooth optimizer converged in 480/480 single-conformer refinements, up from 308/480. First-ranked accuracy stayed at 0/15 until we changed ligand sampling. Generated conformers recovered 2/15. AutoDock Vina recovered 4/15, Vinardo and consensus 5/15 each. Those five hits came from only two complexes. The [full study](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/geometry-study) includes coordinate sources, paired errors, controls and limitations. Recovery of a crystal pose does not establish binding affinity.

For your own project choose **Docking → Dock → Scoring function**. Vina remains the default. Select Vinardo to use its search and ranking terms. Jobs, reused settings, results and exports record the choice. Scores from different functions are not interchangeable. The six-way comparison and generated conformer ensemble are reference-study options only.

### Restore a larger set of edits and results

**Examples & validation → Portable project** can now include one verified side-chain relaxation or antibody numbering report in addition to a surface or inspection report. Replay covers supported preparation, ligand placement, replacement and removal, and antibody numbering edits. The offline verifier checks the stored geometry or numbering against the original project. It does not rerun OpenMM or ANARCII.

![Review a portable side-chain relaxation before saving](portable-relaxation.png)

## Designer 0.30.0 and Investigator 0.17.0

### Move a verified project between computers

Open **Examples & validation → Portable project** or **Investigator → Proteins & NGS → Portable project**. Select what to include. **Source project** makes the package self-contained for supported edits. Without it, open the matching original revision on the other computer. A saved Easy-Scaffold sketch, selected Investigator site, linked observation and one completed inspection or surface report are optional. **Save check** (Alt+S) writes a .pscheck file. On the second computer choose **Open check** (Alt+O), review the verified items and select **Open verified copy**. The original tab stays open.

![Select portable project components and inspect verification status](portable-check.png)

Project titles, unrelated charts, machine settings and the live queue are omitted. A source can contain sensitive coordinates. An observation includes identifiers and sequence. Review your selections before sharing. This is a verification package for a revision, not a full workspace backup. Unsupported edit histories require the original project. The verifier recomputes contacts and scaffold layouts and checks surface result consistency without rerunning the surface calculation.

For a command-line check run `node portable-verify.mjs --example sample.pscheck` once, then `node portable-verify.mjs sample.pscheck` on each computer. With no embedded source, supply the matching .psdesign as a second argument. A synthetic project restored revision 1, both Investigator links and 12 layouts with identical coordinates and report digests on two Windows machines.

### Review receptor flexibility and ranking

**Tools → Receptor flexibility and ranking** compares three scoring methods on the same 4,096 placements per run. Select a seed to compare the best sampled geometry, first-ranked pose, side-chain changes and optimizer warnings. **Queue study · local CPU** reproduces the six-case report through Scheduler. Four independent cases and two prior controls are reported separately.

![Side-by-side comparison of ranked and closest placements](flex-review.png)

No first-ranked pose met the 2 Å criterion in the 12 new runs. Six had a close placement somewhere in the search and three returned one among the five retained poses. The experimental changes are confined to this study. [Inputs, ablations and limitations](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/flex-study).

### Resume an interrupted campaign

On restart, Scheduler can reattach to a recorded SSH worker without launching the job again. A disconnected monitor waits for the same device and job. A missing session record, changed worker or stale connected worker requires review. Check the Queue or campaign message before taking action. Older untracked sessions cannot be reattached automatically.

Run `.\maintenance.ps1` in PowerShell to list installed builds. Close the app before switching both shortcuts with `.\maintenance.ps1 -Action Use -Version 0.29.0`. Use the same command with 0.30.0 to switch back. **Remove** retires an inactive version to a recovery folder and preserves its files. It does not reclaim disk space. Project files, charts and the compute engine remain separate. Run `.\install-rehearsal.ps1` from a source checkout for an isolated upgrade and rollback rehearsal.

The assistant test uses synthetic data. `node assistant-check.cjs` tests model choice, unavailable models, quota errors, cancellation and retry offline. Only `node assistant-check.cjs --allow-live` requests live Antigravity responses. An optional model ID follows the flag. A live test uses provider quota. Cancellation stops the local client and cannot confirm how the provider accounts for the request.

## Designer 0.29.0 and Investigator 0.16.0

### Why did the docking search miss?

Open **Tools → Docking diagnostics**. Select a complex and seed to compare the closest placement in the entire search with the first pose and the five returned to the user. **Input checks** shows the search region, pocket predictions and a separate control that uses the known answer. **Queue replay · local CPU** runs the seven frozen cases through Scheduler. The reference report also works offline without running a job.

![Search coverage and rank by complex](docking-audit.png)

Eleven of the original twelve held-out runs never generated a placement within 2 Å. The last one did, but ranked it 203rd. The exploratory replay found the correct top pose twice, both for biotin in 1STP. Ribose reached the target in three searches and still ranked poorly. The rigid receptor overlaps the known placement in that case. These four complexes are now familiar. Changes to sampling, scoring and refinement need an untouched test set before drawing conclusions about accuracy. This experiment leaves ordinary docking defaults unchanged. [Results, controls and reproduction](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/comparison-study).

### Compare a prediction with a measurement

Open **Tools → Compare predictions and measurements** or **Investigator → Proteins & NGS → Prediction comparison**. Start with one of seven examples, or download the templates and freeze your prediction table before loading measurements. Compare errors with a baseline, inspect excluded records and check the uncertainty across families. Use **Review evidence** in Easy-Scaffold and ligand docking to see what the examples support.

![Comparison with measurements, baseline and exclusions](comparison-study.png)

Export uses numbered cases and families. It omits identifiers, notes and free text. Review the numerical data before sharing it. None of these examples qualifies for affinity ranking. Parameter and convergence flags are declarations from the study author. The software cannot verify the underlying force field or simulation history from a CSV.

## Designer 0.28.0 and Investigator 0.15.0

### Dock and inspect partners

In **Tools → Protein partner docking**, choose **Global search** to sample placements around the fixed partner. For a symmetric assembly, choose **C2** or **C3**. Prepare matching copies or select compatible chains. Cyclic review uses the fixed chain as a template for all copies and enforces 180° or 120° spacing around a shared axis. The older local, guided and perturbation modes remain available.

For antibodies, review the numbering and load the annotated CDRs or enter verified fixed sites. **CDR sites only** limits favorable contact scores to those sites while retaining penalties for clashes elsewhere. Pair restraints are soft upper bounds in Å. Check the reported distances and violations before interpreting a pose. Submit through Scheduler and release the held job when ready.

Select a cluster to inspect its representative, population and member trials. The new searches group sampled endpoints within 2 Å mobile Cα RMSD of a retained representative. Unassigned trials remain in the record. Population depends on the sampling settings and the number of representatives kept. It has no thermodynamic interpretation. Both partners are rigid.

![Partner docking pose and trial review](partner-clusters.png)

### Compare modeled and experimental interfaces

Open both complexes as Designer tabs, then choose **Investigator → Proteins & NGS → Complex contacts**. Select the reference, the modeled structure, chain assignments and cutoff. Confirm ambiguous mappings, substitutions and excluded chains. The comparison uses the closest heavy atoms for each cross-partner residue pair. Review retained, lost, extra and uncertain contacts and select a pair to locate it. The bundled 1FDL example deliberately moves chain Y by 3 Å. At a 5 Å cutoff it retains 31 pairs, loses 11 and adds 19.

![Investigator contact comparison on a shifted control](patient-contacts.png)

### Check recovery before interpreting scores

**Tools → Blinded complex recovery** includes a frozen report and a local CPU replay through Scheduler. Each of seven complexes has three seeded searches. Filter development and held-out examples, inspect the first-ranked and best returned placements, and expand the trial list. CSV export keeps the full panel, including failed attempts.

**Observed result.** None of the 12 first-ranked placements on the four held-out complexes met the 2 Å criterion. All 21 searches ran successfully. Copying a known placement into a different frame gave much smaller errors, which appear in the separate control column. These results support inspecting individual geometries. They do not establish predictive accuracy or binding affinity.

The panel tests global rigid-body partner search and a simple ligand placement baseline with an identified pocket. It does not test Vina, flexible docking, CDR masks or symmetry. The [protocol, source structures, split revision and result table](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/recovery-study) describe how the reference coordinates were withheld until predictions were saved.

![Independent recovery by complex and random seed](recovery-review.png)

## Designer 0.27.0 and Investigator 0.14.0

Open **Peptide Studio** on the Windows desktop or Start menu. Designer, Investigator, Compute Scheduler and Research Campaigns share one window. **Compute** opens the queue. **Run → Research Campaigns** opens the campaign editor. Background workers and campaign coordinators can run when the window closes.

### Explore a structure’s motion

Open a model, then **Tools → Motion and helicity → Normal modes**. Select a cutoff and mode count, queue the calculation and choose **Open motion report** in Scheduler. Select a mode and adjust its display amplitude or speed to inspect displacement against the original trace.

The local CPU worker connects 4–1,000 standard protein Cα sites within a 6–20 Å cutoff using uniform springs. It reports up to 20 positive modes and excludes zero modes. This [anisotropic network model](https://pubmed.ncbi.nlm.nih.gov/11159421/) illustrates possible collective movements. The animation has no physical clock or calibrated frequency.

![Ubiquitin trace and mode list in Motion and helicity](motion-modes.png)

### Compare helicity across replicas

Choose **Peptide helicity**, a finished Designer dynamics job, replicas and a production interval. Scheduler reads saved frames within the inclusive range. A start of zero includes the first saved production sample. Playback shows production time after equilibration. Hover over the clock for total elapsed simulation time.

The estimate uses [consecutive backbone angles](https://pmc.ncbi.nlm.nih.gov/articles/PMC3115786/). This implementation requires at least three consecutive linked residues with φ from −90° to −30° and ψ from −77° to −17°. Missing backbone geometry and undefined angles are unmeasured. Missing intervals appear as gaps. Each replica's fraction counts helical states among measurable residue–frame pairs. The summary gives each measurable replica equal weight and displays a sample standard deviation when two or more contribute. Per-site summaries use the same rule.

Choose a frame to inspect its coordinates in the original trajectory. **Save report** writes a checksummed `.psmotion` file with the selection, vectors or measured states and summaries. **Open report** works offline. Full 3D frame inspection requires the matching source trajectory. The helicity CSV uses `1` for helical, `0` for measured nonhelical and `.` for unavailable.

### Review observations by collection date

In **Investigator → Proteins & NGS → Observation timeline**, save a date window and optionally link one replica and an interval in production picoseconds. Specimen dates and simulation time remain independent. Fewer than three measured dates are flagged as sparse. The link checks the source before opening playback or helicity review.

![Collection window with an independent trajectory time range](patient-time.png)

### Upgrading

The installer replaces recognized suite shortcuts with one **Peptide Studio** entry per location and keeps copies under `previous-shortcuts` in the version directory. It preserves custom launchers and remote coordinators. It can copy a verified Investigator 0.7 public example pack to `%LOCALAPPDATA%\Peptide Studio\Studies` for independent use. Fresh installations include synthetic examples. Earlier projects remain available for read-only import. Observation links can export a validated JSON receipt without launching another application.

## Designer 0.26.0 and Investigator 0.13.0

### Compare paired antibody references

Open **Tools → Antibody reference library** or right-click an annotated antibody loop and choose **Antibody library**. Start with the bundled D1.3 and HyHEL-10 structures. Choose IMGT, Kabat or Chothia. Click a framework or complementarity-determining region (CDR) on either chain. The table shows author numbering, insertions, aligned residues and Cα distances. Switch between the two structures and choose **Open in Designer** to inspect the highlighted region in a new tab.

![Heavy-chain CDR3 comparison with the paired region map and the selected structure](antibody-library.png)

Each model carries its template identifier, library version, input digest, heavy and light chain names and selected numbering scheme. The comparison uses a separate framework fit per chain. Its distances describe the two archived models. Check gaps and the count of measured Cα pairs before interpreting a regional RMSD. The measurements do not describe the orientation of the two chains relative to each other.

- **Structures** searches names, annotations and sequences across five bundled Fab references and your local versions. Use the scope menu for heavy or light frameworks. Add a numbered pair from an open tab, update its annotation or remove a record. Each operation creates a new version. Previous versions retain their original entries.
- **CDR clusters** groups same-role loops of the same CDR and length with at least 80% ungapped sequence identity between every pair in a group. The grouping threshold is a display rule. It does not establish a canonical 3D conformation.
- **Human references** compares one to four [OGRDB framework records](examples/germline-panel.md) per chain. The human reference panel covers IMGT FR1–3. Selecting Kabat or Chothia changes the displayed region definitions. Review the differences together with gaps and sequence coverage. These comparisons do not establish immunogenicity, binding or clinical safety.
- **Saved comparisons** reopens the exact library version and selected human records, recomputes both chains and verifies the results. Restore the original files if an entry or release is unavailable. A newer reference cannot replace it automatically.

For new coordinate sets, **Antibody numbering** uses the local Scheduler CPU worker and its optional ANARCII environment. The job produces a verified author-to-scheme table in `numbering-map.csv`, including unsuccessful chain assignments. [Reference data and reproduction instructions](examples/antibody-references.md) describe the original three structures and the isolated Scheduler check. The other bundled records are 1BVK and 1JHL.

### Review paired sequences from a specimen

In **Investigator → Proteins & NGS → Antibody pairs**, open the synthetic example or enter one heavy and one light sequence, the specimen code, collection date if known, sequencing library, numbering scheme and reference version. Use **Review in Designer** to examine the pair against known coordinates. Matching collections in **Compare specimens** also link here.

![The training specimen with the public 1FDL heavy and light domain sequences](patient-antibody.png)

A sequence is projected onto its parent by alignment. The view excludes ambiguous positions and unknown letters. It withholds human framework differences below 70% unambiguous domain coverage or 60% identity. These thresholds are conservative display filters, without clinical validation. The program does not predict a new structure from this alignment.

Chart and sequencing library identifiers stay in Investigator. **Public templates** starts a generic search for “antibody Fab” without sending chart values or sequences. Designer receives only the two sequences, numbering scheme and local reference version. Saved comparisons containing a pair retain both sequences in the local app profile. CSV exports include aligned letters. Deleting a chart pair leaves separately saved comparisons intact. Use **Saved comparisons → Delete** to remove those copies. Back up the entire `antibody-library` folder alongside the local chart when moving installations.

## Designer 0.25.0 and Investigator 0.12.0

![Agent on the left and Scheduler on the right of the integrated chart and model](suite-dock.png)

### Compute Scheduler and Agent

Click **Agent** on the left edge to open Cancer Hitman. Drag the tab up or down to reposition it. The tab hides while the assistant is visible. **Detach** moves the conversation to its own window. **Dock** returns it to the left with the draft intact. Compute Scheduler opens on the right and can also detach. Both panels occupy the full window height. The divider resizes the chart and model between them. At widths below 1,280 pixels, the docks alternate to preserve room for the model. Detach a panel to see both at once.

Use **Tools → Compute Scheduler** to open the queue in the suite. New installations use the built-in engine. Upgrades keep your selected compute workspace, including device settings, job history and checkpoints. **Scheduler → Settings → Advanced · Compute runtime** switches between an existing workspace and the suite engine. Each has its own queue. Switching does not migrate jobs or stop active work.

### Ask about a PDB record

In **Browse Peptide Database**, select a result and choose **Chat with agent**. Try “Which construct changes are reported?” or “Which ligands are listed?” Press Enter to ask or Shift+Enter for another line. Switching between results restores each entry’s conversation and draft. Clear the current thread with **Clear chat**. Closing the browser clears all threads.

The offline option answers from record fields. For interpretation, choose a provider in Agent settings. Sending a question shares the selected record’s public metadata, your message and up to ten previous messages for that entry with that provider. Keep patient information out of questions. This chat cannot run tools. A listed compound alone does not establish its target, binding strength or activity.

### Compare collections in Investigator

Open **Proteins & NGS → Compare specimens**. Select two collections and check the dates, assays, units, read depths and reported values before interpreting a difference. Missing observations stay blank or explicitly unavailable. A missing variant call does not establish that the variant is absent. Select a supported observation to review a model or locate its residue. The synthetic chart has examples. The import panel shows the delimited column format.

### Review a variant in Designer

Open **Tools → Variants and surface patches** on the parent. Select the comparison copy and a chain, add homologs if available, then choose **Update**.

* **Sites and scans** show exposure, available experimental B values, alignment support, local refinement status and batch outcomes. Conservation counts identical observations among the unambiguous pairs in the selected chains. It depends on which chains you choose. Failed and held rows keep their status.
* **Pairs** shows linked sulfur pairs and distance-screened proposals. Addition candidates require nonadjacent residues with Cα spacing of 3.5–6.6 Å and Cβ spacing of 3.0–4.6 Å. This geometric screen leaves bond geometry and stability untested. See [DSDBASE](https://pmc.ncbi.nlm.nih.gov/articles/PMC308760/) for background on disulfide geometry.
* **Motifs** records which editable pattern flagged each position, including the [N-linked sequon](https://prosite.expasy.org/PDOC00001). Review the local structure and whether the sequence is continuous. Sequence matches alone cannot establish modification.
* **Patches** groups exposed hydrophobic side chains. A 1.4 Å probe samples 192 directions per heavy atom across the whole entry. By default, sites need at least 20 Å² of exposed nonpolar area. Exposed nonpolar side-chain atoms link neighbors at up to 6 Å. Group totals use only the side-chain contribution. Membership and area describe geometry. No aggregation probability is assigned.

Select a patch to inspect individual contributors in either model. **Export CSV** includes all rows, even filtered ones, with parent and copy indices, rule settings and the method notes. The 1UBQ I44S regression case verifies all nine members of the changed parent patch.

### Test chain assignment and short loop recovery

Choose **Scheduler → Add task → Template and loop validation** on the local CPU. Node.js 22 or later is required. The [fixed panel](compute-engine/template-study/README.md) uses four experimental structures across two protein families. The reference run assigned both distinct pairs and declined both ambiguous pairs. All ten masked backbones closed. Eight first-ranked segments had Cα RMSD at or below 2 Å in the fixed frame. Median RMSD was 0.87 Å. Both six-residue segments exceeded 2 Å. These correlated tests cover lengths 3–6 only. Whole-complex modeling and longer-loop accuracy remain unvalidated.

### Templates, fragments and refinement

Open **Tools → Templates, fragments and refinement**.

1. **Template** reads an open chain or a model from Peptide Explorer or a local file. Paste one FASTA record or copy an observed sequence. Review the alignment, target coverage, identity, substitutions and gaps. Preview the geometry before opening the model in a new tab.
2. **Donor & library** uses one-based observed positions. Save a fragment or a single side chain with an optional unique residue code. Choose a receiving interval, review changes in sequence and geometry and open an edited copy. Undo restores the parent in the copy.
3. **Refine** sends selected sites to the local CPU queue. Return to the same entry and revision to view progress and apply the result to a copy. For this calculation a complete heavy-atom standard chain with terminal OXT is required. Use **Repair geometry** first if necessary. Select up to 32 side-chain sites or an internal loop of up to 12 consecutive residues.

![Alignment, coverage and a target gap](template-alignment.png)

The template method aligns one observed chain with an affine gap penalty. It transfers aligned coordinates, rebuilds changed side chains in one initial orientation and leaves unaligned positions missing. Donor loop fitting uses donor torsions, fixed flanking anchors and a geometry screen. Each closure can differ from its donor. Custom atom geometry does not include simulation parameters. The OpenMM task uses a temporary protonated system with positional restraints. Only selected heavy atoms can move. This energy cannot establish binding or stability.

### Scan registration

Choose a second series in **Imaging & anatomy**. The viewer uses NIfTI spatial transforms and native voxel centres. Review the source, destination and transformed locations before confirming shared biopsy markers. Missing or incompatible frames block sharing. You can revoke confirmation without deleting a scan. The viewer accepts up to eight series per chart. These checks cannot establish anatomical alignment or estimate deformation.

### Shared structure search

**Working with a finding.** Choose a chart, then open **Proteins & NGS**. Selecting a protein opens Peptide Explorer with the gene filled in. Try **Specific change** to check a substitution, or **With inhibitor** to find related complexes. The same browser opens from a new structure, the task form and a compatible standalone Scheduler. The divider arrows expand either workspace. Select the divider and use the arrow keys, Home, End or Enter to resize or restore the split.

**Choosing a structure.** Use **Agent → Set filters** to turn a request such as “human EGFR with inhibitor, best resolution” into editable filters. **Compare page** works locally. **Ask agent** sends your question and metadata from the displayed public results to the configured provider. Keep identifying details out of the question. Inhibitor labels use text and component evidence. Check the ligand, binding site and cited experiment yourself. Specific substitutions are matched locally against up to 1,200 candidate entries with reported mutations. Missing annotations, differences in numbering or the search limit can hide a match.

**When a model is missing.** For a chart substitution, choose **Model variant**, verify the reviewed human UniProt accession and residue, then **Queue on local CPU**. The default applies one substitution to an AlphaFold DB reference and relaxes local side chains with the backbone fixed. Original confidence values describe the reference only. The alternative full prediction uses a locally installed ColabFold engine and weights for sequences of up to 600 residues. Open the ticket in **Proteins & NGS** and select **Open model in Designer** to inspect the result at the changed residue. Treat each model as a hypothesis.

**Compare entries.** Open **Align & compare** from Tools or Investigator to align up to 12 open entries. Check the matched atoms and exclusions, then review recurring waters, ions and ligands in the reference frame. Missing coordinates may reflect incomplete observation. Save the original projects along with the report. **Grid review** compares Easy-Scaffold layouts with observed heavy-atom contacts at four grid sizes. Select a missed or extra contact to locate its atoms. For observed regions, review up to 32 residues at a time.

**Imaging & anatomy.** Rotate the volume to inspect the depth of each registered finding. The spheres indicate locations only. Their radius does not measure lesion size. Use **See through** to find an occluded site, then check the slice guide or select a finding in the list.

### Patient workspace and residue inspection

![Synthetic registered biopsy markers in the native image and 3D view above the Designer viewport](patient-imaging.png)

**Investigator** opens above Designer. Choose a patient in the header. Drag the horizontal divider, use its arrow keys or double-click to reset it. Collapse Investigator to give the model the whole window. Designer tabs remain available across chart changes. Each chart has its own findings, notes, model links and residue pins.

* **Imaging & anatomy** shows the native image grid alongside a rotatable threshold surface. Scroll through the volume or change planes. A colored marker shows the measured log₂ fold change at a registered biopsy. No values are interpolated between sites. Positions always refer to the uploaded native volume. Cross-series mapping requires reviewed spatial transforms. The viewer does not estimate anatomical registration.
* **Proteins & NGS** filters by gene, site or substitution. Pick a protein to browse experimental RCSB structures. The search uses the gene symbol. Model downloads use the PDB code. Review the reported construct, ligand IDs and chain. WT-like means zero reported changes for the matching gene. A listed ligand or DrugBank component alone does not establish binding to that gene product. Archive filters run before pagination. Agent recommendations cover the displayed page.
* **Variant review** offers a preview when a simple substitution matches the gene, author chain and residue identity, with compatible UniProt DBREF endpoints. Check isoform and numbering before applying it. Ambiguous or missing annotations leave the original coordinates available for inspection. A generated substitution is an unrelaxed proposal.
* **Plots** links the Ramachandran map and residue properties to the sequence and 3D selection. Drag a region or select an outlier. Save PNG or CSV. A pin retains the entry ID, source hash, revision, chain, insertion code, measurement and missing values. Reopen the original revision to locate the pin. The approximate 2° reference contours use [Top8000](https://github.com/rlabduke/reference_data/tree/master/Top8000/Top8000_ramachandran_pct_contour_grids) from the Richardson Lab under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See residue-plots-contours.js for changes and attribution.
* **Tools → Inspect structure** separates crystal copies and assembly contacts, filters hydrogen-bond candidates and displays B-factor tubes. **Preview preparation** creates a copy and exports decisions, including unresolved protonation and tautomer proposals. Proposed chemical states require external application and validation. No simulation starts from this preview.

### Local data

Use de-identified research data only. This viewer is unsuitable for clinical records, diagnosis or treatment decisions. Its SQLite file is local and unencrypted. The patient chart stays outside the agent snapshot. Structures opened in Designer become ordinary workspace entries, so check their contents before using external agents or remote jobs.

The synthetic SIM-01 example works offline. On this Windows installation Investigator also reads the existing 0.7 study library and can copy individual samples from older projects. Independent MRI and molecular examples remain separate. The original projects are unchanged.

Choose **New → Import** in the patient header. Upload a 3D scalar NIfTI file before adding registered sites. Only a scaled 8-bit preview is retained. Use CSV or TSV with one row per finding. The optional x, y and z fields run from 0 to 1 along the original voxel axes. Omit all three for unmapped results. Use value and unit instead of log2fc for absolute expression. A separate laboratory table uses test, value, unit and date. Simple biallelic VCF rows can include GENE and HGVSp in INFO. The reader lists sites and does not interpret genotypes or assign clinical significance.

```csv
gene,mutation,log2fc,label,x,y,z
NTRK3,G696A,2.8,Example core,0.63,0.56,0.53
```

Use the disposable test profile with `npm run proof -- --clinic`, `--plots` or `--inspection`. Adding `--pdb-live` to the clinic test queries RCSB for the synthetic case. The opt-in `npm run proof -- --live-agent` uses the signed-in Antigravity CLI with bundled ubiquitin. It checks the structure overview and verifies a three-site background selection. No patient data is needed.

## Designer 0.21.0

**Projects** collects the open tabs into one table. Import CSV or TSV properties using entry IDs or unambiguous names. Plot a numeric property, group entries or apply the table order to tabs. **File → Save workspace** writes a .psworkspace file. Opening it adds the entries alongside your existing tabs. Use **Save project** for a single .psdesign entry. Calculations and their output files remain with Scheduler.

**Layers** beside Structure opens scene controls. Add another tab to the scene, color or label it, and change its representation. Use a named atom set for a smaller region. Combine sets, expand a selection by bond steps or limit it to visible atoms. Near and far clipping affect display only. Overlays start in their original coordinate frames. Use Compare structures to evaluate an alignment.

![Two structures shown together with the scene layer controls](scene-layers.png)

**Easy-Scaffold** starts at 0.5 Å when the reference fits 500,000 occupied cells. Larger references start at 1 Å or coarser. Dragging while flying preserves WASD and arrow-key movement. Show the reference by amino acid or by general requirement. Choose any of the 20 standard residue shapes, or specify a broader requirement. Generate layouts, inspect misses and compare grids. Select **Generate peptide candidates → Add peptide to Designer** to open a draft with its reference. The draft uses a rigid fit of an idealized backbone to the selected layout. Check the reported RMS distance and inspect clashes. A geometric match alone cannot establish binding or biological activity.

![Peptide draft and the requirements palette in Easy-Scaffold](scaffold-sequence.png)

## Agent actions and structure context

Click **Agent** in the top bar to open Cancer Hitman, then choose **Agent** in the panel. **Run steps automatically** starts checked. The offline guide accepts short, explicit instructions. On the bundled Fab example, try the following.

- “Select H:100 then focus then sticks then color by residue”
- “Show 5 Å shell”
- “Open the project table then set Plot to Atoms then set Order to Highest first”

**Work in background** is on for automatic Agent turns. One request runs at a time in a private copy of the starting workspace. Keep Designer open. You can switch tabs, use another window or keep editing. Compatible results return to their source. If your selection or revision changes, the agent places its result in a separate tab. Turn off background work to follow dialogs in the foreground. Use **Stop** in the agent pane to end a request.

The agent receives PDB source annotations when present, even with no selection. Local file paths, project labels and full coordinates are excluded from the model context. With the offline guide, try “Select H:100,L:31” or “Highlight ligand contacts”. The contact command selects protein residues within 4 Å and lists the closest occupied heavy-atom distances. Specify the component with a command such as “ligand-contacts A:901” when several are present. An automatic choice uses a selected ligand, the sole component with at least eight heavy atoms, or the only nonwater component. Check the reported identity. A cofactor may meet this criterion too.

**Chat** only explains. In Agent mode each run displays its steps and can be stopped with **Stop** or **Esc**. Uncheck automatic execution to review each suggested command. Designer sends the configured provider a catalog of available commands, their arguments, the current selection and a limited view of the workspace. Providers can request another decision after a step. A single request allows up to twelve decisions or twenty actions. The offline guide recognizes specific command names and short sequences. Free-form planning requires a configured model.

**Full access** is off by default. Enable it under **Agent** for the current tab and provider to let the agent apply structural edits and submit jobs without a review prompt. New Designer jobs start on the configured computers subject to queue availability. Try “scheduler then queue inspection” with the offline guide. Turn off Full access to restore review. Switching to Chat, turning off automatic steps or restarting Designer also resets access for this conversation.

Use **Undo edit** below a completed step to return to the preceding revision, or **Ctrl+Z** for the most recent edit. **Show job** opens Scheduler. **Cancel job** stops a newly submitted task where possible and keeps existing output. It cannot recover spent compute. Stopping the agent ends its remaining steps. Previously submitted calculations continue. An existing task match or a submission from an older Scheduler without ownership information only gets a link. Colab launches, file writes and account operations still require user interaction.

Click empty space in the 3D view to deselect. **Ctrl+A** selects every residue and particle in the current tab, including hidden sites, without changing visibility. Inside a text field it selects the text.

**PDB browser.** Open **+ → Fetch from PDB** to browse the experimental archive directly. **PDB** and **File → Browse PDB & peptide database** open the same browser on suggestions. Use **From this project** and **Find related entries** to follow available UniProt accessions, genes or component IDs. The archive uses the [RCSB Search API](https://search.rcsb.org/) and [RCSB Data API](https://data.rcsb.org/). Click Search with an empty query for the full list. Filter by method, resolution, organism, chain count or entry size.

Archive browsing works without Scheduler. Public searches send the chosen terms and filters to RCSB. Assembly thumbnails and coordinate previews request an entry by ID. Metadata may be available for structures that Designer cannot open. Direct coordinate import supports compatible proteins up to 100,000 atoms and a 12 MB download limit. When a legacy PDB file is unavailable the browser can try mmCIF. An archive assembly image and a trace of the first deposited model can show different structures.

Run `npm run proof -- --workspace` from the source directory. Repeat with `--background`, `--scaffold`, `--full-access`, `--auto-agent`, `--hitman`, `--project-table`, `--pdb-live` or `--molecules` to test the other workflows. Only the archive check requires internet access among the new tests. The Scheduler check uses an isolated copy of a configured installation. Model adapter tests use simulated responses.

## New in 0.20.0 · Easy-Scaffold and Google sign-in

Open **Tools → Easy-Scaffold** or press **Ctrl+Shift+K**. Try the example on Ubiquitin. Edit the target volumes over the amino-acid grid, generate connected layouts and inspect which targets each layout reaches. Save the sketch next to the matching project. **Export check** creates a small report for Investigator 0.7.0. The editor checks spatial requirements. The requested chemistry and flexibility are annotations. [Controls, scoring, reproducibility and development stages](EASY-SCAFFOLD.md)

![A four-region Easy-Scaffold layout above a locked model of ubiquitin](scaffold-example.png)

**Google account setup.** Open **Cancer Hitman → Settings → Provider**. Choose **Google Antigravity · Google account**, click **Sign in with Google**, finish in your browser and return to **Save settings**. The [official CLI](https://antigravity.google/docs/install/) handles authentication. If needed, use `winget install --id Google.AntigravityCLI --exact --source winget --scope user`. The Windows release was checked against CLI 1.6.4. Choose a personal plan for the [individual free allowance](https://antigravity.google/pricing). Quotas and account eligibility are controlled by Google.

**Release checks.** Run `node check-layout.mjs` for the portable example. Use `npm run proof -- --scaffold` to exercise the editor in a disposable profile. The [overlay regression](pose-transfer/README.md) measures alignment error in three pairs of structures using known coordinates. The study does not test pose prediction.

## 0.19.0 · Work directly from a selection

Right-click a residue in the viewport or sequence. **Ctrl+K** opens the tool finder. **Shift+F10** works from a focused site. The first suggestions depend on the site, chain roles and available angles. Try a ligand, a CDR, a single residue and a multiple selection. Right-drag still pans. Long-running tools open their usual review screens for Compute Scheduler.

Choose **Conformation** to compare a proposed angle with the original. Drag the slider or select a preset for an available χ1, φ, ψ or ω angle. The selected preview is teal and the original is amber. The viewer keeps the original 5 Å neighborhood in view. Statistics cover the full structure, including atoms outside the view. **Apply** records one undoable edit. **Reset** restores the original angle. **Cancel** or Escape discards the preview. This is a geometry edit without energy relaxation.

![Conformation preview with the selected side chain in teal and the original in amber](cad-preview.png)

### Cancer Hitman

Click **Agent** in the upper right, press **Ctrl+Shift+H** or choose **Ask Cancer Hitman** in the tool finder. Choose Chat for explanations or Agent to perform steps. A changed selection or revision invalidates older commands.

Use the settings icon to choose a provider. The initial **Offline guide** matches requests to built-in tools without using a language model or internet connection.

| Provider | Setup |
| --- | --- |
| [Antigravity](https://antigravity.google/docs/cli/headless/) | Google account sign-in through the CLI. Model ID is optional. The adapter uses a temporary folder and plan mode, requests a sandbox and denies tool access. Antigravity may retain service history under your account. |
| [Ollama](https://docs.ollama.com/api/chat) | Start the local server and install a chat model. Use **Find models** to choose a downloaded model on 127.0.0.1 port 11434. Cloud-tagged models and entries with a remote host or model are excluded. |
| [Gemini](https://ai.google.dev/gemini-api/docs/pricing) | Enter the API key and a model ID, save, then reopen settings to list available models. Free access and quotas depend on the model and account. A billed project can incur charges. Select Offline guide to remove a saved key. |
| [Codex](https://developers.openai.com/codex/cli/reference) | Install and sign in to the CLI. Use **Check Codex CLI** to verify executable discovery. Leave the model empty to use the CLI default. The adapter uses a temporary directory, ephemeral session and read-only sandbox with shell and plugins disabled. |

Designer keeps messages in memory per document, provider and model. External services may have their own retention policies. **Send** passes the last 20 messages at most, the current selection, revision, chain identifiers, counts, view state and compatible commands to the selected provider. In Agent mode it also shares eligible control labels, options, numeric or selected values and step results. Prompts may contain anything you type. Keep identifying and confidential information out of them. Designer does not attach coordinates, files, raw study data or local paths. Gemini credentials are encrypted through Electron safeStorage. Investigator opens the tab with a fixed launch flag and supplies no case data.

![Agent mode with an action for the current selection](hitman.png)

### Plugins

Go to **Cancer Hitman → Settings → Plugins** and install the [Site review example](examples/site-review.psplugin). Its commands appear in the tool finder and Agent when the selection supports every step. Export a template to edit the JSON. Version 1 accepts a unique lowercase ID, name, description and up to 20 commands. Give each command an ID, label, condition and 1–5 distinct built-in tool IDs. Conditions are `any`, `selection`, `protein`, `antibody`, `ligand` and `multiple`. See the [catalog](cad-model.js) for tool IDs. Put actions that open a dialog or change selection last. Files under 32 KB are reviewed at import. Commands cannot include executable code or arbitrary parameters. You can disable or remove an installed plugin at any time.

### Check the results

**Tools → Evaluate predictions → Side chains** shows the [192-site editor check](external-study/README.md). Inspect a structure or export the full results. **Export for Investigator** writes the grouped recovery table for **Check predictions** in Investigator 0.6.0. The baseline is fixed at 55%. The test cannot establish case-specific probabilities or therapeutic activity.

![Per-site experimental and recovered side-chain angles](side-chain-recovery.png)

**SSH repeat** shows the [second time-matched run](cpu-study/remote-comparison.json). In **Research Campaigns**, start with an empty plan and choose **CPU check** to prepare a full validation run followed by an installation check. The [portable example](examples/cpu-validation.pscampaign) starts on the local CPU. Allow a configured SSH worker and edit both destinations to move the calculation there. Review before launch.

Run `node external-study/check.mjs` to reproduce the editor check. From source, use `npm run proof -- --cad`, `--hitman`, `--evidence` and `--plans` as separate desktop tests. The latter two use a configured sibling Scheduler. The assistant test uses the offline guide. Provider adapters use mock responses in the unit suite.

## 0.18.0 · Evaluate predictions

Open **Tools → Evaluate predictions** or press **Ctrl+Shift+E**. The two structural studies are available offline. **Run in Scheduler** submits a new CPU task after you review the protocol and destination. Check **Queue** for progress. **Refresh** updates the list of completed reports. Use **Export all cases** to retain misses and failed calculations.

![Results from masked loops at equal CPU budgets](evidence-review.png)

**Long loops.** Each method received six seconds of process CPU per seed. The nine structures were used in an earlier study. Both methods produced selections for six cases. Long loop reduced median paired error by 1.91 Å, but the grouped 95% interval for Long loop minus Guided was −5.91 to +1.72 Å. Neither method selected a model within 2 Å. The view separates agreement between seeds from observed accuracy and confidence estimated from other groups. The confidence estimates are exploratory. See [methods, uncertainty and failures](cpu-study/README.md).

**Complexes.** On three previously unused complexes the workflow checks light-chain placement, antigen docking, local side-chain packing and ligand redocking. It tests recovery from a perturbation or a known site. Several trials share the same structure. The [full protocol](independent-study/README.md) explains the thresholds and retains the first failed integration attempt.

### Compare assay replicates with predictions

1. In **Assay comparison**, export the template or choose **Use example**. Include every planned case, even when no prediction was returned. Give related cases the same group label. Use one row per combination of series, condition and endpoint. Use **model** or **simulation** for kind, **measured** or **synthetic** for the expected source, and **ok** or **failed** for status. A failure requires a reason and a blank value.
2. Select **Freeze panel** before attaching the reviewed CSV from Investigator 0.5.0. For the tutorial, choose **Attach example assays**. The example has two comparable predictions, three held for measurement quality and one failed calculation.
3. Inspect individual readings. Series, condition and endpoint must match exactly. Keep measured and synthetic references separate. Concentrations normalize to nM. Percentages remain separate. One censored, incompatible or below-limit reading holds the entire series. Fewer than two distinct replicate IDs also holds it.
4. Signed error is prediction minus replicate mean. Mean absolute error gives each eligible related group equal weight within a prediction type, endpoint, condition and unit. Group counts and exclusions accompany each summary. Inspect the denominator before interpreting it.
5. **Save review** writes a local .psevidence file containing the input tables and checksums. **Open review** verifies both inputs and recalculates results. A checksum detects an accidental edit. It cannot prove when a study was planned or authenticate an experiment. Use de-identified data. **Export comparison** includes held, failed and unmatched cases.

![Synthetic assay results and reasons for exclusions](assay-comparison.png)

Affinity ranking remains disabled. These tests measure geometry or agreement with the supplied table. They cannot establish binding affinity or clinical benefit. Run `npm run proof -- --evidence` for an isolated desktop check with the matching Scheduler.

## 0.17.1 · Plan a series of tasks

Open **Investigator → Campaigns** or press **Ctrl+Shift+G**. Campaigns use the selected compute workspace.

1. Name the campaign and enter the maximum planned compute hours and storage in MB. Local execution is selected initially. Allow only the destinations you intend to use. **Automatic** permits every eligible enabled worker, including configured SSH computers.
2. Choose **Add stage**. Select a task, fill in its normal Scheduler form, and choose the worker. Adjust the starting estimates for your system. They are planning allowances, not measured speeds or hard runtime limits.
3. Add another stage. Check **Wait for** to order independent inputs. To use a result directly, choose **Use an earlier stage** beside a file, folder or structure field. For example, a distance analysis can use an earlier dynamics output folder. File fields need the relative filename inside that folder. Input references automatically add a prerequisite.
4. Choose when each stage can release its dependents. **Verify output files** checks their integrity. **Verify, then wait for approval** lets you examine results in **Runs → Output** before continuing. **Task completion only** skips the archive checksum gate. Integrity checks cannot establish scientific validity.
5. **Save draft** stores an editable copy. **Review plan** checks budgets, task definitions and available inputs. Review all destinations and settings before you check the confirmation box and start the campaign. **Runs** shows the worker, reason for any delay and checkpoint for each stage. Use **Pause campaign** to hold upcoming stages and allow a running simulation to checkpoint. Non-pausable tasks finish first.

![Two completed inspections in Investigator above the active Designer model](research-campaigns.png)

**Export** writes a version 1 .pscampaign file with settings and paths. It does not package data. Inspect it before sharing. After import, replace local paths and unavailable destinations before launching. **Use as new plan** copies a run without altering its history. Launching a plan submits work to the Scheduler. Closing Designer leaves the Scheduler in control.

## Browse peptide and protein structures

Open **File → Browse PDB & peptide database** (Ctrl+Shift+B), use the PDB toolbar button or browse from a task input. The suite engine includes seven offline suggestions. Four examples remain available without an engine. Filter by molecule type, experiment, polymer chain count or resolution. Use the arrow keys to compare entries. **Search RCSB** sends a query to the public Protein Data Bank. Use **Load preview** for an archive result.

![Antibody examples filtered in the peptide browser with a rotatable chain preview](molecule-browser.png)

The preview traces the first model’s alpha carbons. **Open in new tab** opens a supported structure in Designer. **Use structure** selects it for a Scheduler task. Check ligands, missing residues and the assembly before preparing a calculation. See [example sources and citations](https://github.com/dave-arata/peptide-studio-compute-scheduler/blob/main/molecule-examples/README.md).

For an isolated desktop check, run `npm run proof -- --plans` and `npm run proof -- --molecules`. Both use a configured sibling Scheduler folder named `scheduler-public`, or the path in `DESIGNER_TEST_SCHEDULER`.

## 0.17.0 · Follow an observation to a residue

1. In **Investigator 0.4 → Projects**, pin an observation and select **Link to Designer**. Supply the accession and version, isoform, protein sequence and one-based position from a verified source. Review the transfer. A gene name or genomic allele by itself is insufficient to infer a protein site.
2. In Designer choose an open tab or **Locate structure or project**. Select the chain, author number and insertion code explicitly. Check the source annotation, type the isoform and choose **Open mapped copy**. The original stays unchanged. **View residue** focuses the copy.
3. To calculate contacts, choose the radius and CPU worker. Inspect **Review Scheduler inputs** before **Queue held inspection**. Local CPU is the default. Automatic and SSH routing can send coordinates to a configured worker. Choose **Show Scheduler**, release the job, then use the **Investigator link** button in the structure panel and **Refresh**. The report retains contacts on neighboring chains. Exact-site history uses the recorded task ID.
4. **Review the return fields → Send to Investigator** transfers only the displayed identifiers, digests, site and optional task ID. Investigator reopens the pin for review. An ID can point to a held or incomplete task. The calculation and status stay in Scheduler.

![Choosing a residue when two chains match the same sequence](observation-review.png)

### Mapping limits and portability

The shorter of the supplied protein and a continuous observed chain segment must match exactly within the longer. Short and repeated matches may be ambiguous. The selected site needs a complete backbone and a unique PDB-compatible address. Sequence identity alone cannot distinguish isoforms with identical segments. The operator verifies the source accession and isoform. No transcript inference, gapped alignment or automatic mutation is performed.

Save the mapped copy as a Designer project. **File → Observation link** (Ctrl+Shift+O) can export a .pslink containing the full reference sequence, site, lineage digest, revision, radius and optional task ID. The link excludes coordinates, paths, notes and sample tables. Use **Open** to reopen the link, then locate the saved project if necessary. Edited coordinates or an unrelated project revision require the original saved revision. The task ID will only resolve against its original Scheduler database. Back up the Investigator project after sending the reference.

Reference and return transfers use short-lived files in the local user profile. The launch argument contains a random one-time ID. Checksums detect changed content. They do not authenticate a file's author. Use trusted, deidentified research inputs.

### Reproduce the desktop check

Run the following in the Designer checkout with its dependencies and a configured sibling Scheduler. Set DESIGNER_TEST_SCHEDULER to the checkout path if necessary. The test creates a disposable local queue, reviews an ambiguous two-chain fixture and checks the site, contacts, task identity, changed-sequence rejection and reconnection.

~~~powershell
npm.cmd test
.\node_modules\.bin\electron.cmd . --proof --observation
~~~

## 0.16.0 · Reconstruct long CDR-H3 loops

**Tools → Predict loop conformations** now selects **Long-loop** for eligible 12–18 residue loops. It uses the fixed anchors to guide part of the search and keeps a more varied set of backbones. The method needs Cys and Trp anchor atoms with a Cα separation of 4.5–7.5 Å and a defined orientation. The setup window explains why Guided is used if an anchor fails these checks. Choose the earlier methods to repeat older jobs.

![Comparing the closest retained and first-ranked models for nine H3 sequences](loop-sampling-study.png)

Expand **Long CDR-H3 · Guided vs Long-loop** and click a structure to open its test settings. On nine new structures, median Cα RMSD fell from 3.60 to 2.60 Å for the closest retained model and from 5.15 to 4.28 Å for the first pick. All four unbound first picks improved. Three of the five bound first picks got worse. Both paired intervals include zero and neither method recovered any loop within 2 Å. On 9PIW a retained model missed by 3.23 Å while the top pick missed by 17.27 Å. Inspect alternatives before adopting a model.

[Results, CPU times and reproducible test](examples/sampling-validation.md) · [Sample structures and provenance](examples/sampling-panel/README.md) · [Matching Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler)

## Choose among CDR-H3 models · 0.15.0

![The first model in the pooled ranking compared with the original first choice](loop-ranked.png)

**Tools → Predict loop conformations** (Ctrl+Shift+L) now lets you rank all the retained models together. With three seeds and five models per seed, the first choice can come from anywhere in the 15 models. The worker considers protein contacts, geometry, clashes and how closely other runs reproduce each backbone.

**Results on nine new 15–18 residue loops.** In the primary comparison, median Cα error fell from 4.45 to 4.26 Å. Mean error rose from 5.14 to 5.38 Å. Four cases improved, one tied and four worsened. Two additional seed groups gave lower median errors with the new ranking. All three paired intervals include zero. [See the full comparison, including the unbound Fabs and cases where ranking failed](examples/rank-validation.md).

### Predict and review a loop

**Earlier sampler test (0.14).** On seven then-unused H3 sequences, the median Cα error of the first-ranked model fell from 6.55 Å with Classic to 4.84 Å with Guided. Five improved, one tied and the 16-residue loop got worse. The paired 95% bootstrap interval includes zero. Long loops still need scrutiny. [See every result, limitations and reproduction steps](examples/h3-validation.md).

1. Open the D1.3 Fab example. Press **Ctrl+Shift+L** and choose **CDR-H3**, or click **Predict** next to heavy-chain CDR3. You can also use **Tools → Predict loop conformations** with 2–18 consecutive internal residues selected. **Antibody workbench → Predict on edited copy** carries a proposed sequence and the chosen CDR interval to a separate tab before modeling.
2. **Long-loop** is preselected when the anchor and length checks pass. Other segments of nine residues or longer start in **Guided**. Start with three independent seeds, 128 starts and five models per run, beginning with seed 13. Choose one or five seeds to change the sampling budget. **Rank models across runs** is on by default for three or five Guided or Long-loop runs. Uncheck it to reproduce the 0.14 workflow. Shorter loops start in **Classic**, the single-seed method from 0.13. Choose a local CPU, compatible SSH worker or automatic routing. Select **Queue held prediction**, then **Show in Scheduler** and release the task. New searches require the updated [Compute Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler). A different seed requests a different search.
3. When complete, choose **Review loop models** in Scheduler history. Keep the matching parent revision open. Designer finds its tab and verifies the returned models. Alternatively open the prediction tool on that revision and select the saved job.
4. Select **Top pick** (Alt+R) or **First run** (Alt+B) to compare both choices in the same camera view. **View** switches between the overall order and each seed’s original order. **Pin model** (Alt+P) keeps any candidate in orange as you inspect others. Choose **Loop only** to remove surrounding chains and see the fixed flanks.
5. Use **Alt+Left/Right** for models and **Alt+Up/Down** for views when focus is outside an input or dropdown. On a rank button use the arrow keys, Home or End. **Play** cycles through the current table.
6. Switch **Seed spread** on to see which residues vary across the first-ranked predictions. Switch it off to see shifts from the parent. Select a bar to focus that residue. Low spread means the runs agree. They can still agree on the wrong shape. Failed seeds remain visible and do not contribute to spread. **Try new seeds** prepares the next set for review without submitting it.
7. Export an image, a review CSV for all runs or a predicted PDB for the selected model. **Open model in new tab** keeps the original intact and records an undoable revision with its actual seed. Open **Long CDR-H3 · test the ranking**, choose a seed group and select a PDB to try one of the [nine experimental structures](examples/rank-panel/README.md).

The worker predicts backbone conformations on the existing sequence and packs mobile side chains together. It requires complete standard heavy atoms, fixed anchors and resolved alternate locations. Check covalent links and disulfides first. Missing segments, cis-peptide modeling and changes in length are outside this tool. The original loop is omitted from the search. Displacements to the original are computed after ranking.

**Earlier Classic results.** On the six held-out 1JHL loops, the first model was within 2 Å Cα RMSD twice. The median was 3.60 Å. Heavy CDR3 remained 6.55 Å away. These are exploratory structural hypotheses. Successful closure and a low penalty cannot establish the biological conformation. See the [full results and reproduction instructions](examples/loop-validation.md), including a separate 1BVK control.

### Pairing and germline review

![Variable-domain contacts and human framework comparison in Designer](pair-review.png)

Choose **Tools → Pairing and germline review**, or enter from the antibody workbench. Select a heavy/light pair, choose a contact cutoff and click a residue pair to locate it in the structure. Search 354 human V alleles by name. The table reports framework identity and coverage. Click a difference to locate it in the model. Blue markers identify interface positions. The comparison uses IMGT FR1–FR3 and excludes CDRs. Contacts describe the current structure. Neither they nor sequence identity can determine pairing stability or clinical immunogenicity. [Sources, release numbers and comparison details](examples/germline-panel.md).

Use `npm test` for local regression checks. To test the full desktop path with a configured Windows Scheduler, set `DESIGNER_TEST_SCHEDULER` to its root folder and run `npm run proof -- --loops`. This creates a disposable queue for the desktop test.

## Earlier 0.12.0 tools · Antibody workbench

![Two experimental Fab heavy chains aligned by framework, with four CDR1 changes selected and one parent site retained](antibody-workbench.png)

1. In the D1.3 Fab project, open **Tools → Antibody workbench**. Compare heavy chain H with HyHEL-10 in 3HFM. The orange trace is the donor backbone. The highlighted parent region follows the selected framework or complementarity-determining region (CDR). Click any region in the table or focus a parent position.
2. Change **Position labels** to Kabat while keeping **CDR boundaries** at IMGT. Position labels change only how the table reads. Changing the boundary rule recomputes the fit and clears the selection. Available definitions include IMGT, Kabat, Chothia and saved ranges. Import a structure on a second tab and apply the results of **Tools → Number antibody chains** to use your own donor.
3. Choose **CDR1 → Take loop sequence**. All five differences are selected. Clear one box to retain that parent residue in the proposed graft. A partial selection is recorded as individual edits. CDR3 in this pair has ten observed residues versus seven, so the workbench allows inspection but blocks its transfer.
4. For a humanization review, compare the light chain with chain A of 1N8Z, a humanized antibody against a different target. Choose **Framework → Take aligned changes**. Inspect the differences and uncheck positions to back-mutate to the parent. Framework edits leave the parent CDRs intact. The reference is one experimental structure. It cannot establish humanness, immunogenicity or retained binding.
5. **Export review CSV** records position pairs, labels, gaps, exclusions, displacements and per-site decisions. **Queue contact checks** saves one held CPU job for the chosen local or compatible SSH device. Release in Compute Scheduler. Open **Tools → Batch variant design** on the original revision for the results. Each substitution is assessed independently at 4 Å. The calculation cannot assess interactions between simultaneous changes or estimate affinity.
6. **Open edited copy** puts the combined changes on a separate tab, with each mutation available for undo. The backbone stays fixed. Review geometry and contacts on the combined copy, then renumber changed chains. The comparison uses measured loop shapes and does not generate or transplant new backbone coordinates.

The fit uses a single rigid transformation of at least 20 unambiguous framework Cα pairs matched by IMGT positions, including insertion codes. Identity uses paired positions. RMSD uses measurable pairs under that same transform. Unpaired sites count as gaps. Missing coordinates and incompatible boundaries can prevent sequence transfer. [Reference structures, attribution and verification](examples/antibody-references.md).

To repeat the offline example checks, run `python fab_domains.py` and `npm test`. With a configured sibling Scheduler, `npm run proof -- --fab` also checks the Electron controls, a disposable CPU job, result readback and project replay.

## Earlier 0.11.0 tools

### Compare a batch of single substitutions

1. Open the **D1.3 Fab** example. Keep H Asp100 selected and choose **Tools → Batch variant design**. Use **Use selection** to start from a selection in the project, or check individual sites in the list. Other residues stay fixed.
2. Choose replacement amino acids or **Ala scan**. The preview skips unchanged substitutions and reports how many variants, fixed sites and atom-pair checks the batch involves. It estimates work in comparisons. Runtime depends on structure size, processor and queue load.
3. Choose a 2–8 Å contact cutoff. Choose a local or compatible SSH CPU, or let Scheduler select one. **Queue held batch** freezes a copy of the parent and all requested changes. Release the single job in [Compute Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler).
4. Select a result row to see the site with its parent overlay and contacts. Choose a neighbor to highlight it. Export results as CSV, save the viewport as PNG or use **Open variant in new tab** for a separate, undoable project.

![Comparing Ser and Asp at antibody heavy chain site 100, with contact changes and the parent structure](batch-variants.png)

Each batch contains up to 384 independent single changes. Designer uses one initial side-chain placement with the backbone fixed. The worker checks side-chain heavy atoms against the rest of the structure. A gained or lost contact means a residue crossed the selected distance cutoff. Clashes count atom pairs strictly closer than 2 Å. Glycine lacks side-chain heavy atoms. A contact count gives no estimate of stability, affinity or activity.

### Diagnose a docking failure

Choose **Tools → Experimental pose recovery → CDK2**. Expand **Why did CDK2 miss?** to compare the original search with two paired controls for the selected receptor, ligand and seed. Click a closest pose to overlay it on the experimental coordinates. **Original rank 1** restores the leading result. **All controls CSV** exports the paired measurements. The reference stays fixed in the protein frame.

The first eight searches all ranked a nearly reversed ligand first. Increasing search effort from 2 to 8 found a pose within 2 Å in **7 of 8** searches. None ranked first. The case with 1E1V as both receptor and ligand source and seed 127 recovered the reference within 1.10 Å at rank 8. Although broader sampling helped, the score still favored the reversed geometry. The [control report](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks/cdk2/diagnosis) documents the starting-shape and local-refinement tests. These retrospective controls reuse two related ligands and do not validate compound ranking.

### Connect with Investigator

**File → Open Investigator** launches the optional local Investigator 0.7.0 desktop app (older versions can still open peptide drafts) when installed. Its peptide drafts open as new, idealized Designer tabs. Only the standard one-letter sequence crosses over. No case details, images or requests travel with it. The transfer does not submit a calculation.

## Earlier 0.10.0 tools

### Inspect a molecular surface

Open the **D1.3 Fab** example. Turn on **Surface** in the Structure pane and choose **Hydrophobicity** to find patches of polar and hydrophobic residues. Change opacity to see the backbone underneath. Pick a surface atom to find its residue in the sequence, or turn off picking to work through the surface. Save a view to recall these settings later.

![The Fab example with its surface colored by residue class](surface.png)

The preview runs locally. Set the probe to 0 Å for van der Waals spheres or 1.4 Å for the envelope traced by the center of a water-sized probe. This representation can include enclosed cavities. It does not compute the solvent-excluded surface. Switch between visible atoms, protein and the current selection. The preview limit is 25,000 visible, occupied heavy atoms outside water. Hide a chain or isolate a site for larger structures.

Choose **Calculate area** or **Compare → Solvent-accessible area**. Select **Queue held task** to submit the full saved coordinate snapshot, including hidden chains, to [Compute Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler). Choose automatic placement, the local CPU or a compatible SSH computer. Release the held job in Scheduler. Open the resulting table to focus on a residue, sort by exposure, select sites that lose at least 1 Å² to other chains or export CSV. Results stay with the submitted revision.

The reported burial sums the loss of accessible area on **both** faces of each interface relative to the same chains in isolation. Ligands use their PDB chain ID. On the bundled 1FDL snapshot with a 1.4 Å probe and 960 points per atom, the measured area was 25,090.5 Å². An independent MDTraj calculation with matching radii gave 25,095.7 Å². This checks numerical agreement on one structure. Exposure alone does not establish an interaction energy.

### Compare receptor structures

Open aligned receptor tabs and run **Docking → Dock → Include other receptor tabs**. On a finished result choose **Poses → Compare receptor tabs**. Switch seeds, select a receptor, overlay poses or export the full comparison CSV. Each row uses the same ligand, search settings and engine versions. A skipped tab shows the reason.

![Two synthetic test receptors compared for a single ligand and seed](receptor-comparison.png)

With a supplied 3D reference, **Hit** gives the first rank within 2 Å symmetry-aware heavy-atom RMSD. **Clear** also requires zero ligand–receptor heavy-atom pairs closer than 2 Å. The count uses the moved receptor atoms for flexible poses. Missing measurements in older jobs appear as unavailable.

**Tools → Experimental pose recovery** now includes [a second panel on CDK2](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks/cdk2) alongside BRD4. Across eight CDK2 searches, none of the 69 poses met the 2 Å criterion. Even the closest pose missed by 0.55 Å. All 69 had zero severe close contacts. A clash check by itself would have missed every failure. The comparison keeps compound affinity ranking disabled.

## Earlier 0.9.0 tools

- **Docking → Dock → Flexible side chains** lets Vina rotate up to four supported side chains. Include each complete side chain and its Cα in the search box. Review moved atoms and ordered or symmetry-aware reference RMSD in **Poses**. Flexible complexes open with the selected heavy-atom receptor. The rest of the protein stays fixed.
- **Include other receptor tabs** queues a separate held task per ligand and pre-aligned receptor. The same box is used throughout. At least three matching Cα positions and 80% of local sites must match with at most 3 Å RMS displacement. Check the alignment yourself. Review results on their original tabs.
- **Tools → Protein partner docking** moves one group of chains relative to another. For the D1.3 Fab example, keep H and L fixed and move antigen Y. Use local refinement for an existing complex, site-guided docking with selected patches on both partners, or perturbation recovery to test a known pose. To start from two files, open both tabs and choose **Combine two open tabs**. Review omitted components and reassigned chain IDs. Each group stays rigid. A high geometric score can still accompany clashes or violated restraints.
- **Tools → Experimental pose recovery** shows the BRD4 X-ray references, 146 computed poses and scores. Compare all five leading poses and both seeds. A replay opens a fresh input for review and does not automatically submit work. [Experimental data, methods and scripts](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks)
- **Edit structure → Bridge internal edit** rebuilds the edited region between fixed flanks. Check geometry and clashes after closure. The original edit method remains available.
- **Protein preparation** adds a CHARMM36 ADP³⁻ preset alongside ATP⁴⁻. Supply one fully occupied heavy-atom nucleotide, with at most one nonbonded magnesium ion. Review new and lost oxygen neighbors and any blocked coordination checks. Arbitrary ligands still need separate parameters.
- Variant comparisons show approximate 95% Welch intervals for differences in independent replica means. The calculation rounds degrees of freedom down, uses at least two runs per group and omits intervals with no observed variation or repeated sources. It cannot establish independence or convergence.

## Try the three starting projects

Open **Peptide Studio - Designer**, **Peptide Studio - Investigator** or **Peptide Studio Compute Scheduler** from the desktop or Start menu. They share a single process and workspace.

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
3. **Tools → Number antibody chains** queues [ANARCII](https://github.com/oxpig/ANARCII) on the local CPU. Inspect the IMGT, Kabat and Chothia position table, export CSV, then apply the selected assignments. [IMGT regions](https://www.imgt.org/IMGTScientificChart/Numbering/IMGTIGVLsuperfamily.html) are the default. Choose IMGT, Kabat, Chothia or manual CDR boundaries separately from the displayed column. Check missing residues, chain breaks and insertions before accepting. This tool operates on observed sequences with 70–1,500 standard residues per chain. Run numbering again after changing a sequence. The examples cover three Fabs, a single-domain antibody and two negative controls.
4. **Tools → Peptide chemistry** supports L-to-D inversion at suitable sites, N-terminal acetylation and C-terminal amidation on generated chains, disulfide formation and head-to-tail closure. The closure tools require compatible prepositioned atoms. They do not generate a loop or pull the termini together. Use a native project for modified residues and review exported PDB connectivity independently.

## Edit a structure or sequence

![An insertion preview with the original structure overlaid and the new sequence highlighted](edit-sequence.png)

Choose **Tools → Edit structure and sequence**. Select a chain and an operation. Use **Protect during this edit** to hold a selection fixed. **Preview** shows the proposed structure alongside a before-and-after geometry count. Rotate the model, toggle the original overlay, and read the changed sites and warnings. Changing the inputs invalidates the preview. **Apply revision** adds one reversible step to the project.

| Operation | How to use it | What changes |
| --- | --- | --- |
| Replace | Choose the first observed position and the number to remove. Paste one-letter codes or a single FASTA record. | Equal-length replacements keep the backbone and rebuild affected side chains. |
| Extend or trim | Remove zero residues at position 1 or End to extend. Leave the inserted sequence empty to trim one end. | The retained fold stays in place. An extension uses a terminal backbone frame. A C-terminal extension removes the previous OXT. Check the new junction and both ends. |
| Internal insertion or deletion | Pick an internal position and enter the remove count and replacement. | A change in length **rebuilds the entire selected chain** using the chosen idealized backbone. Existing residue numbers are preserved where possible. An insertion may receive letter codes. |
| Split or join | Split before the chosen position into a new chain ID. For a join, choose which chain to append. | Splitting preserves coordinates and leaves the new ends adjacent. Joining rebuilds an idealized chain and renumbers the appended residues. Recheck annotations and saved selections. |
| Move / rotate | Choose a whole chain, structure or selection. Enter XYZ rotation in degrees and translation in Å. | Rotations are about the centroid in X, Y, Z order, followed by translation. A move that cuts through a bond is blocked. |
| Edit torsion | Choose an available φ, ψ, ω or χ angle and set a target in degrees. | The connected atoms rotate together. Rings or external links can prevent an edit. |

Length changes and chain reassembly invalidate affected positional annotations. Renumber antibody chains before relying on CDR ranges again. Rebuilds are starting models. They do not model loop closure or recover the native fold.

### Review and repair geometry

Open **Review → Repair geometry** or **Tools → Repair geometry**. Choose a region, then preview a specific combination of repairs. The editor can select a major alternate, restore a carbonyl oxygen from local geometry, add terminal OXT, rebuild a partial side chain from the backbone and try alternative side-chain orientations to reduce clashes. Rebuilding a partial side chain replaces its existing side-chain atoms. Check the serials of any discarded alternates. The preview flags linked or incomplete sites it cannot repair. Re-run **Review** after applying a change.

The geometry report includes N–Cα–C, peptide ω, φ/ψ and χ1 screening. Its broad windows can flag real cis bonds or unusual conformations and miss other issues. These are screening rules without residue-specific probability estimates. The optional trans repair only proposes setting bonds with 120° ≤ |ω| < 150° to 180°. This rotates the connected downstream segment. Protected regions, out-of-scope residues and links can block it. Check the overlay and send force-field relaxation or dynamics to Scheduler when appropriate.

## Inspect a binding site and dock a small molecule

Open a protein and click **Docking** in the toolbar. To explore cavities without a ligand, choose **Tools → Find binding pockets**. File import, the pocket search, contact inspection and figure export run locally without a Scheduler. Docking requires the matching Compute Scheduler and its optional Vina installation.

### 1. Choose a ligand

Use **Import SDF / MOL** for MDL V2000 records, or open the file from the File menu with a protein project active. Multi-record SDF files populate a project library. Save the project to retain the library and named sites. The project limits are 256 ligands, about 8 MB of ligand text and 64 named boxes. V3000, query features and radicals are unsupported.

Check bond orders, charge, stereochemistry and protonation. A molecule inferred from a PDB can guide site selection, but docking needs a reviewed chemical record. Use **Export SDF** to retain chemical properties. A PDB export alone cannot preserve the complete ligand record. Centering a preview translates the molecule for inspection. **Apply as a revision** adds or replaces a 3D molecule and can be undone. A translated preview is not a reference structure.

### 2. Define the binding site

![Geometric pocket search and lining residues in ubiquitin](pockets.png)

Click a receptor atom, fit the box to selected residues, a saved selection or a ligand, enter coordinates directly, or choose **Find pockets**. Switch between the whole receptor, pocket sticks and spheres. All coordinates are in Å. Enter the full lengths of the three sides, each 4–60 Å with a total volume up to 64,000 Å³. Save the site with its receptor chains. Check the box again if the structure moves.

The search samples space around the protein and looks along 26 directions for protein within 10 Å. At least 14 directions and three opposing pairs must be blocked. It joins neighboring grid points sharing a face within 9 Å of a peak. A suggestion needs at least five points, 12 Å³ and three lining residues. Up to 16 regions appear in order of volume multiplied by the fraction of blocked directions. The dots sample the suggested region.

**Measure space** estimates the volume within the entire box where the center of a 1.4 Å probe fits. This can include exposed solvent and sealed cavities. The estimate depends on grid spacing, orientation and receptor selection. Pocket volume alone cannot establish that a ligand can enter or bind. The contact table shows the closest heavy-atom pair per residue. An N/O pair at 2.3–3.5 Å is a polar candidate. Distances below 2 Å flag possible overlaps. Review the actual chemistry and angles before assigning hydrogen bonds.

### 3. Prepare the receptor

Choose the protein chains in **Receptor**. Check the excluded components and the number of atoms inside the box. Resolve incomplete residues, ambiguous positions and broken links before submission. **Export receptor PDB** saves the selected heavy atoms. The worker uses Meeko to prepare a protein receptor that is rigid by default, replacing input hydrogens and excluding waters, metals, cofactors and other heterogens. Avoid interpreting this model where omitted components are essential.

**Protein preparation** opens the separate dynamics workflow for the current structure. It has its own chain selection and supported components, including the specific ATP preset described below. Placing a ligand does not supply it with force-field parameters for dynamics.

### 4. Queue the search

In **Dock**, use one ligand or expand **Queue selected library records** and check up to 32 entries. Each gets a separate held task. Use a connected ligand with 2–256 atoms and at least two heavy atoms. Generate a conformer for 2D input. To compare with a supplied pose, keep its original 3D coordinates in the receptor frame and enclose all heavy atoms in the search box.

Specify one to twelve distinct positive random seeds, search effort, maximum poses per seed and score range. Choose a compatible CPU, review the inputs and queue. Open **Scheduler** and **Release** the tasks when ready. Local CPU search is supported. Installations with compatible SSH workers can also offer those CPUs. The GPU and Colab dynamics paths do not run Vina.

### 5. Review poses

![Two-seed CPU software check with synthetic ethanol in the Trp-cage example](dock-results.png)

Return to **Poses** on the same molecular revision. Select a seed and pose to see contacts. Overlay another pose or the original 3D input. The displayed RMSD compares corresponding heavy atoms in the receptor frame without alignment. A second column accounts for chemically equivalent atom mappings where supported. Vina scores are search scores in kcal/mol. They do not establish a measured affinity or clinical effect. **Reuse settings** restores the submitted box, chains and parameters for review.

Use **Open pose in new tab** to inspect the complex without changing the original tab. Check whether you want just the docked receptor chains or to retain existing components. Save poses as SDF, export scores or contacts as CSV, or save the view as PNG.

For a software check, open Trp-cage, click **Try example** in Ligands and use a 16 Å cube centered at (0, 0, 0). The synthetic ethanol example tests file handling, computation and display. Its input coordinates have no experimental binding interpretation.

## Run a calculation in Compute Scheduler

Open **Tools → Compute Scheduler**. Choose a task type and check its parameters. The included engine uses a local Python environment. Only select an external workspace whose code you trust.

| Designer option | Task in Scheduler | Result |
| --- | --- | --- |
| Structure inspection | Structure inspection | Report and contact table on the CPU |
| Number antibody chains | Antibody numbering | CPU ANARCII assignments to review, export or apply |
| Minimize in OpenMM | Side-chain minimization | CPU energy change and a side-chain coordinate preview |
| Protein preparation | Protein preparation | Solvated system, atom correspondence and preparation report |
| Molecular dynamics | Dynamics | CPU or CUDA trajectory blocks, checkpoints and run protocol |
| Analyze replicas in playback | Replica comparison | Per-residue motion, contact frequency, between-run variation and time blocks |

### Scheduler pane

Open **Scheduler** in the toolbar. The arrow in the pane header detaches it. Use **Dock** or close the detached window to return it to Designer. The detached window and docked pane share the selected queue. Closing Designer leaves the dispatcher running.

| View | What you can do |
| --- | --- |
| **Tasks** | Check the activity, GPU and availability of every configured local, SSH and optional cloud source. Select a computer to inspect a job, check its progress or open a log. |
| **Queue** | Hold or release tasks, change priority, move eligible calculations, duplicate jobs and edit unstarted standalone submissions. Show completed tasks or pause new dispatches. |
| **History** | Search by name, type, input or detail. Include events, open results, repeat a saved task, use it as a template or play a completed Designer simulation. |
| **Outputs** or **Backups** | Open the locally recorded results or checkpoints supplied by the connected Scheduler. |
| **Settings** | Test a connection, add an SSH computer, change automatic assignment and idle rules per computer, or change the installation. A Scheduler with a Colab integration also offers its account controls. |

The **ns/day** column reports simulation throughput. **Live** comes from an active calculation. **Last** is an earlier observation on that device and may reflect a different system size or simulation protocol. A dash means that no measurement is available. Inactive computers can still be reachable. SSH reachability checks run in the background while the pane is open. No notebook is allocated by opening the pane.

While the pane has focus, use Ctrl+1 for Tasks, Ctrl+4 for Queue, Ctrl+2 for History and Ctrl+3 for Outputs or Backups. Ctrl+N opens the task catalog, Ctrl+F searches History and F5 refreshes the view.

**Add task** opens the full catalog from the connected Scheduler. Select a task type, enter settings, choose a computer and optionally select **Hold until I release it**. A standalone task can start immediately. **From design** instead freezes the active molecular revision for a supported design tool. Most revision-linked tasks start **Held**. The explicit local refinement and variant model buttons start their jobs immediately. Review the source and press **Release**. **Automatic** considers compatible local and SSH computers enabled in Scheduler settings. Inspection, side-chain minimization, preparation and dynamics can use SSH. Antibody numbering requires the optional local CPU environment. A remote worker receives the necessary molecular files. Use only trusted computers and permitted structures.

For portable CUDA dynamics, choose **Fastest** to rank available GPUs by measured throughput. The dispatcher can switch an active run after two minutes when measurements predict at least a 20% gain and progress is below 95%. Without comparative timings it waits for evidence. Some installations provide relative calibration from a common workload. A manual move waits for a safe checkpoint. Subsequent frames use the saved coordinates, velocities and box with new stochastic streams. This is a continuation of one replica. Do not count the segment as independent evidence or expect bitwise agreement.

The public Scheduler supports local and SSH execution. If a configured Scheduler also offers a free Colab T4, select one CUDA replica, a 20 ps checkpoint interval and up to 25 ns of production. Confirm the launch explicitly. On an interrupted runtime, Scheduler can continue from the last verified local backup on an eligible computer after confirming shutdown. Work since that backup may be repeated. An uncertain shutdown leaves the task held.

Return to the original revision and choose **Tasks for this revision** to retrieve a job. The dialog refreshes while open. For minimization, select the original residue first. Apply coordinates or numbering only after review. A different revision has its own task history. Undoing to the original revision restores access. Identical submissions reuse the existing job. Retrying a failed, cancelled or interrupted task creates a new ID. The complete attempt history is in Scheduler.

A task freezes the PDB, full-precision site map, units, revision identity and settings under Scheduler's local `runs/studio-queue` directory. Keep this directory private. The worker checks the frozen inputs at execution. Designer verifies the returned report against the stored result digest. Changes to the live project cannot redirect results. Standalone duplicates in Scheduler are separate calculations.

### Prepare a chain or intact protein complex

1. Choose **Protein preparation**. For an interface, select **All protein chains · intact complex**. Review the PDB components and pH. A single-chain calculation omits the partners. For example, chain H alone in the Fab project keeps 218 residues and drops 343.
2. Release preparation and review the resulting map of original, missing, excluded and added atoms. All-chain mode checks chain and residue identities, backbone continuity, disulfides and interchain contacts. It retains the supplied standard protein assembly and replaces water during solvation. Resolve missing internal residues, ambiguous sites and unsupported components first. The supplied coordinate model determines which partners are present.
3. Choose **Molecular dynamics** on the same revision, scope and pH. Review the prepared system before checking the acceptance box. Select the compute source and run settings, queue dynamics and release the task. New solvent and ions are outside the protein atom map.

**Input ions.** All-chain preparation can retain nonbonded sodium and chloride. Each needs a unique, fully occupied HETATM site, matching residue, atom and element labels (NA or CL), explicit charge (1+ or 1− in magnitude and sign, written as `1+` or `1-` in the PDB) and no links or alternate positions. Scheduler validates the actual particle parameters against the Amber14 TIP3P templates after solvation. The report lists the input-to-system particle map and parameters. The protein trajectory excludes these ions. Additional salt and neutralizing ions may be added during solvation. Other metals, cofactors, ligands and coordination chemistry remain unsupported in this mode.

### Prepare an ATP complex

Choose **All chains + ATP⁴⁻ ± Mg²⁺ · CHARMM36** only when that chemical state fits the model. Supply a named protein chain or assembly, exactly one complete heavy-atom ATP, optional water and at most one fully occupied Mg²⁺. The ligand charge is fixed independently of the protein pH control. Resolve alternate locations and partial occupancies before preparation. Other ligand chemistries and covalently bound metals are outside this preset.

The preparation checks the ATP graph, ribose stereochemistry, particle charges and bonded terms, then reports Mg–O distances before and after minimization. Magnesium uses a nonbonded model. Resolved first-shell waters are retained. Loss of an input oxygen neighbor beyond 2.55 Å blocks acceptance. Review the distances and prepared structure even if this check passes. Playback and replica metrics cover mapped protein atoms only.

The test fixture in Scheduler is a small fragment derived from [PDB 1HCK](https://www.rcsb.org/structure/1HCK) with artificial termini and a modeled fully occupied Mg site. The heavy-atom graph follows the [ATP chemical component](https://www.rcsb.org/ligand/ATP). This exercise checks the handoff and preparation of this preset. It cannot establish metal-binding accuracy or affinity.

### Replay a simulation

![Trajectory playback at 2 ps with the original structure in orange and the Scheduler docked at right](playback.png)

Open **Scheduler → History** and choose a completed Designer dynamics job. Start playback, select a replica and use the slider, step controls or playback speed to inspect the run. Frame zero represents the minimized system. The reference overlay shows the submitted revision. Alignment removes rigid-body motion from the displayed frame. Disable alignment to see recorded coordinates. Click an atom to follow its displacement, then Shift-click a second atom to track separation. Save a PNG or close playback to return to editing.

The viewer reads bounded pages from the local trajectory, validates the system and timeline, and displays up to 48,000 matched heavy atoms. Solvent, added hydrogens and unmapped sites are excluded. A coordinate difference reports geometry only. Neither the overlay nor the short workflow test establishes convergence, affinity or clinical activity.

The topology gate checks atom identities, residue order, backbone continuity and file integrity. It blocks unsupported changes, explicit links or modifications, ambiguous protein sites and unexpected heavy-atom changes. A terminal oxygen and regenerated hydrogens can be accepted. This check cannot establish correct protonation, stereochemistry or model suitability. Review the prepared coordinates independently. Zero equilibration is for testing the workflow only.

### Compare replicas

![Replica analysis for a four-residue software test](replica-table.png)

1. Open a completed Designer dynamics job and choose **Analyze replicas**. Select a region to measure and at least three non-collinear Cα positions for alignment. Pick sites in playback, use a saved selection from an open project or enter positions such as `A:12,B:17A`. Selections use author identifiers, so confirm equivalence before comparing variants.
2. Leave **Contact with** empty to measure motion alone. Otherwise choose partner sites. **All residues** excludes partners. Explicit measurement and partner sets must be disjoint.
3. Set the replica numbers, discard time, inclusive end time and sampling stride. Times start at production. The first saved frame strictly after the discard time is included. Each contiguous block needs at least two sampled frames.
4. Choose a local or SSH CPU, or let Scheduler assign one automatically. **Queue analysis** creates a held task. **Show in Scheduler → Release** starts it. SSH sends the selected trajectory blocks and reference data to the chosen computer. For a locally completed or synchronized cloud trajectory, the analysis runs on CPU.
5. Choose **View comparison** in Scheduler history. Switch between the mean, a replica and its blocks. Select a row to locate the residue in playback. **Open CSV folder** leads to `replicas.csv` and `design-result.json`, with settings, counts, units, sampling times and trajectory fingerprint. **Reuse settings** starts another comparison on this trajectory.

![Mean Cα fluctuation mapped onto a short playback fixture](fluctuation-map.png)

**Map RMSF** and **Map contacts** color the protein in playback. The legend identifies the chosen scope. A map stays fixed while the conformation changes. RMSF uses a common scale across all replicas and blocks in that comparison. Contact occupancy spans 0–100%. Gray marks unmeasured sites. Click an atom for its residue value or choose **Clear map** to restore normal colors.

**How to interpret the table.** Each sampled frame is rigidly fitted to the submitted structure. Cα RMSF is the square root of the mean squared displacement from that site's own average over the chosen replica or block. A site scores one contact per frame if any mapped heavy atom is within the inclusive cutoff of any partner heavy atom. Recorded coordinates are used directly. Check periodic image separation and neighboring covalent contacts.

The mean weights each selected replica equally. The sample SD measures between-replica variation and is unavailable for one run. Contact SD is in percentage points. Blocks from the same run can be correlated. Short blocks, few replicas and the tiny demonstration above cannot establish convergence or binding affinity.

### Check sampling, explore conformations and compare variants

**Sampling** shows estimated effective sample size (ESS) within a replica, classical split R̂ across replicas and the change in average signal between the first and last equally sized halves. Choose either Cα distance from the submitted structure or the contact indicator. These describe the underlying time series. The motion trace differs from RMSF about a replica's mean. ESS uses paired autocorrelations up to the first nonpositive pair. ESS and split R̂ need at least eight diagnostic samples per replica. R̂ also needs two replicas. A dash marks an unavailable estimate. Inspect the series and time blocks if replicas disagree or the chain centers span more than half a periodic cell. This warning does not unwrap the trajectory.

**Conformations** appears when you request 1–12 clusters before submission. It groups the fitted, measured Cα positions by deterministic k-means across replicas. Each row links to the recorded frame nearest its centroid. Check the per-replica counts and export assignments to CSV. Large analyses thin the diagnostic and clustering samples uniformly to limit memory. The displayed diagnostic spacing includes this stride. The full requested sample set still determines RMSF and contact occupancy.

![Comparison of two short peptide simulations in a disposable test queue](variants.png)

**Compare jobs** starts with the current analysis as A. Choose a second completed Designer dynamics job B and select **Find comparison**. Use matching author positions, alignment sites, partners, production times, block counts, distance cutoffs and simulation settings. If needed, queue and release a matching analysis for B. Reopen A and select B again. The table shows B minus A for each measured site, in Å for RMSF and percentage points for contact occupancy. The CSV includes means, standard deviations, individual replica values and trajectory fingerprints. Verify biological equivalence yourself when author labels coincide. Identical numbering does not imply sequence alignment. These differences are descriptive and do not establish a treatment effect.

### Engine installation

The standard suite profile includes OpenMM. For optional CPU ANARCII numbering, run `setup-numbering.ps1` from your selected compute workspace. Editing and viewing structures work offline.

### Compare an edited structure with its parent

Use **Tools → Compare structures** for a numerical comparison. Select the original input, the geometry before the last structural edit, or another open tab. Choose all chains or one chain for the fit. Matching uses the chain, author residue number and insertion code. Check that these identifiers describe corresponding sites, especially across tabs. There is no sequence alignment.

With **All chains** selected, choose a saved selection from either project to align on a discontinuous set of sites. Missing or ambiguous selected Cα positions stop the fit. The CSV records the selection name, source and fit membership.

For a local fit, select one chain and choose a custom inclusive author range, a marked CDR or a numbered variable domain or framework region. In the Fab example, **Chain H → CDR3** fits 10 Cα sites. Choose **Outside fit** to see how the rest of the structure moves after aligning those sites. The CSV keeps all shared rows and marks which ones set the fit.

The fit uses at least three non-collinear, unambiguous Cα pairs. It removes rigid translation and rotation without reflecting or editing either model. Cα RMSD summarizes only the sites used in the fit. The table gives the displacement at each matched Cα and the RMSD of shared, identically named side-chain heavy atoms for unchanged residue types. Exchanging symmetry-equivalent atom labels can raise this value. Skipped sites include positions present in only one model and ambiguous or missing Cα atoms. Contact changes count unique interchain pairs within 4 Å among shared sites. Select a site to focus it in 3D. Export the full table with the fit mask and both reference labels.

After applying antibody numbering, select a mapped residue to see its IMGT, Kabat and Chothia positions in the inspector. A sequence change clears that chain’s automatic numbering and leaves the old loop ranges marked for review. Undo restores the earlier assignment.

## Navigation

| Action | Control |
| --- | --- |
| Orbit around the pivot | Left drag in Orbit |
| Pan, zoom or fit | Right or middle drag, mouse wheel, Fit |
| Frame a site | Select and press F in the viewport, double-click the site or click Focus |
| Fly | Choose Fly, focus the viewport and drag to look. WASD or the arrow keys move relative to the camera. ↑ and ↓ move forward and back. ← and → strafe. Space rises, Ctrl descends and Shift accelerates. Adjust Speed in the flight guide. |
| Release navigation | Esc or switch keyboard focus |
| Create, open, save and save as | Ctrl+N, Ctrl+O, Ctrl+S and Ctrl+Shift+S |
| Undo, redo, find | Ctrl+Z, Ctrl+Y, Ctrl+F |
| Switch and rearrange projects | Ctrl+Tab or Ctrl+Shift+Tab, drag a tab to reorder |
| Close a project | Tab × or Ctrl+W outside focused Fly mode |

## Data and recovery

- **Open** supports PDB, ENT, a coordinate subset of PDBx/mmCIF, single-record FASTA and Designer projects. Opening a V2000 SDF or MOL adds records to the active project. **PDB** sends just the requested four-character accession to RCSB for a legacy PDB file. Local editing and viewing work offline.
- **Save** creates a version 1 `.psdesign` file containing the input, ordered edit history, history position, annotations, view, ligand library and named binding sites. The Scheduler keeps the full job outputs separately. Keep a copy when moving between releases. Changes to the appearance alone enter workspace recovery but do not set the molecular edit indicator. Use Save to keep those changes in a named project.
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

For an app-only update while a session is open, run `.\install.ps1 -NextLaunch -SkipCompute` from the Designer directory. This stages a second copy for the two shortcuts. Finish your work and exit the original session before opening it. The two copies share one profile. The command leaves the compute engine unchanged. Run `.\maintenance.ps1` to check which copy the shortcuts use.

To install the desktop suite on Windows, use 64-bit Python 3.11 with the py launcher. Close the app and run `.\install.ps1 -Launch`. The installer creates a Peptide Studio shortcut on the desktop and in the Start menu, copies the Electron app to `%LOCALAPPDATA%\Programs\Peptide Studio Designer\0.41.0` and provisions the Python engine under `%LOCALAPPDATA%\Peptide Studio\Compute`. The first installation downloads dependencies. The legacy WPF program and a separate checkout are unnecessary.

Use `-ComputeProfile Minimal` for basic inspection, `-ComputeProfile CUDA` for CUDA-enabled OpenMM or `-Docking` to add the optional Python environment. Vina must be supplied separately in the docking environment. Use `-SkipCompute` only for an editor-only installation or when the runtime is already installed. Keep previous compute workspaces and user data if they contain active jobs, charts or results.

Use `npm run proof -- --batch` with the matching Scheduler to test a held variant comparison, result review, CSV export, project creation and recovery. `npm run proof -- --handoff` checks a one-time sequence transfer in a disposable workspace.

Run `npm run proof -- --benchmark` to inspect both experimental panels and open an offline replay. Run `npm run proof -- --area` with Scheduler to render the Fab surface and exercise a held CPU measurement, residue selection and CSV export in a temporary queue. The docking proof also compares two receptor revisions. Append `--flex` to test moving side chains.

Run `npm run proof -- --docking` for a disposable CPU docking test. Set `DESIGNER_TEST_SCHEDULER` to the matching Scheduler source folder, `DESIGNER_TEST_PYTHON` to its Python executable and `DESIGNER_TEST_DOCK` to its docking environment directory. The defaults use the adjacent `scheduler-public` folder and its `.venv` and `.dockenv`. The test exercises pocket detection, measurement, two search seeds, overlays, exports, reversible complex creation and a two-entry held batch.

Run `npm run proof -- --edits` for the insertion, undo, redo, torsion and missing-atom repair workflow. With a matching Scheduler and CPU engines, use `npm run proof -- --engines --topology --variants` for both peptide variants or `npm run proof -- --engines --atp` for ATP preparation. These desktop tests use disposable queues.

Run `npm run proof` from source for a hidden Electron desktop test with isolated temporary recovery files and automated file picker responses. It exercises real rendering, edit controls, measurements, image, coordinate and contact exports, project save/open, reload and the builder. Desktop captures go in `preview/`. Append `-- --network-test` to also check the RCSB fetch with 1UBQ. Ordinary tests run offline. The isolated session contains only public examples and generated test models.

Run `npm run proof -- --pane` with a configured sibling Scheduler or the environment variables below to exercise the docked and detached panes, local PDB selection, held submission, editing, inspection and task history in a disposable queue. For an isolated desktop integration test, set `$env:DESIGNER_TEST_SCHEDULER` to a trusted Scheduler source directory with the full OpenMM installation. Install the optional CPU numbering environment. Run `npm run proof -- --engines --topology` to test actual CPU workers, review, two 8 ps CPU replicas, pane detachment, playback, comparison and both residue maps in a disposable Scheduler copy. No live job is released. To check the Scheduler integration, run the following from the Designer source folder with the path to your configured Scheduler. The contract test uses a temporary queue and cache, exercises a held inspection, and checks that the same request cannot enqueue twice or read back a mismatched report.

```powershell
$scheduler = 'C:\path\to\peptide-studio-compute-scheduler'
& "$scheduler\.venv\Scripts\python.exe" -I -B .\test_handoff.py $scheduler
& "$env:LOCALAPPDATA\Peptide Studio Designer\tools\Scripts\python.exe" -I -B .\test_numbering.py
```

## Reference limits and credits

The [test fixtures](numbering-fixtures.json) identify each source and license. They include public PDB sequences and mapped positions adapted from [SAbDab2](https://doi.org/10.1093/nar/gkag1091) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). SAbDab2 also uses ANARCII, so matching positions checks consistency. Compared with IMGT annotations via RCSB, the ANARCII domain ends extend one residue farther in [3HFM L](https://www.rcsb.org/annotations/3HFM) and two in [1MEL A](https://www.rcsb.org/annotations/1MEL). The other three additional chain ends agree. Check domain boundaries independently before relying on them.

The source is licensed under the [MIT license](LICENSE). The included Windows icon is shared with Peptide Studio Compute Scheduler. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) supplies WebGL rendering. [Electron](https://github.com/electron/electron/blob/main/LICENSE) supplies the desktop runtime. Its license and Chromium notices ship beside the executable, with Three.js licensing in the application dependency tree. Archive data and annotation provenance are covered in [examples](examples/README.md). No proprietary modeling engines or private research data are bundled.
