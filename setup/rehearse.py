"""Exercise the compiled Windows setup against an isolated disposable profile only."""
import ctypes
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid

SOURCE=Path(__file__).resolve().parents[1]
version=json.loads((SOURCE/"package.json").read_bytes())["version"]
exe="Peptide Studio - Designer.exe"
wizard="--wizard" in sys.argv[1:]
prefix="Peptide-Studio-"+version
folder=Path(os.environ.get("PS_TEST_BUILD",SOURCE.parent/"outputs"/prefix))
kit=folder/(prefix+("-Wizard.exe" if wizard else "-Setup.exe"))
parent=Path(tempfile.gettempdir()).resolve()
label="ps-setup-test-"+uuid.uuid4().hex
root=parent/label
base=root/"LocalAppData/Programs/Peptide Studio Designer"
dest=base/version
fixtures={}
links=[root/f/"Peptide Studio.lnk" for f in ("Desktop","Programs")]

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()

def copy_baseline(original,prior):
    # The current installer manifest is a path allowlist, not a source of old
    # hashes. Stage only those paths present in the installed 0.42.0 payload.
    assert original.resolve()==original and prior.parent==base and not prior.exists()
    copied={}
    for line in kit.with_suffix(".exe.manifest.tsv").read_text(encoding="ascii").splitlines():
        _,_,name=line.split("\t")
        relative=Path(name)
        assert relative.as_posix()==name and not relative.anchor and ".." not in relative.parts
        assert ":" not in name and relative.suffix.lower()!=".lnk"
        if name.startswith("resources/compute-kit/"):
            continue
        source=original/relative
        if not source.exists():
            continue
        assert source.is_file() and source.resolve()==source
        assert not (source.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)
        file=prior/relative
        file.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,file)
        copied[relative]=digest(source)
        assert digest(file)==copied[relative]
    for required in (exe,"resources.pak","resources/app/index.html","resources/app/main.cjs",
                     "resources/app/preload.cjs","resources/app/node_modules/three/build/three.module.js"):
        assert Path(required) in copied, "Incomplete 0.42 baseline: "+required
    assert len(copied)>100
    print("Staged",len(copied),"verified 0.42.0 release files",flush=True)
    return copied

def run(action,expected=0,contains=None):
    proc=subprocess.run([kit,"--rehearse",label,action],timeout=200,creationflags=subprocess.CREATE_NO_WINDOW)
    report=(root/"result.txt").read_text(encoding="utf-8") if (root/"result.txt").exists() else "(no result)"
    if proc.returncode!=expected or (contains and contains not in report):
        raise RuntimeError(f"{action} exited {proc.returncode} with {report}")
    for file,value in fixtures.items():
        assert file.read_bytes()==value, f"{action} changed {file}"
    print(action,report.splitlines()[0],flush=True)
    return report

def shortcuts(release):
    # Resolve the actual shortcuts using Windows Script Host outside the installer.
    cmd="""$ErrorActionPreference='Stop';$shell=New-Object -ComObject WScript.Shell
foreach($name in @('Programs','Desktop')){
 $link=$shell.CreateShortcut((Join-Path (Join-Path $env:PS_REVIEW_ROOT $name) 'Peptide Studio.lnk'))
 if($link.TargetPath -ne $env:PS_REVIEW_TARGET -or $link.Arguments -or !(Test-Path -LiteralPath $link.TargetPath)){throw 'Shortcut mismatch'}
}"""
    subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command",cmd],check=True,
      env=dict(os.environ,PS_REVIEW_ROOT=str(root),PS_REVIEW_TARGET=str(base/release/exe)),
      creationflags=subprocess.CREATE_NO_WINDOW,timeout=22)

def hold_file(file):
    kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    kernel.CreateFileW.restype=ctypes.c_void_p
    f=kernel.CreateFileW(str(file),0x80000000,0,None,3,0,None)
    if f==ctypes.c_void_p(-1).value:raise ctypes.WinError()
    try:
        run("install",1)
    finally:
        kernel.CloseHandle(ctypes.c_void_p(f))

