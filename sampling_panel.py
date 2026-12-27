"""Verify the independent long H3 sampling panel or repeat the isolated numbering check."""
from argparse import ArgumentParser, SUPPRESS
import json
from math import dist
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import venv

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fab_domains import require
from rank_panel import chain_map, digest, nearest, profile

HERE = Path(__file__).resolve().parent
PANEL = HERE / "examples/sampling-panel"
CANDIDATES = {
    "1FNS": ("H", "L", "A", "NMC-4 / von Willebrand factor A1"),
    "5IT2": ("H", "L", "", "693-10-B06 Fab"),
    "5GGT": ("H", "L", "A", "BMS-936559 / PD-L1"),
    "8B7H": ("H", "L", "A", "Anti-gremlin Fab / gremlin-1"),
    "5ODB": ("A", "B", "", "D10 Fab"),
    "2YMX": ("H", "L", "", "Fab408"),
    "6WGK": ("E", "F", "", "Dupilumab Fab, engineered framework"),
    "8U32": ("C", "B", "A", "Anti-PD-1 Fab / PD-1"),
    "9PIW": ("A", "B", "C", "1A synthetic Fab / mTOR FRB domain"),
}


def extract(code, raw):
    h, l, antigen, _ = CANDIDATES[code]
    keep = h + l + antigen
    lines = ["TITLE     " + code + " ANTIBODY, PROTEIN EXCERPT",
             "REMARK 999 SOURCE PDB " + code + ", SELECTED CHAINS " + keep]
    for rec in raw.decode("ascii").splitlines():
        if rec.startswith("SSBOND") and rec[15] in keep and rec[29] in keep:
            lines.append(rec)
        elif rec.startswith(("ATOM  ", "TER   ")) and rec[21] in keep:
            lines.append(rec)
    return ("\n".join(lines) + "\nEND\n").encode("ascii")


def check_contacts(code, data, rows, heavy, light, antigen):
    """Use variable-domain C-alpha proximity to reject a mismatched crystal copy."""
    xyz = {chain: {} for chain in rows}
    for line in data.decode("ascii").splitlines():
        if line.startswith("ATOM  ") and line[12:16].strip() == "CA":
            xyz[line[21]].setdefault(line[22:27], tuple(float(line[i:i + 8]) for i in (30, 38, 46)))

    def variable(chain):
        coords = list(xyz[chain].values())
        return [coords[p["index"]] for p in rows[chain]["positions"]]

    def close(a, b):
        return any(dist(x, y) < 8 for x in a for y in b)

    vh, vl = variable(heavy), variable(light)
    require(close(vh, vl), code + " variable domains are not adjacent")
    if antigen:
        require(close(vh + vl, xyz[antigen].values()), code + " antigen is distant from this Fab")


def isolated():
    root = Path.cwd()
    if not (root / "panel-check-only").is_file():
        raise RuntimeError("Missing test marker")
    sys.path.insert(0, str(root))
    import studio_queue as q
    import studio_dispatch as dispatch
    import studio_pdb
    if q.ROOT != root or not q.HOME.is_relative_to(root) or q.HOME.exists() or not studio_pdb.CACHE.is_relative_to(root):
        raise RuntimeError("Expected an empty, temporary Scheduler")
    q.wake = lambda: None
    jobs = {}
    for code in CANDIDATES:
        source = str(PANEL / (code + ".pdb"))
        key = q.submit(dict(kind="design_numbering", hold=True, target="local",
                             name=code + " reference numbering", params=dict(peptide=source)))["id"]
        with q.db() as conn:
            row = conn.execute(q.ROWS + " WHERE j.id=?", (key,)).fetchone()
        if (row["state"], row["device"], row["target"]) != ("Held", "cpu", "local"):
            raise RuntimeError("Expected a held local CPU job")
        q.change("release", key)
        jobs[code] = key
    dispatch.dispatch()
    results = {}
    for code, key in jobs.items():
        with q.db() as conn:
            row = conn.execute(q.ROWS + " WHERE j.id=?", (key,)).fetchone()
        out = q.folder(row)
        if row["state"] != "Complete":
            raise RuntimeError(code + " " + row["message"] + (out / "task.log").read_text()[-750:])
        data = json.loads((out / "design-result.json").read_bytes())
        raw = (PANEL / (code + ".pdb")).read_bytes()
        chains = chain_map(raw)
        if data["kind"] != "design_numbering" or data["digest"] != digest(raw):
            raise ValueError("Wrong numbering result")
        record = dict(digest=data["digest"], **data["payload"])
        for chain in record["chains"]:
            chain["sequence"] = "".join(chains[chain["id"]].values())
            chain.pop("score", None)
        results[code] = record
    (root / "checked.json").write_text(json.dumps(results, sort_keys=True, separators=(",", ":")), encoding="utf8")


