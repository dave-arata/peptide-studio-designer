"""Score a single, anonymous U07 cohort offline. Only aggregate counts leave the sheet."""
import csv
import re
import sys
from collections import Counter
from pathlib import Path

PEOPLE = ("P01", "P02", "P03", "P04", "P05")
TASKS = ("open", "find", "predict", "plan", "retrieve")
FIELDS = "code,task,first_use,input,outcome,seconds,lost_edits,wrong_target,access,hesitation,blocking".split(",")
CHOICES = {
    "first_use": {"yes"},
    "input": {"keyboard", "pointer", "mixed", "assistive"},
    "outcome": {"pass", "assisted", "failed"},
    "access": {"none", "focus", "label", "contrast", "scale", "input", "other"},
    "hesitation": {"none", "navigation", "wording", "scope", "device", "mistake", "other"},
    "blocking": {"yes", "no"},
}

def score(source):
    reader = csv.reader(source, strict=True)
    if next(reader, []) != FIELDS:
        raise ValueError("Use the original column order and header.")
    expected = {(p, t) for p in PEOPLE for t in TASKS}
    seen = set()
    errors = []
    passed = Counter()
    events = Counter()
    for number, cells in enumerate(reader, 2):
        if number > 26:
            raise ValueError("Use exactly five people and five tasks per person.")
        if len(cells) != len(FIELDS):
            raise ValueError(f"Row {number} has the wrong column count.")
        row = dict(zip(FIELDS, (s.strip() for s in cells)))
        key = row["code"], row["task"]
        if key not in expected or key in seen:
            raise ValueError(f"Unexpected or duplicate code/task pair in row {number}.")
        seen.add(key)
        invalid = [k for k, options in CHOICES.items() if row[k] not in options]
        for k in ("seconds", "lost_edits", "wrong_target"):
            if not re.fullmatch(r"[0-9]{1,8}", row[k]) or (k == "seconds" and int(row[k]) == 0):
                invalid.append(k)
        if invalid:
            errors.append(f"Row {number} needs valid {', '.join(invalid)}.")
            continue
        passed[key[1]] += row["outcome"] == "pass"
        events["lost edits"] += int(row["lost_edits"])
        events["wrong-target submissions"] += int(row["wrong_target"])
        events["blocking issues"] += row["blocking"] == "yes"
        events["access observations"] += row["access"] != "none"
        events["hesitations"] += row["hesitation"] != "none"
        events["keyboard-only tasks"] += row["input"] == "keyboard"
    if seen != expected:
        raise ValueError(f"Missing {len(expected - seen)} required task observations.")
    if errors:
        raise ValueError(errors[0] + f" Review {len(errors)} incomplete or invalid rows.")
    ok = all(passed[t] >= 4 for t in TASKS) and not any(
        events[k] for k in ("lost edits", "wrong-target submissions", "blocking issues"))
    return ok, passed, events

def main(args):
    if len(args) != 1:
        print("Usage: python score.py completed.csv")
        return 2
    try:
        with Path(args[0]).open("r", encoding="utf-8-sig", newline="") as file:
            ok, counts, events = score(file)
    except (OSError, UnicodeError, csv.Error, ValueError) as exc:
        print("INCOMPLETE. No acceptance decision.")
        print(str(exc) if type(exc) is ValueError else "Check file access and CSV encoding.")
        return 2
    for task in TASKS:
        print(f"{task:<10} {counts[task]}/5 unassisted")
    for label, count in events.items():
        print(label, count)
    print("U07 numerical criteria met. Reviewer sign-off still required." if ok else "HOLD. Review failures and retest.")
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
