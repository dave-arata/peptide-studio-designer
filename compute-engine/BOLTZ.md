# Boltz-2 in Peptide Studio

Choose **Compute Scheduler → Add task → Boltz-2 prediction and pose ranking → Predict complex**. The recommended starting point for new predictions is **Boltz-2 with physics potentials enabled**. You can start directly from a sequence and ligand. No docking run, search box or Vina job ID is required. The choice is a product preference. The effect of the potentials on accuracy depends on the target.

## Prepare a direct prediction

1. Choose a protein chain in Designer or supply 4–5,000 standard one-letter amino acids. Check for missing residues. The model receives a single sequence with no alignment, template or site restraint. Your source chain label stays in the report. The predicted protein is chain A and the ligand is chain B.
2. Use an eligible Designer ligand, one SMILES string, or a single molecule in an SDF, MOL or SMI file. Supply one connected molecule with 2–256 heavy atoms. Review charge and stereochemistry. The submitted ligand is a canonical isomeric SMILES. Input ligand coordinates do not guide inference.
3. Choose the prediction source. Local inference needs a separate model runtime. Chemical checks and local result import need the docking environment, even if no Vina search is planned. Review the available memory, cache location and disk estimate. A missing runtime may be resolved by installing it or choosing another route explicitly.
4. Keep **With potentials**, choose **Without potentials**, or run **With and without potentials** for a matched comparison. One to five samples are supported per setting. The highest-confidence sample from each setting is retained. A device change does not change a new direct prediction's physics setting. Older submitted jobs retain their recorded options.
5. Open **Compute Scheduler → History** after completion. Inspect the original model and warnings in Designer. A single model imported from Boltz-2 or Chai-1 must match the chosen sequence and ligand atom naming. Imported model settings and unavailable confidence values remain unknown. Model confidence does not measure binding strength.

**Optional reference comparison.** Supply a single-chain protein PDB and its matching 3D ligand MOL or SDF in the same experimental coordinate frame. The protein must match the submitted sequence completely and the ligand must match the submitted chemistry. Reference coordinates stay on the controller. The comparison aligns the full Cα trace and evaluates the ligand without fitting it separately. The reported recovery threshold is symmetry-corrected heavy-atom RMSD ≤2 Å. Each atom contributes a fraction of the total squared error. Residue contacts use 4 Å. Short heavy-atom contacts below 2 Å are warnings. Review short contacts both within the model and after transferring its ligand to the reference receptor. They are independent of the RMSD threshold.

**Other workflows.** Select **Rank saved Vina poses** to reorder a completed Designer docking search using the selected receptor chain. Original ranks and scores are retained. You can also use compatible model imports or the manual Colab exchange. Existing paired study reports remain available in History.

**Reproduction.** Direct predictions save `complex.yaml`, the complete predicted complex in a CIF per successful setting, `locked.json` with input and prediction hashes, and `boltz.json` with settings, report and warnings. A missing or rejected arm stays in the record. An imported model is checked against the requested chemistry and coordinates. A downloaded hash check detects changes to a saved file but cannot authenticate who generated an imported prediction.

## Scheduler command line

From the Scheduler folder, run this local chemistry and runtime check on a small example. It does not start a prediction, contact an SSH host or submit a job.

```powershell
& .\.venv\Scripts\python.exe -B .\studio_boltz.py --sequence PEPTIDE --smiles CCO --preview
```

Use `--hold` instead of `--preview` to save a held task after successful validation. Omitting both submits to Scheduler. The default source is CPU and the default direct setting enables physics. Use `--without-potentials` or `--paired` to change the setting. See `--help` for optional fields. The separate `studio_boltz_cli.py` is the versioned model runner used internally for both standard and physics runs.

## Windows CPU or CUDA

Use 64-bit Python 3.11 with the Windows Python launcher. From the folder containing `setup-boltz.ps1`, run the command for your chosen device.

```powershell
.\setup-boltz.ps1 -Device CPU
.\setup-boltz.ps1 -Device CUDA
```

