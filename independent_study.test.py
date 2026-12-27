"""Offline test of the recorded panel and its evaluation gates."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import independent_study as study


class PanelTests(unittest.TestCase):
    def setUp(self):
        self.plan = study.load_panel()
        self.saved = json.loads((study.DATA/'results.json').read_bytes())
        self.rows = deepcopy(self.saved['rows'])

    def test_frozen_inputs_and_replay(self):
        self.assertEqual(self.saved['panelHash'], study.PANEL_HASH)
        for entry in self.plan['entries']:
            self.assertIn('ATOM  ', study.coordinates(entry))
        study.validate(self.rows, self.plan)
        self.assertEqual(len(self.rows), 30)
        self.assertEqual({r['group'] for r in self.rows}, {'1AHW', '1IQD', '181L'})

    def test_incomplete_changed_or_cross_group_rows(self):
        for change in [{'group':'1IQD'}, {'threshold':30}, {'seed':7}, {'observed':float('nan')},
                       {'passed':not self.rows[0]['passed']}]:
            with self.assertRaises(ValueError):
                study.validate([dict(self.rows[0],**change)]+self.rows[1:], self.plan)
        with self.assertRaises(ValueError):
            study.validate(self.rows[:-1],self.plan)

    def test_failed_case_is_required(self):
        self.rows[0] = study.failed(next(study.cases(self.plan)), ValueError('Missing result'))
        study.validate(self.rows,self.plan)
        self.rows[0]['reason'] = ''
        with self.assertRaises(ValueError):
            study.validate(self.rows,self.plan)

    def test_changed_panel_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path/'panel.json').write_bytes(b'{"version":1}')
            with patch.object(study,'DATA',path), self.assertRaisesRegex(ValueError,'frozen panel'):
                study.load_panel()

    def test_ring_permutations_preserve_translation(self):
        points = [(i,i*i,2*i) for i in range(6)]
        shifted = list(reversed(points[1:]+points[:1]))
        self.assertEqual(study.symmetry_rmsd(points,shifted),0)
        moved = [(x+1,y+2,z+2) for x,y,z in shifted]
        self.assertEqual(study.symmetry_rmsd(points,moved),3)
        with self.assertRaises(ValueError):
            study.symmetry_rmsd(points[:-1],moved)

    def test_packing_replay(self):
        for code in ('1AHW','1IQD'):
            measured = study.pack(code)['measurements']
            for r in self.rows:
                if r['method']=='Packing' and r['group']==code:
                    self.assertAlmostEqual(measured[str(r['site'])]['observed'],r['observed'],places=6)


if __name__=='__main__':
    unittest.main()