def rebuild(source):
    python = source / ".venv/Scripts/python.exe"
    with tempfile.TemporaryDirectory(prefix="designer-panel-") as tmp:
        root = Path(tmp).resolve()
        for file in source.glob("*.py"):
            shutil.copyfile(file, root / file.name)
        venv.EnvBuilder(with_pip=False).create(root / ".venv")
        packages = root / ".venv/Lib/site-packages"
        (packages / "engine.pth").write_text(str(source / ".venv/Lib/site-packages") + "\n", encoding="utf8")
        (root / "panel-check-only").touch()
        subprocess.run([str(python), "-I", "-B", str(Path(__file__).resolve()), "--isolated"],
                       cwd=root, check=True, timeout=600)
        return (root / "checked.json").read_bytes() + b"\n"


def check(archive=None):
    manifest = json.loads((PANEL / "manifest.json").read_bytes())
    serialized = (PANEL / "domains.json").read_bytes()
    require(digest(serialized) == manifest["domainsSha256"], "Panel numbering changed")
    maps = json.loads(serialized)
    earlier = {}
    for name in ["fab-domains", "1JHL-domains", "1BVK-domains", "loop-panel/domains", "rank-panel/domains"]:
        earlier.update(json.loads((HERE / "examples" / (name + ".json")).read_bytes()))
    require(sorted(earlier) == manifest["earlier"] and not set(maps).intersection(earlier), "Split changed")
    require(set(maps) == set(CANDIDATES) and sorted(maps) == sorted(e["code"] for e in manifest["entries"]),
            "Panel membership changed")
    profiles = {k: profile(v) for k, v in {**maps, **earlier}.items()}
    light_sequences = {code: p["pairedVariable"].split(":")[1] for code, p in profiles.items()}
    for entry in manifest["entries"]:
        code = entry["code"]
        require(all(light_sequences[code] != seq for other, seq in light_sequences.items() if other != code),
                code + " repeats a light variable sequence")
        require(entry["source"] == "https://www.rcsb.org/structure/" + code, code + " incorrect citation")
        h, l, antigen, label = CANDIDATES[code]
        require((entry["heavy"], entry["light"], entry["antigen"], entry["label"]) ==
                (h, l, antigen, label), code + " chain selection changed")
        require(entry["context"] == ("bound" if antigen else "unbound"), code + " context changed")
        pdb = (PANEL / (code + ".pdb")).read_bytes()
        if archive:
            raw = (archive / (code + ".pdb")).read_bytes()
            require(digest(raw) == entry["rawSha256"] and extract(code, raw) == pdb, code + " source changed")
        rec = maps[code]
        require(digest(pdb) == entry["sha256"] == rec["digest"], code + " coordinates changed")
        require(rec["engine"] + " " + rec["version"] == manifest["engine"], code + " engine changed")
        rows = {c["id"]: c for c in rec["chains"]}
        sites = chain_map(pdb)
        require(set(rows) == set(sites) == set(h + l + antigen), code + " unexpected chains")
        for chain, row in rows.items():
            require(row["sequence"] == "".join(sites[chain].values()), code + " sequence changed")
            require(row.get("role") == {h: "Heavy", l: "Light"}.get(chain), code + " role mismatch")
        check_contacts(code, pdb, rows, h, l, antigen)
        h3 = [p["index"] for p in rows[h]["positions"] if p["region"] == "CDR3"]
        seq = profiles[code]["h3"]
        sites_h = list(sites[h])
        require(len(seq) == len(h3) == entry["length"] and 16 <= len(seq) <= 18 and seq == entry["sequence"]
                and h3 == list(range(h3[0], h3[-1] + 1)) and sites_h[h3[0]] == entry["start"]
                and sites_h[h3[-1]] == entry["end"], code + " H3 mismatch")
        require(nearest(code, profiles, earlier) == entry["vsEarlier"], code + " earlier comparison changed")
        require(nearest(code, profiles, maps) == entry["vsPanel"], code + " panel comparison changed")
    return serialized


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Compare with original CODE.pdb files in this directory")
    parser.add_argument("--scheduler", type=Path, help="Recompute ANARCII labels with a Windows Scheduler checkout")
    parser.add_argument("--isolated", action="store_true", help=SUPPRESS)
    args = parser.parse_args()
    if args.isolated:
        isolated()
    else:
        expected = check(args.archive)
        if args.scheduler:
            require(rebuild(args.scheduler.resolve()) == expected, "ANARCII numbering changed")
        print(f"Verified {len(CANDIDATES)} long H3 sampling inputs")
