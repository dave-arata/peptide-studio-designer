"""Recompute paired recovery from an exported Peptide Studio .psaudit file.

Run python verify_evaluation.py FILE.psaudit [--json]. Python 3.9+ is enough.
This checks the supplied register, first submissions, measured rows and summary.
It cannot authenticate the source, find omitted jobs or remeasure coordinates.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import time


MAX_BYTES = 4_000_000
ARMS = ("plain", "potentials")
STATES = ("Held", "Queued", "Starting", "Running", "Interrupted", "Pausing",
          "Paused", "Cancelling", "Finishing", "Complete", "Failed", "Cancelled", "Canceled")
FINAL = ("Complete", "Failed", "Cancelled", "Canceled", "Interrupted", "Unverified")
UNVERIFIED = ("Report unavailable or changed", "Task predates the frozen plan",
              "Report differs from the frozen inputs or method")
# Pin the version 1 protocol here so changing both the exported rule and the
# exported hits cannot quietly change the endpoint used by this reviewer.
RULES = {
    "population": "One standard protein chain and one small molecule per target",
    "method": "Direct Boltz-2, single sequence, no MSA or templates",
    "arms": list(ARMS), "samples": 1, "cutoff": 2, "alignment": "All receptor Cα",
    "endpoint": "Symmetry-aware heavy-atom ligand RMSD ≤ 2 Å after whole-chain Cα alignment",
    "count": "Earliest matching Scheduler submission per held-out case. No replacement by retries.",
    "missing": "Missing, unfinished, invalid and failed arms count as no recovery. Interim while tasks are outstanding.",
    "uncertainty": "Marginal Wilson 95% intervals by target. Paired changes are descriptive.",
    "overlap": "Exact sequence, ligand, non-empty Murcko framework, user-assigned family and chemical series. Training exposure is declared, never inferred.",
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    fields = dict(pairs)
    require(len(fields) == len(pairs), "Duplicate JSON key.")
    return fields


def finite_float(text):
    x = float(text)
    require(math.isfinite(x), "Nonfinite JSON number.")
    return x


def decode(text):
    return json.loads(text, object_pairs_hook=unique, parse_constant=finite_float,
                      parse_float=finite_float)


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def fields(obj, required, label, optional=()):
    keys = set(required.split())
    require(isinstance(obj, dict) and keys <= obj.keys() <= keys.union(optional),
            f"Unexpected or missing fields in {label}.")


def frozen_fields(obj, names, label):
    # The plan digest covers the exact version 1 property order in JSON.stringify.
    require(isinstance(obj, dict) and list(obj) == names.split(),
            f"Unexpected register fields or order in {label}.")


def digest(x):
    return isinstance(x, str) and re.fullmatch("[a-f0-9]{64}", x)


def identifier(x):
    return isinstance(x, str) and re.fullmatch("[A-Za-z0-9][A-Za-z0-9_.-]{0,39}", x)


def note(x, limit):
    return (isinstance(x, str) and not re.search(r"[\x00-\x1f]", x)
            and len(x.encode("utf-16-le")) <= 2 * limit)


def number(x):
    return type(x) in (float, int) and math.isfinite(x) and x >= 0


def count(x):
    return type(x) is int and 0 <= x <= 2**53 - 1


def check_plan(plan):
    frozen_fields(plan, "protocol sha256", "plan")
    p = plan["protocol"]
    frozen_fields(p, "format created scope seed platform rules rows", "protocol")
    require(p["format"] == "peptide-studio-paired-plan/1" and compact(p["rules"]) == compact(RULES),
            "The frozen rules differ from paired evaluation version 1.")
    require(sha(compact(p)) == plan["sha256"], "Plan checksum mismatch.")
    require(count(p["created"]) and 0 < p["created"] <= time.time() * 1000 + 1000
            and count(p["seed"]) and 1 <= p["seed"] <= 2147483647
            and p["platform"] in ("CPU", "CUDA") and note(p["scope"], 240)
            and len(p["scope"].strip().encode("utf-16-le")) >= 16, "Invalid plan settings.")
    require(isinstance(p["rows"], list) and 2 <= len(p["rows"]) <= 32, "Invalid register length.")
    codes, included, held, excluded = set(), [], [], []
    for index, case in enumerate(p["rows"], 1):
        skip = isinstance(case, dict) and case.get("role") == "Excluded"
        frozen_fields(case, "code role reason" if skip else "code role family series training reason key", "case")
        code, reason = case["code"], case["reason"]
        require(identifier(code) and code.upper() not in codes and note(reason, 180),
                "Invalid or repeated case ID or invalid reason.")
        codes.add(code.upper())
        if skip:
            require(reason.strip(), f"{code} has no exclusion reason.")
            excluded.append(code)
            continue
        dev = case["role"] == "Development"
        training = case["training"]
        require((dev or case["role"] == "Held out") and identifier(case["family"])
                and identifier(case["series"]) and training in
                ("Unknown", "Possible", "No overlap identified", "Known overlap")
                and (dev or training != "Known overlap") and (training == "Unknown" or reason.strip()),
                f"Invalid split or training declaration for {code}.")
        key = case["key"]
        frozen_fields(key, "input sequence ligand scaffold proteinRef ligandRef release weights runner rdkit", code)
        require(all(digest(key[k]) for k in ("input", "sequence", "ligand", "runner", "weights"))
                and (digest(key["scaffold"]) or key["scaffold"] == "acyclic")
                and identifier(key["release"]) and identifier(key["rdkit"])
                and ((digest(key["proteinRef"]) and digest(key["ligandRef"]))
                     or (dev and key["proteinRef"] == key["ligandRef"] == "")),
                f"Invalid input or reference identity for {code}.")
        for other in included:
            prev = other["key"]
            require(all(key[k] == prev[k] for k in ("release", "weights", "runner", "rdkit")),
                    "Mixed software versions or weights.")
            if dev and other["role"] == "Development":
                continue
            require(all(case[k].lower() != other[k].lower() for k in ("family", "series"))
                    and all(not digest(key[k]) or key[k] != prev[k]
                            for k in ("sequence", "ligand", "scaffold", "proteinRef", "ligandRef")),
                    f"{code} overlaps {other['code']}.")
        included.append(case)
        if not dev:
            held.append((case, f"{plan['sha256']}.{index:02d}.{key['input']}"))
    require(0 < len(held) < len(included), "Both development and held-out cases are required.")
    return held, excluded


def check_arm(arm, state, label):
    if state != "Complete":
        fields(arm, "hit status", label)
        require(arm["hit"] is False and (arm["status"] in UNVERIFIED if state == "Unverified"
                                       else arm["status"] == state), f"Unexpected outcome for {label}.")
        return False
    resources = ("seconds", "peakRSSBytes", "cudaAllocatedBytes")
    measured = isinstance(arm, dict) and arm.get("status") in ("Recovered", "Missed")
    required = "hit status" + (" rmsd fit contacts retained clashes transferClashes model" if measured else "")
    fields(arm, required, label, resources)
    for k in resources:
        if k in arm:
            require((number if k == "seconds" else count)(arm[k]), f"Invalid {k} for {label}.")
    if not measured:
        require(arm["status"] in ("Missing prediction", "Invalid model or measurement")
                and arm["hit"] is False, f"Invalid missing measurement for {label}.")
        return False
    require(number(arm["rmsd"]) and number(arm["fit"]) and digest(arm["model"])
            and all(count(arm[k]) for k in ("contacts", "retained", "clashes", "transferClashes"))
            and arm["contacts"] > 0 and arm["retained"] <= arm["contacts"],
            f"Invalid geometry or contacts for {label}.")
    hit = arm["rmsd"] <= RULES["cutoff"]
    require(arm["hit"] is hit and arm["status"] == ("Recovered" if hit else "Missed"),
            f"Recovery differs from the unrounded 2 angstrom cutoff for {label}.")
    return hit


def check_row(row, case, key, frozen_ms, ids):
    code = case["code"]
    complete = isinstance(row, dict) and row.get("state") == "Complete"
    fields(row, "code training state attempts id plain potentials" + (" report seconds" if complete else ""), code)
    require(row["code"] == code and row["training"] == case["training"],
            f"Case order or training declaration differs for {code}.")
    attempts = row["attempts"]
    require(isinstance(attempts, list) and len(attempts) + len(ids) <= 512, "Invalid attempt count.")
    previous = 0
    for job in attempts:
        fields(job, "key id state created", "Scheduler attempt")
        require(job["key"] == key and isinstance(job["id"], str) and re.fullmatch("[0-9a-f]{32}", job["id"])
                and job["id"] not in ids and job["state"] in STATES and number(job["created"])
                and job["created"] >= previous, f"Invalid or out-of-order attempt for {code}.")
        previous = job["created"]
        ids.add(job["id"])
    first = attempts[0] if attempts else {"state": "Not submitted", "id": ""}
    state = row["state"]
    require(row["id"] == first["id"] and (state == first["state"]
            or (first["state"] == "Complete" and state == "Unverified")),
            f"The first submission was replaced or omitted for {code}.")
    if complete:
        require(first["created"] * 1000 >= frozen_ms and digest(row["report"])
                and (row["seconds"] is None or number(row["seconds"])), f"Invalid report for {code}.")
    outcomes = {a: check_arm(row[a], state, f"{code} {a}") for a in ARMS}
    if state == "Unverified":
        require(row["plain"]["status"] == row["potentials"]["status"],
                f"Inconsistent verification status for {code}.")
    return outcomes


def stats(hits, n):
    # Wilson score bounds. The unit is the planned target, never the seed.
    z = 1.959963984540054
    center = (hits + z*z/2) / (n + z*z)
    half = z * math.sqrt(hits * (n-hits) / n + z*z/4) / (n + z*z)
    return {"hits": hits, "n": n, "interval": [max(0, center-half), min(1, center+half)]}


def verify(data):
    """Return an independent summary or raise ValueError on a failed check."""
    require(len(data) <= MAX_BYTES, "Audit file exceeds 4 MB.")
    envelope = decode(data.decode("utf-8"))
    fields(envelope, "format sha256 payload", "audit")
    require(envelope["format"] == "peptide-studio-audit/1" and isinstance(envelope["payload"], str)
            and sha(envelope["payload"]) == envelope["sha256"], "Unsupported audit or checksum mismatch.")
    payload = decode(envelope["payload"])
    fields(payload, "plan rows summary", "payload")
    plan, rows, stored = payload["plan"], payload["rows"], payload["summary"]
    held, excluded = check_plan(plan)
    require(isinstance(rows, list) and len(rows) == len(held), "Every planned held-out case needs one row.")
    ids = set()
    outcomes = [check_row(row, case, key, plan["protocol"]["created"], ids)
                for row, (case, key) in zip(rows, held)]
    fields(stored, "stats gained lost pending", "summary")
    fields(stored["stats"], "plain potentials", "recovery counts")
    counts = {a: stats(sum(o[a] for o in outcomes), len(rows)) for a in ARMS}
    for a, result in counts.items():
        old = stored["stats"][a]
        fields(old, "hits n interval", a)
        require(all(count(old[k]) and old[k] == result[k] for k in ("hits", "n"))
                and isinstance(old["interval"], list) and len(old["interval"]) == 2
                and all(number(x) and x <= 1 and abs(x-y) <= 1e-12
                        for x, y in zip(old["interval"], result["interval"])),
                f"Incorrect {a} recovery statistics.")
    changes = dict(gained=sum(o["potentials"] and not o["plain"] for o in outcomes),
                   lost=sum(o["plain"] and not o["potentials"] for o in outcomes),
                   pending=sum(r["state"] not in FINAL for r in rows))
    require(all(count(stored[k]) and stored[k] == v for k, v in changes.items()),
            "Incorrect paired changes or outstanding count.")
    return dict(verified=True, sha256=plan["sha256"], auditSha256=envelope["sha256"],
                stats=counts, **changes, excluded=excluded,
                missing=[r["code"] for r in rows if not r["attempts"]],
                unverified=[r["code"] for r in rows if r["state"] == "Unverified"],
                retries=len(ids) - sum(bool(r["attempts"]) for r in rows), rows=rows)


def show(result):
    print("Verified paired recovery from supplied rows", result["sha256"])
    print("Interim results." if result["pending"] else "All planned targets accounted for.")
    print("Each target counts once. Missing and failed predictions count as misses.")
    for arm, label in zip(ARMS, ("Physics off", "Physics on")):
        s = result["stats"][arm]
        lo, hi = s["interval"]
        print(f"{label:<12} {s['hits']}/{s['n']} recovered   95% Wilson interval {lo:.1%} to {hi:.1%}")
    print(f"Gained {result['gained']}   Lost {result['lost']}   Outstanding {result['pending']}   "
          f"Retries excluded {result['retries']}")
    for key in ("excluded", "missing", "unverified"):
        print(key.capitalize(), ", ".join(result[key]) or "none")
    print("Case | First attempt | Physics off | Physics on")
    for row in result["rows"]:
        labels = [row[a]["status"] + (f" ({row[a]['rmsd']} angstrom)" if "rmsd" in row[a] else "")
                  for a in ARMS]
        print(row["code"], row["state"], *labels, sep=" | ")
    print("This check does not verify coordinates, authenticity or completeness of Scheduler history.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--json", action="store_true", help="Return the verified rows and summary as JSON.")
    args = parser.parse_args()
    try:
        with args.file.open("rb") as stream:
            result = verify(stream.read(MAX_BYTES + 1))
    except (ValueError, OSError, OverflowError, RecursionError) as error:
        print(f"Verification failed. {error}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(result, allow_nan=False))
    else:
        show(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
