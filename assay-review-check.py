"""Offline cross-check for the two bundled synthetic v2 reviews. Python 3.10+ stdlib."""
import argparse
import copy
import csv
import hashlib
import itertools
import json
import math
import platform
import re
import statistics
import sys
import time
from pathlib import Path

KIT = Path(__file__).resolve().parent / "examples" / "assay-review"


def check(ok, what):
    if not ok:
        raise ValueError(what)


def compare(actual, expected, name):
    if isinstance(expected, list):
        check(len(actual) == len(expected), name)
        for a, e in zip(actual, expected):
            compare(a, e, name)
    elif isinstance(expected, float):
        check(math.isclose(actual, expected, rel_tol=1e-12, abs_tol=1e-12), name)
    else:
        check(actual == expected, name)


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def verify_file(envelope):
    # These two examples use compact UTF-8 JSON with numbers representable by both serializers.
    data = envelope["payload"]
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    check(digest(encoded) == envelope["sha256"], "checksum")
    check(data["synthetic"] and data["format"] == "Peptide Studio assay series v2", "example type")
    return data


def check_privacy(data):
    # Only the specific identifiers and disclosures used by the example kit.
    for row in data["rows"]:
        for key in ("id", "source", "target", "family", "condition", "replicate"):
            check(re.fullmatch(key + r"-[1-9]\d*", row[key]), "alias " + key)
    for ref in data["refs"]:
        check(set(ref) == {"id", "key"} and re.fullmatch(r"id-\d+", ref["id"]), "reference")
    check(not re.search(r'"(?:chart|patient|project|path|file|notes|link|username|email)\w*"\s*:'
                        r'|\b[a-z]:[\\/]|/Users/|/home/|file://|[\w.+-]+@[\w.-]+\.\w+',
                        json.dumps(data), re.I), "possible private field or path")


def rank_metrics(samples, opt):
    # Use all active/inactive pairs for AUC. Average tied ranks' exponential weights.
    samples = sorted(samples, key=lambda item: item[0], reverse=not opt["lower"])
    active = [s for s, yes in samples if yes]
    inactive = [s for s, yes in samples if not yes]
    n, p, q = len(samples), len(active), len(inactive)
    auc = sum(.5 if a == b else int((a < b) == opt["lower"])
              for a in active for b in inactive) / (p * q)
    k = math.ceil(n * opt["fraction"])
    roc, slots, ties, hits = [[0, 0]], [], 0, 0
    for _, group in itertools.groupby(samples, key=lambda pair: pair[0]):
        group = list(group)
        count = sum(yes for _, yes in group)
        slots.extend([count / len(group)] * len(group))
        hits += count
        ties += len(group) if len(group) > 1 else 0
        roc.append([(len(slots) - hits) / q, hits / p])
    weights = [math.exp(-opt["alpha"] * i / n) for i in range(1, n + 1)]
    observed = sum(s * w for s, w in zip(slots, weights))
    low, high = sum(weights[-p:]), sum(weights[:p])
    return dict(n=n, p=p, negative=q, k=k, top=sum(slots[:k]), ties=ties, auc=auc,
                ef=sum(slots[:k]) / k / (p / n), rie=observed / (sum(weights) * p / n),
                bedroc=(observed - low) / (high - low), roc=roc,
                alpha=opt["alpha"], fraction=opt["fraction"])


