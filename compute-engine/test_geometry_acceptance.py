"""K43 offline acceptance. Run test_geometry_acceptance.py in the RDKit environment.

These are geometric comparisons on synthetic cyclohexane, not binding outcomes,
pose-recovery predictions or an estimate of model confidence.
"""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

import studio_pose_compare as poses
import studio_pose_shape as shapes
import studio_track_metrics as tracks


# Fixed coordinates avoid changes in conformer enumeration order between builds.
# First two rows from studio_conformer_geometry.generate on MolFromSmiles('C1CCCCC1')
# with RDKit 2026.09.3, ETKDGv3, seed 42, count 8, prune 0, cluster 0.1,
# smallRing and macrocycle enabled, MMFF94s, 500 steps. Heavy atoms in file order.
TWIST_BOAT = [
    [0.3428, -1.3845, -0.2362], [1.4624, -0.3458, -0.1417],
    [0.9584, 1.0769, 0.1101], [-0.4320, 1.2971, -0.4702],
    [-1.4624, 0.3458, 0.1417], [-0.8692, -0.9895, 0.5963],
]
CHAIR = [
    [1.1769, -0.8846, -0.0958], [1.2774, 0.6019, -0.4276],
    [0.2336, 1.4192, 0.3289], [-1.1769, 0.8846, 0.0958],
    [-1.2774, -0.6019, 0.4276], [-0.2336, -1.4192, -0.3289],
]

# Absolute tolerances for this fixture. JSON preserves float precision. Writing
# a fitted V2000 copy rounds each coordinate by at most 0.00005 Å, so its RMSD
# may change by sqrt(3)*0.00005 Å. TFD and voxel bounds are fixture-specific.
REPLAY = 1e-8
MOL_RMSD = 9e-5  # Å
MOL_TFD = 1e-4   # unitless
GRID = 5e-4      # unitless, weighted occupancy at 0.25 Å spacing


def ring(points, shift=(0., 0., 0.)):
    from rdkit import Chem
    import numpy as np
    mol = Chem.MolFromSmiles('C1CCCCC1')
    conf = Chem.Conformer(len(points))
    conf.Set3D(True)
    conf.SetPositions(np.asarray(points) + shift)
    mol.AddConformer(conf)
    return Chem.MolToMolBlock(mol)


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional RDKit runtime')
class GeometryAcceptance(unittest.TestCase):
    def test_flexible_ring_saved_pair_replays_across_tools(self):
        import numpy as np
        from rdkit import Chem
        from rdkit.Chem import rdMolAlign, TorsionFingerprints

        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        pair = dict(reference=ring(TWIST_BOAT), probe=ring(CHAIR, (5., -3., 2.)))
        for name, block in pair.items():
            (directory / f'{name}.mol').write_text(block, encoding='ascii')

        fixed = poses.compare(dict(pair, method='fixed'))
        fit = poses.compare(dict(pair, method='fit'))
        torsion = poses.compare(dict(pair, method='tfd'))
        supplied = shapes.shape(dict(pair, method='current'))
        placed = shapes.shape(dict(pair, probe=fit['alignedMol'], method='current'))
        results = dict(fixed=fixed, fit=fit, torsion=torsion,
                       inputShape=supplied['before'], fittedShape=placed['before'])
        report = directory / 'measurements.json'
        report.write_text(json.dumps(results, allow_nan=False), encoding='utf-8')

        # Reopen original files independently of the saved fit. Pin the same
        # six pairs even when an equivalent ring permutation would fit better.
        saved = json.loads(report.read_text(encoding='utf-8'))
        inputs = {name: (directory / f'{name}.mol').read_text(encoding='ascii')
                  for name in ('reference', 'probe')}
        ref, probe = [Chem.MolFromMolBlock(inputs[key]) for key in ('reference', 'probe')]
        r, p = [mol.GetConformer().GetPositions() for mol in (ref, probe)]
        expected = float(np.sqrt(np.mean(np.sum((p-r)**2, axis=1))))
        atom_map = [(i, i) for i in range(6)]
        optimal, _ = rdMolAlign.GetAlignmentTransform(probe, ref, atomMap=atom_map, reflect=False)
        tfd = TorsionFingerprints.GetTFDBetweenMolecules(ref, probe, useWeights=True)
        self.assertEqual(saved['torsion']['torsions'], 1)
        self.assertAlmostEqual(expected, 6.247318407391553, delta=REPLAY)
        self.assertAlmostEqual(optimal, 0.3747399937656441, delta=REPLAY)
        self.assertAlmostEqual(tfd, 0.4067151851561135, delta=REPLAY)
        self.assertAlmostEqual(saved['torsion']['tfd'], tfd, delta=REPLAY)
        self.assertAlmostEqual(saved['fit']['alignedRmsd'], optimal, delta=REPLAY)
        for method in ('fixed', 'fit', 'torsion'):
            self.assertAlmostEqual(saved[method]['originalRmsd'], expected, delta=REPLAY)

        # Score the rounded fitted copy *as supplied*, never by fitting again.
        copied = dict(inputs, probe=saved['fit']['alignedMol'])
        replay = poses.compare(dict(copied, method='fixed'))
        self.assertAlmostEqual(replay['originalRmsd'], optimal, delta=MOL_RMSD)
        self.assertAlmostEqual(poses.compare(dict(copied, method='tfd'))['tfd'], tfd, delta=MOL_TFD)
        self.assertAlmostEqual(poses.compare(dict(inputs, method='fixed'))['originalRmsd'],
                               expected, delta=REPLAY)
        self.assertEqual(saved['inputShape']['tanimoto'], 0.)
        self.assertAlmostEqual(saved['fittedShape']['tanimoto'], 0.80872370455, delta=GRID)

        # A trajectory measurement has no access to the saved transform or
        # fitted copy. It must place the original probe by the same atom IDs.
        lines = [s for s in Chem.MolToPDBBlock(ref).splitlines() if s.startswith(('ATOM  ', 'HETATM'))]
        ids = list(range(1, 7))
        definition = dict(fit=ids, shape=ids, distance=[], torsion=[], features=[],
                          groupA=[], groupB=[], cutoff=4.)
        frame = tracks.prepare(lines, r, definition)(p)
        self.assertEqual(frame['issues'], [])
        self.assertAlmostEqual(frame['rmsd'], saved['fit']['alignedRmsd'], delta=REPLAY)
        self.assertAlmostEqual(frame['shape'], saved['fittedShape']['tanimoto'], delta=GRID)


if __name__ == '__main__':
    unittest.main()
