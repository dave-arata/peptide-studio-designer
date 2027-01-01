# Peptide Studio in five minutes

Peptide Studio 1.0.0 · Windows release candidate

Explore bundled examples offline. No chart, sign-in, model download or job submission is needed. The assay and prediction exercises use invented data to illustrate reporting rules.

## Before starting

Run `Peptide-Studio-1.0.0-Setup.exe`. Budget roughly 500 MiB for the core app, plus space for projects and optional compute packages. Check the installer’s space estimate.

Right-click the **Peptide Studio** shortcut and choose **Open file location**. Keep `resources\app\examples` open in File Explorer. Launch Peptide Studio from the desktop.

**Keyboard** · Press **Ctrl+Shift+P**, type a command, select with **↑/↓** and press **Enter**. **Tab** and **Shift+Tab** move between controls. On a menu command, **F1** opens its guide and **Esc** closes it.

## 0:00–1:30 · Compare two antibodies

1. Choose **D1.3 Fab** or search Commands for **1FDL**. Chains H and L form the antibody. Chain Y is its target, lysozyme. The example opens on H Asp100.
2. In **Orbit**, drag to rotate and scroll to zoom. Under **Inspect → Contacts ≤ 4 Å**, find Y Ser24, about 2.63 Å from H Asp100. That distance alone cannot tell you how tightly the antibody binds.
3. Open **Edit → Antibody reference library → Chain comparison**. In **Bundled Fab references**, compare **1FDL** (Parent) with **3HFM** (Donor). Both recognize lysozyme. Select **CDR3**, the third recognition loop in the heavy-chain row.
4. Turn on **Differences**. Select a row with both residues present. Switch between **Parent** and **Donor**. Compare the amino-acid letters and the distance between their backbone Cα atoms after alignment. Choose **Done**.

## 1:30–2:45 · Check which measurements count

1. Open **Compare → Assay series → Open offline example**. Look for **Checksum verified**. To open the file manually, choose **Open CSV or review** and select [assay-review/assay-review.json](examples/assay-review/assay-review.json).
2. In **Measurements**, find row 5. Its value is a lower bound. Row 9 has an ambiguous ID shared by two distinct structures. Neither gives a usable exact measurement for this comparison.
3. Select **Properties**. The six points represent six structures. Rows 1 and 2 measured the same structure at 10 and 12 nM, so that structure contributes a single point at a median of 11 nM. Choose **Close**.

## 2:45–3:45 · Read a prediction comparison

Open **Examples & validation → Review paired results → Explore the synthetic example**. Boltz-2 predicts how a protein and ligand might fit together. Compare **Physics off** and **Physics on**.

Select **border**. The ligand RMSD measures how far the predicted ligand atoms lie from their reference positions after alignment. At a cutoff of 2 Å, 2.00001 Å misses and exactly 2 Å passes. Select **retry** to see why a later attempt cannot replace the first result. Choose **Close**.

## 3:45–5:00 · Review a campaign without running it

**Core app only** · Press **Ctrl+Shift+G**. In **Planning only**, preserve any existing draft first. Choose **New → CPU check** to create a two-step plan. Select the second stage, **routeCheck**, and check that it waits for **timeMatched**. Click **Review plan** to see its dependencies and resource estimates. Use **Save plan** to save the file locally. This mode cannot submit jobs. Connect Scheduler later and select **Copy offline draft** or **Open template** to run full checks.

**Local compute engine installed** · Press **Ctrl+Shift+G** for **Research Campaigns**.

1. In **Plan editor**, preserve any existing draft first. Choose **New** and check for **Unlinked research**.
2. Select **Open template** and choose `cpu-validation.pscampaign`. Leave both steps on the local computer and choose **Open as draft**.
3. Choose **Review plan** to check the inputs, device and estimates. Leave the confirmation box clear and select **Back to editor**. Stop there. **Start campaign** would submit work.

## If something looks different

- **An earlier session opened.** Peptide Studio can restore previous tabs. Open the bundled example through Commands. Use **File → Save workspace** to keep your own work in a separate file.
- **The assay asks for a worker.** Choose **Open CSV or review** and open the JSON. The **Example** button computes a new series locally and needs the optional chemistry runtime.
- **A bundled file is missing or fails verification.** Leave the file unchanged. Close the application, reopen setup and use the verification or repair option. If an update fails, use rollback when a previous installation is available. Save a separate copy of your work before changing versions.
- **An online or compute feature is unavailable.** PDB searches need a connection. New calculations require their own compute packages and, for some methods, model files. The saved reviews above remain usable offline.

For a longer independent check, use the [assay review exercise](examples/assay-review/README.md). See [example sources](examples/README.md) for the experimental structures and annotations.
