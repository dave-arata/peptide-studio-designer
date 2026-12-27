# Fab reference structures

The three examples are deposited X-ray complexes. Their coordinates come from the [wwPDB archive under CC0](https://www.wwpdb.org/about/usage-policies). Each file keeps its original chain identifiers, coordinates and heterogens. Designer compares the observed variable domains only. No coordinates were built for unresolved residues.

| PDB | Experimental complex | Light | Heavy | Antigen | Primary report |
| --- | --- | --- | --- | --- | --- |
| [1FDL](https://www.rcsb.org/structure/1FDL) | D1.3 Fab and lysozyme | L | H | Y | [Fischmann et al., 1991](https://pubmed.ncbi.nlm.nih.gov/1712773/) |
| [3HFM](https://www.rcsb.org/structure/3HFM) | HyHEL-10 Fab and lysozyme | L | H | Y | [Padlan et al., 1989](https://doi.org/10.1073/pnas.86.15.5938) |
| [1N8Z](https://www.rcsb.org/structure/1N8Z) | Trastuzumab Fab and the human HER2 extracellular region | A | B | C | [Cho et al., 2003](https://doi.org/10.1038/nature01392) |

The trastuzumab Fab serves as an experimental humanized reference with a different antigen. Its engineered antibody chains contain human and mouse contributions. Sequence similarity to this example does not establish humanness, safety, binding affinity or retained specificity. The anti-lysozyme antibodies provide two observed loop shapes in distinct structures. They do not represent time points along a simulation.

## Where the cached numbering came from

The [numbering cache](fab-domains.json) stores each PDB file's SHA-256 digest and observed one-letter sequences. The [Scheduler](https://github.com/dave-arata/peptide-studio-compute-scheduler) ran the existing antibody numbering task on a local CPU, using [ANARCII](https://github.com/oxpig/ANARCII) 2.0.8 in accuracy mode. Each PDB was submitted as an independent held task and released in a disposable queue. The cache contains IMGT, Kabat and Chothia position labels. Its default regions use IMGT. Array indices refer to observed polymer residues in file order, starting at zero. Author numbering and insertion codes come from the PDB. Failed calls on antigen chains are retained as negative controls.

For 1FDL the six CDR ranges match the [bundled reference](README.md). For 3HFM observed sequences, IMGT position labels and the six CDR ranges match the [fixtures](../numbering-fixtures.json). SAbDab2 uses ANARCII, so this checks mapping consistency. The light-chain domain in 3HFM extends to observed residue 107 under ANARCII, one position beyond the RCSB IMGT feature. For 1N8Z the author chain assignments come from the deposition. Loop boundaries are computational annotations.

## Reproduce the check

From the Designer source folder, run the first command with Python 3.11 to verify the packaged files offline. To repeat the calculations, first run `setup-numbering.ps1` in Designer and `setup.ps1 -Minimal` in the sibling Scheduler checkout. Adjust the second command's path if needed.

~~~powershell
python -B fab_domains.py
python -B fab_domains.py --scheduler ..\scheduler-public
~~~

The second command checks the regenerated results against the cache. An explicit `--write` replaces the cache after validation. The script copies Scheduler source into a temporary directory, keeps the live project queue separate and uses the installed local numbering environment. It downloads no coordinates or model files.
