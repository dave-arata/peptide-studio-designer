# Designer 0.20 · Overlay check on three pairs of structures

How closely does an unbound protein line up with its bound counterpart at sites left out of the alignment? Designer placed all 45 held-out Cα atoms within 0.5 Å of their experimental references. The largest group RMSD was 0.233 Å. A small error on a protein backbone says little about the position of an individual ligand atom.

| Unbound → bound reference | Ligand used to define held-out sites | Cα pairs used to fit | Within 0.5 Å / held out | RMSD (Å) | Sensitivity range (Å) |
| --- | --- | ---: | ---: | ---: | ---: |
| Trypsin [3PTN](https://www.rcsb.org/structure/3PTN) → [3PTB](https://www.rcsb.org/structure/3PTB) | Benzamidine, BEN A 1 | 206 | 17 / 17 | 0.207 | 0.204–0.223 |
| Hen lysozyme [1HEL](https://www.rcsb.org/structure/1HEL) → [1HEW](https://www.rcsb.org/structure/1HEW) | Partially occupied sugar, NAG B 1–3 | 114 | 15 / 15 | 0.233 | 0.227–0.241 |
| Carbonic anhydrase II [2CBA](https://www.rcsb.org/structure/2CBA) → [3HS4](https://www.rcsb.org/structure/3HS4) | Acetazolamide, AZM A 701 | 243 | 13 / 13 | 0.146 | 0.142–0.150 |

The printed ranges describe sensitivity to the choice of alignment sites. Each of ten refits removes one contiguous tenth of the fitting pairs, ordered by their position in the bound file. We report the lowest and highest held-out RMSD across refits. They are not confidence intervals. Three related pairs provide only three comparisons, even with 45 individual sites.

## What was measured

1. The [frozen input](panel.json) contains the selected deposited ligand coordinates and the hashes of both protein excerpts for each pair. “Unbound” means the selected ligand is absent. The zinc cofactor in carbonic anhydrase does not enter the fit. For 3HS4 only the first deposited acetazolamide copy is used.
2. Set aside every bound chain A residue with a protein heavy atom within 5 Å of a listed ligand heavy atom. Fit the remaining matched, uniquely placed Cα atoms with the [production alignment function](../comparison.js). Require matching residue identity and author identifiers. Alternate Cα positions for Glu A 239 in 3HS4 excluded one site from fitting. No held-out comparisons were missing.
3. Compare held-out Cα displacements with the frozen 0.5 Å software threshold. [All results](results.json) preserve the denominator, excluded fit sites, misses and missing comparisons. Transform the **known** ligand into the other coordinate frame and back with a separate reverse fit. The maximum round-trip discrepancy was below 0.00000001 Å in each pair. That tests numerical consistency only.

The same six protein excerpts appeared in the [previous side-chain check](../external-study/README.md). Only the selected sites were held out of each fit. The ligand selects the comparison region, so this exercise cannot establish binding-site discovery, pose prediction, affinity or independent generalization to new complexes.

## Reproduce offline

Run `node --test pose-transfer/check.test.mjs` from the Designer source directory. The check reads the [bundled protein snapshots](../external-study/atoms.json.gz), verifies their hashes and compares every recomputed field with the recorded result. The protocol hash is SHA-256 `a574e11c403a8f77f0e9a606235b285dc71f1210493c34cf2e3bd6b9a776e7c9` after normalizing line endings to LF.

For source attribution and primary publications, see the six linked RCSB PDB entries above. The ligand lines are HETATM records with trailing spaces removed from the indicated entries, using the matching bound PDB file hashes. Coordinate data follow the [wwPDB usage policy](https://www.wwpdb.org/about/usage-policies).
