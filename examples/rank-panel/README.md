# Independent long CDR-H3 ranking panel

Nine antibodies with observed IMGT CDR-H3 loops of 15–18 residues were selected before scoring. Six structures include a protein antigen. Three are unbound Fabs crystallized without their target. The unbound examples retain the framework observed in the unbound crystal. They do not test whether a program can predict the corresponding bound conformation.

| PDB | Antibody or complex | Heavy / light / antigen | Context | H3 length | Resolution (Å) |
| --- | --- | --- | --- | ---: | ---: |
| [3GIZ](https://www.rcsb.org/structure/3GIZ) | Ofatumumab Fab | H / L / — | Unbound | 15 | 2.20 |
| [6YIO](https://www.rcsb.org/structure/6YIO) | RG6292 and CD25 | H / L / B | Bound | 15 | 1.83 |
| [4UV7](https://www.rcsb.org/structure/4UV7) | GC1118A and EGFR | H / L / A | Bound | 15 | 2.10 |
| [1DQD](https://www.rcsb.org/structure/1DQD) | HGR-2 F6 Fab | H / L / — | Unbound | 16 | 2.10 |
| [5E94](https://www.rcsb.org/structure/5E94) | Fab and GLP-1 receptor extracellular domain | B / A / G | Bound | 16 | 2.00 |
| [5Y9J](https://www.rcsb.org/structure/5Y9J) | Belimumab and BAFF | H / L / A | Bound | 16 | 2.05 |
| [8JEO](https://www.rcsb.org/structure/8JEO) | Tiragolumab and TIGIT | B / C / A | Bound | 16 | 2.06 |
| [5GGU](https://www.rcsb.org/structure/5GGU) | Tremelimumab Fab | A / B / — | Unbound | 18 | 2.29 |
| [6JBT](https://www.rcsb.org/structure/6JBT) | Toripalimab and PD-1 | H / L / F | Bound | 18 | 2.47 |

## Selection and separation from earlier examples

We used [SAbDab](https://sabdab.opig.stats.ox.ac.uk/) to identify candidate X-ray structures. We chose a small sample of Fabs with physiological targets, distinct H3 sequences, and complete observed heavy atoms along the loop. The search favored long loops, high-resolution structures and a mix of bound and unbound Fabs. For example, 6CNR and 6WG8 lacked side-chain atoms in H3. The observed panel contains no 17-residue example. One heavy/light pair was retained per PDB entry. No prediction or score was used to choose an entry.

The earlier comparison set consists of 1BVK, 1FDL, 1JHL, 1N8Z, 3HFM and the seven structures in the [0.14 panel](../loop-panel/README.md). No observed H3, heavy variable or light variable sequence repeats within the new panel or across this split. Maximum H3 similarity to the earlier set was 56.25% under the normalized edit metric. The corresponding maximum for heavy variable sequences was 84.00%. Within this panel the maxima were 50.00% and 79.20%, respectively. [manifest.json](manifest.json) gives the nearest sequences, edit counts and denominators. Similarity is one minus the Levenshtein distance divided by the longer sequence length. The paired comparison joins the heavy and light variable regions with a single colon.

These checks exclude exact sequence reuse. Related frameworks can remain, and EGFR is present on both sides of the split. A structure is the unit of comparison. Seeds describe variation in the search for that same structure. Three unbound examples provide little precision for estimating a bound versus unbound difference.

## Source files and checks

The [wwPDB archive](https://www.wwpdb.org/about/usage-policies) supplies coordinate data under CC0. Cite each PDB entry and its primary publication when reusing the data. The manifest records both DOIs and source links, along with SHA-256 digests of the original and prepared files. The excerpts retain ATOM, TER and within-selection SSBOND records for the chains listed above with a short header, END record and LF line endings. Waters, nonprotein components and other copies in the asymmetric unit are omitted. Some residues outside H3 may be incomplete. No loop atoms were repaired or fitted.

[domains.json](domains.json) records IMGT mappings from ANARCII 2.0.8 run through temporary local CPU queues. From the Designer source directory, `python -B rank_panel.py` checks the panel offline. To also verify the excerpts against the source coordinates, download the nine original files from `https://files.rcsb.org/download/CODE.pdb` and add `--archive DIRECTORY`. On Windows, add `--scheduler PATH` to repeat numbering with a configured Scheduler checkout in a disposable queue. None of these checks runs loop prediction.
