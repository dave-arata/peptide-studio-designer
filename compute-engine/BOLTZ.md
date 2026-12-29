# Boltz-2 in Peptide Studio

Choose **Compute Scheduler → Add task → Boltz-2 prediction and pose ranking**. Select a prediction source below. Only local CPU and CUDA need the Windows installer. Keep the model environment separate from Scheduler's Python.

- **Five-protein comparison** runs both physics settings with seed 149 and one prediction per setting. Use all five cases, including failures, when interpreting pose recovery.
- **Rank saved Vina poses** takes a completed Designer docking task ID and one receptor chain. Select **With and without potentials**, or run one setting. With 1–5 predictions per setting, the model with highest confidence is retained before comparison. An existing Boltz-2 or Chai-1 mmCIF can also be imported for this task.

Check `boltz.json` for rankings, validation results and errors. `locked.json` records the input and prediction hashes before evaluation. Inspect the saved CIFs before interpreting agreement. Pose agreement alone cannot establish binding affinity.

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

## Follow a detached CPU validation

The optional Linux monitor is separate from an ordinary Scheduler submission. Use it for the public five-protein study if the Windows controller will be disconnected. Start from a clean study directory with the offline model cache already populated. Keep the Linux host powered on and awake. The cache must contain `boltz2_conf.ckpt` and the extracted `mols` directory.

In the [Scheduler repository](https://github.com/dave-arata/peptide-studio-compute-scheduler), copy the contents of `boltz-study` to `~/PeptideStudio/boltz-034/boltz-study`. Copy its five YAML files, `watch_cpu.py` and `runlive.sh` one level up alongside the two worker scripts, `studio_recovery.py` and `studio_boltz_panel.py`. Use LF endings. From that parent directory on Linux, run the following once.

```bash
export BOLTZ_CACHE="${BOLTZ_CACHE:-$HOME/.boltz}"
test -f "$BOLTZ_CACHE/boltz2_conf.ckpt" && test -d "$BOLTZ_CACHE/mols" || exit 1
runtime/bin/python -c "import gemmi, numpy, studio_boltz_panel as p; [p.input_bytes(k) for k in p.CASES]" || exit 1
sha256sum 8Z3J.yaml 8ZCI.yaml 9EHA.yaml 9KH4.yaml 9ZU4.yaml studio_boltz_cli.py > frozen_final.txt
nohup bash runlive.sh > validation.log 2>&1 < /dev/null &
echo $! > validate.pid
nohup runtime/bin/python -Bu watch_cpu.py > watcher.log 2>&1 < /dev/null &
```

Add `"study":true` to the controller's existing Linux configuration. In **Tools → Boltz-2 prediction and ranking**, choose **Linux · unattended validation** under Results. The monitor refreshes every 30 seconds. It checks the prediction files, records failed attempts, then saves `work/sealed.json`, `work/results.json` and `work/paired.csv`. After scoring, select a distance to open the matching hash-verified model. This is a detached session. Rebooting the Linux host will interrupt it.

## Colab GPU

Choose **Export Colab notebook**. Inspect `boltz.ipynb` in the task output. It contains the selected sequence and ligand, so use only inputs authorized for cloud processing. Upload manually to Colab, choose a GPU runtime, run all cells and download `boltz-results.zip`. Queue **Import Colab results** with the original task inputs and settings. Import checks completeness and hashes. These checks cannot authenticate the person who created the archive.

The Windows installer was syntax-checked only. Native Windows inference, CUDA and live Colab GPU execution still need end-to-end verification.
