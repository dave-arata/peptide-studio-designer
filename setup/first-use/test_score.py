"""Synthetic scorer unit tests. Never use these rows as participant evidence."""
import contextlib
import csv
import io
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from score import FIELDS, PEOPLE, TASKS, main, score

def rows():
    return [[p, t, "yes", "keyboard", "pass", "20", "0", "0", "none", "none", "no"]
            for p in PEOPLE for t in TASKS]

def evaluate(table, header=FIELDS):
    file = io.StringIO()
    csv.writer(file).writerows([header] + table)
    file.seek(0)
    return score(file)

class ScoreTests(unittest.TestCase):
    def test_cli_exit_codes_and_anonymity(self):
        data = rows()
        with tempfile.TemporaryDirectory() as work:
            file = Path(work) / "practice.csv"
            for expected in (0, 1, 2):
                if expected == 1:
                    data[-1][FIELDS.index("wrong_target")] = "1"
                if expected == 2:
                    data[-1][0] = "invalid-person-code"
                with file.open("w", newline="", encoding="utf-8-sig") as stream:
                    csv.writer(stream).writerows([FIELDS] + data)
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    self.assertEqual(main([file]), expected)
                self.assertNotIn("invalid-person-code", output.getvalue())
                self.assertNotIn("P01", output.getvalue())

    def test_template_is_incomplete(self):
        template = Path(__file__).with_name("template.csv")
        with template.open(encoding="utf-8") as stream:
            data = list(csv.reader(stream))
        self.assertEqual(data[0], FIELDS)
        self.assertEqual([r[:2] for r in data[1:]], [r[:2] for r in rows()])
        self.assertTrue(all(len(r) == len(FIELDS) for r in data))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(main([template]), 2)

    def test_threshold_per_task(self):
        data = rows()
        for row in data[:5]:
            row[4] = "assisted"
        ok, counts, _ = evaluate(data)
        self.assertTrue(ok)
        self.assertEqual([counts[t] for t in TASKS], [4]*5)
        data = rows()
        data[1][4] = "failed"
        data[6][4] = "assisted"
        self.assertFalse(evaluate(data)[0])  # 23/25 overall still fails Find.

    def test_any_safety_event_holds(self):
        for field, value in (("lost_edits","1"),("wrong_target","1"),("blocking","yes")):
            data = rows()
            data[-1][FIELDS.index(field)] = value
            self.assertFalse(evaluate(data)[0])

    def test_invalid_or_unobserved(self):
        for field, value in (("outcome","untested"), ("first_use","no"), ("seconds","0"),
                             ("lost_edits","-1"), ("wrong_target",""), ("access",""),
                             ("hesitation",""), ("blocking",""), ("input","")):
            data = rows()
            data[-1][FIELDS.index(field)] = value
            with self.assertRaises(ValueError):
                evaluate(data)
        with self.assertRaises(ValueError):
            evaluate(rows(), FIELDS[::-1])
        for data in [rows()[:-1], rows()+rows()[:1], rows()[:-1]+rows()[:1]]:
            with self.assertRaises(ValueError):
                evaluate(data)

    def test_accessibility_is_tracked_separately(self):
        data = rows()
        data[0][8:10] = ["scale","wording"]
        ok, _, events = evaluate(data)
        self.assertTrue(ok)
        self.assertEqual(events["access observations"], 1)
        self.assertEqual(events["hesitations"], 1)
        self.assertEqual(events["keyboard-only tasks"], 25)

if __name__ == "__main__":
    unittest.main()
