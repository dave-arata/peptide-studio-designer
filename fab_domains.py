"""Verify the packaged Fab maps, or rebuild using isolated Scheduler CPU jobs."""
from argparse import ArgumentParser
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import venv

HERE = Path(__file__).resolve().parent
EXAMPLES = HERE / "examples"
CACHE = EXAMPLES / "fab-domains.json"
FIXTURE = json.loads((HERE / "numbering-fixtures.json").read_bytes())["structures"]["3HFM"]
DIGESTS = {"1FDL": "2f634d7f3d7e53edd4676afa6f782c9a1194e1d0373959fdaa5f0f605ef8d91c",
           "3HFM": FIXTURE["pdb_sha256"],
           "1N8Z": "ed934d36503335c6764b08880f9e50933d99eb13b9bf145339cfcaee150eb21e"}
RANGES = {"H": ["26-33", "51-57", "96-105"], "L": ["27-32", "50-52", "89-97"]}
CODES = dict(zip("ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL".split(),
                 "ARNDCQEGHILKMFPSTWYV"))


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def observed(code):
    pdb = (EXAMPLES / (code + ".pdb")).read_bytes()
    require(sha256(pdb).hexdigest() == DIGESTS[code], code + " coordinates changed")
    chains = {}
    for line in pdb.decode("ascii").splitlines():
        if line.startswith("ENDMDL"):
            break
        if line.startswith("ATOM  ") and line[12:16].strip() == "CA":
            positions = chains.setdefault(line[21], {})
            pos, letter = line[22:27].strip(), CODES[line[17:20]]
            require(positions.setdefault(pos, letter) == letter, "Conflicting observed residue")
    require(set(chains) == set("ABC" if code == "1N8Z" else "HLY"), code + " unexpected chains")
    return chains


def check(cache):
    require(set(cache) == set(DIGESTS), "Expected all Fab entries")
    for code, record in cache.items():
        sites = observed(code)
        require(record["digest"] == DIGESTS[code], "Incorrect Fab input fingerprint")
        require(record["engine"] == "ANARCII" and record["version"] == "2.0.8", "Check numbering engine version")
        rows = {r["id"]: r for r in record["chains"]}
        require(len(record["chains"]) == 3 and set(rows) == set(sites), "Missing or extra chain")
        for key, row in rows.items():
            require(row["sequence"] == "".join(sites[key].values()), "Sequence mismatch")
            if key in ("Y", "C"):
                require(not row["ok"], "Antigen incorrectly classified")
                continue
            require(row["ok"] and row["role"] == {"L": "Light", "H": "Heavy", "A": "Light", "B": "Heavy"}[key], "Wrong chain role")
            tags = row["positions"]
            require([p["index"] for p in tags] == list(range(len(tags))) and len(tags) <= len(sites[key]),
                    "Noncontiguous observed indices")
            for scheme in ("imgt", "kabat", "chothia"):
                labels = [p[scheme] for p in tags]
                require(len(set(labels)) == len(tags) and all(re.fullmatch(r"[1-9]\d{0,2}[A-Z]*", s) for s in labels),
                        code + " invalid or missing " + scheme + " labels on " + key)
            numbers = list(sites[key])
            ranges = []
            for i, c in enumerate(row["cdrs"], 1):
                indices = [p["index"] for p in tags if p["region"] == c["name"]]
                require(c["name"] == f"CDR{i}" and indices == list(range(c["start"], c["end"] + 1)), "Bad CDR")
                ranges.append(numbers[c["start"]] + "-" + numbers[c["end"]])
            if code == "3HFM":
                ref = FIXTURE["chains"][key]
                require(row["sequence"] == ref["sequence"], "3HFM observed sequence changed")
                require([p["imgt"] for p in tags] == ref["labels"].split(), "3HFM IMGT assignment mismatch")
                expected = ref["cdr_auth"]
            elif code == "1N8Z":
                # Regression values from the bundled ANARCII run, not independent labels.
                expected = {"A": ["27-32", "50-52", "89-97"],
                            "B": ["26-33", "51-58", "97-109"]}[key]
            else:
                expected = RANGES[key]
            require(ranges == expected, "Unexpected author ranges")
            print(code, key, len(tags), "variable positions, CDRs", ", ".join(ranges))


