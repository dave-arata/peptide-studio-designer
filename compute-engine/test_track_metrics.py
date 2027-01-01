"""Offline acceptance fixtures for measurements on a frozen playback map."""
import importlib.util
import json
import math
import unittest

import studio_track_metrics as tracks


LINES = [f'ATOM  {71-i:5d}  CA  ALA A{9+i:4d}'.ljust(76) + f'{symbol:>2}'
         for i, symbol in enumerate(('C', 'C', 'N', 'O', 'C', 'S', 'CL'))]
XYZ = [[0., 1., 0.], [0., 0., 0.], [1., 0., 0.], [1., 0., 1.],
       [3., 0., 0.], [4., 0., 0.], [4., 2., 3.]]


def definition(**changes):
    d = dict(distance=[2, 5], torsion=[1, 2, 3, 4], groupA=[2, 3], groupB=[6, 5],
             cutoff=2., fit=[1, 2, 3], shape=[],
             features=[dict(id=16, type='Acceptor', atoms=[4], tolerance=0.5),
                       dict(id=2, type='Ring', atoms=[5, 6], tolerance=0.5)])
    return {**d, **changes}


class TrackDefinitionTests(unittest.TestCase):
    def test_map_is_one_based_distinct_and_bounded(self):
        for fields in [dict(distance=[0, 2]), dict(distance=[1, 8]), dict(distance=[1, 1]),
                       dict(distance=[True, 5]), dict(torsion=[1, 2, 3]), dict(groupA=[]),
                       dict(groupB=[2]), dict(cutoff=math.nan), dict(cutoff=30.1), dict(cutoff=True),
                       dict(fit=[]), dict(fit=[1, 2]), dict(shape=[1, 1]), dict(unknown='ignored'),
                       dict(distance=[], torsion=[], groupA=[], groupB=[], features=[])]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                tracks.validate(LINES, definition(**fields))
        for key, limit in [('groupA', 256), ('shape', 256), ('fit', 4096)]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                tracks.validate(LINES * 1000, definition(**{key: list(range(20, 21+limit))}))

    def test_feature_validation_and_detached_definition(self):
        d = definition()
        first, second = d['features']
        for fields in [dict(atoms=[]), dict(atoms=[1, 1]), dict(atoms=[1, 2.0]), dict(tolerance=0),
                       dict(type=''), dict(type='A\n'), dict(type='A'*41), dict(id=0),
                       dict(id=True), dict(id=second['id']), dict(id=1_000_001), dict(bogus=1)]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                tracks.validate(LINES, definition(features=[{**first, **fields}, second]))
        with self.assertRaises(ValueError):
            tracks.validate(LINES, definition(features=[dict(first, id=i+1) for i in range(33)]))
        with self.assertRaises(ValueError):
            tracks.validate(LINES * 10, definition(features=[dict(first, atoms=list(range(1, 34)))]))
        detached = tracks.validate(LINES, d)
        first['atoms'].clear()
        d['distance'].reverse()
        self.assertEqual(detached, definition())


