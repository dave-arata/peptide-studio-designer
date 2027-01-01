"""Offline paired review through the same Scheduler route used by Designer."""
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import studio_panel as panel
import studio_queue as q
from studio_pose_review import review


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Needs local chemistry runtime')
class PoseRouteTests(unittest.TestCase):
    def setUp(self):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.object(q,'HOME',self.home))
        self.enterContext(patch.dict(q.PY,dock=Path(sys.executable)))
        self.enterContext(patch.dict('os.environ',PEPTIDE_STUDIO_OFFLINE='1',OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1'))
        self.wake = self.enterContext(patch.object(q,'wake',side_effect=AssertionError('No dispatch')))
        orig = Chem.AddHs(Chem.MolFromSmiles('CCOc1ccccc1'))
        self.assertEqual(AllChem.EmbedMolecule(orig,randomSeed=8),0)
        self.explicit = Chem.MolToMolBlock(orig)
        m = Chem.RemoveHs(orig)
        self.ref = Chem.MolToMolBlock(m)
        c = m.GetConformer()
        for i,(x,y,z) in enumerate(c.GetPositions()):
            c.SetAtomPosition(i,(x+3,y+4,z))
        self.probe=Chem.MolToMolBlock(m)

    def ask(self,op,**params):
        return panel.request(q,'request',dict(action='chemistry',op=op,params=params))

    def tearDown(self):
        self.wake.assert_not_called()

    def test_trial_preserves_input_frame_across_routes(self):
        heavy=self.ask('poseHeavy',mol=self.explicit)
        r=self.ask('poseCompare',probe=self.probe,reference=heavy['mol'],method='fit',atomMap=[])
        self.assertAlmostEqual(r['originalRmsd'],5.,places=5)
        self.assertAlmostEqual(r['alignedRmsd'],0.,places=5)
        self.assertEqual(r['sha256']['probe'],sha256(self.probe.encode()).hexdigest())
        s=self.ask('shapeCompare',reference=self.ref,probe=self.probe,tolerance=1.0)
        self.assertEqual(s['version'],'ps-pose-review/1')
        self.assertEqual(s['sha256']['probe'],r['sha256']['probe'])
        self.assertEqual(s['unavailable'],{})
        self.assertEqual(set(s['variants']),{'current','feature','shape'})
        for name in ('shape','feature'):
            self.assertEqual(s['variants'][name]['before'],s['variants']['current']['after'])
            self.assertGreater(s['variants'][name]['after']['tanimoto'],.99)
        json.dumps(s,allow_nan=False)

    def test_refuse_malformed_requests(self):
        for tol in (-1,True,6,'1',float('nan'),None):
            with self.assertRaises(ValueError):
                review('shapeCompare',dict(reference=self.ref,probe=self.probe,tolerance=tol))
        with self.assertRaises(ValueError):
            self.ask('poseCompare',reference=self.ref,probe='x'*151000,method='fixed')

    def test_failed_fit_does_not_replace_or_hide_input(self):
        import studio_pose_shape as shapes
        real=shapes.shape
        def fail_one(params):
            if params['method']=='feature':
                raise ValueError('No feature fit.')
            return real(params)
        with patch.object(shapes,'shape',side_effect=fail_one):
            d=review('shapeCompare',dict(reference=self.ref,probe=self.probe,tolerance=.8))
        self.assertEqual(d['unavailable'],{'feature':'No feature fit.'})
        self.assertEqual(set(d['variants']),{'shape','current'})
        self.assertFalse(d['variants']['current']['alignedMol'])
        self.assertTrue(d['variants']['shape']['alignedMol'])
