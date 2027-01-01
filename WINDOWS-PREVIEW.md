# Peptide Studio for Windows · 1.0.0 release candidate

Designer 1.0.0 · Investigator 1.0.0 · x64

This Windows evaluation build is unsigned. A checksum compares files with a known copy. It does not identify their publisher. A stable release still needs publisher signing and a separate review of data and dependency licenses.

## Install and start

Choose one installer. Both contain the same files and share the same shortcuts, maintenance actions and per-account installation folder.

- **Peptide-Studio-1.0.0-Wizard.exe** opens the classic Windows wizard. Choose **Next → Install Peptide Studio for this Windows account → Next**. Review the destination and select **Install**. On the last page you can choose **Launch Peptide Studio** before clicking **Finish**. Run the wizard again to verify, repair, roll back or uninstall.
- **Peptide-Studio-1.0.0-Setup.exe** has a single screen. Follow the steps below for quick setup.

1. Keep the setup alongside its SHA-256 file and file manifest. Open **Peptide-Studio-1.0.0-Setup.exe** and select **Check this setup file**. This checks the embedded files locally.
2. Choose **Install for this Windows account**. Allow about 500 MiB free beyond the download. During repair leave room for another complete copy. Older builds and any retained files take additional space.
3. Use **Peptide Studio** on the desktop or Start menu. Finish any edits in an earlier window and close it normally first. The app allows a single active window per user.
4. Open **File → Suite roadmap → Five-minute tour** for the [offline tour](BETA-TOUR.md). For an immediate example, use **Compare → Assay series → Open offline example**. You should see six structures, three excluded measurements and a verification message.

Setup installs into the current user's local Programs folder. It does not require a separate installation of Designer, Investigator, Campaigns or Scheduler. It does not copy another user's database or configure external services. The preview does not register a system service, updater or an entry in Windows Installed apps. Keep this setup file to maintain or remove this build.

## Compute

Use your existing Scheduler environment if configured. An offline installation can open local structures and saved reviews without Python. Campaigns can build and save an offline plan from 44 bundled task definitions. The optional engine handles input and device verification, new calculations and job management. No model weights are bundled.

For a new machine, install Python 3.11 with the Windows Python launcher. Reopen setup and choose **Open tools folder**. Open PowerShell in that folder. Run `.\install-engine.ps1 -ComputeProfile Standard -Docking` for the local CPU and chemistry environments. Use **Minimal** without **-Docking** for the basic queue or **CUDA** for the separate NVIDIA configuration. Package installation needs network access and extra space. Driver, model and third-party license requirements depend on the method. Do not change an existing engine during a campaign.

The [chemistry inventory](RDKIT-SUPPORT.md) records the reference system. The optional installation allows ranges for some packages. Check versions before comparing results across machines.

## Verify, recover or remove

- **Verify installed files** compares the core and the compute kit against this setup file. It does not check a separately installed Python environment or files you created.
- **Repair this version** checks space and unpacks into a separate folder. If a link cannot be switched, setup restores the earlier shortcuts. If interrupted, rerun the same setup. Close running copies of this version before replacing files. Keep personal data outside the program directory. Setup reports retained paths when edited or unexpected files remain.
- **Roll back to the previous build** retargets the two shortcuts. It requires an earlier installation. It leaves the newer build on disk. Reopen the newer setup and choose Repair to switch back. Rolling back the app cannot undo changes to a study or make a new project format readable in an old app. Keep a separate copy of important projects and charts before opening them in a different build.
- **Uninstall this version** removes files matching this setup and its active shortcuts. Roll back first if you want the previous version to keep the shortcuts. Stored projects, application settings, studies, jobs, compute environments and other releases remain on disk. Old development builds managed by the PowerShell installer keep their own maintenance procedure.

## Compatibility and remaining checks

| Configuration | Evidence for this preview |
| --- | --- |
| Windows 11 Home x64 build 26300, i5-9300H, 4 cores / 8 threads, 15.87 GiB usable RAM | Local development, package build and isolated setup rehearsal. Separate standard-user account testing remains open. |
| Electron 42.11.18, Three.js 0.180.0, Node 24.14.0 | Exact desktop dependencies pinned. Node is a development prerequisite. Electron is included. |
| Python 3.14.3 and 3.11.4 | Separate standard-library review and local RDKit 2026.09.3 inventory. See [independent checks](ASSAY-REVIEW-CHECK.md). |
| GTX 1650, driver 31.0.15.5186 and Intel UHD 630 | Detected locally. This preview has no new CUDA performance or compatibility qualification. |
| Windows and Linux SSH, Colab and model downloads | No live tests in this pass. Manual file exchange and managed dispatch are separate paths. |

## Rebuild from the source checkout

Use Windows x64 with .NET Framework 4.x and its 64-bit C# compiler, Windows PowerShell, Python 3.11+ and the locked Node dependencies. Run the following from the Designer directory.

```powershell
npm ci --include=dev
node node_modules/electron/install.js
node --test
python -I -B build-windows.py
python -I -B setup\rehearse.py
```

The builder uses an empty profile and the same app file list as install.ps1. It adds the compute kit from the source tree, rejects unexpected file types and produces a sorted SHA-256 manifest. The setup executable itself can differ across compiler runs. Compare the manifests to compare the installed files. The rehearsal needs the 0.42.0 baseline installed. It uses synthetic files and test shortcuts in a temporary directory. Run install-rehearsal.ps1 with **-Previous 0.42.0** to exercise the separate source installer and portable project reader.
