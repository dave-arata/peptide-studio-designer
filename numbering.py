"""Local CPU antibody numbering. Send a single JSON request on standard input.

Optional engine https://github.com/oxpig/ANARCII (BSD-3-Clause), installed
separately with its own notices. This repository contains no model weights.
Regions follow IMGT regardless of the numbering column selected for display.
https://www.imgt.org/IMGTScientificChart/Numbering/IMGTIGVLsuperfamily.html
Only observed residues are mapped. A missing coordinate does not become a
synthetic residue, so inspect chain breaks before accepting a proposed map.
"""
import contextlib
import importlib.metadata
import json
import math
import os
import re
import sys


def region(number):
    for stop, label in ((26, "FR1"), (38, "CDR1"), (55, "FR2"), (65, "CDR2"),
                        (104, "FR3"), (117, "CDR3"), (128, "FR4")):
        if 1 <= number <= stop:
            return label
    raise ValueError("Unsupported IMGT position.")


def mapped(record, sequence):
    """Map ungapped residues to the supplied sequence, never by substring search."""
    if not record or not record.get("numbering"):
        raise ValueError("No antibody variable domain detected.")
    start = record["query_start"]
    rows = []
    seen = set()
    for (number, insertion), aa in record["numbering"]:
        if aa == "-":
            continue
        index = start + len(rows)
        tag = str(number) + insertion.strip()
        if not (0 <= index < len(sequence)) or aa != sequence[index]:
            raise ValueError("Numbering is inconsistent with the observed sequence.")
        if not re.fullmatch(r"[1-9]\d{0,2}[A-Z]*", tag) or tag in seen:
            raise ValueError("Ambiguous numbering or unsupported insertion.")
        seen.add(tag)
        rows.append((index, tag, int(number)))
    if not rows or record["query_end"] != rows[-1][0]:
        raise ValueError("Inconsistent variable domain endpoints.")
    return rows


def number_chain(engine, chain_id, sequence):
    if not isinstance(sequence, str) or not re.fullmatch("[ACDEFGHIKLMNPQRSTVWY]+", sequence):
        raise ValueError("Use observed standard amino acids only. Check unresolved residues.")
    if not 70 <= len(sequence) <= 1500:
        raise ValueError("Choose a chain with 70 to 1,500 observed residues.")
    # Internal names avoid passing filenames or user IDs to the underlying engine.
    result = engine.number({"query": sequence})
    if not isinstance(result, dict) or set(result) != {"query"}:
        raise ValueError("Expected a single variable domain. Inspect this chain manually.")
    hit = result["query"]
    kind = hit.get("chain_type")
    if kind not in ("H", "K", "L"):
        raise ValueError("No antibody heavy or light variable domain detected.")
    rows = mapped(hit, sequence)
    positions = [{"index": i, "imgt": key, "kabat": "", "chothia": "",
                  "region": region(n)} for i, key, n in rows]
    if any(a[2] > b[2] for a, b in zip(rows, rows[1:])):
        raise ValueError("The reported IMGT positions are out of order.")
    if not {"FR1","FR2","FR3","FR4"}.issubset(p["region"] for p in positions):
        raise ValueError("Partial variable domain. Review framework coverage manually.")
    cdrs = []
    for name in ("CDR1", "CDR2", "CDR3"):
        idx = [p["index"] for p in positions if p["region"] == name]
        if not idx:
            raise ValueError("A loop could not be mapped. Review the coordinates manually.")
        cdrs.append({"name": name, "start": idx[0], "end": idx[-1]})
    warnings = []
    anchors = {n: sequence[i] for i, tag, n in rows if tag == str(n)}
    if anchors.get(23) != "C" or anchors.get(104) != "C":
        raise ValueError("Missing conserved IMGT cysteines. Review this assignment manually.")
    if rows[0][0] > 0 or rows[-1][0] < len(sequence) - 1:
        warnings.append("Only the detected variable domain is numbered. Flanking residues are unassigned.")
    for scheme in ("kabat", "chothia"):
        try:
            other = mapped(engine.to_scheme(scheme)["query"], sequence)
            if [i for i, _, _ in other] != [p["index"] for p in positions]:
                raise ValueError("Inconsistent mapping.")
        except Exception:
            warnings.append(scheme.title() + " conversion could not be verified and was omitted.")
        else:
            for p, (_, key, _) in zip(positions, other):
                p[scheme] = key
    score = hit.get("score")
    return {"id": chain_id, "ok": True, "role": "Heavy" if kind == "H" else "Light",
            "chainType": kind, "score": float(score) if score is not None and math.isfinite(score) else None,
            "cdrs": cdrs, "positions": positions, "warnings": warnings}


def run(request):
    chains = request.get("chains") if isinstance(request, dict) else None
    if not isinstance(chains, list) or not (1 <= len(chains) <= 32):
        raise ValueError("Send between 1 and 32 chains.")
    ids = set()
    for chain in chains:
        key = chain.get("id") if isinstance(chain, dict) else None
        if not isinstance(key, str) or len(key) > 12 or key in ids:
            raise ValueError("Each chain needs a unique string ID.")
        ids.add(key)
    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    from anarcii import Anarcii
    engine = Anarcii(seq_type="antibody", cpu=True, ncpu=2, mode="accuracy", verbose=False)
    results = []
    for chain in chains:
        key = chain["id"]
        try:
            results.append(number_chain(engine, key, chain.get("sequence")))
        except ValueError as exc:
            results.append({"id": key, "ok": False, "error": str(exc)})
        except Exception:
            results.append({"id": key, "ok": False, "error": "The numbering engine could not process this chain."})
    return {"engine": "ANARCII", "version": importlib.metadata.version("anarcii"), "chains": results}


def main():
    try:
        raw = sys.stdin.buffer.read(65537)
        if len(raw) > 65536:
            raise ValueError("Numbering request exceeds 64 KiB.")
        with contextlib.redirect_stdout(sys.stderr):
            data = run(json.loads(raw))
        print(json.dumps(data, allow_nan=False))
        return 0
    except (ImportError, OSError):
        message = "ANARCII is unavailable. Run setup-numbering.ps1."
    except ValueError as exc:
        message = str(exc)
    except Exception:
        message = "Local numbering failed to initialize. Run setup-numbering.ps1."
    print(json.dumps({"error": message}))
    return 1


if __name__ == "__main__":
    sys.exit(main())
