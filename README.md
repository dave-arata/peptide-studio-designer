# Peptide Studio – Designer 0.1.0

Desktop CAD for peptides, proteins and antibodies. This is a local engineering preview. [Roadmap and acceptance tests](ROADMAP.md) · [Example sources and CDR mappings](examples/README.md)

## Try the three starting projects

Open **Peptide Studio - Designer** from the Windows desktop or Start menu. Designer runs separately from Compute Scheduler. There is no job submission or remote device access in this version.

1. **Antibody.** The first tab shows the D1.3 Fab bound to lysozyme. Pick **H** in Chains, select CDR3 and click **Focus**. The inspector shows coordinates, angles and neighbors. **Interface** colors residues across chain boundaries in magenta. Toggle it off to return to annotated loop highlighting. **Export → Interface contacts** writes one row per residue pair. The role columns distinguish heavy–light from antibody–antigen contacts.
2. **Protein.** Switch to **Ubiquitin**. Click a residue or search by motif or residue number. Use **File → Duplicate project** for a branch. In **Design** choose a substitution, inspect a **Preview** and switch between available side-chain orientations. Click Preview again to cancel or **Apply mutation** to commit. **Compare** overlays the preceding geometry. Undo and redo affect only the current project. Backbone rotation changes downstream coordinates and can have a large effect.
3. **Peptide.** Open **Trp-cage** or **New peptide**. Enter a single FASTA record or sequence using the 20 standard amino acids. Choose an idealized helix, strand or extended chain. Inspect short chains as sticks. For a measurement, select **Measure** and pick two atoms for distance, three for angle or four for signed torsion. A fifth pick starts over. Press Esc or toggle Measure to stop.

Click **Annotate** for chain roles and up to three ordered, non-overlapping CDR ranges per chain. Endpoints are inclusive author residue numbers, with insertion codes where present. The bundled Fab comes annotated. For other antibodies, verify and enter the assignments yourself. There is no automatic antibody numbering or loop prediction.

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

Coordinates use Å and angles use degrees. PDB/mmCIF import displays the first coordinate model and does not expand a biological assembly. This mmCIF subset requires PDB-compatible author IDs and fields, including single-character chains. Unsupported structures may be rejected. mmCIF secondary structure stays in the project. There is no mmCIF export. Edited PDB files omit stale sequence and secondary-structure records.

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

The first install downloads the npm dependencies and Electron runtime. Runtime files and examples are local afterwards. To install a separate copy under `%LOCALAPPDATA%\Programs\Peptide Studio Designer\0.1.0` and create current-user desktop and Start menu shortcuts, close the installed app and run `.\install.ps1 -Launch`. The installed app uses the copied Electron runtime, independent of the source tree. For removal, close Designer, remove its two shortcuts and its version directory. Save any recovered work before removing its separate AppData folder.

Run `npm run proof` from source for a hidden Electron desktop test with isolated temporary recovery files and automated file picker responses. It exercises real rendering, edit controls, measurements, image, coordinate and contact exports, project save/open, reload and the builder. Desktop captures go in `preview/`. Append `-- --network-test` to also check the RCSB fetch with 1UBQ. Ordinary tests run offline. The isolated session contains only public examples and generated test models.

## Source and credits

The source is licensed under the [MIT license](LICENSE). The included Windows icon is shared with Peptide Studio Compute Scheduler. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) supplies WebGL rendering. [Electron](https://github.com/electron/electron/blob/main/LICENSE) supplies the desktop runtime. Its license and Chromium notices ship beside the executable, with Three.js licensing in the application dependency tree. Archive data and annotation provenance are covered in [examples](examples/README.md). No proprietary modeling engines or private research data are bundled.
