"""Offline checks of V05 trajectory pocket sampling and volume accounting."""
from importlib.util import find_spec
from itertools import product
import math
from types import SimpleNamespace
import unittest

from studio_measurements import Pocket, STATIC
import studio_track_metrics as tracks


ELEMENTS = ('C', 'N', 'S', 'O', 'C', 'P', 'SE')
LINES = [f'ATOM  {51-i:5d}  CA  ALA A{i+1:4d}'.ljust(76)+f'{e:>2}'
         for i, e in enumerate(ELEMENTS)]
# Three distant fit atoms, four local atoms. The centroid of 4 and 5 is zero.
XYZ = [[10., 10., 12.], [10., 10., 18.], [11., 15., 12.],
       [-1., 0., 0.], [1., 0., 0.], [0.5, 1.5, 2.], [0., -1., -2.]]


def definition(**fields):
    pocket = dict(atoms=[4, 5], xyz=[], mask=[4, 5], radius=3.5, grid=.5, probe=.2)
    pocket.update(fields)
    return dict(fit=[1, 2, 3], shape=[], groupA=[], groupB=[], distance=[], torsion=[],
                cutoff=4., features=[], pocket=pocket)


def brute_force(frame, center, p):
    """Independent direct point–atom counts, with no fit or neighborhood filter."""
    n = math.floor(p['radius']/p['grid'])
    voxels = free = masked = 0
    for ijk in product(range(-n, n+1), repeat=3):
        offset = [i*p['grid'] for i in ijk]
        if sum(v*v for v in offset) > p['radius']*p['radius']:
            continue
        voxels += 1
        point = [x+d for x, d in zip(center, offset)]
        occupied = {i+1 for i, (a, e) in enumerate(zip(frame, ELEMENTS))
                    if math.dist(point, a) <= Pocket.radii[e]+p['probe']}
        free += not occupied
        masked += not occupied.difference(p['mask'])
    return voxels, free, masked


class PocketDefinition(unittest.TestCase):
    def test_bounded_center_and_grid(self):
        cases = [dict(atoms=[]), dict(atoms=[0]), dict(atoms=[4, 4]),
                 dict(xyz=[0., 0., 0.]), dict(atoms=[], xyz=[1, 2]),
                 dict(atoms=[], xyz=[-1e6-1, 0, 0]), dict(atoms=[], xyz=[0, 0, math.nan]),
                 dict(atoms=[], xyz=[0, True, 0]), dict(mask=None), dict(mask=[8]),
                 dict(mask=[1, 1]), dict(mask=[True]), dict(extra=1)]
        for name, lo, hi in [('probe', 0, 5), ('radius', .5, 12), ('grid', .25, 2)]:
            cases.extend({name: value} for value in [lo-.01, hi+.01, math.inf, math.nan, True, '1'])
        for changes in cases:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                tracks.validate(LINES, definition(**changes))
        for key, maximum in [('atoms', 32), ('mask', 256)]:
            with self.assertRaises(ValueError):
                tracks.validate(LINES*40, definition(**{key: list(range(1, maximum+2))}))
        for invalid in [dict(definition(), fit=[]), dict(definition(), pocket={}),
                        dict(definition(), pocket=None)]:
            with self.assertRaises(ValueError):
                tracks.validate(LINES, invalid)
        # Unknown elements are errors even if they are outside the sphere or masked.
        with self.assertRaisesRegex(ValueError, 'atom 7'):
            tracks.validate(LINES[:-1]+[' '*76+'CL'], definition(mask=[7]))

    def test_definition_preserves_source_types_and_detaches_lists(self):
        submitted = definition(atoms=[], xyz=[0, 0., 2], radius=3, probe=0)
        frozen = tracks.validate(LINES, submitted)
        submitted['pocket']['mask'].clear()
        submitted['pocket']['xyz'][0] = 8
        self.assertEqual(frozen, definition(atoms=[], xyz=[0, 0., 2], radius=3, probe=0))
        self.assertIs(type(frozen['pocket']['radius']), int)