def check_results(data):
    review, opt = data["review"], data["options"]
    molecules = {m["id"]: m for m in data["molecules"]}

    def assay(r):
        return r["target"], r["endpoint"], r["condition"]

    chosen = assay(data["rows"][data["selected"]])
    values, scores, reasons = {}, {}, {}
    for row in data["rows"]:
        key = row["key"]
        refs = {ref["key"] for ref in data["refs"] if ref["id"] == row["id"]}
        reason = ""
        if assay(row) != chosen:
            reason = "Different assay"
        elif key is None and len(refs) > 1:
            reason = "Ambiguous ID"
        elif key in data["failures"]:
            reason = "Invalid structure"
        elif row["qualifier"] != "=":
            reason = "Qualified value"
        else:
            check(key in refs and key in molecules and row["split"] == "test", "join")
            values.setdefault(key, []).append(row["value"] * {"nM": 1, "uM": 1000}[row["unit"]])
            check(scores.setdefault(key, row["score"]) == row["score"], "inconsistent score")
        reasons[row["row"]] = reason

    medians = {key: statistics.median(v) for key, v in values.items()}
    for row, saved in zip(data["rows"], review["rows"], strict=True):
        reason = reasons[row["row"]]
        check(saved["row"] == row["row"] and saved["included"] == saved["ranked"] == (not reason)
              and saved["exclusion"] == saved["ranking"] == reason
              and saved["median"] == medians.get(row["key"]), "inclusion or median")

    points, matrix, cliffs, roc = review["figures"]
    check(points["x"] == opt["property"] and points["y"] == "log10(nM)", "plot axes")
    xy = [[k, molecules[k]["properties"][opt["property"]], math.log10(v)] for k, v in medians.items()]
    compare(points["points"], xy, "property plot")
    check(matrix["keys"] == list(medians) and matrix["indices"] ==
          [molecules[k]["index"] for k in medians], "heatmap labels")
    bits = [set(m["bits"]) for m in data["molecules"]]
    similarities = [[len(x & y) / len(x | y) for x in bits] for y in bits]
    compare(data["matrix"], similarities, "Tanimoto similarity")
    pairs = []
    for x, y in itertools.combinations(medians, 2):
        sim = similarities[molecules[x]["index"]][molecules[y]["index"]]
        ratio = max(medians[x], medians[y]) / min(medians[x], medians[y])
        if ratio >= opt["fold"] and sim >= opt["similarity"]:
            pairs.append([x, y, sim, ratio])
    compare(cliffs["pairs"], pairs, "activity cliffs")
    metrics = rank_metrics([(scores[k], v <= opt["threshold"]) for k, v in medians.items()], opt)
    for key, value in metrics.items():
        compare(review["metrics"][key], value, "metrics." + key)
    compare(roc["points"], metrics["roc"], "ROC plot")
    return reasons, medians, xy, metrics


def check_atoms(data):
    search = data["search"]
    settings = search["settings"]
    for name in ("query", "exclude", "core"):
        check(digest(settings[name]) == settings[name + "Hash"], name)
    for name in ("input", "summary", "results"):
        check(search[name + "Hash"] == data["review"]["history"][0][name], "history " + name)
    match, = search["matches"]
    key, = match["keys"]
    check((search["total"], search["returned"], match["rank"], match["source"]) == (2, 1, 1, 1)
          and settings["mode"] == "substructure"
          and settings["filters"] == [dict(name="MolWt", min=50, max=200)], "search metadata")
    record = next(m for m in data["molecules"] if m["id"] == key)
    lines = record["sdf"].splitlines()
    n, bonds = map(int, lines[3].split()[:2])
    atoms = [i + 1 for i in match["atoms"]]
    check(key == "m1" and record["smiles"] == "Cc1ccccc1" and n == 7 and bonds == 7
          and sorted(atoms) == list(range(2, 8)) and all(lines[i + 3].split()[3] == "C" for i in atoms),
          "matched carbon atoms")
    edges = {}
    for line in lines[4 + n:4 + n + bonds]:
        i, j, bond = map(int, line.split()[:3])
        edges[frozenset([i, j])] = bond
    cycle = [edges[frozenset([i, j])] for i, j in zip(atoms, atoms[1:] + atoms[:1])]
    check(cycle in ([2, 1] * 3, [1, 2] * 3) and edges[frozenset([1, 2])] == 1,
          "alternating six-membered ring and excluded substituent")
    return atoms


