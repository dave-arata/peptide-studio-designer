"""Build the offline, per-user Windows setup from an isolated install. No downloads."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
META = json.loads((HERE / "package.json").read_text(encoding="utf-8"))
VERSION = META["version"]
PRODUCT = META["productName"]
RUNTIME = HERE / "node_modules/electron/dist"
BLOCKED = {".git", ".venv", ".dockenv", "runs", "__pycache__", ".ssh", "credentials",
           "accounts", ".env", "session", "tokens", "profile", "userdata", "charts"}
INVALID = {".key", ".pfx", ".p12", ".pem", ".lnk", ".log", ".sqlite", ".db", ".bak", ".pyc", ".tmp"}
def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def check_tree(folder):
    seen = set()
    for f in sorted(folder.rglob("*")):
        name = f.relative_to(folder).as_posix()
        if (getattr(f.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or any(c.lower() in BLOCKED for c in f.relative_to(folder).parts)
                or f.suffix.lower() in INVALID or name.lower() in seen
                or not all(32 <= ord(c) < 127 and c not in ':*?"<>|' for c in name)):
            raise ValueError(f"Unexpected or redirected payload item: {name}")
        seen.add(name.lower())
        if not f.is_dir():
            if not f.is_file():
                raise ValueError(f"Expected a normal file: {name}")
            yield name, f

def check_deps():
    if not re.fullmatch(r"\d+\.\d+\.\d+", VERSION):
        raise ValueError("Expected numbered version")
    lock = json.loads((HERE / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    if lock[""]["version"] != VERSION:
        raise ValueError("Release and lock file disagree")
    for family, key in (("devDependencies", "electron"), ("dependencies", "three")):
        version = META[family][key]
        installed = json.loads((HERE/"node_modules"/key/"package.json").read_text(encoding="utf-8"))
        if (version != installed["version"] or version != lock["node_modules/"+key]["version"]
                or version != lock[""][family][key] or not re.fullmatch(r"\d+\.\d+\.\d+", version)):
            raise ValueError(f"Use the exact {key} version from package-lock.json")
    if (RUNTIME/"version").read_text().strip() != META["devDependencies"]["electron"]:
        raise ValueError("Wrong Electron runtime")

def prepare(profile):
    # This is the same file allowlist as the development installer. Both shortcuts
    # and PUBLIC-study discovery are redirected to the empty disposable profile.
    subprocess.run([shutil.which("powershell.exe"), "-NoProfile", "-NonInteractive", "-File",
                    str(HERE / "install.ps1"), "-ProfileRoot", str(profile), "-SkipCompute"],
                   check=True, cwd=HERE, stdout=subprocess.DEVNULL)
    root = profile / "LocalAppData/Programs/Peptide Studio Designer" / VERSION
    app = root / "resources/app"
    for name in ["main.cjs","package.json","index.html","LICENSE","peptide.ico","examples/assay-review/assay-review.json"]:
        if sha(HERE/name) != sha(app/name):
            raise ValueError("File mismatch: "+name)
    if sha(RUNTIME/"electron.exe") != sha(root/(PRODUCT+".exe")):
        raise ValueError("Executable mismatch")
    kit = root / "resources/compute-kit"
    kit.mkdir()
    shutil.copyfile(HERE/"install-engine.ps1",kit/"install-engine.ps1")
    shutil.copyfile(HERE/"package.json",kit/"package.json")
    extensions = {".py", ".md", ".ps1", ".sdf", ".pdb", ".yaml", ".txt", ".json",
                  ".gz", ".js", ".mjs", ".pscampaign", ".gitattributes", ".gitignore"}
    for rel, f in check_tree(HERE/"compute-engine"):
        if f.name.startswith("test_") or f.name in {".gitattributes",".gitignore"}:
            continue
        if f.suffix not in extensions and f.name != "LICENSE":
            raise ValueError(f"Check compute kit file {rel}")
        dest = kit/"compute-engine"/rel
        dest.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(f, dest)
    return root

def build(out, wizard=False):
    check_deps()
    setup = f"Peptide-Studio-{VERSION}-Setup.exe"
    target = f"Peptide-Studio-{VERSION}-Wizard.exe" if wizard else setup
    baseline = out/(setup+".manifest.tsv")
    if wizard and not baseline.is_file():
        raise FileNotFoundError(f"Build the quick installer first. Missing {baseline}")
    csc = Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    if not csc.exists():
        raise FileNotFoundError(csc)
    out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="ps-setup-", dir=out) as name:
        tmp = Path(name)
        root = prepare(tmp/"profile")
        print("Checking and packing the installed files...",flush=True)
        rows = []
        with zipfile.ZipFile(tmp/"payload.zip","w") as z:
            for rel, path in check_tree(root):
                rows.append((rel,path.stat().st_size,sha(path)))
                entry = zipfile.ZipInfo(rel,(2000,1,1,0,0,0))
                entry.compress_type = zipfile.ZIP_DEFLATED
                entry._compresslevel = 2
                entry.create_system = 0
                with path.open("rb") as src,z.open(entry,"w") as dst:
                    shutil.copyfileobj(src,dst,length=1024*1024)
        manifest = tmp/"manifest.tsv"
        manifest.write_bytes("".join(f"{digest}\t{size}\t{rel}\n" for rel,size,digest in rows).encode("ascii"))
        if wizard and manifest.read_bytes() != baseline.read_bytes():
            raise ValueError("Wizard payload differs from the quick installer manifest.")
        release = tmp/"version.cs"
        release.write_text(
            f'[assembly:System.Reflection.AssemblyVersion("{VERSION}.0")]\n'
            f'[assembly:System.Reflection.AssemblyFileVersion("{VERSION}.0")]\n'
            '[assembly:System.Reflection.AssemblyProduct("Peptide Studio Setup")]\n'
            f'internal static class Build {{ internal const string Id="{VERSION}", '
            f'Investigator="{META["investigatorVersion"]}", Digest="{sha(manifest)}"; }}\n',encoding="ascii")
        print(f"Compiling {len(rows)} files, {sum(r[1] for r in rows)//1048576} MiB installed",flush=True)
        subprocess.run([str(csc),"/nologo","/target:winexe","/platform:x64","/optimize+","/warnaserror+",
            *(["/define:CLASSIC_WIZARD"] if wizard else []),
            "/codepage:65001","/out:"+target,"/win32icon:"+str(HERE/"peptide.ico"),
            "/resource:payload.zip,payload","/resource:manifest.tsv,manifest",
            "/reference:System.IO.Compression.dll","/reference:System.Web.Extensions.dll",
            "/reference:System.Windows.Forms.dll","/reference:System.Drawing.dll",
            "version.cs",str(HERE/"setup/Install.cs"),str(HERE/"setup/Window.cs"),
            *([str(HERE/"setup/Wizard.cs")] if wizard else [])],cwd=tmp,check=True)
        (tmp/target).replace(out/target)
        manifest.replace(out/(target+".manifest.tsv"))
        digest = sha(out/target)
        (out/(target+".sha256")).write_text(digest+"  "+target+"\n",encoding="ascii")
        print(out/target, digest, flush=True)

if __name__=="__main__":
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument("--out",type=Path,default=HERE.parent/"outputs"/("Peptide-Studio-"+VERSION))
    args.add_argument("--wizard",action="store_true",help="Build the classic setup wizard against the existing quick installer manifest.")
    options=args.parse_args()
    build(options.out.resolve(),wizard=options.wizard)
