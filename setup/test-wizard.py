"""Run the actual wizard buttons against a disposable Windows profile.

Run python -I -B setup/test-wizard.py after building both installers locally.
"""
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


SOURCE = Path(__file__).resolve().parents[1]
VERSION = json.loads((SOURCE / "package.json").read_bytes())["version"]
NAME = "Peptide-Studio-" + VERSION
BUILD = Path(os.environ.get("PS_TEST_BUILD", SOURCE.parent / "outputs" / NAME)).resolve()
WIZARD = BUILD / (NAME + "-Wizard.exe")
QUICK = BUILD / (NAME + "-Setup.exe")
STAGES = ("preview", "options", "ready", "finish")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def direct(path):
    require(path.resolve(strict=True) == path and
            not path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT,
            f"Unexpected linked path {path}")
    return path


def check_kit(exe):
    with direct(exe).open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    checksum = direct(exe.with_suffix(".exe.sha256")).read_text(encoding="ascii").strip()
    require(checksum == f"{sha}  {exe.name}", f"Checksum mismatch for {exe.name}")
    print(exe.name, sha, flush=True)
    return direct(exe.with_suffix(".exe.manifest.tsv")).read_bytes()


def hidden(*args, env=None):
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = subprocess.SW_HIDE
    return subprocess.run(args, startupinfo=startup, creationflags=subprocess.CREATE_NO_WINDOW,
                          env=env, timeout=240).returncode


def check_links(root, dest):
    script = r"""
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in 'Programs','Desktop') {
    $path = Join-Path (Join-Path $env:PS_TEST_ROOT $folder) 'Peptide Studio.lnk'
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) {throw 'Missing shortcut'}
    $link = $shell.CreateShortcut($path)
    if ($link.TargetPath -ne $env:PS_TEST_EXE -or $link.Arguments -or
        $link.WorkingDirectory -ne (Split-Path -Parent $env:PS_TEST_EXE) -or
        !(Test-Path -LiteralPath $link.TargetPath -PathType Leaf)) {throw 'Shortcut mismatch'}
}
"""
    env = dict(os.environ, PS_TEST_ROOT=str(root), PS_TEST_EXE=str(dest / "Peptide Studio - Designer.exe"))
    code = hidden("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script, env=env)
    require(code == 0, "Wizard shortcut validation failed")


def exercise(root, manifest):
    dest = root / "LocalAppData/Programs/Peptide Studio Designer" / VERSION
    keep = {root / ".fixture": root.name.encode("ascii")}
    for name in ("Desktop/Unrelated.lnk", "AppData/Peptide Studio Designer/workspace.json",
                 "Documents/example.pscampaign", "LocalAppData/Peptide Studio/Studies/chart.db"):
        keep[root / name] = uuid.uuid4().bytes
    for path, data in keep.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    result = root / "result.txt"

    def run(command, expected):
        code = hidden(WIZARD, "--rehearse", root.name, command)
        report = direct(result).read_text(encoding="utf-8-sig")
        require(code == 0 and expected in report, f"{command} exited {code} with {report}")
        for path, data in keep.items():
            require(direct(path).read_bytes() == data, f"{command} changed {path}")
        print(command, report.strip(), flush=True)
        return report

    run("wizard-test", "WIZARD_OK")
    stamp = direct(dest / ".peptide-studio-release").read_text(encoding="ascii")
    require(stamp == hashlib.sha256(manifest).hexdigest(), "Wrong installed manifest")
    check_links(root, dest)
    count = len(manifest.splitlines())
    run("verify", f"All {count} installed files match this setup.")
    images = {stage: direct(root / (stage + ".png")).read_bytes() for stage in STAGES}
    require(len(set(images.values())) == len(STAGES), "Wizard repeated a page")
    for stage, image in images.items():
        require(image.startswith(b"\x89PNG\r\n\x1a\n") and len(image) > 1024, f"Missing {stage} rendering")
    report = run("remove", "Removed " + VERSION)
    require("Retained files" not in report and not dest.exists(), "Wizard left an installation behind")
    allowed = set(keep) | {result} | {root / (stage + ".png") for stage in STAGES}
    for path in root.rglob("*"):
        require(direct(path).is_dir() or path in allowed, f"Unexpected file after uninstall {path}")

    preview = SOURCE / "preview"
    preview.mkdir(exist_ok=True)
    direct(preview)
    for stage, image in images.items():
        output = preview / ("ws100-wizard-" + stage + ".png")
        with tempfile.NamedTemporaryFile(dir=preview, delete=False) as stream:
            stream.write(image)
        Path(stream.name).replace(output)
    print(f"PASS Wizard {VERSION}, four pages, both shortcuts, {count} files, verify and removal.")


def main():
    require(sys.platform == "win32", "Run the setup wizard on Windows.")
    manifest = check_kit(WIZARD)
    require(manifest and manifest == check_kit(QUICK), "Setup and Wizard have different manifests")
    parent = Path(tempfile.gettempdir()).resolve()
    label = "ps-setup-test-" + uuid.uuid4().hex
    root = parent / label
    root.mkdir()
    try:
        exercise(direct(root), manifest)
    finally:
        require(direct(root) == parent / label and root.parent == parent, "Test directory changed")
        for path in root.rglob("*"):
            direct(path)
        shutil.rmtree(root)


if __name__ == "__main__":
    main()
