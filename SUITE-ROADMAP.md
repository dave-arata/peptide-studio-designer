# Peptide Studio suite roadmap

[Designer guide](README.md) · [Designer feature checklist](ROADMAP.md) · [Compute Scheduler guide](https://github.com/dave-arata/peptide-studio-compute-scheduler#readme)

## Roadmap to 1.0

**Launch goal.** A researcher can start with a sequence, a structure or an observation, compare plausible models, run a reproducible pipeline and hand the result to another lab. A second researcher can reopen it, see every assumption and rerun it without the author's computer. One free, open-source Peptide Studio installation provides Investigator, Designer and Compute Scheduler.

**Decision for new predictions.** Recommend **direct Boltz-2 with physics potentials enabled** for supported protein–ligand complexes. A user can supply a sequence and ligand without docking first. Vina, standard Boltz-2, matched comparisons, optional reranking and model import stay available. This decision sets the starting workflow. It does not establish a success rate. Existing runs and saved presets keep their original settings.

**Current build.** All suite components ship together in the unsigned [1.0.0 release candidate](RELEASE-CANDIDATE.md). The [Windows guide](WINDOWS-PREVIEW.md) covers installation and rollback. The candidate is for local evaluation. Public release requires the checks below. The [five-minute tour](BETA-TOUR.md) and saved assay example work offline. Version 0.41 introduced assay series, contribution maps, scoped Agent commands and portable finding review. Version 0.40 introduced the 3D chemistry tools, trajectory plots, paired evaluation and offline recount. Software delivery and scientific validation are tracked separately. The three-target CPU pilot finished with zero recoveries in either setting. The default reflects user preference. Independent review remains open.

[Launch checklist](#launch-roadmap) · [RDKit plan](#rdkit-in-peptide-studio) · [Campaigns layout](#how-campaigns-should-work) · [Competitive comparison](#competitive-comparison) · [Release decision](#release-decision) · [Current menu paths](#where-to-start)

| Order | Designer / Investigator | What a user should be able to do | Dependency | RDKit outcome |
| --- | --- | --- | --- | --- |
| 1 | 0.35 / 0.22 | Build a campaign inside Investigator and request a physics-on prediction directly | Laptop, local files and test queue | Reuse the existing library and ligand-state tasks |
| 2 | 0.36 / 0.23 | Branch, reuse, move and resume a pipeline | Local first, real worker checks on return | Stream, validate and resume collections · K01–K06 |
| 3 | 0.37 / 0.24 | Open a full assembly, prepare it and find the right operation from the selection | Local fixtures and usability sessions | Draw, inspect and standardize molecules · K07–K16 |
| 4 | 0.38 / 0.25 | Compare protein variants and engineer an antibody in one workspace | Stable molecular identity and paired references | Search collections and compare series · K17–K26 |
| 5 | 0.39 / 0.26 | Take an Easy-Scaffold sketch through peptide chemistry and review | Verified topology and modeling support | Edit peptide chemistry, fragments and reactions · K27–K34 |
| 6 | 0.40 / 0.27 | Assess poses and motion against measurements on independent examples | Frozen protocols, supported compute environments | Compare conformers, poses and pharmacophores · K35–K43 |
| 7 | 0.41 / 0.28 | Carry a research finding through to a shareable, reproducible report | Model and observation links | Connect structures, assays and reports · K44–K50 |
| 8 | 0.42 / 0.29 | Install a public beta, complete guided work and recover after failure | Clean environments and external testers | Verify compatibility, performance and usability · K51–K54 |
| 9 | Unified 1.0 | Publish the tested build and its support and validation records | Release decision below | Publish the supported chemistry workflows · K55 |

**Using the checklist.** In File → Suite roadmap, select **Remaining work** and search for **Launch checklist**. Search for a version or an ID such as **C03** to narrow it down. The post-launch list uses **Later**. Check an item only after recording the build, test input, platform, result and limitations. An implemented feature can still require a launch test.

## RDKit in Peptide Studio

**Find the work in the app.** Open **File → Suite roadmap**, select **Remaining work** and search **RDKit**. Add a version, for example **RDKit 0.38**, or a term such as **SMARTS**. Search **RDKit Launch checklist** for the work through 1.0 and **RDKit Later** for proposed extensions. The K items sit beside the other goals for their release. Their status is recorded only here.

**Starting point in 0.38.** Use the RDKit editor for individual records and the compound browser for a small comparison. Open searches from the selected ligand or a file. Compare fingerprints, properties, frameworks and atom mappings. Send a checked subset to a draft campaign or use Scheduler for a larger collection. The [coverage table](ROADMAP.md#rdkit-coverage) records the available tools and limits.

**Planned interaction.** Select a bound ligand in Designer and choose **Edit molecule**. Change one atom on a copy, compare both drawings and inspect that site in 3D. Choose **Find similar** to search a saved collection. Select rows to compare properties or queue conformers. Open the returned model beside the original, link a measurement in Investigator and reuse the steps in Campaigns. Each step names the selected entry and the exact chemical form. A drawing stays editable if a compute method cannot handle it.

**Delivery order.** First establish portable molecule records and reliable workers. Next add the editor and search, then use those same records for peptide chemistry, 3D analysis and reports. For each release, complete the corresponding acceptance example before marking the feature supported. The first stable release targets the end-to-end desktop workflow. The following versions are proposed targets for specialist capabilities.

| Proposed suite release | Additional scope | Depends on |
| --- | --- | --- |
| 1.1 · K56–K60 | Specialist formats, advanced fingerprints, 3D overlays and molecular fields | Verified readers, stable atom maps and qualified numerical methods |
| 1.2 · K61–K64 | Large and combinatorial collections, optional PostgreSQL and notebook exchange | Versioned indexes, device limits and portable records |
| 1.3 · K65–K68 | Community algorithms, statistical analysis, specialist commands and update audits | Data rights, reference results and the extension interface |

**What counts as coverage.** Plan every distinct research operation, including optional ones. One command can serve several API entry points. Core work belongs in ordinary menus, less common options in the same tool’s advanced settings and specialist operations in a searchable command catalog. Track format directions, compiled extensions, contributed methods and missing functionality explicitly. Recheck the [RDKit API](https://www.rdkit.org/docs/api-docs.html) and [changes affecting compatibility](https://www.rdkit.org/docs/BackwardsIncompatibleChanges.html) with each release. A module import or a successful demonstration alone cannot close an item.

## How Campaigns should work

The Investigator header has **Imaging & anatomy**, **Proteins & NGS** and **Campaigns**. A campaign is a question and its saved runs. A pipeline is a reusable sequence of steps. A run is a frozen copy of those steps and inputs. A task is one calculation in Scheduler.

| Area | Default view | Interaction |
| --- | --- | --- |
| Header | Research workspace or an explicitly linked case, campaign name, saved state | New, duplicate, import, export or change scope. No patient required. |
| Left within Campaigns | Recent campaigns, drafts, templates and runs | Search by subject, method or status. Open a previous run without editing it. |
| Center | Numbered steps with input names, dependencies and status | Add a step inline. Switch to a diagram for branches and joins. Every drag operation has a keyboard equivalent. |
| Step inspector | Required inputs, method, destination, expected output | Pick the current Designer entry, an earlier output or a file. Advanced parameters are collapsed. |
| Run view | Pipeline, Runs, Results and Validation | Follow a blocked step to the exact missing input. Open a model below or jump to the same job in Scheduler. |
| Rest of the window | Designer below, optional Agent left and Scheduler right | Keep the movable divider, full-height side panes and detachable views. Opening results preserves the working model. |

**Interaction rules from the first build.** Give every screen a clear next action, retain drafts when switching views, preview consequential changes, and explain how to fix a blocked step. Apply the selection, accessibility and keyboard checks in U01–U07 to every milestone, starting with Campaigns.

**Planned multistep example.** Open a protein and select a ligand in Designer. Choose **Add to campaign**. Investigator shows **Select inputs → Predict complex → Check model → Compare contacts → Save report**. Protein and ligand are already filled in. Choose **Review run** to see exactly what will run and where. If the runtime is missing, save the draft or use a clearly labeled sample result. A user can remove the comparison step when there is no reference.

**Planned comparison workflow.** Start without a case, import two structures and compare their geometry. Queue both inspections for the local CPU, allowing parallel work when capacity permits. Wait for both before generating the table. Change one input and preview which steps will rerun. This tests that the editor works for arbitrary projects without any model weights or network access.

## Launch roadmap

### Launch checklist · 0.35.0 / 0.22.0 · Investigator Campaigns on the laptop

- [x] **C01 · One Campaigns tab.** Mount the existing editor in Investigator beside Proteins & NGS. Route Run → Research Campaigns, Scheduler → Plans, detached panes and the existing --campaigns argument to this same tab. Eliminate duplicate editors.
- [x] **C02 · Research without a patient.** Default to an unlinked workspace. Offer explicit links to a case, specimen and observation. A change of patient must never reassign a draft, running task or result.
- [x] **C03 · Draft and resume.** Preserve the selected stage, edits, scroll position, filters, Designer selection, camera and divider across tab changes. Recover an interrupted draft and handle conflicting edits without overwriting either version.
- [x] **C04 · Port the working editor.** Retain plans of up to 100 stages, dependencies, file references, limits, review gates, settings, run controls and report links. Open older plans as copies. Warn about unsupported fields before saving.
- [x] **C05 · Make the first step obvious.** Offer a blank pipeline, a reusable template or a copy of a previous run. Include a two-structure comparison and a protein–ligand example. Keep example proteins and residues out of the general task catalog.
- [x] **C06 · Work offline.** Start with local inputs, cached models and local CPU tasks. Show remote devices as unavailable with their last update. Opening a draft must never connect to a worker, download weights, allocate cloud time or submit work.
- [x] **C07 · Laptop acceptance.** With networking disabled, build the two-structure example, close and reopen, run it once, inspect both outputs and return to the same Designer entry. A blocked step must name its missing file and offer a fix.

### Launch checklist · 0.35.0 / 0.22.0 · Direct Boltz-2 with physics enabled

- [x] **B01 · Predict complex.** Start from a sequence or a selected protein chain plus a supported ligand from the workspace, a file or a molecular string. Preview chain identity and ligand chemistry. No Vina task ID, docking grid or previous search is required.
- [x] **B02 · One default everywhere.** Select direct Boltz-2 with physics enabled for new supported predictions in Designer, Scheduler, Campaigns, the command line and Agent. Verify the worker receives `--use_potentials`. Changing device must preserve the method.
- [x] **B03 · Keep alternatives visible.** Offer standard Boltz-2, an on/off comparison, Vina docking, optional reranking of saved poses and compatible Boltz-2 or Chai-1 imports. Explain inputs, outputs and relative time. Reopening an older run must reproduce its saved settings.
- [x] **B04 · Preflight.** Check model files, runtime, compatible inputs, memory, free disk and destination before launch. Show first-download size, cache location and any data leaving the laptop. If blocked, retain the draft and offer an explicit alternative.
- [x] **B05 · Keep the complete prediction.** Save protein and ligand together with input hashes, engine and weights versions, seed, samples, alignment inputs, physics flag, runtime and warnings. Display confidence separately from geometry and experimental agreement.
- [x] **B06 · Inspect before accepting.** Open a model on a new Designer tab. Check chirality, bonds, close contacts and chain mapping. If transferring a ligand to a different receptor, show the fit and repeat contact checks in that receptor. Preserve both coordinate sets.
- [x] **B07 · Report what passed.** Show overall ligand RMSD, alignment choice, contact recovery and atom contributions when an experimental reference exists. Label missing references and near misses. Keep the original threshold and denominator visible.
- [ ] **B08 · Live acceptance.** Offline form, worker argument and saved-model checks passed. Fresh inference is deferred. Run a prediction with real weights on each supported route. Verify the recorded physics setting and confirm that Scheduler created no Vina search.

### Launch checklist · 0.36.0 / 0.23.0 · Reusable pipelines and uninterrupted runs

- [x] **P01 · Connect steps by data type.** Define structure, sequence, ligand, model, pose set, trajectory, table and report inputs. Offer only compatible outputs. Flag cycles, ambiguous chains, missing files and stale revisions at the affected step.
- [x] **P02 · Branch and compare.** Split by entry, variant, ligand, seed or replicate. Allow parallel steps, joins, conditional branches, approval points, skip rules and a final comparison. Preview the expanded job count and trace one output back to its inputs.
- [x] **P03 · Bound the work.** Display estimated storage, time range, compute source, simultaneous runs, retry limit and data destination before launch. Unknown estimates stay unknown. A failed or missing prerequisite must block dependent work.
- [x] **P04 · Reuse without surprises.** Save parameterized templates with named inputs. Import previous .pscampaign files and portable bundles with verified file hashes. Remap devices and missing paths, exclude secrets and case notes, and never start a downloaded plan on import.
- [x] **P05 · One queue.** Scheduler owns job IDs, dispatch, progress and History. Campaigns summarizes completed, running, blocked, skipped and failed stages. Rerun only invalidated descendants on a new revision. Preserve original reports and distinguish monitored tasks from controllable ones.
- [ ] **P06 · Integrate legacy monitoring.** Bring Run queue, Analyses and reports, Validation and messages into Investigator. Attach existing coordinators read-only first. Reconcile IDs, artifacts and checkpoints before transferring control. Retire standalone UI dependencies only after a tested rollback.
- [ ] **P07 · Disconnect safely.** Preserve intentional pauses, stop requests and partial results. On reconnect check the worker before retrying. Move only jobs with compatible verified checkpoints and prevent duplicate starts. Show a clear restart cost for other methods.
- [ ] **P08 · Acceptance.** First simulate a damaged archive, missing file and disconnected worker locally. On the home network, disconnect during execution and retrieval, restart the coordinator and verify one output per task and one successor per completed dependency.

### Launch checklist · 0.36.0 / 0.23.0 · RDKit in Campaigns and Compute Scheduler

- [ ] **K01 · Reuse the existing workers.** Give Molecular library, ligand states, preparation and pose checks one versioned chemistry interface. Report the installed RDKit build, optional modules, supported operations and limits per device. Keep old task IDs, defaults and saved runs readable.
- [ ] **K02 · Pass molecules between steps.** Extend P01 with a molecule, a collection, a query, a reaction, a conformer set and a descriptor or fingerprint table. Preserve source records, atom IDs, properties, units and parent → state → conformer relationships. Reject a query where a physical molecule is required.
- [x] **K03 · Import a library without losing rows.** Stream SDF and SMILES tables, including compressed files. Preview column mapping, record numbers, repeats and parsing errors. Preserve stable IDs across parallel reads. Let users choose to stop or quarantine invalid rows and export the issues.
- [ ] **K04 · Schedule expensive work.** Keep small previews responsive. Route batch chemistry, searches and 3D work through the existing queue. Limit threads and memory per worker, estimate expansion and disk use, cancel cleanly and resume verified batches. Offer local, SSH or cloud execution only where the method and data permissions match.
- [ ] **K05 · Reproduce a calculation.** Record toolkit and rule versions, input hashes, settings, seeds, warnings and per-row failures. Reuse results only when inputs and options match. Expose the same named actions and parameters in Designer, Campaigns, Scheduler, CLI and Agent as each tool ships.
- [ ] **K06 · Acceptance with P08.** Run a mixed file with a duplicate, a stereoisomer and a broken record through import → existing property table → export. Interrupt and resume locally. Reconcile every source row exactly once, reproduce the clean run and verify the missing-runtime message. Test remote routes separately.

### Launch checklist · 0.37.0 / 0.24.0 · Make the workspace predictable

- [x] **U01 · Organize by intent.** Put Open, Prepare, Edit, Predict, Compare and Run within easy reach. Group specialist tools by purpose. Move fixed benchmark panels to Examples & validation. Keep every action searchable by familiar synonyms and shortcut.
- [ ] **U02 · One command per action.** Share commands and presets between right-click, toolbar, menu, search, Campaigns and Agent. For a selected residue suggest inspect, neighbors and edit. For a ligand suggest contacts, predict and compare. Explain why an unavailable action is disabled.
- [ ] **U03 · Make scope visible.** Show entry, revision, chain and selected count above every consequential action. Empty space clears selection, Ctrl+A respects the active pane and text fields, and Escape cancels a preview before leaving a mode.
- [ ] **U04 · Preserve control.** Preview changes on a copy. Offer undo, redo, before/after overlays and a return path from every result. Preserve fly/orbit controls through Easy-Scaffold, returning focus to the viewport without stuck keys or inverted motion.
- [ ] **U05 · Consistent forms.** Show required inputs first, units beside values, defaults and their rationale, inline errors and one primary action. Let users correct a single error without losing other settings. Offer reset and save preset.
- [ ] **U06 · Accessibility.** Test keyboard-only navigation, visible focus, readable contrast, named controls, text equivalents for color, reduced motion and a table alternative to every 3D-only choice. Exercise 1366 × 768 and high-DPI layouts with both docks open.
- [ ] **U07 · Usability test.** Five first-time users should each try opening a structure, finding a residue, predicting a complex, assembling a campaign and retrieving a result without coaching. Require at least four of five successes per task and zero wrong-target submissions or lost edits. Record where people hesitate and retest fixes.

### Launch checklist · 0.37.0 / 0.24.0 · Molecular identity and preparation

- [x] **M01 · Trust the file round trip.** Add mmCIF export and test multicharacter chains, alternate locations, insertion codes, multiple models, modified residues, ligands, links and author versus database numbering. Explicitly list losses before exporting to a limited format.
- [x] **M02 · Choose the assembly.** Let users inspect the asymmetric unit, biological assemblies, symmetry neighbors and selected models. Keep chain copies distinct. Include nearby partner atoms in contact, pocket and preparation calculations when requested.
- [ ] **M03 · Guided preparation.** Consolidate missing residues, alternate states, bond order, hydrogen placement, water, metals, protonation and local repair into a reviewable change list. Mark unresolved issues and unsupported components. Allow selective rollback.
- [ ] **M04 · Linked views.** Keep entry table, sequence, alignment, layers, labels, molecular surface, quality plots and 3D picking synchronized. A plot point must reopen the exact entry, model, residue and atom even after reordering or editing.
- [ ] **M05 · Scale.** Measure opening time, peak memory and frame rate on declared reference hardware at 10,000 and 100,000 atoms. Target 30 frames/s for standard cartoon navigation on the reference laptop. Stream large trajectories and offer reduced detail before memory is exhausted.
- [x] **M06 · Acceptance.** Round-trip a multichain assembly with duplicate residue numbers, a metal and a ligand. Compare atom IDs, coordinates, bonds, alternate states, observations and task links. Test corrupt input and confirm no partial import.

### Launch checklist · 0.37.0 / 0.24.0 · RDKit drawing, identity and chemical preparation

- [x] **K07 · Open the chemistry editor.** Right-click a ligand or choose New molecule. Draw and edit atoms, bonds, rings, fragments, charges, isotopes, radicals, hydrogens, labels and attachment points. Add templates, copy/paste, keyboard editing, live validation and undo. Keep drafts off the original entry.
- [ ] **K08 · Link 2D and 3D.** Select atoms in the drawing, text, table or structure and highlight their counterparts. Show missing mappings, keep the camera steady and flag stale 3D coordinates after graph edits. Rebuild a copy only on request. Preserve protein contacts and covalent links where mapped.
- [ ] **K09 · Compare structures visually.** Generate clean 2D layouts with RDKit or CoordGen where available. Align a series to one core, highlight differences, expand abbreviations, draw atom indices and export SVG, PNG and compound sheets with optional legends. Preview embedded structure metadata before sharing.
- [ ] **K10 · Read and write chemical formats.** Extend V2000 to V3000 MOL/SDF, SMILES and CXSMILES, InChI and InChIKey lookup, and RDKit/CommonChem JSON. Preserve SD properties, maps, explicit hydrogens, coordinates, stereogroups and substance groups where representable. Show read, write and loss limits by format. Never reconstruct a structure from a key alone.
- [ ] **K11 · Inspect chemistry at an atom.** Show valence, formal charge, hybridization, aromaticity, conjugation, ring membership and periodic-table data. Expose sanitization stages, aromaticity models, Kekulé display, hydrogen handling, paths, neighborhoods, fragments and ring systems. Explain each failure on the affected atoms.
- [ ] **K12 · Review uncertain bonds.** Compare proposed bond orders from a known template or coordinate-based inference. Preview charge, metal coordination and dative bonds. Preserve source connectivity and require review before sending inferred bonds to another method. Keep the macromolecular assembly and numbering from M01–M03.
- [ ] **K13 · Review stereochemistry.** Assign and inspect CIP labels, tetrahedral and double-bond stereo, relative and enhanced stereo groups, atropisomers and supported non-tetrahedral centers. Flag discrepancies between wedges, tags and 3D geometry. Enumerate unspecified stereoisomers under a visible limit and preserve unknowns.
- [ ] **K14 · Standardize on a copy.** Preview validation, normalization, reionization, uncharging, fragment or salt removal, metal disconnection and tautomer rules step by step. Compare before and after at the atom level, save custom rules and undo individual changes. Distinguish a canonical tautomer from a pH-dependent prediction.
- [x] **K15 · Register related records.** Add exact and layered identity policies using canonical strings, InChI, molecule and registration hashes. Compare original, fragment, charge, isotope, stereo and tautomer parents. Group duplicates without discarding source properties or merging measurements. Show why records match.
- [ ] **K16 · Acceptance with M06.** Round-trip a charged stereopair, a salt, an isotope, an aromatic ligand, a metal complex and an invalid record. Select a changed atom in 2D and 3D, reopen the project, undo and compare identities. Verify format loss warnings and keyboard-only use.

### Launch checklist · 0.38.0 / 0.25.0 · Protein and antibody engineering

- [ ] **A01 · Sequence to structure.** Extend annotated sequence alignment, template selection and consensus review to paired and multichain structures. Report coverage, gaps, uncertain regions and template provenance. Preserve mappings through insertions, deletions and chain changes.
- [x] **A02 · Protein comparisons.** Unify single changes, focused libraries, combinations and disulfide review. Compare references and variants in a sortable table linked to local structure, geometry, solvent exposure and measurements. Save filters and return to the exact model.
- [x] **A03 · Guided antibody workflow.** Start from paired heavy and light chains, verify pairing and numbering, annotate CDRs, compare frameworks and inspect multiple loop models. Review grafts and back-mutations with source references, side-by-side structures and an edit record.
- [ ] **A04 · Long loops and interfaces.** Evaluate CDR-H3 by length and antibody family. Separate whether a good loop was generated from whether it was ranked first. Link partner docking clusters, epitope and paratope contacts, constraints and failures back to the structure.
- [x] **A05 · Developability review.** Compare reactive motifs, exposed hydrophobic and charged patches, aggregation indicators, glycosylation sites and disulfide geometry. Show contributing residues, calculation conditions and uncertainty for every flag.
- [x] **A06 · Acceptance.** Complete one protein variant comparison and one paired antibody case from sequence to an exported report without manual ID entry. Test an ambiguous pair and a missing loop. Preserve uncertainty and decline unsupported scores.

### Launch checklist · 0.38.0 / 0.25.0 · RDKit search and compound comparison

- [ ] **K17 · Search from the selection.** Select a ligand or draw a fragment to run exact, substructure, superstructure or similarity searches. Edit SMARTS and CXSMARTS graphically or as text. Save queries, combine include and exclude rules, highlight matching atoms and reopen the corresponding bound structure.
- [ ] **K18 · Control what counts as a match.** Support recursive and generalized queries, tautomer-aware matching, atom lists, ring and chirality constraints, generic groups and property filters. Preview ambiguous or multiple matches. Distinguish a search limit or timeout from zero matches.
- [ ] **K19 · Index a collection.** Build reusable local SubstructLibrary and fingerprint indexes. Stream large searches through Scheduler with progress, limits, paging and stable row IDs. Invalidate incompatible indexes after version, standardization or input changes. Keep local structure search separate from remote PDB text search.
- [ ] **K20 · Choose a fingerprint.** Offer Morgan and feature Morgan, RDKit path, pattern, layered, MACCS, atom pair, topological torsion and EState presets. Expose radius, length, counts, chirality, features and sparse or bit-vector output where applicable. Give an example of the environment behind a selected bit and flag collisions.
- [x] **K21 · Compare similarities.** Show nearest neighbors, pairwise matrices, thresholds and ranked results. Offer Tanimoto, Dice, Tversky, cosine and other compatible vector metrics. Label the representation and settings. Explain a score with atom contribution maps and aligned drawings.
- [x] **K22 · Find common structures.** Compare maximum common substructure (FMCS) and common edges (RASCAL MCES). Show alternate mappings, disconnected fragments, bond, ring and stereo controls and incomplete searches. Let the user pin a mapping for alignment.
- [ ] **K23 · Group by scaffold.** Extract Murcko frameworks and generic cores, browse scaffold networks and compare decorations across an aligned grid. Include compounds with no ring scaffold and allow a user-defined core. Open a series from a bound ligand or an Investigator result.
- [x] **K24 · Select a diverse subset.** Offer Butina and hierarchical clustering, MaxMin and leader picking. Show representatives, distances, saved seeds, redundant entries and outliers. Export selected IDs with the selection rule. Preserve assay and structure links when sorting.
- [x] **K25 · Calculate and filter properties.** Expand the four existing library columns to a searchable registry of available 2D descriptors. Include formula, exact mass, logP, molar refractivity, TPSA, hydrogen bonding, rotors, rings, fraction sp³, EState, VSA, graph indices, fragment counts, QED and spacial score. Save named panels, units, versions and missing values.
- [ ] **K26 · Acceptance with A02 and U07.** From one protein-bound ligand, find a known substructure and its stereoisomer, inspect a fingerprint match, group analogues and send a diverse subset to Campaigns. Compare indexed and exhaustive results to fixed reference rows. Check empty, invalid and timed-out queries.

### Launch checklist · 0.39.0 / 0.26.0 · Peptide chemistry and Easy-Scaffold

- [x] **E01 · Peptide editor.** Let users inspect termini, stereochemistry, nonstandard residues, disulfides, cyclization, linkers and covalent connections. Distinguish an editable drawing, a closed 3D structure and a parameterized simulation input.
- [x] **E02 · Chemistry library.** Keep versioned residue definitions with connectivity, stereochemistry, atom names, source, usage rights and supported methods. Explain unsupported chemistry before submission and preserve original files.
- [x] **E03 · Easy-Scaffold.** Keep sub-ångström snap, all 20 residue shapes, target coloring by identity or requirement, and explicit tolerance and priority. Make constraints selectable from the 3D model. Preview clashes and report unmatched requirements per candidate.
- [x] **E04 · Return to Designer.** Open a selected design on a new entry alongside the reference. Compare geometry, flexibility estimates and constraint satisfaction. Carry the original sketch and assumptions through a campaign and portable project.
- [x] **E05 · Acceptance.** Exercise a linear, cyclic and modified example separately. Reopen each and verify topology, stereochemistry, model provenance and blocked unsupported routes. Keep draft sequences and measured binding results visually distinct.

### Launch checklist · 0.39.0 / 0.26.0 · RDKit peptide, fragment and reaction tools

- [x] **K27 · Move between sequence and chemistry.** Connect supported FASTA, sequence and HELM records to the E01 peptide editor. Check residue templates, caps, D/L assignments, crosslinks, cyclic bonds, linkers and modifications against the atom graph. Keep unsupported monomers visible and explain exactly which conversion would lose information.
- [x] **K28 · Use a scaffold as a starting point.** From Easy-Scaffold or an existing ligand, mark a fixed core, exit vectors and allowed attachment sites. Preview an editable 2D graph beside the 3D constraints. Preserve the sketch and distinguish a chemical graph, a conformer and a simulation-ready model.
- [x] **K29 · Cut and rejoin fragments.** Extend single-site substitution to labeled multiple attachments with Molzip, core replacement, fragment catalogs, BRICS and RECAP. Preview disconnected pieces and bond types, track their sources, and catch unpaired labels, invalid valence or lost stereochemistry before accepting.
- [x] **K30 · Compare substituents.** Decompose a series into a shared core and R-groups, resolve symmetry and multiple cores, show unmatched molecules and rebuild a selected row. Add matched molecular pairs and highlight the atoms that changed. Keep room for measured values from K44.
- [x] **K31 · Draw and inspect reactions.** Import and export supported reaction SMILES, reaction SMARTS, RXN and reaction records. Draw reactants, reagents and products, inspect atom maps, stereo changes and bond differences. Check templates, detect missing or duplicate mappings and compare structural and difference fingerprints.
- [x] **K32 · Bound library enumeration.** Preview counts and a sample before scheduling multi-site combinations or approved reaction templates. Support positional variation, link nodes, repeating units, heterocycle enumeration and deprotection rules. Cap products, record transformations, keep invalid rows and distinguish an enumerated structure from evidence it can be synthesized.
- [x] **K33 · Review functional groups and alerts.** Show matched atoms for functional group definitions, custom SMARTS and supported PAINS, Brenk, NIH, ZINC and ChEMBL catalogs. Record rule versions and overrides. Treat alerts and property ranges as review signals. Never infer toxicity, clinical safety or efficacy from a match.
- [x] **K34 · Acceptance with E05.** Reopen a linear peptide, a supported cyclic example and a modified example. Reconstruct a reference series from its core and R-groups, verify atom maps and stereochemistry and cancel a capped enumeration. Account for every skipped, rejected and duplicate structure.

### Launch checklist · 0.40.0 / 0.27.0 · Scientific checks and simulation review

- [ ] **V01 · Freeze evaluation rules.** Define independent targets, exclusions, family and scaffold overlap checks, comparison methods, compute budgets, primary cutoff, failures and uncertainty before scoring. Publish per-case results and distinguish possible model-training overlap.
- [ ] **V02 · Test the recommended default directly.** Compare standalone Boltz-2 with physics on and off on matched fresh inputs. Report whole-receptor pose recovery, chemical validity, receptor contacts, time and memory. Keep pocket fits, near misses and alternate thresholds secondary.
- [ ] **V03 · Separate tasks and populations.** Evaluate small molecules, kinase conformations, linear peptides, cyclic or modified peptides and protein partners separately. Report first, top-five and any-pose recovery where applicable. Count repeated seeds as repeats of the same target.
- [ ] **V04 · Diagnose docking failures.** Distinguish missing poses from incorrect ranking. Compare receptor ensembles, state choices, flexible rings, hydration, metals and site preparation with matched controls. Check model transfer against the receiving receptor before reviewing a transferred pose.
- [x] **V05 · Dynamics.** Link preparation, simulation, trajectory playback, replicas, contact timelines, motions, helicity and pocket plots. Show sampling windows, missing frames, units and replica variation. A plotted time point opens the matching coordinates.
- [ ] **V06 · Energy and assay claims.** Revisit the seven held comparisons with original parameter records, convergence checks and experimental endpoints. Distinguish geometry, confidence, docking score, binding estimates and measured activity. Gate each quantitative claim on evidence for that endpoint.
- [ ] **V07 · Acceptance.** A second reviewer can reproduce the primary summary from the published inputs, settings and per-target rows. A deliberately invalid ligand, missing run and changed report remain in the audit trail. Publish negative results and leave unevaluated methods labeled experimental.

### Launch checklist · 0.40.0 / 0.27.0 · RDKit conformers, overlays and 3D analysis

- [x] **K35 · Generalize ligand-state preparation.** Extend the current single-ligand workflow to selected records and batches. Compare supplied and enumerated states, tautomer rules, stereo assignments and atom maps before generating coordinates. Preserve user choices, supplied geometry and original defaults. Do not assign solution populations without a supported model.
- [x] **K36 · Explore a conformer ensemble.** Expose distance geometry, ETKDG presets, small-ring and macrocycle options, template or coordinate constraints, pruning, chirality, seed, attempts and failure counts. Show an ensemble browser with linked torsion, distance, angle, energy and clustering plots. Save selected shapes separately.
- [x] **K37 · Inspect local minimization.** Add standalone MMFF94, MMFF94s and UFF controls with parameter checks, fixed atoms and supported distance, angle, torsion or position restraints. Record convergence, step count and before/after geometry. Compare energies only under compatible conditions. Never silently switch force fields.
- [x] **K38 · Compare poses and conformers.** Choose fixed-frame RMSD, least-squares fitting, a user map, symmetry-aware matching, torsion fingerprint deviation or O3A alignment. Show per-atom errors, reference frame and mapping limits. Separate an aligned copy from the original receptor-frame pose.
- [x] **K39 · Compare shape and chemical features.** Offer volume overlap, shape Tanimoto, protrusion, USR and USRCAT. Overlay donors, acceptors, aromatic, charged and hydrophobic features with direction and tolerance. Let users compare shape-only and feature-aware alignments and see which regions disagree.
- [x] **K40 · Build a pharmacophore.** Create a 2D pharmacophore fingerprint or a 3D feature pattern from a selection. Edit required and optional features, distance limits and excluded volumes. Exchange constraints with Easy-Scaffold, compare feature maps and show missing features. Record embedding failures separately from pattern mismatches.
- [x] **K41 · Measure 3D properties.** Calculate supported shape and inertia descriptors, PBF, RDF, MORSE, WHIM, GETAWAY, autocorrelations and solvent-accessible area. Show the chosen conformer, radii, probe size and units. Compare Gasteiger and supported force-field partial charges with atom-level overlays and missing-parameter warnings.
- [x] **K42 · Follow a feature through motion.** Use the existing trajectory player to inspect how distances, torsions, aligned shape, contacts and feature matches change across frames. Save frame and atom mappings, time windows and sampling stride. Queue frame batches without duplicating the trajectory.
- [x] **K43 · Software acceptance for V01–V07.** Use known rigid transforms, equivalent atoms, enantiomers, a flexible ring, a missing parameter and a failed embedding. Compare saved versus recomputed values with declared tolerances. Prove fixed-frame errors survive fitting. Keep pose recovery, predicted confidence and experimental affinity separate.

### Launch checklist · 0.41.0 / 0.28.0 · Investigator, Agent and sharing

- [x] **I01 · Research record.** Keep imaging, anatomy, specimen locations, expression, variants, laboratory measurements and linked structures accessible under one chosen research record. Display date, units, modality, source and missing values. Distinguish real, synthetic and predicted data.
- [ ] **I02 · Spatial integrity.** Show registration method, resolution and specimen uncertainty. Disable unsupported overlays when coordinates cannot be reconciled. Never imply voxel-level localization from a bulk assay. Test 3D markers at multiple rotations and depths.
- [ ] **I03 · Variant to structure.** Reuse Peptide Explorer everywhere. Filter by wild type, mutation, inhibitor, ligand, partner, coverage, resolution and assembly. Verify accession, isoform and numbering. Offer a clearly labeled prediction path when the requested model is unavailable.
- [ ] **I04 · Portable evidence.** Link each observation to the exact model version, preparation, campaign run and contact comparison. Export an offline package with optional coordinates, source hashes and a readable methods summary. Show exclusions before sharing.
- [ ] **I05 · Agent and plugins.** Make available actions discoverable from one command catalog. Scope background work to a snapshot. Test concurrent edits, cancellation, provider loss, rollback and a visible action log. Require explicit permission for remote data transfer and provide a way to disable extensions.
- [ ] **I06 · Privacy.** Inventory recovery files, chart stores, caches, logs, exports, AI requests and worker payloads. Minimize and redact research identifiers. Verify a clean install works offline without an account. Keep patient-linked notes out of templates and worker requests by default.
- [ ] **I07 · Acceptance.** Move a de-identified project to a fresh profile, reopen its model, report and pipeline, and inspect exactly what was shared. Tamper with a file and omit an optional input. The recipient must see which conclusions are still supported.

### Launch checklist · 0.41.0 / 0.28.0 · RDKit in Investigator, Agent and reports

- [x] **K44 · Link compound records to observations.** Join assays to the exact structure, salt, stereoisomer and state. Keep source ID, endpoint, measurement conditions, units, qualifiers and replicates. Review ambiguous joins. Selecting a compound in Investigator opens its drawing and bound model in Designer without requiring a patient.
- [x] **K45 · Explore structure–activity relationships.** Add matched-pair and R-group tables, activity cliffs, descriptor plots, property distributions and interactive similarity heatmaps. Sort, brush and return to the same atoms. Compare compatible endpoints only, display missing data and show whether each value was measured or calculated.
- [x] **K46 · Evaluate screening results.** Extend the existing rank comparison with enrichment at stated cutoffs, ROC/AUC, RIE and BEDROC for suitable labeled sets. Retain ties, exclusions, class counts and parameters. Split by scaffold and family before evaluation and disclose shared series across splits.
- [x] **K47 · Explain a compound visually.** Generate an aligned series with colored substitutions, atom contribution or similarity maps, 3D views and plain-language captions. Export accessible SVG and PNG figures, printable tables and machine-readable SDF and CSV. Include a text key, reference choice and scale for each graphic.
- [x] **K48 · Let Agent use the same tools.** Offer scoped chemistry commands from a pinned selection, search result or saved set. Show active entry, query, affected count, cost and supported methods. Respect the existing access mode, cancellation and revision checks. Keep edits recoverable and exclude chart fields from chemistry payloads by default.
- [x] **K49 · Package a reproducible analysis.** Carry query definitions, identifiers, rules, fingerprints, descriptor versions, mappings, plots, failed rows and Scheduler history in portable projects. Preview embedded metadata, remove private fields and offer a small results-only export. Record any operation unavailable on the receiving system.
- [ ] **K50 · Acceptance with I04–I07.** Give a second reviewer an unlinked project with a small measured series, one censored value and an ambiguous compound ID. Reproduce the inclusion list and plots offline, find the original atoms, verify the ambiguous join stays unresolved and check the share package for case data.

### Launch checklist · 0.42.0 / 0.29.0 · Public beta and distribution

**Local preview.** The per-user installer supports an offline core, a separate compute kit, file verification, repair, rollback and removal. Open the five-minute tour from the suite roadmap. The [compatibility notes](WINDOWS-PREVIEW.md) separate local checks from untested configurations. The independent [software review](ASSAY-REVIEW-CHECK.md) of K50 reproduced the supplied examples. Human acceptance, signing, clean account migration, remote testing and public release checks remain open.

- [ ] **R01 · One installation.** Provide a signed Windows installer with one shortcut, a core offline mode, optional compute packages, version checks, repair, clean uninstall and a documented rollback. Verify no requirement to install a separate Campaigns, Investigator or Scheduler program.
- [ ] **R02 · Upgrade rehearsal.** Test on a clean standard-user account and over the prior release. Confirm compatible chart, queue, campaign, preferences and workspace migrations. Back up before conversion. Recover from power loss, a locked file, low disk and an interrupted update.
- [ ] **R03 · Supported devices.** Publish a compatibility table with actual OS, CPU, GPU, memory, runtime and tested methods. Verify local Windows CPU, compatible CUDA, Linux SSH and optional cloud routes independently. Distinguish manual Colab exchange from managed work. Label skipped tests.
- [ ] **R04 · Offline and remote checks.** Test missing weights, cache-only runs, full download cancellation and damaged packages. On the LAN test device loss, idle settings, checkpoint migration and a fresh remote queue. Repeat ColabFold and assistant checks only for advertised configurations.
- [ ] **R05 · Reproducible builds.** Pin toolchains and dependencies. Check packaged files against the release manifest. Match the bundled and public Scheduler APIs. Build both repositories from clean tags and run unit, desktop, import, performance and upgrade tests.
- [ ] **R06 · Open-source release.** Review code, data, dependency and model redistribution rights. Provide licenses, attribution, a dependency inventory, reproducible build steps, contribution guide, issue templates, private vulnerability contact and support policy.
- [ ] **R07 · Public beta materials.** Ship a five-minute local example, a sample campaign, a guided antibody comparison and a small prediction example. Include setup, storage requirements, keyboard controls, offline limitations, recovery and troubleshooting. Publish test fixtures separately from user data.
- [ ] **R08 · Beta exit.** Resolve crashes, data loss, privacy failures, incorrect molecular identity, silent method changes and duplicate dispatch. Retest fixes on the actual release package. Record remaining nonblocking issues, workarounds, owner and target release.

### Launch checklist · 0.42.0 / 0.29.0 · RDKit beta qualification

**Local evidence.** The [support matrix](RDKIT-SUPPORT.md) lists command coverage, limitations and reference checks. The reference inventory compares 43 worker and requirements files and 44 task identifiers. Source agreement alone cannot establish numerical equivalence or license clearance.

- [ ] **K51 · Publish a support matrix.** Inventory public RDKit operations and optional modules in each supported build. Map each user-facing family to a command, release, test or documented gap. Distinguish built-in, optional, experimental, unavailable and superseded operations. Reconcile additions, removals and changed defaults on every toolkit upgrade.
- [ ] **K52 · Qualify the package.** Pin the tested chemistry runtime, module versions, data files and licenses. Test clean install, offline use, missing optional packages, repair, downgrade and previous projects. Verify identical task schemas in the integrated and public worker packages. Keep old results readable without recomputation.
- [ ] **K53 · Run a chemistry regression suite.** Compare UI, CLI and queued results to versioned reference fixtures. Include malformed files, stereo inversions, tautomer changes, fingerprint collisions, reaction mapping, reproducible seeds, timeouts and partial batches. Benchmark 1,000 and 100,000 records on named hardware. Publish time, peak memory and mismatches.
- [ ] **K54 · Acceptance with R07 and U07.** Give new users a small offline library. Have them draw an analogue, search for a motif, inspect a warning, compare conformers and share an aligned figure. Repeat keyboard-only at laptop size with both docks open. Record time, completion, misclicks and data loss.

## Competitive comparison

Use the [Maestro overview](https://www.schrodinger.com/platform/products/maestro/) for guided modeling, integrated analysis and export. The [BioLuminate overview and tutorials](https://www.schrodinger.com/platform/products/bioluminate/) identify antibody modeling, annotation, mutation studies, surface analysis, linkers, partner interactions and peptide workflows as relevant comparisons. The [2012 manual audit](BIOLUMINATE-GAPS.md) is a historical chapter index against Designer 0.20. The table below uses the 0.35 baseline. Availability of a workflow does not establish scientific or usability parity.

| User task | Peptide Studio today | Evidence to collect before claiming comparable coverage |
| --- | --- | --- |
| Work across structures and sequences | Entry table, layers, shared selections, alignment and residue plots | U01–U07, M01–M06. Preserve identity across assemblies and exports. Time a complete edit and comparison. |
| Prepare and inspect a protein | Preparation tools, geometry checks, surfaces and local edits | M02–M06. Review a real multicomponent example and account for every retained, changed and omitted component. |
| Compare protein variants | Templates, scans, disulfide and patch review | A01–A06, V06. Compare supported mutations and experimental endpoints. Document single-chain and calibration limits. |
| Model an antibody | Paired references, numbering, graft review, loop candidates and partner docking | A03–A06. Measure long-loop and interface recovery on unseen families. Keep sequence similarity distinct from structural agreement. |
| Build peptides and inspect flexibility | Sequence builder, Easy-Scaffold, dynamics, normal modes and helicity | E01–E05, V05. Check cyclic and modified chemistry and record topology failures. |
| Predict and inspect complexes | Direct Boltz-2, Vina pose review, experimental controls and optional reranking | B01–B08, V01–V07. Compare methods, inputs, budgets and valid models separately. |
| Draw and compare chemical series | V2000 ligand library, limited single-site substitution, four library properties and ligand-state preparation | K01–K43. Compare editing, identity preservation, search, analysis and recovery against fixed examples. |
| Link chemistry to observations | Assay rank comparisons, model links and contact review | K44–K55. Reproduce a structure–activity report in a clean installation and document unsupported operations. |
| Automate a study and share it | Investigator Campaigns, integrated Scheduler, portable projects and observation links | C01–C07, P01–P08, I01–I07. Complete the task from a fresh laptop with no script, then resume on a different host. |
| Extend to other biologics | Some linker and partner tools, limited evidence outside the tested systems | Inventory fusion proteins, protein–nucleic acid workflows and advanced energetics explicitly. Any untested coverage stays outside launch claims. |

**Competitive test design.** Use an authorized installation for direct comparisons when available. Give testers identical public inputs and the same requested output. Alternate task order and separate novice from experienced results. Record completion, time, clicks, help requests, failed imports, crash recovery, compute cost and output fidelity. Evaluate scientific accuracy separately against experiment. Without matched runs, report the Peptide Studio results and identify feature comparisons as documentation-based.

**Why the default and the benchmark are recorded separately.** The five-complex CPU check recovered 3/5 at the original 2.0 Å cutoff in each setting. SHP2 recorded 2.18 Å with physics, retained all six contacting residues and had about 90% of its squared error in five terminal atoms. A secondary pocket alignment gave 1.81 Å. Count near misses in a separate sensitivity analysis. The ten-complex ranking experiment used physics off and asked a different question. Neither set supports an 80% launch claim. Keep example-specific findings in benchmark reports and out of general method names and menus.

## Release decision

### Launch checklist · 1.0 · Required sign-off

**Candidate evidence.** See [methods](METHODS-AND-LIMITS.md), [Scheduler recovery](SCHEDULER-ACCEPTANCE.md), [chemistry comparisons](CHEMISTRY-ACCEPTANCE.md), [competitive review](COMPETITIVE-REVIEW.md) and the [first-use protocol](setup/first-use/README.md). The installed app can open a saved assay and create a campaign plan without Python. Local software tests do not replace sign-off.

- [ ] **G01 · Workflow owner.** Demonstrate the protein, antibody, peptide, unlinked campaign and case-linked report journeys from a clean profile. A new user can finish each without a terminal. Meet U07 and record outstanding accessibility issues.
- [ ] **G02 · Scientific reviewer.** Verify every advertised method has a documented scope, example, failure case and reproducible report. Publish the Boltz-2 physics decision and evidence separately. Keep unsupported rankings disabled and experimental options labeled.
- [ ] **G03 · Quality lead.** Attach a passing release log for each supported route, including first install, upgrade, rollback, offline operation and recovery. No unresolved defect may silently damage a model, mix records, expose private data or launch work twice.
- [ ] **G04 · Maintainer.** Resolve all launch items or record an explicit scope reduction with the affected feature removed from supported claims. Publish versioned source, checksums, signed installer, method notes, compatibility table, known limitations and user support links. Verify a clean download.
- [ ] **G05 · Competitive review.** Publish task-by-task results, including where other tools perform better or were unavailable. Limit claims to measured comparisons and record the next three user-reported priorities for the first maintenance release.

### Launch checklist · 1.0 · RDKit release evidence

- [ ] **K55 · Sign off the chemistry workflow.** From a clean profile, repeat import → edit → search → compare → export → reopen. Attach the chemistry acceptance results from each milestone or record scope reductions under G04. Link each supported workflow to its fixture, RDKit build and limitations. Publish open gaps and distinguish planned adapters from shipping features.

### Later · Extend coverage after the first stable release

- [ ] **L01 · Additional platforms.** Qualify native Linux and macOS desktop packages, platform-specific controls and cross-platform project transfer. Keep Linux worker support independent of desktop packaging.
- [ ] **L02 · Additional biologics.** Expand specialized linker and fusion modeling, protein–nucleic acid support, nonstandard chemistry and multimer workflows as reference sets and compatible methods become available.
- [ ] **L03 · Quantitative prediction.** Extend validated stability, affinity, selectivity and developability endpoints only where uncertainty, applicability and prospective checks justify the intended use.
- [ ] **L04 · Collaboration.** Evaluate shared workspaces, managed compute pools and a versioned plugin SDK. Preserve a fully functional offline path and review data-sharing choices explicitly.

### Later · 1.1 · RDKit specialist chemistry and file exchange

- [ ] **K56 · Extend the format matrix.** Qualify supported directions for MOL2, XYZ, SLN, PDB components, Maestro MAE, MRV, CDX/CDXML, SCSR, TPL and image metadata. Record optional readers and writers separately. Test Amber and Gromos trajectory adapters against explicit topologies, atom order and units. Preserve unrelated metadata or report losses.
- [ ] **K57 · Add advanced similarity methods.** Evaluate Avalon, MHFP, ErG reduced graphs, Fraggle, atom-path and alternative feature fingerprints. Add custom invariants, bit and count statistics, projection to atoms and compatible FPB interchange. Compare representative queries to the original method and disclose collisions and approximate matches.
- [ ] **K58 · Compare advanced 3D methods.** Evaluate Gaussian shape and color overlap, subshape matching, feature-map scoring and custom feature definitions. Support reusable alignment transforms, geometric grids and point sets. Show method-specific coverage, tolerances and comparison limits alongside K38–K41.
- [ ] **K59 · Inspect molecular fields.** Add optional interaction fields, electrostatic and van der Waals grids, CUBE exchange and extended Hückel outputs where supported. Display probe, grid spacing, bounds, charge convention, units, convergence and limitations. Record missing elements and failed calculations.
- [ ] **K60 · Acceptance for specialist tools.** Round-trip one example per claimed format direction, including a deliberately unsupported feature. Compare overlays, grid coordinates, numeric samples and atom maps to independent fixtures. Disable unavailable methods with a specific explanation.

### Later · 1.2 · RDKit large collections and integrations

- [ ] **K61 · Connect a compound database.** Start with local collections. Add an optional PostgreSQL RDKit cartridge connector for indexed structure and similarity queries. Preview the database, filters, fields and row limits. Keep credentials and case identifiers out of portable projects. Compare indexed and local results on the same records.
- [ ] **K62 · Search combinatorial collections.** Offer a compatible synthon-space index for licensed collections. Display estimated size, query semantics, truncation and provenance. Retrieve selected hits without expanding the full space. Save exact search settings and collection versions.
- [ ] **K63 · Exchange tables and workflows.** Add optional Pandas and notebook exports, schema-described tables, fingerprint arrays and reproducible Python examples. Map virtual-library supplier, filter, transform and output operations to Campaigns. Support reviewed extension commands through L04. Imported templates must never run embedded code automatically.
- [ ] **K64 · Acceptance at scale.** Test paging, index rebuilds, access loss, cancellation and resume with a declared data size. Check exact results on a small enumerated reference, measure memory and verify an exported table retains molecule IDs, units, missing values and stereo.

### Later · 1.3 · RDKit experimental methods and continuing coverage

- [ ] **K65 · Review community methods.** Evaluate maintained Contrib tools individually, including synthetic accessibility and natural-product likeness scores, IFG and EFG functional groups, NIBR filters, reaction-role assignment, FreeWilson analysis and matched-pair utilities. Check dependencies, data rights, reference results and scope before exposing a method.
- [ ] **K66 · Analyze descriptor datasets.** Offer matrix transforms, missing-value policies, quantization, feature correlations, entropy, bit information gain and reproducible dataset splits. Keep training and evaluation separate. Require a defined endpoint, uncertainty and applicability checks before promoting any statistical model under L03.
- [ ] **K67 · Cover specialist APIs.** Expose remaining useful operations as typed, documented expert commands. Inventory Python and C++ differences and map notebook, rendering, database, numerical and plugin utilities to their equivalents. Track optional build flags, unsupported platforms and replacements for deprecated wrappers. Provide an issue link for unassigned capabilities.
- [ ] **K68 · Acceptance on a toolkit upgrade.** Compare two supported builds with the same fixtures. Show added and removed operations, schema and numeric changes, affected saved runs and migration guidance. Give every new user-facing gap a checklist ID and a release owner. Retain prior outputs and publish unresolved differences.

## Where to start

These paths apply to the Designer 0.39.0 and Investigator 0.26.0 build.

| I want to… | Start here | What I need |
| --- | --- | --- |
| Build a pharmacophore | **Commands → Pharmacophore builder** | Select features, set distances and keep-out spheres, then test one pose. Easy-Scaffold offers a reviewed transfer in both directions. |
| Inspect one conformer | **Commands → 3D properties & charges** | Compare partial charge models, inspect per-atom areas or examine shape descriptors. |
| Compare poses | **Commands → Compare poses & shapes** | Use Example, choose a shape in Conformer lab or compare the selected docking pose to its input. The original frame stays available. |
| Explore ligand shapes | **Commands → Conformer lab** | Choose a file, workspace compounds, pasted SMILES or Example. Review states, queue the selected ones and open Results. |
| Diagnose a docking miss | **Commands → Blinded complex recovery** | Choose a complex and seed. The search and ranking table separates first-place hits, lower-ranked hits and failures. Export all splits with Full diagnostic CSV. |
| Plan a paired evaluation | **Predict complex → Evaluation plan** | Run Check inputs first. For a held-out target, supply a matching reference PDB and bound SDF or MOL. Save the plan before scheduling a pair. |
| Recount a paired comparison | **Commands → Review paired results** | Open a .psaudit file or explore the synthetic example. Compare first attempts and review missing or rejected measurements, exclusions and retries. |
| Review comparison evidence | **Compare predictions and measurements → All panels** | Open an endpoint to check the sources, usable cases, hold reasons and baseline. |
| Inspect a peptide | **Commands → Peptide chemistry & topology** | Inspect the active model, termini, explicit bonds and stereo. Use Sequence formats for checked conversions. |
| Compare a scaffold draft | **Peptide chemistry & topology → Compare geometry** | Compare the starting peptide to its current coordinates. Use the original geometry to add a review-gated inspection to Campaigns. |
| Measure simulated flexibility | **Peptide chemistry & topology → Simulated motion** | Use a saved Easy-Scaffold draft with linked Dynamics. Compare the starting and edited models on matched production windows. |
| Preview a variation | **Commands → Structure variations** | Select a method and try Local example. To queue a larger batch, review the sample and cap before choosing Draft in Scheduler. |
| Edit fragments or compare a series | **Commands → Fragments & R-groups** | Choose a structure, file or example. From compound search, send checked records to R-groups. |
| Inspect a reaction | **Commands → Reaction editor & atom mapping** | Draw individual components, paste reaction SMILES or SMARTS, or choose a saved reaction record. |
| Preview combinations | **Commands → Multi-site library** | Try Local example or bring a mapped core and site CSV. Review in Scheduler opens an editable job. |
| Inspect a compound alert | **Commands → Functional groups & structural alerts** | Choose a ligand, paste one molecule or use a compound series result. |
| Compare proteins or antibodies | **Commands → Compare proteins & antibodies** | Open the reference and comparison models. Confirm the proposed chains and their coverage. |
| Check whether a close H3 model was retained | **Commands → CDR-H3 & interface results** | Use the bundled results offline. Choose one experiment and an RMSD threshold. |
| Search from a selected ligand | **Commands → Search & compare compounds** | Use project records, a local file or Examples. Choose Queue search for larger files. |
| Review an image, expression measurement or variant | **Investigator** → Patient → Imaging & anatomy or Proteins & NGS | The bundled study library works offline. Use de-identified research excerpts for local imports. |
| Compare a gene or variant with a structure | **Proteins & NGS** → Peptide Explorer → open a model | Check the accession, construct, chain and numbering. Keep the chart above the model or expand either pane. |
| Review paired antibody chains | **Proteins & NGS** → Antibody pairs → Review in Designer | The original reference version and numbering scheme. Use **Tools → Antibody reference library** to inspect stored models. |
| Connect a legacy pin to a structure | **Legacy Investigator** → Pinned observations → Link to Designer | A verified reference sequence, accession, isoform and residue position. Review and open a copy, then use the Investigator link button in Designer to return. |
| Build or edit a peptide, protein or antibody | **Designer** → open a structure or start from a sequence | Local editing works offline. An Investigator peptide draft opens as an idealized model in a new tab. |
| Run a calculation from a design | **Designer** → Tools → Compute Scheduler | Review the source revision, settings and destination. Release held jobs when ready. |
| Transfer a project to another installation | **File** or **Proteins & NGS** → Portable project | Include the source to replay supported edits without the original file. Verify the package before opening a copy. |
| Compare receptor shapes and scores | **Tools → Receptor ensembles and rescoring** | Select a seed and rank for an experimental overlay. Use Docking → Poses to package a result for Investigator. |
| Prepare a ligand or compare chemical states | **Docking → Ligands → Prepare ligand states & ring conformers** | Select a compound. Review states before docking. For the validation panel open **Tools → Ligand states and site preparation**. |
| Predict a protein–ligand complex | **Tools → Predict complex with Boltz-2** | Select a chain or enter a sequence, provide a ligand and choose **Check inputs**. Queue the calculation or add it to a campaign. |
| Compare a prediction with a docking search | **Tools → Predict complex with Boltz-2 → Rank Vina poses** | Choose a completed Vina search. Track calculations in **Compute Scheduler → Tasks** and reopen results in **History**. |
| Review changes in docking contacts | **Investigator → Portable project → Docking poses** | Choose two to four verified poses linked to the same observation. |
| Inspect ligand geometry and pose recovery | **Tools → Ligand geometry and ranking** | Review the five-complex panel. Compare paired errors per seed and export the full table. |
| Compare rigid and flexible pose ranking | **Tools → Receptor flexibility and ranking** | Read the bundled study offline or use Scheduler for a local CPU replay. |
| Manage devices, jobs and checkpoints | **Compute Scheduler** → Tasks, Queue, History or Settings | The docked pane and detachable suite window use the same queue. |
| Find a tool | **Commands** or **Ctrl+Shift+P** | Choose Sidebar for the 25 tools beside the model. Search by task, shortcut or familiar term. Use Ctrl+K for the current selection. |
| Draw a molecule | **File → New molecule** or **Docking → Edit a copy in 2D** | The optional local RDKit environment handles validation. Inspect the original and draft separately. |
| Open an assembly | **Export → mmCIF & assemblies** | Choose the deposited model, biological assembly or explicit crystal neighbors. Open a copy for analysis. |
| Group related compounds | **Scheduler → Molecular library → Group by molecular identity** | Choose a comparison rule. Review registration.csv alongside the source ledger. |
| Plan dependent jobs | **Investigator → Campaigns**, **Run → Research Campaigns** or **Scheduler → Plans** | All three open the same tab. Start with **Compare two structures** or build a plan using **Add stage**. |
| Reuse a verified run | **Investigator → Campaigns → Runs → Revise & reuse** | Review the new job count and the outputs retained from History. |
| Import a compound library | **Scheduler → Add task → Molecular library → Preview records** | Check RDKit, map the input columns and choose how to handle invalid rows. |
| Check an unattended study | **Investigator → Campaigns → Monitor** | Read cached queue data or open a local dashboard.json snapshot. Control remains with the original coordinator. |

## Proposed releases in order

This section preserves release records through the Designer 0.39.0 and Investigator 0.26.0 build. Open checks below carry into the [launch checklist](#launch-roadmap). The [historical comparison](BIOLUMINATE-GAPS.md) cites printed pages in the BioLuminate 1.0 manual.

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
- [x] **Paired study.** Freeze five additional public complexes, input hashes and the 2 Å cutoff. Score after recording every prediction, including failed attempts. Export completed results.
- [x] **Compute Scheduler.** Show independent workers in Tasks, Queue and History. Show progress, input status and elapsed time when available. Preserve the last count after a connection loss.
- [ ] **Acceptance.** Report successes and failures by family and test native Windows, CUDA and a live Colab session. Direct pose recovery does not establish whether agreement improves Vina ranking.

The original follow-up now spans B05–B08, V01–V07 and I04. In the completed known-site comparison, Vina recovered 2/10 first poses and Boltz-2 reranking recovered 3/10. The repeats tied at 3/10 and 2/10. All 30 search orders replayed locally. Physics was off throughout that test.

### Designer 0.41.0 and Investigator 0.28.0 · Follow a finding

**Workspace and earlier requirements.** A single project toolbar now groups file actions and research tools by purpose. Each category draws from the shared command list. Choose a residue to see its revision and address, or clear it to filter and navigate the model by chain, residue name or number. The Agent and Compute tabs appear on hover or keyboard focus without reserving columns. At 1366 × 768 on Windows, the molecular viewport grew from 782 to 854 pixels wide with both tools closed. The right sidebar has 25 tools in a collapsible grid with hover names, keyboard navigation and explanations for unavailable choices. File combines opening, saving and exports. Each menu command and sidebar tool has inline help via ? or F1. Commands → Sidebar reaches the same tools by name, even if the panel is hidden. The third row includes Peptide chemistry, Peptide formats, mmCIF & assemblies, Compare structures and Solvent-accessible area. Results stay beside the model as you focus different sites. The fourth and fifth rows include layers, neighbors, conformation, pockets, preparation preview, hydrogen bonds, crystal and assembly contacts, atom information, chain interfaces and geometry repair. The [sidebar checklist](SIDEBAR-PLAN.md) tracks the ten delivered workflows and 25 additional candidates. Find site preserves the query while comparing sites on the same structure. Molecular surface offers local display presets that exclude molecular data, visibility and job submission. Structure review, revision history, saved selections and views, chain annotations and the peptide builder share the sidebar with Inspect and Design. Measure supports picking in 3D or by chain, residue and atom. Each tool checks the active entry and revision before applying changes. Both Fly cameras accept WASD and the arrow keys. The Windows desktop checks cover draft recovery, tab changes, keyboard measurement, expand and dock, and returning from Easy-Scaffold. These address parts of U02–U06. Cross-suite command parity, preset coverage and the remaining accessibility tests are still open. Tests exercise escape, menu traversal, editing, source atom selection, undo, both docks at laptop width and 125% zoom. Five-person usability and a full accessibility audit are still required. The Scheduler now checks the original worker receipt at first library handoff. A simulated interruption after writing the SDF recovered six matching outputs and rejected damaged exports.

**Investigator.** See [Review & share](RECORD-REVIEW.md) and [data locations](PRIVACY-AND-REPLAY.md). One record now brings together source, units, collection time, missing fields, observation search and spatial uncertainty. Assembly and UniProt region filters are available in the shared Explorer. The public 6KZD entry matched Q16288 position 696 under the monomer filter. An alignment only establishes sequence coverage. Author numbering, construct substitutions and missing coordinates still need review. A synthetic desktop test checked omitted coordinates, damage, contact recalculation and reopening as a separate model. An attached campaign is researcher-selected. It does not establish provenance for an arbitrary structure.

**Series and Agent.** [Assay series](ASSAY-SERIES.md) links exact graphs and qualified measurements, shows pair differences and similarities, and computes enrichment, ROC AUC, RIE and BEDROC with tie handling. The synthetic replay retained six plotted compounds and a test AUC of 0.94444. That number tests software only. In **Compare → Assay series**, choose **Try grouped split** or **Plan split before viewing CSV**. The local split planner keeps structures, ring scaffolds, targets and families together. A Windows desktop test grouped 16 synthetic structures into 12 training and 4 test structures. It checked a blocked single-family split, restoring source labels, saving the assignments and reopening the review at laptop size. A test-only comparison remains exploratory. The planner cannot establish which structures the scoring model saw in training.

**Portable assays.** Windows, Node 24 and local RDKit 2026.09.3 tests in Designer 0.41 used a new receiving process with no chart or worker connection. A second Electron profile reproduced the censored value and ambiguous join, six points and saved ranking. Version 2 stores row decisions, group assignments, fingerprint bits, figure data, query checksums and up to eight linked Scheduler compound searches with their filters and atom matches. A second profile opened a report with two linked searches and removed one independently. Tests also checked duplicate rejection and the eight-search limit. The receiver rejected altered statistics and patterns and flagged missing coordinates. The inventory distinguishes offline checks from actions requiring a worker. The [offline exercise](examples/assay-review/README.md) and answer key are ready for a second reviewer under K50. Use [Agent tools](AGENT-TOOLS.md) for local properties, similarity and scaffold grouping on up to eight pinned compounds. Tests used local RDKit and simulated providers. Portable exports preserve selected identities and settings without carrying the entire queue. Human replay in a separate environment remains open.

### Designer 0.40.0 and Investigator 0.27.0 · Geometry and evaluation

**K35–K37 · Conformer lab.** Review up to 16 connected ligands, each with 2–96 heavy atoms, and choose from at most eight chemical states per input. Input, protonation and tautomer rows retain the source atom correspondence. The annotated graph uses one-based heavy atom positions. Workspace and compound search selections, V2000 MOL/SDF, SMILES and CSV files are supported. Local CPU tasks are limited to 32 candidate shapes per state and 128 overall. The existing docking preparation keeps its original defaults.

The embedding choices include distance geometry, ETKDGv2, ETKDGv3 and the small-ring preset. For a supplied 3D record, use its original state for minimization or fix heavy atom positions as anchors. MMFF94, MMFF94s and UFF run separately with explicit parameter checks. The viewer links energy, cluster and internal-coordinate plots to the 3D structure. Original and minimized shapes export separately. A state with no successful conformers stays visible.

**Acceptance.** A disposable desktop queue tested three input states and 18 candidate slots. Four were pruned and 14 shapes were saved. Integration tests retained invalid records, preserved interleaved source hydrogen numbering and detected a modified plan and report. Independent reruns verified optimizer iteration counts for all three force fields. The original state and model coordinates remain separate. These checks do not establish accuracy on a new docking panel.

**K38–K39 · Compare poses & shapes.** Use two connected 3D V2000 structures with 2–96 heavy atoms. Bring in a docking pose, conformers, project ligands or local MOL/SDF records. For ordinary explicit hydrogens, make heavy copies and check the source numbers before measuring. Shared-frame RMSD is meaningful only when both input coordinate systems agree. The original measurement and the fitted error use the same mapped pairs. The independent fixed-frame symmetry minimum reports its own map. The symmetry search refuses truncated enumeration above 1,024 candidate maps. Explicit pairs, weighted torsion fingerprint deviation and MMFF O3A have separate interpretation and coverage checks.

Shape comparison shows the original, a shape-only fit and an RDKit color-aware fit. A 0.25 Å grid gives approximate weighted overlap and directional protrusions. Feature centers match one to one by type and distance. Directions are descriptive. USR and USRCAT ignore rigid displacement. Save a fitted probe as a distinct SDF, export a table or keep the full JSON report with the original MOL blocks, maps, transformations and settings.

**Acceptance.** A moved copy of synthetic ethyl benzoate measured 5.298 Å in the supplied frame and 0.000 Å after least-squares fitting at display precision. Recomputed results from saved coordinates, mirror rejection, equivalent atoms, hydrogen numbering, missing parameters and feature mismatches have offline tests. These engineering checks cover part of K43. They do not establish prospective docking accuracy or binding affinity.

**K40 · Pharmacophore builder.** Choose sites from a reference ligand or place them by atom or Cartesian coordinate. Each pattern supports 32 required or optional centers, 96 distance rules and 32 excluded spheres. Matching uses a one-to-one assignment in the supplied frame or one rigid fit. It prioritizes required sites, then optional sites, then smaller center gaps. A search that reaches the 2,048-subproblem cap before a solution is inconclusive. The separate Gobbi Pharm2D fingerprint uses whole ligand graphs and skips molecules above 64 detected fingerprint sites. Conformer generation stays in Scheduler. Pruned or failed embeddings do not count as mismatches.

Easy-Scaffold transfers donors, acceptors, nonpolar sites and exclusions in their existing coordinate frame. The preview lists rounded boxes and skipped rules. Confirm the shared frame before appending. A single undo reverses the transfer. The desktop example matched six of seven salicylic acid centers in an aspirin overlay. Marking the unmatched donor optional changed the geometric verdict. An exclusion at the center of the molecule then rejected the pose. Assignment tests include 60 small cases checked against exhaustive enumeration.

**K41 · 3D properties & charges.** A local calculation on one verified V2000 conformer reports 12 scalar measurements and up to 901 RDKit vector components across RDF, MORSE, WHIM, GETAWAY and 3D autocorrelations. Per-atom solvent exposure uses a heavy-atom Lee–Richards surface, RDKit van der Waals radii and a 0.1–5 Å probe. The default is 1.4 Å. Charge overlays show the sum at each atom including bonded hydrogen atoms. Atom-only charges are retained separately. Missing parameters or ill-conditioned geometry produce warnings and blank values. Results include coordinates and an input hash. The aspirin example yielded 328.69 Å² at 1.4 Å and 412.37 Å² at 2.0 Å with the installed RDKit runtime. These examples test software behavior. The K43 software checks and outstanding scientific validation are tracked separately.

**K42 · Trajectory features.** Open **Commands → Track trajectory features** or choose **Track features** in the player. The local CPU reads only the selected blocks of a completed Designer dynamics job. Measure a pair distance, signed dihedral, contact, aligned shape overlap and RMSD, or displacement of one or more geometric centers. Each replica retains its production times, missing values, verified playback atom numbers and block hashes. Clicking a point restores its frame and alignment. The desktop test used two synthetic replicas of a ten-residue fragment. An added hydrogen in the prepared topology shifted atom numbers. The checked map still linked playback atom 2 to prepared atom 3. The chart reopened replica 2 at 8 ps of production, playback frame 9 including equilibration.

**V05 · Linked dynamics review.** From a completed Designer simulation choose **Track features → Pocket volume**. Use a fixed sphere in the aligned input coordinates to compare free space with and without a group of atoms. Open a chart point to see the same sphere in the original frame. The sphere disappears when alignment is off. The report links to preparation and dynamics in Scheduler. **Set up helicity** and **Track features** pass the time window, replica selection and sampling interval between the two tools.

**Desktop check.** A temporary two-replica test on synthetic motion of a 1UBQ fragment withheld two consecutive frames in replica 1. The chart retained 4 of 6 measurements and showed a gap. Replica 2 retained all 6. At 8 ps the same aligned grid measured 169.875 Å³ with all matched atoms and 173.125 Å³ without playback atom 5, a difference of 3.25 Å³. The chart reopened frame 9 and returned to the same measurement. The values test the implementation only. A fixed sphere may include solvent outside a pocket and does not establish ligand access.

**K43 · Offline checks.** The geometry suite checks equivalent atoms, chirality, small rings, absent force-field parameters, injected embedding failure, preserved input coordinates and the saved versus recomputed fit. A displaced cyclohexane chair and twist-boat gave a fixed-frame RMSD of 6.2473 Å. Fitting the same six atoms gave 0.37474 Å and preserved the original error. Reopening the fitted MOL reproduced the aligned RMSD within 0.00009 Å, torsion fingerprint deviation within 0.0001 and shape overlap within 0.0005. The trajectory fit agreed with the unrounded RMSD within 0.00000001 Å. A separate synthetic prediction with confidence 0.99 and a 2.18 Å error still missed the 2 Å cutoff. No assay value was supplied. These software checks leave independent evaluation, comparison with experimental endpoints and second-reviewer reproduction open.

**V03 and V04 · Partial.** The frozen seven-complex recovery panel now reports both top-one and top-five hits, distinct targets, planned repeats and failure reasons. The two held-out ligand targets and two held-out antibody targets each had three seeds. Neither track had a retained hit in its six runs. In the development split, 3PTB seed 127 recovered the pose at rank five (1.842 Å). There are at most five saved poses per seed. A miss cannot distinguish failure to generate a pose from discarding it before the retained list. Other populations and matched preparation controls remain outstanding.

**V01 and V02 · Available for review.** Direct Boltz-2 accepts a saved paired plan for one protein chain and one small molecule per target. Freeze up to 32 rows, including development and excluded cases. Review the exact-sequence, ligand and ring-framework checks alongside the manually assigned families, series and possible training overlap. Each held-out case uses one seed and one prediction per physics setting on CPU or CUDA. The CPU may be on a verified Linux SSH worker. Scheduler keeps new pairs held until release. The CSV retains failed arms, missing targets and later attempts. The primary endpoint uses the unrounded 2 Å threshold after whole-chain Cα alignment. The intervals describe marginal recovery rates.

**Checks so far.** The offline desktop test caught a shared family and restored a saved plan. Synthetic coordinates passed through Scheduler and the production geometry reader. The audit distinguished a 2.18 Å miss from a 0.30 Å recovery and rejected a changed report. Only the predictions were simulated in that bridge test. No inference or experimental performance claim follows from this check.

**V06 · Seven panels reviewed.** Open **Compare predictions and measurements → All panels**. Rebuilding the seven reference panels from the saved sources reproduced all 84 rows. Of 58 planned comparisons, 51 had values on both sides. The remaining 26 rows belonged to development. The antibody binding panel compares two measured changes in Kd against their respective wild types. There are three comparable pairs, six non-binders by thermophoresis and one missing surface plasmon resonance measurement. The recovery panel correctly forecast 10 of 12 outcomes, including misses. The top pose met the recovery cutoff in only 2 of 12 cases. These examples remain on hold. The published stability and coupling summaries lack original parameter and convergence records.

**V07 and K43 · Offline recount.** **Evaluation plan → Review & save** captures a .psaudit file with the frozen plan, task order, first-attempt measurements, unverified or missing results and the summary. **Commands → Review paired results** and the independent Python reader recompute the denominator, hits, gains, losses, pending targets and marginal Wilson intervals. They agree on the six-target synthetic example and reject the twelve altered examples in the automated checks. The geometry test also passes the production reference reader and both recounts on a temporary queue with synthetic predictions. The portable file excludes raw structures and worker messages. It cannot establish the authenticity of the source, detect omitted task history or remeasure a pose. File checks alone do not complete independent scientific validation.

**V01, V02 and V07 · Frozen pilot.** Open **Predict complex → Evaluation plan → Open PDB benchmark**. The [screen and protocol](examples/paired-benchmark.md) cover 799 candidate entries, 15 detailed structure checks and three selected X-ray complexes. The frozen CPU plan includes 9I9G, 9X53 and 9M3N, five development records and 12 detailed exclusion reasons. The three selected targets have no exact sequence, ligand or ring-framework match in 44 earlier cases. Training overlap is unknown. Crystal neighbors contact two of the ligands. The same preview checks passed in the desktop, public and custom Scheduler code. The Scheduler ran the frozen pairs one at a time on the Linux CPU. The coordinator checked each first attempt. The verified register (0593a402a19e) recorded **0/3 recoveries without physics and 0/3 with physics**. For 9I9G and 9X53, the plain ligand failed stereochemistry checks. With physics, the ligand RMSDs after receptor alignment were 19.71 Å and 23.66 Å. Neither met the recovery criterion. The 9M3N pair failed analysis with no usable prediction and a reported stereocenter change. Both arms count as misses under the original protocol. There is no measured RMSD for that pair. This pilot cannot establish a general recovery rate or superiority of either setting. Independent review remains open.

**First attempts.** Scheduler reserves the first local held submission for each plan row in one transaction. Repeated submissions return the existing task. Ordinary copies lose the plan receipt. Edits and device changes cannot replace registered settings. The desktop review rechecks saved pose bytes before accepting a completed pair. Interrupted tasks remain final failures. The portable summary still needs original files for coordinate verification.

**Still open.** Independently reproduce both arms of the frozen CPU pilot. Retain per-case files and timing, review actual chemistry and contacts, publish the rows and independently reproduce the summary. The desktop checksum protects against accidental edits. Preserve original queue history separately.

### Designer 0.39.0 and Investigator 0.26.0 · Peptide chemistry

**Structure and sequence.** Desktop checks exercised a Fab’s disulfide connections, the 41-definition library, a residue export, a cyclic HELM record, a capped peptide with a D residue and a disulfide, an unknown monomer and a linear draft. Tests reopen standard, closed and modified project models. The inspector distinguishes observed geometry from a declared identity. It does not parameterize a simulation. Single-chain sequence previews support up to 64 residues and 512 atoms. Preserve unsupported monomers, extra polymers, linkers and original attachments in the source file. Only verified linear records can create a new idealized chain directly.

**Easy-Scaffold.** Select a numbered marker to review priority, tolerance, placement conflicts and unmet requirements. A returned draft carries the original sketch, source digest, revision, seed and layout review in the portable project. The desktop test reopened its serialized sketch and jumped to the source. A marked ligand can export a core, attachment sites and directed bonds in the original frame. Only matching source geometry and connectivity can reload those notes. Constraints are annotations. Automated editing does not enforce them. Grid overlap is a geometric check. It does not estimate binding.

**Structural alerts.** A desktop check inspected a single molecule, recorded a match-specific note and exported a table. Rule sources, atom indices and unavailable or truncated results are identified. User notes do not alter the original rule. Alerts cannot determine clinical safety, efficacy or toxicity.

**Sketch comparison and transfer.** The draft review compares heavy-atom occupancy in the original frame, Cα displacements, backbone angles and local packing. The overlay also shows ligand core and attachment annotations. Static packing and angle changes cannot establish flexibility. A desktop test added a review-gated inspection of the original peptide to an isolated campaign and saved the draft. A portable bundle test restored the sketch from a checked PDB and rejected altered coordinates. Reopen the reference protein separately. The inspection input includes the peptide and its sketch, without the reference protein or Investigator notes.

**Fragment and series review.** Manual cuts and BRICS support up to 12 non-ring single bonds in one connected molecule of up to 128 atoms. Rejoining checks labels, valence, the expected attachment graph and stereochemistry. Replace a piece through its mapped SMILES. Explicitly stereochemical pieces are protected from replacement. RECAP displays up to 24 first-level alternatives. A comparison uses up to four ordered cores and 32 records. Ambiguous placements are flagged. Unverified rows remain in the table and are excluded from pairs. A desktop check covered two cuts, a rejected missing label, a verified replacement, matched atom highlighting, CSV export and returning a copy to the editor.

**Reaction records.** The component editor and reviewer handle supported reaction SMILES, SMARTS, RXN and RD files. They check maps and compare stereo, bond changes and structural and difference fingerprints. Exports are withheld if the checked record would change on reload. The desktop check opened an example, edited a reactant in the drawing editor, exported a record and identified a duplicate atom map.

**Library acceptance.** A chiral reference pair decomposed into two labeled sites and rebuilt as the two distinct originals plus two recorded duplicates. A separate test sampled six combinations with a cap of five. Two were accepted, two were duplicates, one was invalid and one was beyond the cap. Cancellation after two attempts left a verified checkpoint. The resumed worker processed the remaining three only. Desktop review passed the file checksum, cap and mapped core to an isolated Scheduler form without submitting a job.

**Simulated motion.** The peptide review reads completed Scheduler results for the exact draft revisions. It checks matched sites, protocols and production windows before reporting Cα RMSF and the change after editing. A synthetic two-replica reference with known expansion, translation and rotation reproduced both the analytic RMSF and sample SD within 10⁻¹² Å. A rigid-body control gave zero to the same tolerance. The desktop test rejected a changed summary, exported both revisions and located a residue in the edited model. These are software and numerical checks. Real sampling quality and experimental flexibility require separate evaluation.

**Variation acceptance.** Positional variation, link nodes, repeating units, heterocycle rules, deprotection and two fixed reaction templates share a six-attempt preview and a 1,000-attempt ceiling. The six examples produced 16 accepted records, three duplicates and one rejected attempt. A verified resume after three records reproduced the uninterrupted output byte for byte. The desktop check reproduced the reviewed sample in Scheduler with an isolated profile. Only built-in rules execute. Generated graphs have no demonstrated synthetic feasibility, binding or clinical utility.

### Designer 0.38.0 and Investigator 0.25.0 · Protein and compound comparisons

**Local verification.** 603 Designer tests and 106 focused Scheduler and chemistry tests passed. Desktop checks used a temporary profile, disposable queue and local examples. The partner check kept the selected heavy and light chains fixed and reopened the second cluster from the saved 64-trial example.

**Desktop acceptance.** A temporary profile compared ubiquitin with its K48A variant and exported the alignment. A second check opened D1.3 Fab, inspected its six observed loops, exported the CDR-H3 table, pinned a review to a synthetic chart and located the original sites. Ambiguous pairs, incomplete loops, insertions, missing coordinates and combined substitutions have regression tests. Protein review runs in a background worker for up to 16 open entries and 105,000 atoms. Unresolved matches remain unassigned.

**Reading the loop results.** The five views cover 18 distinct structures. Three rank experiments reuse nine structures. The guided and long-loop methods share the other nine. Each deposited sequence and coordinate hash was checked. The closest retained model and the model selected by the ranking method are reported separately. For the first nine rank targets, no retained model reached 2 Å Cα RMSD. This result alone cannot tell us whether a discarded model met the threshold. Framework grouping uses the nearest human IGHV reference with at least 50 shared positions. True lineage and independent family-wide performance remain unverified. Existing job reports show displacement from the input and predicted interface contacts.

**RDKit checks.** A placed ligand and its library copy returned the six expected ring atoms. An eight-molecule example produced six hits with two stereoisomers. The desktop test inspected a Morgan contribution map, pinned a second alignment, exported its mapping, checked the Scheduler settings and opened a two-record MaxMin campaign draft. The run was left unsubmitted. Tests compare indexed and exhaustive searches, validate cache invalidation and exercise malformed, empty, capped and timed-out inputs. A separate test read the verified subset back through the library worker. Scanner timeouts apply between rows. One RDKit operation can take longer. Interactive requests have a separate 30-second limit.

**Remaining acceptance.** Keep A01 open for persistent cross-edit mappings after chain reassignment. A04 needs independently verified family labels. K17–K18 have text input and a basic SMARTS builder, with richer graphical CXSMARTS and generalized-query construction still open. K19 uses a reusable vector cache and rebuilds bounded substructure batches while scanning the source. K20 still needs unfolded sparse fingerprint output. K23 needs direct assay-result navigation and explicit decoration tables. K26 still needs the independent U07 walkthrough. Live devices and model downloads were excluded.

### Designer 0.37.0 and Investigator 0.24.0 · Molecular identity and workspace controls

**Windows laptop, December 30, 2026.** The 584 Designer tests and 84 focused Scheduler and RDKit tests passed. Three desktop checks used disposable profiles, local example structures and a temporary queue. They exercised molecule editing, assembly review, preparation rollback, campaign presets and Investigator measurements. Remote execution and new Boltz-2 inference were excluded.

**Workspace.** Commands searches menu actions and contextual tools, including synonyms and keyboard shortcuts. The tool dialog identifies the entry and selection. Escape cancels a mutation preview. Task forms have inline errors, reset and personal numeric, choice and checkbox presets. The two docks were checked at 1366 × 768 and at 125% scaling on a 1740 × 980 layout. Narrow displays can keep one dock in the foreground. U02–U06 still need a suite-wide audit of command parity, scope, return paths, default explanations and keyboard access. [First-use acceptance](USABILITY.md) awaits five participants.

**Structures.** Tests covered alternate locations, insertion codes, distinct models, long chain IDs, protein and ligand links, metal coordinates, edited structures, corrupt records and project observations. An exported 4,309-atom structure reopened with the same atom count. Working copies use one-character chain aliases. Crystal neighborhoods require supported explicit symmetry operators. Complete source metadata survives verbatim export of an unchanged deposit. Save chart and task links with the project. Preparation reports flag gaps, alternate sites, missing atoms, metals and unsupported components. Hydrogen placement and automated local repair are separate operations. Plot history and saved pins check atom identity. M03–M05 still need complete linked-view coverage, more preparation choices and visible performance acceptance. [Benchmark details](SCALE-RESULTS.md) distinguish offscreen throughput from display frame rate.

**Chemistry.** The local editor test read a chiral molecule, added and undid an atom, discarded a proposed 3D copy, saved a library record, reopened the project and selected atom 2 using the linked view. Tests covered charged and isotopic records, salts, aromatics, metal coordination, stereo, SD properties, JSON, invalid input, record lookup, export warnings and registration under eight policies. Registration preserves rows and measurements. The editor compares one pair at a time. The project library accepts V2000 copies and searches InChIKeys locally. K08–K14 have remaining work on full text and atom synchronization, larger aligned sheets, abbreviation expansion, complex group preservation, uncommon stereo, custom chemical rules and inferred bond review. K16 still needs a complete independent keyboard-only walkthrough.

### Designer 0.36.0 and Investigator 0.23.0 · Reusable pipelines and RDKit import

**Windows laptop verification, December 30, 2026.** Both desktop checks used temporary profiles and queues. Crambin and ubiquitin returned 46 and 76 residues. An unchanged revision offered two verified results and zero new jobs. The desktop checks covered a missing input, a review gate, draft recovery, branching, template and Monitor navigation, compatible file selection and docked and detached Scheduler windows. The direct Boltz-2 form retained the physics setting without starting inference.

**P01–P05.** Tests covered type mismatch, multichain warnings, conditional joins, skipped outputs, concurrency, approval after reuse, modified input files, damaged results and tampered attachments. File types are offered for declared task outputs. A custom path from an old plan still requires a worker check. The run comparison currently summarizes structure inspections. Time budgets use estimates and elapsed time is unknown without measurements.

**K01–K06.** A local RDKit import preserved both stereoisomers and accounted for a duplicate and a malformed record. Clean and resumed exports matched. A forced interruption recovered 128 source rows from a 64-row checkpoint. The importer uses one CPU thread per job and assigns IDs in input order. Tests also covered gzip, stop versus quarantine, missing RDKit, and rejected query or reaction files. Local preview samples up to 12 rows. Check the final ledger for the entire file.

**Still open.** Simulated connection loss and interrupted retrieval passed locally. P06–P08 need a live coordinator, controlled disconnects and a rollback rehearsal. Keep existing workers in charge. K01, K02, K04, K05 and K06 still need per-device checks, complete atom and conformer provenance across workers, resource and route validation, consistent action coverage and remote acceptance. No remote or cloud tasks were run during this release.

### Designer 0.35.0 and Investigator 0.22.0 · Campaigns and direct complex prediction

The Windows desktop test used an isolated queue with local files. After a tab switch and reload, the editor recovered the selected stage and unsaved name. Removing 1CRN.pdb from the test copy identified the blocked step and offered **Edit blocked task**. Restoring the file allowed one run with two inspections. Crambin had 46 residues and ubiquitin had 76. Both Scheduler windows opened the same Campaigns tab.

The direct prediction form saved a 76-residue chain and ligand as a CPU stage with physics enabled. Offline tests inspected the worker arguments and read existing model files. They did not run fresh inference. B08 remains open.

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

- [x] **Docked and detached Scheduler** · Review held submissions, release, pause or cancel supported work, inspect history, repeat a task and retrieve outputs. Both views share one queue.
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
| Investigator | Run the combined desktop proof. Check the research catalog, a local record, missing data, case isolation and an invalid import. Include the Campaigns tab when available. |
| Compute Scheduler | Run the Scheduler tests. Release a held CPU inspection from the detached pane and verify the same job ID and report after docking it. Test SSH and cloud recovery separately where configured. |
| RDKit | For each changed chemistry operation, compare a known answer and a failing example in the UI and worker. Record toolkit build, input identity, units, tolerance, warnings and result. Reopen an older file and retain the original result. |
| Research Campaigns | Use an isolated queue. Test draft recovery, dependency order, intentional pauses, archive integrity, reconnection and blocked stages without changing an active deployment. |
