# Easy-Scaffold

**Designer 0.20.0** lets you sketch where a scaffold should go, inspect alternative paths and keep a record of how each layout was generated. A path is a set of neighboring cubes. It has no molecular bonds or sequence.

![A four-region sketch above ubiquitin with a candidate path shown in teal](scaffold-example.png)

## First sketch in under a minute

1. Open the Ubiquitin example. Choose **Tools → Easy-Scaffold** or press **Ctrl+Shift+K**. You can also right-click a site and search for “scaffold”.
2. Leave **Snap** at 5 Å and choose **Try example** in the empty inspector. Select a box to see its lower corner and dimensions. Drag a face to resize it, or enter an exact value.
3. Choose **Generate layouts**. Switch between the results and **Sketch only**. Read the target count before comparing fit scores. A missed region is identified by its number in the inspector.
4. Move a box with Shift-drag or change a requirement. This clears the old results. Generate again to see how the paths changed. The protein remains locked.
5. Use **Save** inside the editor for a `.psscaffold` sketch. Keep the corresponding `.psdesign` project. **Done** can keep a sketch in the current session. Save it before switching revisions or quitting Designer.

## Controls

| Input | Action |
| --- | --- |
| 1 · Edit | Select a region, drag a face or edge to resize, Shift-drag to move. Use the position and dimension fields for exact coordinates. |
| 2 · Add | Place a box on a face or grid. **Above site** puts one above the occupied column at the selected residue. |
| 3 · Delete | Remove a user-created region. |
| 4 · Paint | Assign the chosen requirement to another region. |
| 5 · Pick | Sample the requirement of a region. |
| Right drag, middle drag, wheel | Orbit, pan and zoom. Use the view cube to align to an axis. |
| F, Ctrl+Z, Ctrl+Y | Fit the view, undo and redo. |
| Ctrl+S, Ctrl+O | Save and reopen a sketch in Easy-Scaffold. |

Each coordinate is in ångströms in the original structure frame. A 30 Å block is useful for a rough envelope. Use 10, 5 or 1 Å for finer work. The grid controls the size of the cells used by the search. Changing it preserves the measured box dimensions. A narrow box can touch multiple cells.

## How to read a layout

**Amino acids** gives each residue type a color. Use **Color key** for the legend. The reference includes all non-water heavy atoms in the loaded model. At 1 Å, cell centers within 1.4 Å of an atom center are included. At coarser settings each atom contributes its containing cell. The closest atom to a cell center wins a color tie between residues, with input order breaking exact ties. A grid approximation can hide narrow gaps or miss a collision between atoms.

| Requirement | What the search checks |
| --- | --- |
| Anchor | A distinct unoccupied cell inside the target must share a face with the reference. |
| Keep clear | Every cell overlapping the box is excluded, including during routing. |
| Flexible, Nonpolar, H-bond donor, H-bond acceptor | Mark the requested location and carry its label with the target. All four use the same geometric test. A match means a distinct cell intersects the box. Flexibility, polarity and hydrogen bonding remain untested. |

**Coverage comes first.** Each matched target gets a distinct cell. Connector cells are added between targets. The search never crosses reference cells or keep-clear cells. The fit score is `hits / (targets + 0.25 × (1 − hits / blocks))`. With equal coverage it favors shorter paths. A score near one is a measure of geometric coverage and compactness. It is unrelated to probability, binding energy or clinical benefit.

The editor runs a bounded search in a local background worker. It tries 36 seeded orders and returns up to 12 distinct cell sets, with the highest score first. It samples large volumes, limits the number of path searches and may miss feasible solutions. A failed search is inconclusive. Try a different grid or seed, or inspect unusually distant or blocked regions. Limits include 64 boxes, 200,000 reference cells and 4,096 cells per path layout. The search can stop before all targets have been tested.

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
| **3 · Proposed for 0.21** | Per-region tolerances, required versus optional targets, orientations and explicit exclusions | Show exactly why each region passes or fails. Test equivalent sketches at multiple grid resolutions. |
| **4 · Geometry validation in 0.23 (proposed)** | Compare the sketch against known, user-supplied structures using atom-level measurements | Report missed contacts and false matches on independent examples. Keep the original geometry available for inspection. |
| **5 · Candidate review in 0.29 (proposed)** | Evaluate a library of user-selected reference candidates against the sketch. Review the supporting measurements side by side. | Estimate error on held-out examples, group related structures and retain failures. Keep chemical feasibility separate from grid coverage. |
| **6 · Molecular proposals** | Assess whether a validated molecular design method can use those constraints. Route expensive jobs through Compute Scheduler. | Require independently checked geometry, reproducible inputs, appropriately scoped benchmarks and expert review before treating a proposal as a molecular candidate. |

The first two stages are available now. See the [suite roadmap](SUITE-ROADMAP.md#proposed-releases-in-order) for proposed release tests. Later stages remain research and engineering work. No medicinal or therapeutic conclusion follows from an Easy-Scaffold fit.