Supply `-Python "D:\Python311\python.exe"` if the launcher is unavailable. The script installs [PyTorch 2.10.0](https://pytorch.org/get-started/previous-versions/) and [boltz-community 2.16.2](https://pypi.org/project/boltz-community/2.16.2/) under `%LOCALAPPDATA%\Peptide Studio\Boltz\cpu` or `gpu`. CUDA requires a GPU and driver compatible with the cu128 wheel. The script checks imports, dependencies and, for CUDA, a device operation. Rerun after an interrupted install. An existing completed environment is checked without modification.

Allow an estimated 6 GiB for CPU or 12 GiB for CUDA, including temporary files. Reserve another 10 GiB for first-run [model downloads and molecule data](https://huggingface.co/boltz-community/boltz-2/tree/main). Set `BOLTZ_CACHE` to an absolute local directory on a larger drive if needed. The default is `~/.boltz`. Make the same setting available to both setup and the running app. Restart Peptide Studio after changing user environment variables. `PEPTIDE_BOLTZ_CPU_PYTHON` and `PEPTIDE_BOLTZ_GPU_PYTHON` override the installed interpreter paths.

## Linux CPU or GPU over SSH

Use a trusted host with Python 3.11, venv and working key-based SSH. Verify its host key independently and save the matching entry in your local known-hosts file. On Linux, replace `cpu` with `cu128` in the wheel URL for a compatible NVIDIA GPU.

```sh
mkdir -p ~/PeptideStudio/boltz-034
cd ~/PeptideStudio/boltz-034
python3.11 -m venv runtime
runtime/bin/python -m pip install --upgrade pip
runtime/bin/python -m pip install torch==2.10.0 --index-url https://download.pytorch.org/whl/cpu
runtime/bin/python -m pip install torch==2.10.0 boltz-community==2.16.2
runtime/bin/python -m pip check
```

Copy this release's `studio_boltz_worker.py` and `studio_boltz_cli.py` into that directory with LF line endings. Save `%LOCALAPPDATA%\Peptide Studio\Boltz\linux.json` on the Windows controller. Replace all examples with actual local paths. Keep key material out of the JSON.

```json
{"host":"user@host.example","port":22,"key":"C:/Users/Example/.ssh/id_ed25519","knownHosts":"C:/Users/Example/.ssh/known_hosts"}
```

Choose **Linux CPU via SSH** or **Linux GPU via SSH**. Scheduler starts the worker with `runtime/bin/python`, sends the structure input over SSH and retrieves the top prediction. Check `prediction.log` on Linux after errors.

## Track progress

Open **Compute Scheduler → Tasks** and select the device. **Queue** shows remaining work. **History** opens a completed report. Each running calculation uses the same task views, including calculations that an independent worker reports to Scheduler. Monitored tasks retain their original controls on the worker.

## Colab GPU

Choose **Export Colab notebook**. Inspect `boltz.ipynb` in the task output. It contains the selected sequence and ligand, so use only inputs authorized for cloud processing. Upload manually to Colab, choose a GPU runtime, run all cells and download `boltz-results.zip`. Queue **Import Colab results** with the original task inputs and settings. Import checks completeness and hashes. These checks cannot authenticate the person who created the archive.

The Windows installer was syntax-checked only. Native Windows inference, CUDA and live Colab GPU execution still need end-to-end verification.

## Paired CPU studies over SSH

In Designer select a frozen CPU study, select the configured Linux CPU and submit a pair. The coordinator holds the job for review. Release in Compute Scheduler sends the generated single-chain sequence, ligand SMILES, seed and pinned inference scripts to the verified Linux account. No reference PDB or SDF files are needed on the worker. Do not send restricted material without permission.

The host needs a running user systemd manager, the Linux runtime above, matching cached Boltz-2 weights and molecule files. It uses the existing /tmp/ps-boltz-UID cache or ~/.boltz. The worker runs one arm at a time at lower priority, without CUDA, and records CPU process peak resident memory and elapsed time. Remote files persist in ~/PeptideStudio/boltz-034/paired-v1 under the Scheduler job ID. For long jobs keep the worker signed in or ensure its user manager stays available.

Scheduler retains the job ID when reconnecting. An absent original receipt blocks automatic resubmission. Cancel requires a working connection to confirm that the remote service stopped. The coordinator collects the predictions, verifies their checksums, compares the original local references and reports primary outcomes. Boltz geometry flags are separate supplementary checks. They do not change the original RMSD cutoff. Prediction, evaluation and chemistry check failures should be reported separately.
