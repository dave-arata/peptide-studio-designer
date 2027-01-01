"""Offline fixtures for pharmacophore fingerprint and assignment review."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
from itertools import product
import json
import random
import unittest
from unittest.mock import patch

import studio_pharmacophore as pharm


def feature(i, x, required=True, kind='Donor', tolerance=5.0):
    return dict(id=i, type=kind, position=[x, 0, 0], required=required, tolerance=tolerance)


def limit(a=1, b=2, lo=3, hi=5):
    return dict(a=a, b=b, min=lo, max=hi)


def pattern(sites, edges=(), spheres=()):
    return dict(features=sites, distances=list(edges), excluded=list(spheres))


@unittest.skipUnless(importlib.util.find_spec('scipy'), 'Needs local SciPy')
class AssignmentTests(unittest.TestCase):
    def match(self, query, points, xyz=()):
        pharm._validate(query)
        r = pharm._match(query, points, xyz)
        json.dumps(r, allow_nan=False)
        return r

    def test_alternative_assignment_for_distance_and_optional_missing(self):
        sites = [feature(1, 0), feature(2, 1), feature(3, 8, False, 'Positive')]
        query = pattern(sites, [limit(), limit(2, 3)])
        points = [feature(4, 0), feature(5, 1), feature(6, 3)]
        result = self.match(query, points)
        self.assertGreater(result['search']['examined'], 1)
        self.assertEqual(result['status'], 'match')
        self.assertEqual([p['probe'] for p in result['matches']], [4, 6])
        self.assertEqual(result['missing'], [3])
        self.assertFalse(result['reasons'][0]['required'])
        self.assertEqual(result['checks'][0]['distance'], 3.)
        self.assertTrue(result['checks'][0]['passed'])
        self.assertIsNone(result['checks'][1]['passed'])
        self.assertEqual(result['violations'], [])
        failed = self.match(query, points[:2])
        self.assertEqual(failed['status'], 'mismatch')
        self.assertIn('distance', failed['violations'][0])
        self.assertEqual(len(failed['matches']), 1)

    def test_unique_assignments_prioritize_required_sites(self):
        sites = [feature(1, 0, False), feature(2, 2), feature(3, 4)]
        query = pattern(sites)
        result = self.match(query, [feature(9, 0), feature(12, 4)])
        self.assertEqual(result['status'], 'match')
        self.assertEqual(result['missing'], [1])
        self.assertEqual([m['probe'] for m in result['matches']], [9, 12])
        self.assertIn('already assigned', result['reasons'][0]['reason'])
        result = self.match(query, [feature(9, 0)])
        self.assertEqual(result['status'], 'mismatch')
        self.assertEqual(len(result['matches']), 1)
        self.assertEqual(len(result['missing']), 2)
        self.assertEqual(len(result['violations']), 1)

    def test_search_cap_cannot_be_misreported_as_match_or_miss(self):
        query = pattern([feature(1, 0), feature(2, 1)], [limit()])
        with patch.object(pharm, 'SEARCH_LIMIT', 1):
            result = self.match(query, [feature(4, 0), feature(5, 1), feature(6, 3)])
        self.assertEqual(result['status'], 'inconclusive')
        self.assertFalse(result['search']['complete'])
        self.assertFalse(result['matches'] or result['missing'])

    def test_center_boundary_and_optional_only_pattern(self):
        query = pattern([feature(11, 0, False, tolerance=1)], spheres=[dict(position=[0, 0, 0], radius=.5)])
        self.assertEqual(self.match(query, [])['status'], 'mismatch')
        self.assertEqual(self.match(query, [feature(6, 1.0001)])['status'], 'mismatch')
        self.assertEqual(self.match(query, [feature(6, 1)], [[.5001, 0, 0]])['status'], 'match')
        result = self.match(query, [feature(6, 1)], [[.5001, 0, 0], [.5, 0, 0]])
        self.assertEqual(result['status'], 'mismatch')
        self.assertEqual(result['clashes'], [dict(atom=2, excluded=1, distance=.5)])
        self.assertEqual(result['missing'], [])

    def test_against_exhaustive_small_assignments(self):
        rng = random.Random(40)
        for case in range(60):
            sites = [feature(i+1, rng.randrange(9), rng.choice((False, True)),
                             rng.choice(('Donor', 'Acceptor')), rng.randrange(2, 7)) for i in range(4)]
            points = [feature(30+i, rng.randrange(8), kind=rng.choice(('Donor', 'Acceptor'))) for i in range(4)]
            edges = [limit(i+1, j+1, rng.randrange(4), rng.randrange(4, 8))
                     for i in range(4) for j in range(i) if rng.random() < .7]
            options = [[None] + [p for p in points if p['type'] == s['type'] and
                                 pharm._gap(s, p) <= s['tolerance']] for s in sites]

            def score(mapping):
                count = sum(s['required'] for s in sites if s['id'] in mapping)
                gap = sum(pharm._gap(s, mapping[s['id']]) for s in sites if s['id'] in mapping)
                return count, len(mapping), -gap

            expected = []
            for picks in product(*options):
                m = {s['id']: p for s, p in zip(sites, picks) if p}
                if len({p['id'] for p in m.values()}) != len(m):
                    continue
                if all(e['min'] <= pharm._gap(m[e['a']], m[e['b']]) <= e['max']
                       for e in edges if e['a'] in m and e['b'] in m):
                    expected.append(score(m))
            answer, _ = pharm._assign(sites, points, edges)
            self.assertEqual(score(answer), max(expected), f'case {case}')

    def test_input_validation(self):
        a, b = feature(1, 0), feature(2, 1)
        for bad in (
            pattern([]), pattern([a, a]), pattern([feature(i+1, i) for i in range(33)]),
            pattern([dict(a, required=1)]), pattern([dict(a, id=True)]),
            pattern([dict(a, type='Other')]), pattern([dict(a, tolerance=0)]),
            pattern([dict(a, position=[float('nan'), 0, 0])]), pattern([a, b], [limit(1, 1)]),
            pattern([a, b], [limit(), limit(2, 1)]), pattern([a], [limit()]),
            pattern([a, b], [limit(lo=5, hi=4)]), pattern([a], spheres=[dict(position=[0]*3, radius=0)]),
            pattern([a], spheres=[dict(position=[0]*3, radius=1.)]*33)):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                pharm._validate(bad)


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Needs local RDKit')
class PharmacophoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.chem = Chem
        cls.embed = AllChem

    def block(self, smiles, translate=0):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(smiles))
        self.assertEqual(self.embed.EmbedMolecule(mol, randomSeed=4), 0)
        mol = self.chem.RemoveHs(mol)
        conformer = mol.GetConformer()
        for i, (x, y, z) in enumerate(conformer.GetPositions()):
            conformer.SetAtomPosition(i, (x+translate, y, z))
        return self.chem.MolToMolBlock(mol)

    def run_review(self, **params):
        previous = deepcopy(params)
        result = pharm.review(params)
        self.assertEqual(params, previous)
        json.dumps(result, allow_nan=False)
        return result

    def test_fingerprint_and_rigid_transform_are_independent(self):
        ref, probe = (self.block('O=C(O)c1ccccc1O', dx) for dx in (0, 30))
        original = self.run_review(mode='inspect', reference=ref, probe=probe)
        fp = original['fingerprint']
        self.assertEqual(fp['tanimoto'], 1.)
        self.assertEqual(fp['reference'], fp['shared'])
        self.assertTrue(all(0 <= bit < fp['size'] for bit in fp['reference']))
        sites = [dict(id=f['id'], type=f['type'], position=f['position'], required=True, tolerance=.1)
                 for f in original['referenceFeatures']]
        req = dict(mode='match', reference=ref, probe=probe, pattern=pattern(sites))
        supplied = self.run_review(**req)
        self.assertEqual(supplied['status'], 'mismatch')
        self.assertEqual(len(supplied['missing']), len(sites))
        self.assertFalse(supplied['alignedMol'])
        for mode in ('shape', 'feature'):
            fit = self.run_review(**req, alignment=mode)
            self.assertEqual(fit['fingerprint'], fp)
            self.assertEqual(fit['status'], 'match')
            self.assertEqual(fit['sha256']['probe'], sha256(probe.encode()).hexdigest())
            self.assertNotEqual(fit['alignedMol'], probe)
            self.assertEqual(len(fit['transform']), 4)
            saved = self.run_review(mode='match', probe=fit['alignedMol'], pattern=req['pattern'])
            self.assertEqual(saved['matches'], fit['matches'])
            self.assertEqual(saved['referenceFeatures'], [])
            self.assertEqual(saved['fingerprint']['available'], ['probe'])
            self.assertIsNone(saved['fingerprint']['tanimoto'])

    def test_two_distinct_graphs_and_empty_signatures(self):
        ref = self.block('O=C(O)c1ccccc1O')
        probe = self.block('CC(=O)Oc1ccccc1C(=O)O')
        fp = self.run_review(mode='inspect', reference=ref, probe=probe)['fingerprint']
        left, right = set(fp['reference']), set(fp['probe'])
        self.assertLess(fp['tanimoto'], 1.)
        self.assertGreater(fp['tanimoto'], 0.)
        self.assertEqual(set(fp['shared']), left & right)
        self.assertAlmostEqual(fp['tanimoto'], len(left & right)/len(left | right))
        empty = self.block('CCO')
        result = self.run_review(mode='inspect', reference=empty, probe=empty)
        self.assertIsNone(result['fingerprint']['tanimoto'])
        self.assertTrue(result['warnings'])
        with patch.object(pharm, 'FP_SITE_LIMIT', 0):
            result = self.run_review(mode='inspect', reference=ref)
        self.assertEqual(result['fingerprint']['available'], [])
        self.assertTrue(result['referenceFeatures'])
        self.assertEqual(result['probeFeatures'], [])

    def test_invalid_input_does_not_become_mismatch(self):
        block = self.block('CCO')
        for bad in (None, {}, dict(mode='inspect'), dict(mode='match', reference=block),
                    dict(mode='match', probe=block, pattern={}),
                    dict(mode='inspect', reference=block, alignment='feature'),
                    dict(mode='inspect', reference=block, alignment='bogus', probe=block),
                    dict(mode='inspect', reference=block, probe=block.replace('3D','2D')),
                    dict(mode='inspect', reference=block, generate=True)):
            with self.assertRaises(ValueError):
                pharm.review(bad)


if __name__ == '__main__':
    unittest.main()
