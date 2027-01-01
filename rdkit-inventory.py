"""Offline source qualification. Run with the selected chemistry Python, -I -B."""
import argparse
import ast
import hashlib
import importlib
import importlib.metadata as metadata
import json
import platform
import re
import sys
import warnings
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASELINE = HERE / "rdkit-inventory.json"
SCHEMA = "rdkit-inventory-1"
PROTOCOL = {"worker.py", "studio_protocols.py", "studio_dispatch.py", "studio_queue.py",
            "studio_bridge.py", "requirements-dock.txt", "requirements.txt"}
PACKAGES = ("rdkit", "numpy", "Pillow", "scipy", "gemmi", "meeko")
OPTIONAL = ("pandas", "matplotlib", "IPython", "psycopg", "scikit-learn")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def versions(names):
    result = {}
    for name in names:
        try:
            result[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            result[name] = "absent"
    return result


def workers(folder):
    """Hash normalized source, never import the workers or read any queue files."""
    if not folder.is_dir():
        raise ValueError("Missing worker directory")
    files = set(PROTOCOL)
    for file in folder.glob("studio_*.py"):
        text = file.read_text(encoding="utf-8-sig")
        if re.search(r"^\s*(?:from|import)\s+rdkit\b", text, re.M):
            files.add(file.name)
    hashes = {}
    for name in sorted(files):
        file = folder / name
        if not file.is_file():
            raise ValueError("Missing worker file " + name)
        hashes[name] = digest(file.read_bytes().replace(b"\r\n", b"\n"))
    protocol = ast.parse((folder / "studio_protocols.py").read_text(encoding="utf-8-sig"))
    public = next(ast.literal_eval(node.value) for node in protocol.body if isinstance(node, ast.Assign)
                  and any(getattr(t, "id", None) == "PUBLIC" for t in node.targets))
    return {"workers": hashes, "tasks": list(public)}


def compare_mapping(label, old, new):
    for key in sorted(old.keys() | new.keys()):
        if key not in new:
            yield f"{label} removed {key}"
        elif key not in old:
            yield f"{label} added {key}"
        elif old[key] != new[key]:
            yield f"{label} changed {key}"


def differences(old, new):
    if old["schema"] != new["schema"]:
        raise ValueError("Inventory schema mismatch")
    for key in sorted(old.keys() | new.keys()):
        a, b = old.get(key), new.get(key)
        if a == b:
            continue
        if key == "modules":
            for name in sorted(a.keys() | b.keys()):
                if name in a and name in b:
                    yield from compare_mapping("API " + name, a[name], b[name])
                else:
                    yield f"module {'added' if name in b else 'removed'} {name}"
        elif isinstance(a, dict) and isinstance(b, dict):
            yield from compare_mapping(key, a, b)
        else:
            yield key + " changed"


def python_surface(data):
    # Avoid executing optional Python integrations, test scripts and contributed code.
    tree = ast.parse(data)
    result = {}
    for entry in tree.body:
        if isinstance(entry, ast.ClassDef):
            if entry.name.startswith("_"):
                continue
            result[entry.name] = "class"
            funcs = ((entry.name + "." + f.name, f) for f in entry.body
                     if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef)))
        elif isinstance(entry, (ast.FunctionDef, ast.AsyncFunctionDef)):
            funcs = [(entry.name, entry)]
        else:
            continue
        for name, func in funcs:
            if not func.name.startswith("_") or func.name == "__init__":
                result[name] = digest(ast.dump(func.args).encode())[:24]
    return result


