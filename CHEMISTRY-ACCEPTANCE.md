# Chemistry checks for Peptide Studio 1.0.0

Windows x64 local release candidate · K53 and K55 · Synthetic records

The local editing and preview workers agreed with the Scheduler search worker on a five-row test. The task read a complete 100,000-row synthetic file in both trials, retained 32 hits as requested and reproduced the result digest. These tests cover file handling and consistency. They do not establish accuracy on experimental data.

## Follow one molecule

1. Import ethanol (`CCO`) into the editing worker. Extend the carbon chain on a copy. Check that the original three atoms retain their source indices and the added carbon has no source index.
2. Export the edited copy as SDF. Reopen it and verify the canonical SMILES (`CCCO`) and InChIKey of propan-1-ol. Confirm the source still represents ethanol.
3. Search ethanol, the edited copy, glycerol, acetone and an intentionally unclosed ring for the hydroxyl pattern `[OX2H]`. The three alcohols matched. Acetone did not. Row 5 appeared in the issues file.
4. Compare record order, matching atom indices, molecular weights, polar surface areas, representative selection and all nine cells of the similarity matrix. All agreed. Descriptor tolerance was 10⁻¹⁰ and similarity tolerance was 10⁻¹². The ethanol and propan-1-ol Morgan fingerprints gave a Tanimoto similarity of 5/9.
5. Select two representatives with MaxMin and seed 42. Both runs returned records 2 and 3. Reopen the exported SDF using both the RDKit reader and another search task. Check the record identifiers and structures. The original and repeat results tables had matching SHA-256 digests.

The test invokes the application's local JSON worker interface for the editor and search preview. A separate call invokes the `library_search` task implementation directly in a temporary directory. Both use the same underlying chemistry code. The exercise does not measure interaction with the graphical controls, live queue dispatch, network transport or another toolkit.

## Failure and ambiguity checks

| Control | Observed behavior |
| --- | --- |
| Opposite lactic acid configurations | Exact matching returned one match with chirality on and two with chirality off. |
| Two tautomeric forms plus a control | Ordinary substructure matching found one form. Tautomer-aware matching found both. |
| Fingerprint ambiguity | An achiral comparison of stereoisomers and the radius-2 bit fingerprints of heptane and octane each tied at 1.0. Their isomeric SMILES remained distinct. A perfect fingerprint score cannot establish molecular identity. |
| Reaction record | The existing mapped fixture preserved its map on RXN export and reopen. A repeated map number flagged the second record as incomplete. |
| Partial scan | A simulated monotonic clock interrupted the scan after one row. The report marked the result incomplete and timed out. This checks the time-budget branch, without testing OS-level worker termination. |
| Result cap | Complete scans retained only the first 32 matching records in source order. The report distinguished the cap from a timeout. |

## Recorded scale trials

Windows 11 Home, build 26300 · Intel Core i5-9300H · 15.87 GiB usable RAM · Python 3.11.4 · RDKit 2026.09.3 · psutil 7.2.2

| Input rows | Matches | Retained | Initial time | Repeat time | Initial peak RAM | Repeat peak RAM |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 400 | 32 | 2.244 s | 1.501 s | 60.83 MiB | 61.36 MiB |
| 100,000 | 40,000 | 32 | 28.713 s | 28.399 s | 61.77 MiB | 62.25 MiB |

Each file repeated ten simple structures, four with a hydroxyl group, in a fixed order with unique row IDs. The large file therefore contains only ten distinct inputs. It exercises bounded scanning, indexing, source order and selection. A diverse library with larger molecules can have very different costs. The first 32 hits were the same across file sizes, which explains the identical results-table digests.

Each size ran in a separate Python process with persistent index caching disabled. Wall time covers the worker call from validation through output publication, excluding interpreter startup, fixture creation and the external checks on saved files. Peak RAM is the Windows process peak working set recorded after readback. The protocol uses local CPU batches, a 120-second scan budget, 2,048-bit Morgan fingerprints of radius 2 and a single-thread limit for BLAS and OpenMP. Both runs completed their scans. There were zero count, row-order or result digest mismatches.

## Repeat offline

Run from the Designer source directory with the optional local chemistry environment already installed. The [runner](setup/chemistry-acceptance.py) compares the observed workflow and file digests to the [versioned fixture](setup/chemistry-acceptance.json). Timing and peak RAM can vary. The check compares the scientific and file outputs independently of those timings.

```powershell
..\.dockenv\Scripts\python.exe -I -B setup\chemistry-acceptance.py --check
```

For a Windows installation open PowerShell in `resources\app` and use the optional engine's chemistry interpreter. If you chose a different environment, use its interpreter path.

```powershell
$python = Join-Path $env:LOCALAPPDATA 'Peptide Studio\Compute\.dockenv\Scripts\python.exe'
& $python -I -B setup\chemistry-acceptance.py --check
```

Add `--workflow-only` to skip the scale trials. A failed assertion or nonzero exit needs investigation. Record any version differences using the [RDKit support matrix](RDKIT-SUPPORT.md). Keep the original reference file unchanged.

Still open under the [suite checklist](SUITE-ROADMAP.md#release-decision) are hands-on acceptance by independent users, live queue and remote-device parity, specialist chemistry workflows outside this fixture and scientific review.
