# Long CDR-H3 reconstruction · Designer 0.16.0

**Can the search find a better model, and does the ranking identify it?** We compared Guided and Long-loop on [nine previously unused structures](sampling-panel/README.md). Both median errors decreased. Neither search retained a model within 2 Å of any reference. Use the alternatives as hypotheses for inspection.

## Cα RMSD to the masked loop

All errors are in ångströms. Lower values indicate a closer fit. **Closest** is the best of the retained models after revealing the experimental structure. **First** is the choice made by the unchanged 0.15 ranking before the reference is revealed. The latter is the relevant comparison when choosing one model without a known answer.

| Structure | Context | Residues | Closest Guided | Closest Long-loop | First Guided | First Long-loop | CPU seconds Guided / Long-loop |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [1FNS](sampling-panel/1FNS.pdb) | bound | 16 | 2.52 | 2.03 | 5.37 | 3.32 | 21.09 / 27.44 |
| [5IT2](sampling-panel/5IT2.pdb) | unbound | 16 | 3.45 | 2.19 | 5.15 | 3.23 | 19.34 / 23.48 |
| [5GGT](sampling-panel/5GGT.pdb) | bound | 16 | 4.12 | 4.52 | 4.28 | 6.94 | 17.55 / 26.00 |
| [8B7H](sampling-panel/8B7H.pdb) | bound | 17 | 2.84 | 4.48 | 4.39 | 5.74 | 27.03 / 26.66 |
| [5ODB](sampling-panel/5ODB.pdb) | unbound | 17 | 3.60 | 2.48 | 4.58 | 3.94 | 24.95 / 22.72 |
| [2YMX](sampling-panel/2YMX.pdb) | unbound | 17 | 3.35 | 2.27 | 3.35 | 2.27 | 28.27 / 22.36 |
| [6WGK](sampling-panel/6WGK.pdb) | unbound | 18 | 4.08 | 2.60 | 8.49 | 4.28 | 28.45 / 22.45 |
| [8U32](sampling-panel/8U32.pdb) | bound | 18 | 4.16 | 4.35 | 6.66 | 5.48 | 25.89 / 22.97 |
| [9PIW](sampling-panel/9PIW.pdb) | bound | 18 | 4.65 | 3.23 | 12.67 | 17.27 | 28.81 / 25.03 |
| **Median** | All nine | | **3.60** | **2.60** | **5.15** | **4.28** | 25.89 / 23.48 |

For both outcomes Long-loop improved six pairs and worsened three. The median paired change (Long-loop minus Guided) was −1.07 Å for each outcome. The 95% percentile bootstrap intervals were −1.42 to +0.40 Å for the closest model and −2.05 to +2.65 Å for the first pick. Resampling used 10,000 draws of nine whole structures with replacement. Both intervals include zero. A paired median need not equal the difference between column medians.

The four unbound examples improved on both outcomes. Median first-pick error fell from 4.86 to 3.59 Å there and rose from 5.37 to 5.74 Å in the five complexes. These small groups contain different antibodies. We cannot attribute the difference to antigen binding.

**Two distinct failures are visible.** For 8B7H even the closest Long-loop candidate missed by 4.48 Å. For 9PIW the search retained a model at 3.23 Å but the first pick missed by 17.27 Å. This motivates separate follow-up work on sampling and ranking. Seed agreement alone cannot establish accuracy.

## Design and limits

- The older nine-case ranking panel informed the new shape guidance. It was excluded here. The [input manifest](sampling-panel/manifest.json) lists sequence similarities and the source for each experimental structure. Related frameworks can remain.
- The worker used the sequence, fixed anchors and surroundings. Original loop positions were masked during prediction and scoring. The same framework, including an antigen where present, stayed fixed. Cα deviations use the original coordinate frame without refitting the predicted loop. This tests reconstruction in known surroundings. It does not test assembly, affinity or effects on function.
- Both methods used seeds 13–15 with 128 starts per seed and five retained models per run. Long-loop steered 89 of those 128 starts toward varied backbone paths for eligible segments. Its 1.2 Å within-run diversity filter differs from the Guided threshold of 0.5 Å. The comparison measures the combined effect. Both used consensus-v1. All 54 runs returned five models each.
- CPU time covers prediction only, summed over three seeds per structure. The runs used the same number of starts. They did not enforce an equal time budget. Timing will vary with hardware and software.

## Reproduce

Open **Tools → Predict loop conformations → Long CDR-H3 · Guided vs Long-loop**. Select a PDB code to load the experimental context. Review the plan and release the held calculation in Scheduler. For the baseline repeat with Guided and the same seeds.

Check panel provenance and recompute the stored statistics offline from the Designer source folder.

~~~powershell
python -B sampling_panel.py
python -B sampling_validation.py
~~~

To repeat prediction with Node and a configured Windows Scheduler checkout, adjust the relative path below. This uses temporary local CPU queues. The runner checks engine hashes and compares the entire new report except timing with [the saved results](sampling-validation.json). Numerical environments can affect low-order digits. The optional --write flag replaces the report.

~~~powershell
python -B sampling_validation.py --scheduler ..\peptide-studio-compute-scheduler --parallel 2
~~~
