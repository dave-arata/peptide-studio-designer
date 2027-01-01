# Chain assignment and short loop benchmark

Run `node panel.mjs` with Node.js 22 or later to print a fresh JSON result. No network, chart, project or GPU is required. The Scheduler runs the same script under **Template and loop validation** on the local CPU. The included `result.json` records a reference run. The program never reads it to generate its predictions.

## Coordinate sources

The four unmodified PDB files are public Protein Data Bank entries. See each RCSB page for deposition details and the original study.

| Entry | Structure |
| --- | --- |
| [1HHO](https://www.rcsb.org/structure/1HHO) | Human oxyhemoglobin |
| [2HHB](https://www.rcsb.org/structure/2HHB) | Human deoxyhemoglobin |
| [1MSO](https://www.rcsb.org/structure/1MSO) | Human insulin, T6 |
| [1TRZ](https://www.rcsb.org/structure/1TRZ) | Human insulin, T3R3 |

The script checks each file against the SHA-256 manifest in `panel.mjs`. Preserve original bytes, including line endings.

## What the panel measures

* **Assignment.** For each structure pair, the moving chains are reversed and relabeled. The assignment calculation sees only residue sequences. The second test introduces equivalent copies. Success requires declining the ambiguous matches.
* **Loop closure.** The script removes ten predefined segments of 3–6 residues from their environments, then rebuilds each backbone using the retained flanks, sequence and surrounding atoms. Cα RMSD in ångströms is measured in the fixed coordinate frame. The first column scores the top-ranked candidate. The closest column uses the answer after prediction and is only a diagnostic. Anchor error measures the right boundary fit.
* **Denominators.** Failed closures count as attempts, never as successful recoveries. The median uses closed segments only. The 2 Å fraction uses all ten attempts.

The two protein families and repeated sites are correlated examples. This is a regression check on short segments with known boundaries. It does not measure performance on long loops, unrelated proteins, whole complexes, binding or clinical outcomes.