def exercise():
    (root/".fixture").write_text(label,encoding="ascii")
    for name in ("AppData/Peptide Studio Designer/workspace.json","AppData/Peptide Studio Designer/preferences.json",
                 "AppData/Peptide Studio Designer/scheduler-location.json","LocalAppData/Peptide Studio/Studies/chart.db",
                 "LocalAppData/Peptide Studio/Compute/runs/abc/checkpoint.bin","LocalAppData/Peptide Studio/Compute/runs/tasks.json",
                 "Documents/sample.pscampaign","Documents/draft.psdesign","Desktop/Unrelated.lnk"):
        file=root/name
        file.parent.mkdir(parents=True,exist_ok=True)
        fixtures[file]=json.dumps({"synthetic":uuid.uuid4().hex}).encode()
        file.write_bytes(fixtures[file])
    (SOURCE/"preview").mkdir(exist_ok=True)
    run("preview")
    shutil.copyfile(root/"preview.png",SOURCE/"preview"/("ws100-wizard.png" if wizard else "ws100-setup.png"))
    run("check")
    run("space",1,"free disk")
    assert not dest.exists() and not any(link.exists() for link in links)
    # Stop immediately after creating the temporary directory, before stamping it.
    incoming=base/(".ps-"+version+"-incoming")
    incoming.mkdir(parents=True)
    run("install")
    assert not incoming.exists()
    shortcuts(version)
    run("verify")
    stamp=dest/".peptide-studio-release"
    expected_stamp=stamp.read_bytes()
    stamp.unlink()
    run("verify",1,"stamp")
    # Never adopt a changed, unstamped directory as a managed installation.
    index=dest/"resources/app/index.html"
    saved=index.read_bytes()
    index.write_bytes(b"unmanaged test content")
    run("install",1)
    assert not stamp.exists() and index.read_bytes()==b"unmanaged test content"
    index.write_bytes(saved)
    run("install")
    assert stamp.read_bytes()==expected_stamp
    run("verify")
    assert "Retained files" not in run("remove")
    assert not list(base.glob(".ps-*")), "Uninstall left a release folder"
    assert not dest.exists() and not any(link.exists() for link in links)
    previous="0.42.0"
    prior=base/previous
    original=Path(os.environ["LOCALAPPDATA"])/"Programs/Peptide Studio Designer"/previous
    if not (original/exe).exists():raise RuntimeError("Install the baseline 0.42.0 before the upgrade test.")
    copied=copy_baseline(original,prior)
    subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-File",SOURCE/"maintenance.ps1",
                    "-Action","Use","-ProfileRoot",root,"-Version",previous],check=True,
                   creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.DEVNULL)
    shortcuts(previous)
    old=[file.read_bytes() for file in links]
    run("link",1,"Simulated shortcut")
    assert not dest.exists() and old==[file.read_bytes() for file in links]
    run("install")
    shortcuts(version)
    prior_index=prior/"resources/app/index.html"
    older_index=prior_index.read_bytes()
    prior_index.unlink()
    run("rollback",1)
    shortcuts(version)
    prior_index.write_bytes(older_index)
    run("rollback")
    shortcuts(previous)
    run("install")
    shortcuts(version)
    run("stop")
    assert not dest.exists() and (base/(".ps-"+version+"-prior")/exe).exists()
    run("install")
    shortcuts(version)
    print("Resumed after a simulated stop between folder moves",flush=True)
    # A damaged tree was published, but the prior build still exists.
    recovery=base/(".ps-"+version+"-prior")
    dest.rename(recovery)
    dest.mkdir()
    stamp.write_bytes(expected_stamp)
    assert not (dest/"resources/app/main.cjs").exists()
    run("install")
    assert not recovery.exists() and not incoming.exists()
    run("verify")
    shortcuts(version)
    print("Recovered after an interrupted publication",flush=True)
    if "--short" not in sys.argv:
        hold_file(dest/"resources/app/main.cjs")
        run("verify")
        shortcuts(version)
        print("Original install preserved with a file locked",flush=True)
    missing=dest/"resources/app/assay-split.js"
    modified=dest/"resources/app/assay-series-model.js"
    foreign=dest/"user-review.txt"
    missing.unlink()
    modified.write_text("modified fixture",encoding="ascii")
    foreign.write_text("synthetic user data",encoding="ascii")
    run("verify",1,"Run Repair")
    run("install",contains="Retained files")
    run("verify")
    assert digest(missing)==digest(SOURCE/missing.name)
    assert digest(modified)==digest(SOURCE/modified.name)
    assert any(f.read_text()=="synthetic user data" for f in base.rglob(foreign.name))
    assert any(f.read_bytes()==b"modified fixture" for f in base.rglob(modified.name))
    subprocess.run([sys.executable,"-I","-B",dest/"resources/app/assay-review-check.py","--test"],
                   cwd=dest/"resources/app",check=True,stdout=subprocess.DEVNULL)
    assert "Retained files" not in run("remove")
    assert not any(link.exists() for link in links) and not dest.exists()
    assert all(digest(prior/name)==value for name,value in copied.items())
    print("PASS",version,len(fixtures),"untouched profile fixtures. No live account, queue or scientific job used.")

if __name__=="__main__":
    if not sys.platform.startswith("win") or not kit.exists():
        raise SystemExit("Build the Windows setup first.")
    if sys.flags.optimize:raise SystemExit("Run without -O.")
    if wizard and kit.with_suffix(".exe.manifest.tsv").read_bytes() != (folder/(prefix+"-Setup.exe.manifest.tsv")).read_bytes():
        raise SystemExit("Wizard payload differs from the quick installer manifest.")
    print("Rehearsing",kit,datetime.now().isoformat(),digest(kit),flush=True)
    root.mkdir()
    try:
        exercise()
    finally:
        if root.resolve()!=parent/label or root.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise RuntimeError("Unexpected test directory. Leaving it intact.")
        shutil.rmtree(root)
