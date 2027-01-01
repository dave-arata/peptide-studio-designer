# Easy-Scaffold

**Designer** lets you sketch a scaffold against a locked reference, compare connected layouts on several grids and bring an idealized peptide draft back to Designer. The voxel search checks available space. A separate step proposes sequences. Neither step tests folding or binding.

![A four-region sketch above ubiquitin with a candidate path shown in teal](scaffold-example.png)

## First sketch in under a minute

1. Open the Ubiquitin example. Choose **Tools → Easy-Scaffold** or press **Ctrl+Shift+K**. You can also right-click a site and search for “scaffold”.
2. Leave **Snap** at the default 0.5 Å and choose **Try example** in the empty inspector. Select a box to see its lower corner and dimensions. Drag a face to resize it, or enter an exact value.
3. Set the selected target to **Optional**. Choose **Generate layouts**. Switch between the results and **Sketch only**. Select a missed region in the results to see its location and the reason it was missed.
4. Use **Compare grids** to check the same coordinates and seed at 0.5, 1, 5, 10 and 30 Å. Compare required coverage first. Different grid sizes represent different physical volumes per block.
5. Choose **Generate peptide candidates** when the layout covers all required regions. Review the sequences, select one and choose **Add peptide to Designer**. The new tab contains the draft and shows the original entry as a separate layer.
6. Save the original project to retain the sketch at its matching coordinates. Use **Save** inside the editor for a separate `.psscaffold` sketch. Half-ångström sketches use format version 3. Older sketches remain readable.

## Controls

| Input | Action |
| --- | --- |
| 1 · Edit | Select a region, drag a face or edge to resize, Shift-drag to move. Use the position and dimension fields for exact coordinates. |
| 2 · Add | Place a box on a face or grid. **Above site** puts one above the occupied column at the selected residue. |
| 3 · Delete | Remove a user-created region. |
| 4 · Paint | Assign the chosen requirement to another region. |
| 5 · Pick | Sample the requirement of a region. |
| Right drag, middle drag, wheel | Orbit, pan and zoom. Use the view cube to align to an axis. |
| Fly | Right-drag to look while moving with WASD or the arrow keys, Space to rise, Ctrl to descend and Shift for speed. The editor starts with the current Designer camera mode. |
| F, Ctrl+Z, Ctrl+Y | Fit the view, undo and redo. |
| Ctrl+S, Ctrl+O | Save and reopen a sketch in Easy-Scaffold. |

Each coordinate is in ångströms in the original structure frame. A 30 Å block is useful for a rough envelope. Use 10, 5, 1 or 0.5 Å for finer work. Position, size and tolerance accept half-ångström increments. The grid controls the size of the cells used by the search. Changing it preserves the measured box dimensions. A narrow box can touch multiple cells.

## How to read a layout

Use the reference menu at the upper left to switch between **Amino acids** and **Requirements**. The requirements palette assigns one illustrative group to each residue. It treats glycine and proline as flexible, acidic and amide residues as acceptors, arginine, lysine, histidine, serine and threonine as donors, and tyrosine, phenylalanine and tryptophan as anchors. It labels the remaining standard residues nonpolar. This is a display convention. It cannot establish local flexibility, protonation or hydrogen bonding.

The reference includes non-water heavy atoms in the loaded model. At 0.5 and 1 Å, cell centers within 1.4 Å of an atom center are included. At coarser settings each atom contributes its containing cell. The closest atom to a cell center wins a color tie between residues, with input order breaking exact ties. New sketches try 0.5 Å first, then 1 Å and coarser grids when the cell limit is reached. Existing sketches retain their original grid. A grid approximation can hide narrow gaps or miss a collision between atoms.

For a specific shape, choose **Add → Amino acids**, choose one of the 20 standard residues and click on a face or choose **Above site**. Choosing a residue in Edit mode replaces the selected region. The shape comes from an idealized heavy-atom template without terminal OXT. Its size is fixed. Drag to move it or set the lower XYZ corner. A direction rotates the template toward one of the six axes. For ordinary boxes, a direction requires a neighboring connector cell on that side. Tolerance expands each side of an ordinary box. For residue templates it allows translation in whole grid steps up to the specified distance along each axis. An excluded region reserves the shape and its margin.

