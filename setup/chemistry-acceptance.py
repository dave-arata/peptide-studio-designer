"""Offline K53 / K55 check for a Designer checkout or an installed Windows kit.
Run with ../.dockenv/Scripts/python.exe -I -B setup/chemistry-acceptance.py
"""
import argparse
import contextlib
import csv
import hashlib
import io
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "compute-engine"
if not ENGINE.is_dir() and ROOT.name == "app" and ROOT.parent.name == "resources":
    ENGINE = ROOT.parent / "compute-kit" / "compute-engine"
for required in ("studio_artifacts.py", "studio_series.py", "studio_chem_editor.py", "studio_reaction_review.py"):
    if not (ENGINE / required).is_file():
        raise SystemExit(f"Missing {required} in the local compute kit. Use Verify or Repair before testing.")
FAMILY = ("CCO", "CCCO", "CCCCO", "OCC(O)CO", "CC(=O)OC", "CC(=O)OCC", "CC(=O)C", "C1CCCC1", "C1CCCCC1", "COC")
MOTIF = "[OX2H]"
MAX_HITS = 32
for setting in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS"):
    os.environ[setting] = "1"
sys.path.insert(0, str(ENGINE))
if sys.flags.optimize:
    raise RuntimeError("Assertions must be enabled. Remove the -O option.")


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_csv(file, smiles):
    with file.open("w", encoding="ascii", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(("id", "smiles"))
        for i, text in enumerate(smiles, 1):
            writer.writerow((f"Sample{i:06}", text))


def read_csv(file):
    with file.open("r", encoding="utf8", newline="") as stream:
        return list(csv.DictReader(stream))


def job(source, folder, **opts):
    import studio_series as series
    start = perf_counter()
    with contextlib.redirect_stdout(io.StringIO()):
        series.run(series.KIND, dict(file=str(source), cache=False, **opts), folder)
    elapsed = perf_counter() - start
    summary = json.loads((folder / "summary.json").read_bytes())
    assert not summary["cacheHit"]
    assert summary["inputHash"] == digest(source)
    for name, expected in summary["outputs"].items():
        assert digest(folder / name) == expected, name
    results = read_csv(folder / "results.csv")
    assert len(results) == summary["returned"]
    return summary, results, elapsed


def benchmark(n, temp):
    import psutil
    # Each size runs in a fresh interpreter. Measure from the call into the
    # task through publishing the output files, excluding fixture creation.
    src = temp / "small.csv"
    write_csv(src, (FAMILY[i % len(FAMILY)] for i in range(n)))
    config = dict(mode="substructure", query=MOTIF, indexed=True, timeout=120,
                  limit=MAX_HITS, descriptors=["MolWt", "TPSA"], seed=42)
    summary, rows, elapsed = job(src, temp / "out", **config)
    process = psutil.Process()
    memory = getattr(process.memory_info(), "peak_wset", None)
    if memory is None:
        import resource
        memory = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (1 if sys.platform == "darwin" else 1024)
    assert summary["total"] == n and summary["count"] == n * 4 // 10
    assert summary["indexed"] and not summary["invalid"] and not summary["timedOut"]
    assert summary["limited"] and len(rows) == MAX_HITS
    expected = [i + 1 for i in range(80) if i % 10 < 4]
    assert [int(r["source_record"]) for r in rows] == expected
    assert all(r["source_id"] == f"Sample{i:06}" for i, r in zip(expected, rows))
    return dict(rows=n, unique_inputs=len(FAMILY), matches=summary["count"],
                retained=len(rows), scan_complete=not summary["timedOut"], elapsed_s=round(elapsed, 3),
                peak_working_set_MiB=round(memory / 2**20, 2), rdkit=summary["rdkit"], input_sha256=digest(src),
                results_sha256=summary["outputs"]["results.csv"])


def gui(op, params):
    # Run the exact local worker protocol used by the app in a separate process.
    probe = ENGINE / "studio_artifacts.py"
    proc = subprocess.run([sys.executable, "-I", "-B", probe], capture_output=True,
                          input=json.dumps(dict(op=op, params=params)).encode(), timeout=45, check=True)
    data = json.loads(proc.stdout)
    assert "error" not in data, data.get("error")
    return data


def acceptance(temp):
    import studio_series as series
    from rdkit import Chem, rdBase
    from unittest.mock import patch
    from types import SimpleNamespace
    from itertools import count

    source = gui("editor", {"text": "CCO"})
    assert source["smiles"] == "CCO"
    graph = dict(atoms=[*source["atoms"], dict(symbol="C", x=-2.4, y=.5)],
                 bonds=[*source["bonds"], dict(begin=0, end=3, order=1)])
    edited = gui("editor", dict(op="graph", text=source["molblock"], graph=graph))
    assert edited["details"]["atomMap"] == [0, 1, 2, None]
    assert edited["smiles"] == "CCCO" and source["smiles"] == "CCO"
    reopened = gui("editor", {"text": edited["formats"]["sdf"]})
    assert reopened["smiles"] == edited["smiles"]
    assert reopened["formats"]["inchikey"] == edited["formats"]["inchikey"]
    smiles = [source["smiles"], reopened["smiles"], "OCC(O)CO", "CC(=O)C", "C1C"]
    src = temp / "panel.csv"
    write_csv(src, smiles)
    opts = dict(mode="substructure", query=MOTIF, indexed=True, seed=42, pick="MaxMin", size=2,
                descriptors=["MolWt", "TPSA"], bits=2048, radius=2, chirality=True, limit=32, timeout=12)
    inline = gui("series", dict(**opts, records=[dict(text=text, id=f"R{i:08}") for i, text in enumerate(smiles, 1)]))
    dest = temp / "review"
    # Suppress only the expected parse warning for the malformed control.
    with rdBase.BlockLogs():
        task, rows, _ = job(src, dest, **opts)
        repeat, _, _ = job(src, temp / "repeat", **opts)
    assert task["rdkit"] == source["rdkit"] == reopened["rdkit"] == inline["rdkit"]
    for key in ("count", "total", "invalid", "selected", "limited", "timedOut"):
        assert inline[key] == task[key] == repeat[key], key
    assert not task["limited"] and task["invalid"] == 1 and task["total"] == 5
    assert len(rows) == len(inline["rows"]) == task["count"] == 3
    assert len(task["selected"]) == 2
    assert [int(r["source_record"]) for r in read_csv(dest / "issues.csv")] == [5]
    for index, (row, shown) in enumerate(zip(rows, inline["rows"])):
        assert row["smiles"] == shown["smiles"] == smiles[index]
        assert row["id"] == shown["id"]
        assert json.loads(row["match_atoms_zero_based"]) == shown["match"]
        assert row["selected"] == str(shown["selected"])
        for prop in opts["descriptors"]:
            assert math.isclose(float(row[prop]), shown["properties"][prop], rel_tol=0, abs_tol=1e-10)
    matrix = read_csv(dest / "matrix.csv")
    assert len(matrix) == len(rows)
    for record, preview in zip(matrix, inline["matrix"]):
        for item, number in zip(rows, preview):
            assert math.isclose(float(record[item["id"]]), number, rel_tol=0, abs_tol=1e-12)
    assert math.isclose(inline["matrix"][0][1], 5/9, rel_tol=0, abs_tol=1e-12)
    assert task["outputs"]["results.csv"] == repeat["outputs"]["results.csv"]
    # Serialized subset must reopen by the same worker, preserving order and properties.
    sdf = dest / "selected.sdf"
    saved = list(Chem.SDMolSupplier(str(sdf)))
    assert [m.GetProp("_Name") for m in saved] == task["selected"]
    assert [Chem.MolToSmiles(m) for m in saved] == [r["smiles"] for r in rows if r["selected"] == "True"]
    restored, hits, _ = job(sdf, temp / "restore", **opts)
    assert restored["total"] == 2 and not restored["invalid"]
    assert [r["smiles"] for r in hits] == [Chem.MolToSmiles(m) for m in saved]
    # Exact matching and fingerprint equality represent different questions.
    pair = ["C[C@H](O)C(=O)O", "C[C@@H](O)C(=O)O"]
    records = [dict(text=s) for s in pair]
    stereo = [series.handle(dict(records=records, mode="exact", query=pair[0], chirality=flag))["count"]
              for flag in [True, False]]
    assert stereo == [1, 2]
    eq = series.handle(dict(records=records, mode="all", chirality=False))
    assert eq["matrix"][0][1] == 1 and eq["rows"][0]["smiles"] != eq["rows"][1]["smiles"]
    tautomers = ["O=c1cccc[nH]1", "Oc1ccccn1", "CCO"]
    matches = [series.handle(dict(records=[dict(text=s) for s in tautomers], mode="substructure",
                                  query=tautomers[0], tautomer=flag))["count"] for flag in [False, True]]
    assert matches == [1, 2]
    collision = series.handle(dict(mode="all", records=[dict(text="C" * n) for n in (7, 8)],
                                   radius=2, bits=2048, counts=False))
    assert collision["matrix"][0][1] == 1 and collision["rows"][0]["sameVector"]
    assert collision["rows"][0]["smiles"] != collision["rows"][1]["smiles"]
    # Review only an existing mapped record from test_reaction_review.py.
    rx = gui("reactionReview", dict(text="[CH3:1][CH2:2][OH:3]>>[CH3:1][CH:2]=[O:3]"))
    assert rx["validation"]["complete"]
    assert dict(kind="Bond", site="2–3", before="Single", after="Double") in rx["changes"]
    from studio_reaction_review import handle as read_reaction
    assert read_reaction(dict(text=rx["exports"]["rxn"]))["validation"]["complete"]
    broken = read_reaction(dict(text="[CH3:1][CH3:2]>>[CH3:1][CH3:1]"))
    assert broken["validation"]["duplicates"] == [1] and not broken["validation"]["complete"]
    # A deterministic injected monotonic clock, never waiting on an actual hung worker.
    with patch.object(series, "time", SimpleNamespace(monotonic=count().__next__)), rdBase.BlockLogs():
        short, _, _ = job(src, temp / "short", **dict(opts, timeout=2))
    assert short["timedOut"] and short["limited"] and short["total"] == 1
    return dict(rdkit=task["rdkit"], original=source["smiles"], edited=edited["smiles"], held_atom_indices=[0,1,2],
                malformed_rows=[5], matched=task["count"], compared_cells=9, selected=task["selected"],
                repeated_result=task["outputs"]["results.csv"], stereo_exact=stereo,
                tautomer_substructure=matches, intentional_achiral_tie=eq["matrix"][0][1],
                collision_morgan_r2=collision["matrix"][0][1], mapped_rxn_reopened=True, duplicate_map_rejected=True,
                timed_out_after_rows=short["total"], input_sha256=digest(src))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bench", type=int, choices=(1000, 100000))
    parser.add_argument("--workflow-only", action="store_true")
    parser.add_argument("--check", action="store_true", help="Compare against the saved versioned reference, ignoring performance drift.")
    args = parser.parse_args()
    if args.check and args.bench:
        parser.error("Choose --check or --bench.")
    reference = json.loads(Path(__file__).with_suffix(".json").read_bytes()) if args.check else None
    if args.bench:
        with TemporaryDirectory(prefix="ps-chem-profile-") as work:
            report = benchmark(args.bench, Path(work))
        print(json.dumps(report, sort_keys=True))
        return
    with TemporaryDirectory(prefix="ps-chem-workflow-") as work:
        workflow = acceptance(Path(work))
    if args.check:
        assert workflow == reference["workflow"], "Worker outputs differ from the chemistry reference"
    if args.workflow_only:
        print(json.dumps(workflow, indent=2))
        return
    checks = []
    for count in (1000, 100000):
        trial = subprocess.run([sys.executable, "-I", "-B", __file__, "--bench", str(count)],
                               check=True, capture_output=True, timeout=180)
        checks.append(json.loads(trial.stdout))
    result = dict(schema="ps-chem-acceptance-1", workflow=workflow, scans=checks)
    if args.check:
        assert result["schema"] == reference["schema"]
        def without_timings(data):
            return [{k: v for k, v in scan.items() if k not in ("peak_working_set_MiB", "elapsed_s")} for scan in data]
        assert without_timings(checks) == without_timings(reference["scans"]), "Scale outputs differ from the reference"
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