def native_surface(name):
    # Inspect the installed RDKit extension itself. Do not invoke any chemistry method.
    module = importlib.import_module(name)
    ops = {}
    for key, obj in vars(module).items():
        if key.startswith("_") or not callable(obj):
            continue
        items = [(key, obj)]
        if isinstance(obj, type):
            items.extend((key + "." + k, v) for k, v in vars(obj).items()
                         if (not k.startswith("_") or k == "__init__") and callable(v))
        for symbol, value in items:
            sig = "\n".join(line.strip() for line in (value.__doc__ or "").splitlines()
                            if " -> " in line or " ->" in line)
            sig = re.sub(r"0x[0-9a-fA-F]{6,}", "<address>", sig)
            ops[symbol] = digest(sig.encode())[:24] if sig else "no-signature"
    return ops


def inventory(app, public):
    current, published = workers(app), workers(public)
    mismatch = list(differences(dict(current, schema=SCHEMA), dict(published, schema=SCHEMA)))
    if mismatch:
        raise ValueError("Public Scheduler mismatch. " + ", ".join(mismatch[:12]))
    dist = metadata.distribution("rdkit")
    from rdkit import Chem, rdBase  # Load dependent extension types in the standard order.
    from rdkit.Chem import Descriptors
    result = dict(schema=SCHEMA, **current, runtime=versions(PACKAGES), optional=versions(OPTIONAL),
                  build=dict(python=platform.python_version(), platform=sys.platform, arch=platform.machine(),
                             rdkit=rdBase.rdkitVersion, compiler=rdBase.rdkitBuild, boost=rdBase.boostVersion,
                             license=dist.metadata.get("License-Expression") or dist.metadata.get("License")),
                  descriptors={name: getattr(fn, "version", None) for name, fn in Descriptors.descList},
                  modules={}, native={}, files={}, issues={})
    if not dist.files:
        raise ValueError("A wheel file inventory is required")
    for entry in sorted(dist.files, key=str):
        path = str(entry).replace("\\", "/")
        if "__pycache__" in path or path.endswith((".pyc", ".pyo")):
            continue
        if not (path.startswith(("rdkit/", "rdkit.libs/")) or ".dist-info/licenses/" in path):
            continue
        if ".." in path.split("/") or path.startswith("/") or ":" in path:
            raise ValueError("Unexpected wheel path")
        data = entry.locate().read_bytes()
        result["files"][path] = digest(data)
        if not path.startswith("rdkit/") or path.startswith(("rdkit/Data/", "rdkit/Contrib/")):
            continue
        base = path.split("/")[-1].split(".")[0]
        name = ".".join([*path.split("/")[:-1], base]).removesuffix(".__init__")
        if path.endswith(".py"):
            try:
                result["modules"][name] = python_surface(data)
            except (SyntaxError, UnicodeError) as exc:
                result["issues"][name] = type(exc).__name__
        elif path.endswith((".pyd", ".so")) and all(x.isidentifier() for x in name.split(".")):
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    result["modules"][name] = native_surface(name)
                result["native"][name] = "loaded"
            except (ImportError, OSError, RuntimeError) as exc:
                result["native"][name] = type(exc).__name__
    return result


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, default=BASELINE)
    parser.add_argument("--public", type=Path, default=HERE.parent / "scheduler-public")
    parser.add_argument("--output", type=Path, help="Write a candidate inventory to a new file")
    parser.add_argument("--details", action="store_true", help="List all differences")
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    record = inventory(HERE / "compute-engine", args.public)
    print("RDKit", record["build"]["rdkit"], "| modules", len(record["modules"]),
          "| public names", sum(len(v) for v in record["modules"].values()),
          "| descriptors", len(record["descriptors"]), "| files", len(record["files"]),
          "| worker files", len(record["workers"]), "| public tasks", len(record["tasks"]))
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(record, f, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
            f.write("\n")
    changes = list(differences(baseline, record))
    if changes:
        print(len(changes), "changes require review")
        for line in changes if args.details else changes[:16]:
            print(line)
        return 1
    print("Reference inventory matches. Bundled and public worker files agree.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(run())
    except (ValueError, OSError, ImportError, metadata.PackageNotFoundError) as exc:
        sys.exit("Could not qualify this runtime. " + str(exc))