| Requirement | What the search checks |
| --- | --- |
| Anchor | A distinct unoccupied cell inside the target must share a face with the reference. |
| Keep clear | Every cell overlapping the box is excluded, including during routing. |
| Flexible, Nonpolar, H-bond donor, H-bond acceptor | Mark the requested location and carry its label with the target. All four use the same geometric test. A match means a distinct cell intersects the box. Flexibility, polarity and hydrogen bonding remain untested. |

**Coverage comes first.** Each matched target gets a distinct cell. Connector cells are added between targets. The search avoids reference cells and excluded volume. Each required hit carries weight 1 plus the number of optional targets. Optional hits carry weight 1 each. The fit score is `weighted hits / (total target weight + 0.25 × (1 − hits / blocks))`. With equal coverage it favors shorter paths. This score measures grid coverage and compactness only.

**Peptide drafts.** A branched layout has no unique sequence order. The draft starts at the first matched region in sketch order, then visits the nearest remaining region. Designer inserts spacer positions at roughly 3.8 Å intervals between those landmarks, up to 256 residues. A placed amino acid fixes that letter. Other positions use short, predefined lists for each label, producing up to three distinct sequences. Designer fits extended, strand and helix starting structures to these landmarks, then keeps the lowest Cα root-mean-square distance. The project properties show this distance and the sequence. A straight segment between two landmarks can cross occupied space even if the routed blocks avoid it. Check clashes, geometry and fit before using a draft for further work.

The editor runs a bounded search in a local background worker. It tries 36 seeded orders and returns up to 12 distinct cell sets, with the highest score first. It samples large volumes, limits the number of path searches and may miss feasible solutions. A failed search is inconclusive. Try a different grid or seed, or inspect unusually distant or blocked regions. Limits include 64 boxes, 500,000 reference cells at 0.5 Å (200,000 otherwise) and 4,096 cells per path layout. The search can stop before all targets have been tested.

## Repeat a result

Choose **Export check**. In Investigator 0.7.0, open a local project and choose **Easy-Scaffold**. Load the JSON, review its revision and settings, then choose **Save to project**. Load a second report to compare runs. Choose **Case package** to include the saved check in an offline report. No coordinates are in the check. A checksum detects changes but cannot identify who created a report.

Keep the molecular project and sketch separately for a full replay. From the Designer source folder, use Node.js 24 to verify the bundled [synthetic input](examples/scaffold-input.json) and [summary](examples/scaffold-check.json), or specify your three files.

~~~text
node check-layout.mjs
node check-layout.mjs project.psdesign sketch.psscaffold check.json
~~~

The first command reproduces twelve layouts from a simple grid example. The second reconstructs the selected revision, checks its coordinates, rebuilds the occupied grid and compares the entire regenerated summary. Both commands run offline.

## Development roadmap

| Stage | What the user gains | Acceptance check |
| --- | --- | --- |
| **1 · Available in 0.20** | Colored occupancy grid and editable requirements with precise dimensions | Open the same structure and sketch, recover identical regions, and reject a changed reference. |
| **2 · Available in 0.20** | Seeded layout alternatives and Investigator review | Reproduce the same summary on a second machine. Preserve partial matches and blocked regions. |
| **3 · Available in 0.21** | Per-region tolerances, priorities, orientations, exclusions, residue templates and sequence drafts | Show each missed region, compare grids and open the selected draft alongside the reference. |
| **4 · Geometry validation in 0.23 (proposed)** | Compare the sketch against known, user-supplied structures using atom-level measurements | Report missed contacts and false matches on independent examples. Keep the original geometry available for inspection. |
| **5 · Candidate review in 0.29 (proposed)** | Evaluate a library of user-selected reference candidates against the sketch. Review the supporting measurements side by side. | Estimate error on held-out examples, group related structures and retain failures. Keep chemical feasibility separate from grid coverage. |
| **6 · Molecular proposals** | Assess whether a validated molecular design method can use those constraints. Route expensive jobs through Compute Scheduler. | Require independently checked geometry, reproducible inputs, appropriately scoped benchmarks and expert review before treating a proposal as a molecular candidate. |

The first three stages are available now. See the [suite roadmap](SUITE-ROADMAP.md#proposed-releases-in-order) for proposed release tests. Later stages remain research and engineering work. No medicinal or therapeutic conclusion follows from an Easy-Scaffold fit.