def check_split(data, csv_rows):
    plan = data["splitPlan"]
    check((plan["algorithm"], plan["seed"], plan["fraction"]) == ("grouped-v1", 9, .25), "split")
    check(not data.get("search") and not data["review"]["history"]
          and all("sdf" not in m for m in data["molecules"]), "expected omissions")
    mols = {m["id"]: m for m in data["molecules"]}
    rows = data["rows"]
    labels = [{("target", r["targetClass"]), ("family", r["familyClass"]),
               ("graph", mols[r["key"]]["smiles"]), ("scaffold", mols[r["key"]]["scaffold"])}
              for r in rows]
    # Derive connected components before consulting any assignment or outcome.
    unvisited, components = set(range(len(rows))), []
    while unvisited:
        frontier = {min(unvisited)}
        component = set()
        while frontier:
            i = frontier.pop()
            unvisited.remove(i)
            component.add(i)
            frontier.update(j for j in unvisited if labels[i] & labels[j])
        components.append(component)
    check(len(components) == 4 and all(len(c) == 4 for c in components), "independent groups")
    saved = data["review"]["assignment"]["assignments"]
    held = []
    for i, (row, record, csv_row) in enumerate(zip(rows, saved, csv_rows, strict=True)):
        block = next(f"B{j}" for j, c in enumerate(components, 1) if i in c)
        split = "test" if block == "B3" else "train"
        if split == "test":
            held.append(i + 1)
        check(row["split"] == split and record == dict(row=i + 1, split=split, block=block, reason="")
              and plan["original"][i] == "explore", "group assignment")
        check(csv_row == dict(row=str(i+1), chemical_key=row["key"], source_split="explore", split=split,
                              block=block, exclusion="", test_fraction="0.25",
                              seed="9", method="grouped-v1"), "split CSV")
    check(held == [9, 10, 11, 12], "held out rows")
    return held


def regress(envelope):
    def rejects(run, label):
        try:
            run()
        except ValueError as e:
            check(str(e) == label, f"unexpected failure {e}")
            return
        raise ValueError(f"missed change to {label}")

    altered = copy.deepcopy(envelope)
    altered["payload"]["rows"][0]["value"] += 1
    rejects(lambda: verify_file(altered), "checksum")
    for key, label, run in [
        ("privacy", "alias source", check_privacy),
        ("metric", "metrics.auc", check_results),
        ("plot", "property plot", check_results),
        ("inclusion", "inclusion or median", check_results),
        ("mapping", "matched carbon atoms", check_atoms),
    ]:
        p = copy.deepcopy(envelope["payload"])
        if key == "privacy":
            p["rows"][0]["source"] = "unredacted label"
        elif key == "metric":
            p["review"]["metrics"]["auc"] = 1
        elif key == "plot":
            p["review"]["figures"][0]["points"][0][1] += 1
        elif key == "inclusion":
            p["review"]["rows"][8]["included"] = True
        else:
            p["search"]["matches"][0]["atoms"][0] = 0
        rejects(lambda: run(p), label)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=KIT)
    parser.add_argument("--test", action="store_true", help="also reject damaged copies in memory")
    args = parser.parse_args()
    start = time.perf_counter()
    print(platform.system(), platform.python_version())
    for filename in ("assay-review.json", "grouped-review.json"):
        envelope = json.loads((args.folder / filename).read_bytes())
        data = verify_file(envelope)
        check_privacy(data)
        reasons, medians, xy, metrics = check_results(data)
        print(filename, "checksum verified", envelope["sha256"])
        print("included", [i for i, r in reasons.items() if not r],
              "excluded", {i: r for i, r in reasons.items() if r})
        print("median nM", medians, "first point", xy[0])
        print("ranking", metrics)
        if "splitPlan" in data:
            with (args.folder / "assay-split.csv").open(encoding="utf-8", newline="") as f:
                csv_rows = list(csv.DictReader(f))
                print("held out", check_split(data, csv_rows))
            if args.test:
                csv_rows[8]["split"] = "train"
                try:
                    check_split(data, csv_rows)
                except ValueError as exc:
                    check(str(exc) == "split CSV", "unexpected CSV error")
                    print("Rejected changed split CSV in memory")
                else:
                    raise ValueError("missed changed split CSV")
        else:
            print("ring atoms (1-based)", check_atoms(data))
            if args.test:
                regress(envelope)
                print("Rejected six in-memory alterations")
    print(f"Verified in {time.perf_counter() - start:.3f} s")


if __name__ == "__main__":
    try:
        main()
    except (OSError, KeyError, IndexError, TypeError, ValueError, ArithmeticError) as exc:
        sys.exit(f"Review failed: {exc}")
