"""Optional integration tests. Run with the Python created by setup-numbering.ps1."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).parent
CODES = dict(zip("ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL".split(),
                 "ARNDCQEGHILKMFPSTWYV"))


def observed(pdb, chain):
    records = (ROOT / "examples" / f"{pdb}.pdb").read_text().splitlines()
    rows = [r for r in records if r.startswith("ATOM  ") and r[12:16].strip() == "CA" and r[21] == chain]
    return "".join(CODES[r[17:20]] for r in rows), [r[22:27].strip() for r in rows]


def invoke(chains):
    return subprocess.run([sys.executable, "-I", str(ROOT / "numbering.py")],
                          input=json.dumps({"chains": chains}), capture_output=True,
                          text=True, timeout=150)


class NumberingTests(unittest.TestCase):
    def test_mapped_insertion_and_prefix(self):
        spec = importlib.util.spec_from_file_location("numbering", ROOT / "numbering.py")
        helper = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(helper)
        sample = {"query_start": 2, "query_end": 5, "numbering": [
            ((111, " "), "G"), ((111, "A"), "K"), ((112, "A"), "M"),
            ((112, " "), "C"), ((113, " "), "-")]}
        rows = helper.mapped(sample, "LLGKMC")
        self.assertEqual([tag for _, tag, _ in rows], ["111", "111A", "112A", "112"])
        self.assertEqual([n for n, _, _ in rows], [2, 3, 4, 5])
        with self.assertRaises(ValueError):
            helper.mapped(sample, "LLGKAC")

    def test_reject_ambiguous_chain_ids(self):
        result = invoke([{"id": "H"}, {"id": "H"}])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("error", json.loads(result.stdout))

    @unittest.skipUnless(importlib.util.find_spec("anarcii"), "Run setup-numbering.ps1 first.")
    def test_public_structures(self):
        # Check against independent variable-region boundaries documented in examples/README.md.
        files = {"H": "1FDL", "L": "1FDL", "Y": "1FDL", "A": "1UBQ"}
        chains = [{"id": key, "sequence": observed(file, key)[0]} for key, file in files.items()]
        result = invoke(chains)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr[-800:])
        records = {r["id"]: r for r in json.loads(result.stdout)["chains"]}
        self.assertFalse(records["A"]["ok"])
        self.assertFalse(records["Y"]["ok"])
        for chain, reference, role in (("H", [(26, 33), (51, 57), (96, 105)], "Heavy"),
                                       ("L", [(27, 32), (50, 52), (89, 97)], "Light")):
            entry = records[chain]
            self.assertTrue(entry["ok"], entry)
            self.assertEqual(entry["role"], role)
            sequence, numbers = observed(files[chain], chain)
            author_ranges = [(int(numbers[c["start"]]), int(numbers[c["end"]])) for c in entry["cdrs"]]
            self.assertEqual(author_ranges, reference)
            indices = [p["index"] for p in entry["positions"]]
            self.assertEqual(indices, list(range(min(indices), max(indices) + 1)))
            self.assertLess(max(indices), len(sequence))
            for name in ("imgt", "kabat", "chothia"):
                labels = [p[name] for p in entry["positions"]]
                self.assertTrue(all(labels), entry["warnings"])
                self.assertEqual(len(set(labels)), len(indices))
            print(chain, role, author_ranges, len(indices), "variable residues", entry["warnings"])


if __name__ == "__main__":
    unittest.main()