@unittest.skipUnless(importlib.util.find_spec('numpy'), 'NumPy worker')
class TrackMeasurements(unittest.TestCase):
    def setUp(self):
        import numpy as np
        self.xyz = np.array(XYZ)

    def test_fit_optional_and_signed_torsion(self):
        measure = tracks.prepare(LINES, XYZ, definition(fit=[], features=[]))
        self.assertEqual(measure(XYZ), dict(distance=3., torsion=90., closest=2., contact=True,
                                            shape=None, rmsd=None, matched=None, features=[], issues=[]))
        self.xyz[3, 2] = -1
        self.xyz[4, 0] += .05
        changed = measure(self.xyz)
        self.assertEqual(changed['torsion'], -90.)
        self.assertAlmostEqual(changed['closest'], 2.05)
        self.assertIs(changed['contact'], False)
        self.xyz[3] = [4, 0, 0]
        flat = measure(self.xyz)
        self.assertIsNone(flat['torsion'])
        self.assertIn('Torsion', flat['issues'][0])
        self.assertAlmostEqual(flat['distance'], 3.05)

    def test_reference_and_definition_frozen_single_fit_centroid(self):
        d = definition()
        measure = tracks.prepare(LINES, self.xyz, d)
        self.xyz[:] = 0
        d['features'][0]['atoms'].clear()
        d['cutoff'] = .01
        frame = [row.copy() for row in XYZ]
        frame[4][0] -= 1
        frame[5][0] += 1
        frame[3][2] += .51
        result = measure(frame)
        self.assertTrue(result['contact'])
        self.assertAlmostEqual(result['features'][0]['distance'], .51)
        self.assertFalse(result['features'][0]['match'])
        self.assertAlmostEqual(result['features'][1]['distance'], 0.)
        self.assertEqual(result['matched'], 1)
        self.assertEqual(measure(XYZ)['matched'], 2)

    def test_inclusive_feature_tolerance(self):
        measure = tracks.prepare(LINES, XYZ, definition())
        self.xyz[3, 2] += .5
        self.assertTrue(measure(self.xyz)['features'][0]['match'])
        self.xyz[3, 2] += .000001
        self.assertFalse(measure(self.xyz)['features'][0]['match'])

    def test_undefined_metrics_do_not_count_as_misses(self):
        measure = tracks.prepare(LINES, XYZ, definition())
        self.xyz[4, 2] = math.nan
        result = measure(self.xyz)
        self.assertIsNone(result['matched'])
        self.assertIsNone(result['contact'])
        self.assertIsNone(result['distance'])
        self.assertEqual(result['torsion'], 90.)
        self.assertTrue(result['features'][0]['match'])
        self.assertIsNone(result['features'][1]['match'])
        self.assertTrue(result['issues'])
        json.dumps(result, allow_nan=False)
        self.assertTrue(measure(XYZ[:-1])['issues'])
        with self.assertRaises(ValueError):
            tracks.prepare(LINES, self.xyz, definition())
        with self.assertRaises(ValueError):
            tracks.prepare(LINES, XYZ[:-1], definition())

    def test_collinear_fit_fails_gracefully(self):
        measure = tracks.prepare(LINES, XYZ, definition())
        self.xyz[0] = [-1, 0, 0]
        result = measure(self.xyz)
        self.assertIsNone(result['matched'])
        self.assertTrue(all(row['match'] is None for row in result['features']))
        self.assertEqual(result['distance'], 3.)
        self.assertTrue(any('Alignment' in msg for msg in result['issues']))
        with self.assertRaisesRegex(ValueError, 'Fit atoms'):
            tracks.prepare(LINES, self.xyz, definition())

    @unittest.skipUnless(importlib.util.find_spec('rdkit'), 'RDKit worker')
    def test_rigid_motion_shape_translation_and_reflection(self):
        import numpy as np
        measure = tracks.prepare(LINES, XYZ, definition(shape=[4, 5, 6, 7]))
        rotation, _ = np.linalg.qr(np.array([[1., 1., 1.], [2., 1., 1.], [1., 5., 1.]]))
        frame = self.xyz @ rotation + [82.4, -31., 902.8]
        before = frame.copy()
        result = measure(frame)
        np.testing.assert_array_equal(before, frame)
        self.assertEqual(result['issues'], [])
        self.assertEqual(result['shape'], 1.)
        self.assertAlmostEqual(result['rmsd'], 0.)
        self.assertEqual(result['matched'], 2)
        json.dumps(result, allow_nan=False)
        self.xyz[3:, 0] += 1.
        partial = measure(self.xyz)
        self.assertAlmostEqual(partial['rmsd'], 1.)
        self.assertGreater(partial['shape'], 0.)
        self.assertLess(partial['shape'], 1.)
        self.xyz[3:, 0] += 100.
        self.assertEqual(measure(self.xyz)['shape'], 0.)
        mirrored = measure(np.array(XYZ) * [1, 1, -1])
        self.assertEqual(mirrored['matched'], 1)
        self.assertAlmostEqual(mirrored['rmsd'], math.sqrt(10.))
        self.assertEqual(measure(XYZ)['shape'], 1.)

        # A mirror transformation superposes these four sites exactly only
        # if an improper rotation is allowed. The proper optimum has error.
        ids = [1, 2, 3, 4]
        proper = tracks.prepare(LINES, XYZ, definition(fit=ids, shape=ids))
        reflected = proper(np.array(XYZ) * [1, 1, -1])
        self.assertAlmostEqual(reflected['rmsd'], math.sqrt(1.-1/math.sqrt(2.)))
        self.assertLess(reflected['shape'], 1.)

    @unittest.skipUnless(importlib.util.find_spec('rdkit'), 'RDKit worker')
    def test_grid_guard_and_missing_element(self):
        d = definition(shape=[5, 6])
        with self.assertRaisesRegex(ValueError, 'heavy element'):
            tracks.prepare([s[:76] for s in LINES], XYZ, d)
        measure = tracks.prepare(LINES, XYZ, d)
        self.xyz[5] += 300.
        result = measure(self.xyz)
        self.assertIsNone(result['shape'])
        self.assertGreater(result['rmsd'], 300.)
        self.assertTrue(any('grid' in msg for msg in result['issues']))
        self.assertEqual(result['matched'], 1)
        with self.assertRaisesRegex(ValueError, 'grid'):
            tracks.prepare(LINES, self.xyz, d)


if __name__ == '__main__':
    unittest.main()