def isolated():
    # Invoked only by rebuild(), with a temporary current directory and isolated sys.path.
    root = Path.cwd()
    require((root / "fab-check-only").is_file(), "Missing disposable project marker")
    sys.path.insert(0, str(root))
    import studio_queue as q
    import studio_dispatch as dispatch
    import studio_pdb
    require(q.ROOT == root and q.HOME.is_relative_to(root) and not q.HOME.exists()
            and studio_pdb.CACHE.is_relative_to(root), "Refusing to use an existing queue")
    q.wake = lambda: None
    results = {}
    for code, digest in DIGESTS.items():
        sites = observed(code)
        source = str(EXAMPLES / (code + ".pdb"))
        job = q.submit(dict(kind="design_numbering", hold=True, target="local",
                            name=code + " Fab reference", params=dict(peptide=source)))["id"]
        with q.db() as conn:
            row = conn.execute(q.ROWS + " WHERE j.id=?", (job,)).fetchone()
            require((row["state"], row["device"], row["target"]) == ("Held", "cpu", "local"), "Wrong route")
        q.change("release", job)
        dispatch.dispatch()
        with q.db() as conn:
            row = conn.execute(q.ROWS + " WHERE j.id=?", (job,)).fetchone()
        out = q.folder(row)
        if row["state"] != "Complete":
            raise RuntimeError(row["state"] + " " + row["message"] + "\n" + (out / "task.log").read_text()[-750:])
        data = json.loads((out / "design-result.json").read_bytes())
        require(data["kind"] == "design_numbering" and data["digest"] == digest, "Wrong Scheduler output")
        results[code] = dict(digest=digest, **data["payload"])
        with (out / "numbering-map.csv").open(encoding="utf-8-sig", newline="") as handle:
            audit = list(csv.DictReader(handle))
        require(audit and all(r["input_sha256"] == digest for r in audit), "Stale numbering map")
        for chain in results[code]["chains"]:
            records = [r for r in audit if r["chain"] == chain["id"]]
            if not chain["ok"]:
                require(len(records) == 1 and records[0]["status"] == "failed", "Missing negative control")
                continue
            require(len(records) == len(chain["positions"]), "Incomplete position export")
            residues = list(sites[chain["id"]].items())
            for row, pos in zip(records, chain["positions"]):
                require((row["author_position"], row["residue"]) == residues[pos["index"]], "Author position shifted")
                require(all(row[k] == pos[k] for k in ("imgt", "kabat", "chothia")), "Column mismatch")
        for chain in results[code]["chains"]:
            chain["sequence"] = "".join(sites[chain["id"]].values())
            # Classification confidence is unused and can vary with CPU kernels.
            chain.pop("score", None)
    check(results)
    (root / "checked.json").write_text(json.dumps(results, sort_keys=True, separators=(",", ":")), encoding="utf8")


def rebuild(source):
    require((source / "studio_dispatch.py").is_file(), "Supply the Compute Scheduler source directory")
    python = source / ".venv/Scripts/python.exe"
    require(python.is_file(), "First run Compute Scheduler setup.ps1 -Minimal")
    with TemporaryDirectory(prefix="designer-fab-") as tmp:
        root = Path(tmp).resolve()
        for file in source.glob("*.py"):
            shutil.copyfile(file, root / file.name)
        venv.EnvBuilder(with_pip=False).create(root / ".venv")
        packages = root / ".venv/Lib/site-packages"
        (packages / "engine.pth").write_text(str(source / ".venv/Lib/site-packages") + "\n", encoding="utf8")
        (root / "fab-check-only").touch()
        subprocess.run([str(python), "-I", "-B", str(Path(__file__).resolve()), "--isolated"],
                       cwd=root, check=True, timeout=500)
        return (root / "checked.json").read_bytes() + b"\n"


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--isolated", action="store_true", help="Internal disposable Scheduler process")
    cli.add_argument("--scheduler", type=Path, help="Recompute from an installed Scheduler source directory")
    cli.add_argument("--write", action="store_true", help="Store the verified rebuild rather than comparing it")
    args = cli.parse_args()
    if args.isolated:
        isolated()
    elif args.scheduler:
        raw = rebuild(args.scheduler.resolve())
        if args.write:
            CACHE.write_bytes(raw)
        require(json.loads(raw) == json.loads(CACHE.read_bytes()), "Bundled maps differ from the verified rebuild")
    else:
        require(not args.write, "Rebuilding needs --scheduler")
        check(json.loads(CACHE.read_bytes()))
