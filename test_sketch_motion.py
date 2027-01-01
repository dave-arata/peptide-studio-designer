"""Independent numerical checks against the real Scheduler trajectory reader.

Only temporary synthetic NPZ blocks are used. No database, GPU or jobs.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent / 'compute-engine'))
from studio_ensemble import calculate


class SketchMotionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        # Asymmetric noncoplanar points distinguish handedness and units.
        self.reference = np.array([[1., 0., 1.2], [-3., 1., -1.], [1., -4., .3],
                                   [4., 1., -1.], [1., 1., 5.]])
        self.delta = self.reference - self.reference.mean(axis=0)
        self.params = dict(parent='1'*32, runs='all', fit='all', region='all', partner='',
                           skip=0, end=0, every=1, blocks=2, cutoff=4)
        self.data = dict(version=1, params=self.params, token='2'*64, digest='3'*64, revision=0,
                         reference=self.reference.tolist(), nprotein=5, step=8, stride=2,
                         eq=8, times=[2, 17, 2], system='4'*64, runs=[1, 2], partner=[],
                         ids=list(range(5)), fit=list(range(5)), groups=[list(range(5))],
                         rows=[dict(ca=i, site=f'A:{i+1}', residue='ALA', indices=[i]) for i in range(5)],
                         fitSites=[f'A:{i+1}' for i in range(5)], partnerSites=[])

    def blocks(self, scales):
        for replica, scale in enumerate(scales, 1):
            folder = self.root / 'runs' / f'PDB_{replica}'
            folder.mkdir(parents=True, exist_ok=True)
            for n in range(2):
                frames = []
                for k in range(4):
                    u = .3 * (4*n + k)
                    c, s = np.cos(u), np.sin(u)
                    rotation = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.]])
                    # Distort in the centered frame. Apply different rotations
                    # and translations to every sample, then save in nm.
                    points = self.delta * (1 + scale * (-1)**k)
                    frames.append((points @ rotation + [3*k, -2., 5*n]) / 10.)
                end = 16 + 8*n
                np.savez(folder / f'part_{end:07d}.npz', xyz_nm=np.asarray(frames),
                         time_ps=np.arange(end-6, end+1, 2), system=self.data['system'])

    def measure(self):
        return calculate(self.data, self.root, progress=lambda _: None)

    def test_known_fluctuation_under_rigid_motion(self):
        self.blocks([.02, .04])
        result = self.measure()
        # Closed-form displacement for radial scaling with symmetric ± signs.
        radii = np.linalg.norm(self.delta, axis=1)
        np.testing.assert_allclose(result['rmsf']['mean'], .03*radii, atol=1e-12, rtol=0)
        np.testing.assert_allclose(result['rmsf']['sd'], .01*np.sqrt(2)*radii, atol=1e-12, rtol=0)
        for k, run in enumerate(result['replicas'], 1):
            self.assertEqual([run['first'], run['last'], run['count']], [2, 16, 8])
            for sample in [run, *run['blocks']]:
                np.testing.assert_allclose(sample['rmsf'], .02*k*radii, atol=1e-12, rtol=0)
        before = result['trajectory']
        self.blocks([0., 0.])
        rigid = self.measure()
        np.testing.assert_allclose(rigid['rmsf']['mean'], 0, atol=1e-12, rtol=0)
        self.assertNotEqual(before, rigid['trajectory'])

    def test_wrong_system_and_missing_blocks_are_rejected(self):
        self.blocks([.02, .04])
        self.data['system'] = '5'*64
        with self.assertRaisesRegex(ValueError, 'Incorrect simulation system'):
            self.measure()
        self.data['system'] = '4'*64
        (self.root / 'runs' / 'PDB_1' / 'part_0000016.npz').unlink()
        with self.assertRaisesRegex(ValueError, 'Missing trajectory block'):
            self.measure()

    def test_nonidentifiable_fit_is_rejected(self):
        self.blocks([.02, .04])
        self.data['reference'] = [[i, 0, 0] for i in range(5)]
        with self.assertRaisesRegex(ValueError, 'non-collinear'):
            self.measure()


if __name__ == '__main__':
    unittest.main()