@unittest.skipUnless(find_spec('numpy'), 'NumPy worker')
class PocketMeasurement(unittest.TestCase):
    def setUp(self):
        import numpy as np
        self.xyz = np.array(XYZ)

    def test_all_atoms_mask_overlap_and_motion_in_reference_frame(self):
        d = definition()
        measure = tracks.prepare(LINES, XYZ, d)
        self.assertEqual(measure.pocket['center'], [0., 0., 0.])
        self.assertEqual(measure.pocket['radii'], Pocket.radii)
        self.assertEqual(measure.pocket['sites'], len(LINES))
        # Fixed reference center even when the defining atoms move away.
        start = measure(XYZ)
        self.assertGreater(start['obstructionA3'], 0)
        for shift in (0., 1.53, 7.):
            self.xyz[3:5, 0] = [-1.+shift, 1.+shift]
            voxels, free, masked = brute_force(self.xyz, [0, 0, 0], d['pocket'])
            self.assertEqual(measure.pocket['voxels'], voxels)
            self.assertEqual(measure.pocket['voxelA3'], .125)
            result = measure(self.xyz)
            self.assertEqual(result['issues'], [])
            self.assertEqual(result['freeA3'], free*.125)
            self.assertEqual(result['maskedA3'], masked*.125)
            self.assertEqual(result['obstructionA3'], (masked-free)*.125)
        self.assertEqual(result['obstructionA3'], 0)
        self.assertEqual(measure(XYZ), start)

    def test_absolute_center_and_rigid_motion(self):
        moved = self.xyz @ [[0, 0, 1], [1, 0, 0], [0, 1, 0]]+[2., -4., 1.]
        p = definition(atoms=[], xyz=[1.25, 0., -3.25], mask=[7], radius=2., probe=1.4)
        measure = tracks.prepare(LINES, self.xyz, p)
        self.assertEqual(measure.pocket['center'], p['pocket']['xyz'])
        self.assertEqual(measure(moved), measure(self.xyz))
        a, b, c = brute_force(self.xyz, p['pocket']['xyz'], p['pocket'])
        self.assertTrue(0 < b < c < a)
        self.assertEqual((measure.pocket['voxels'], measure(moved)['freeA3'],
                          measure(moved)['maskedA3']), (a, b*.125, c*.125))

    def test_mask_optional_boundaries_and_limits(self):
        p = definition(atoms=[], xyz=[0, 0, 0], radius=.5, grid=1, mask=[], probe=0)
        self.xyz[3:] = [[-5., 0., 0.], [1.7, 0., 0.], [-6., 0., 0.], [-7., 0., 0.]]
        # An atom exactly at exclusion distance blocks the one central point.
        f = tracks.prepare(LINES, self.xyz, p)
        self.assertEqual(f.pocket['voxels'], 1)
        result = f(self.xyz)
        self.assertEqual(result['freeA3'], 0)
        self.assertIsNone(result['maskedA3'])
        self.assertIsNone(result['obstructionA3'])
        self.xyz[4, 0] += .0001
        self.assertEqual(f(self.xyz)['freeA3'], 1.)
        # Includes the six axial points even when pow(grid, 2) rounds down.
        exact = tracks.prepare(LINES, XYZ, definition(grid=.9477, radius=.9477))
        self.assertEqual(exact.pocket['voxels'], 7)
        g = tracks.prepare(LINES, XYZ, definition(atoms=[], xyz=[50, 50, 50], grid=.25, radius=12))
        self.assertEqual(g.pocket['voxels'], 462781)
        self.assertEqual(g(XYZ)['freeA3'], 462781/64)

    def test_missing_pocket_does_not_erase_other_measurements(self):
        d = dict(definition(), distance=[4, 5])
        measure = tracks.prepare(LINES, XYZ, d)
        self.xyz[-1] = math.nan
        self.assertEqual(measure(self.xyz)['distance'], 2.)
        collapsed = [list(p) for p in XYZ]
        collapsed[1] = collapsed[2]
        for frame in [self.xyz, collapsed, XYZ[:-1]]:
            result = measure(frame)
            self.assertTrue(result['issues'])
            for key in ('freeA3', 'maskedA3', 'obstructionA3'):
                self.assertIsNone(result[key])

    @unittest.skipUnless(find_spec('scipy'), 'Standalone pocket runtime')
    def test_matches_existing_standalone_grid(self):
        import numpy as np
        s = SimpleNamespace(center=lambda _: [0., 0., 0.], heavy=np.ones(len(LINES), bool),
                            labels=lambda mask: mask, atoms=[(i+1, None, e) for i, e in enumerate(ELEMENTS)])
        d = definition()
        standalone = Pocket(dict(d['pocket'], center='', source=STATIC), s)
        old = standalone.measure(self.xyz)
        current = tracks.prepare(LINES, XYZ, d)(self.xyz)
        for a, b in [('freeA3', 'free_A3'), ('maskedA3', 'without_mask_A3'),
                     ('obstructionA3', 'obstruction_A3')]:
            self.assertEqual(current[a], old[b])


if __name__ == '__main__':
    unittest.main()
