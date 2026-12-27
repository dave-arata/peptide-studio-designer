# Human V frameworks and heavy/light contacts

The offline review has two independent parts. It measures contacts between the two chosen variable domains in a structure. For each domain, it also compares observed framework amino acids with a human germline panel. Both parts use IMGT positions, even when another display convention is active in the antibody workbench.

## Data and reuse

The [AIRR Community human reference sets](https://ogrdb.airr-community.org/germline_sets/Homo%20sapiens) were downloaded in OGRDB extended AIRR JSON format. All three releases are dated 2026-05-27. OGRDB publishes its data under [CC0](https://ogrdb.airr-community.org/render_page/licensing_statement.html). Please cite the [AIRR-C human IG reference sets paper](https://doi.org/10.1016/j.immuno.2023.100025).

| Chain | Release | Functional V alleles | Source file to save |
| --- | --- | ---: | --- |
| Heavy | OGRDB:IGH_VDJ.10 | 194 | [IGH_VDJ.json](https://ogrdb.airr-community.org/download_germline_set/Homo%20sapiens/IGH_VDJ/10/airr_ex) |
| Kappa | OGRDB:IGKappa_VJ.5 | 74 | [IGKappa_VJ.json](https://ogrdb.airr-community.org/download_germline_set/Homo%20sapiens/IGKappa_VJ/5/airr_ex) |
| Lambda | OGRDB:IGLambda_VJ.4 | 86 | [IGLambda_VJ.json](https://ogrdb.airr-community.org/download_germline_set/Homo%20sapiens/IGLambda_VJ/4/airr_ex) |

The generator takes every row marked functional with type V. It checks the supplied IMGT alignment labels and boundaries against the ungapped annotation, then translates only the [framework columns FR1, FR2 and FR3](https://www.imgt.org/IMGTScientificChart/Numbering/IMGTIGVLsuperfamily.html) using the standard genetic code. The 82 columns in each entry correspond to IMGT 1–26, 39–55 and 66–104. Dots mark absent residues. FR4 and the CDRs are excluded. The file retains separate OGRDB identifiers even where multiple alleles encode identical frameworks.

## Reading the results

- Identity is the number of equal amino acids divided by paired standard residues at the exact same IMGT label. A reference gap, absent observed residue, insertion without a partner or unknown residue contributes no pair. With no pairs the cell shows a dash. Review the observed, reference and paired counts before interpreting percentages.
- Results sort by identity, then by paired count and allele name. The order of tied alleles has no biological significance. Both kappa and lambda appear for light domains. The lookup is descriptive. It cannot infer the original allele, human ancestry, immunogenicity, clinical safety or binding affinity.
- A difference such as **42 Q/E** means observed glutamine and reference glutamate at IMGT 42. Blue identifies a site involved in a contact at the selected cutoff. Click a difference to inspect the observed site. CSV includes all rows for the selected domains regardless of filtering.
- Pair contacts use the closest occupied non-hydrogen atom pair for each heavy/light residue pair at or below the chosen cutoff. The interface routine picks one alternate location per residue by mean occupancy, includes shared atoms and ignores heterogens. Only the two numbered variable domains are included. Missing coordinates can hide contacts. Results depend on the supplied assembly. Contact counts cannot establish pairing preference or stability.

## Reproduce the panel

Save the three linked JSON files in one folder under the filenames in the table. Run these checks from the Designer source directory with Node.js 22 or newer.

~~~powershell
node examples/build-germline.mjs "C:\Data\OGRDB"
node --test pair-review.test.js
~~~

Verification uses the release metadata and a deep comparison with the packaged panel. The builder prints a warning if source bytes differ from the pinned SHA-256 digests. The optional `--write` flag regenerates `germline-panel.json` only when all three downloads match the original digests. All operations are local. No patient or project data are sent to OGRDB.

## Contact checks

For the [three example Fab complexes](antibody-references.md) and the two [loop validation structures](loop-validation.md), the automated tests independently enumerate all interdomain heavy-atom distances and compare the nearest distance for every pair with the grid-based contact search. With a 4 Å cutoff, they find 39 residue pairs in 1FDL, 29 in 3HFM, 32 in 1N8Z, 28 in 1JHL and 29 in 1BVK (first complex). Moving the 1JHL light domain 500 Å away in a negative control removes all contacts. These checks establish agreement between two calculations on deposited coordinates. They do not test whether an unseen antibody would assemble or bind a target.
