"""Check single-frame chart jumps and ordinary playback in an offline archive."""
import base64
from hashlib import sha256
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

import studio_playback as playback
import studio_queue as q
import studio_track_metrics as tracks
from test_track import archive


class TrackPlaybackTests(unittest.TestCase):
    def setUp(self):
        home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.object(q, 'HOME', home))
        self.enterContext(patch.dict(q.PY, dock=Path(sys.executable)))
        self.enterContext(patch.dict('os.environ', PEPTIDE_STUDIO_OFFLINE='1'))
        self.enterContext(patch.object(q, 'wake', side_effect=AssertionError('No dispatch during tests')))
        task = archive(q)
        self.definition = task['definition']
        self.meta = playback.request(q, dict(id=task['id']))
        self.page = dict(id=task['id'], token=task['token'], replica=1, start=5, align=False)
        folder = home / 'jobs' / task['id'] / 'runs' / 'PDB_1'
        self.path = folder / 'part_0000008.npz'
        self.digest = sha256(self.path.read_bytes()).hexdigest()

    def decode(self, encoded):
        return np.frombuffer(base64.b64decode(encoded, validate=True), dtype='<f4').reshape(-1, self.meta['sites'], 3)

    def test_jump_reads_only_the_verified_frame(self):
        # The first two production frames at 6 and 8 ps share the same block.
        # A player page would also read the next block, which is unavailable.
        self.path.with_name('part_0000012.npz').unlink()
        with self.assertRaisesRegex(ValueError, 'Missing trajectory block'):
            playback.request(q, self.page)
        reference = self.decode(self.meta['source'])[0]
        for start, time in [(5, 6), (6, 8)]:
            with self.subTest(start=start):
                result = playback.request(q, dict(self.page, start=start, block=self.digest))
                self.assertEqual(result['block'], self.digest)
                self.assertEqual(result['start'], start)
                self.assertEqual(len(result['rmsd']), 1)
                # The synthetic system includes an extra H before playback site 2.
                # Site 5 has an additional, replica-specific x displacement.
                expected = reference + time/10
                expected[4, 0] += (time-4)/20
                np.testing.assert_allclose(self.decode(result['xyz']), expected[None], rtol=0, atol=1e-5)

    def test_hash_rejects_replaced_bytes_even_with_valid_geometry(self):
        with np.load(self.path, allow_pickle=False) as data:
            payload = dict(data)
        # Change only the *other* frame in the saved block. Even the requested
        # frame's unchanged coordinates cannot stand in for a block fingerprint.
        payload['xyz_nm'][1, 0, 0] += .1
        np.savez(self.path, **payload)
        self.assertNotEqual(self.digest, sha256(self.path.read_bytes()).hexdigest())
        for align in (True, False):
            with self.subTest(align=align), self.assertRaisesRegex(ValueError, 'block changed'):
                playback.request(q, dict(self.page, block=self.digest, align=align))
        self.assertEqual(len(playback.request(q, self.page)['rmsd']), 6)

    def test_rejects_invalid_digest_wrong_replica_and_nonproduction(self):
        for digest in [None, '', True, 1, [], '0'*63, '0'*65, 'g'*64, 'A'*64]:
            with self.subTest(digest=digest), self.assertRaisesRegex(ValueError, 'digest'):
                playback.request(q, dict(self.page, block=digest))
        for start in [0, 1, 4]:
            with self.subTest(start=start), self.assertRaisesRegex(ValueError, 'production frame'):
                playback.request(q, dict(self.page, start=start, block=self.digest))
        with self.assertRaisesRegex(ValueError, 'block changed'):
            playback.request(q, dict(self.page, replica=2, block=self.digest))

    def test_plain_pages_still_span_blocks_and_include_equilibration(self):
        self.assertEqual(self.meta['frames'], 11)
        full = playback.request(q, dict(self.page, start=0))
        self.assertNotIn('block', full)
        self.assertEqual(len(full['rmsd']), self.meta['frames'])
        coords = self.decode(full['xyz'])
        np.testing.assert_array_equal(coords[:1], self.decode(self.meta['source']))
        times = np.array([0, 1, 2, 3, 4, 6, 8, 10, 12, 14, 16])
        np.testing.assert_allclose(coords[:, 0, 0]-coords[0, 0, 0], times/10, rtol=0, atol=1e-5)
        page = playback.request(q, dict(self.page, align=True))
        self.assertNotIn('block', page)
        self.assertEqual(len(page['rmsd']), 6)
        jump = playback.request(q, dict(self.page, align=True, block=self.digest))
        self.assertEqual(jump['rmsd'], page['rmsd'][:1])
        np.testing.assert_array_equal(self.decode(jump['xyz']), self.decode(page['xyz'])[:1])

    def test_explicit_fit_matches_chart_and_does_not_change_default(self):
        # Include the mobile CB in the fit, unlike the default Cα alignment.
        fit = [5, 1, 2]
        sites = np.array(fit)-1
        reference = self.decode(self.meta['source'])[0].astype(float)
        raw = self.decode(playback.request(q, self.page)['xyz']).astype(float)
        aligned = playback.request(q, dict(self.page, align=True, fitIds=fit))
        placed = self.decode(aligned['xyz']).astype(float)
        jump = playback.request(q, dict(self.page, align=True, fitIds=fit, block=self.digest))
        np.testing.assert_array_equal(self.decode(jump['xyz']), placed[:1])
        self.assertEqual(jump['rmsd'], aligned['rmsd'][:1])

        delta = placed[:, sites]-reference[sites]
        np.testing.assert_allclose(delta.mean(axis=1), 0., atol=1e-5)
        rmsd = np.sqrt(np.mean(np.sum(delta**2, axis=2), axis=1))
        np.testing.assert_allclose(aligned['rmsd'], rmsd, atol=1e-5)
        self.assertGreater(rmsd[0], .001)
        lines = self.meta['pdb'].splitlines()[:len(reference)]
        measure = tracks.prepare(lines, reference, dict(self.definition, fit=fit))
        chart = [measure(frame)['features'][0]['distance'] for frame in raw]
        np.testing.assert_allclose(np.linalg.norm(delta[:, 0], axis=1), chart, atol=1e-5)

        default = playback.request(q, dict(self.page, align=True))
        self.assertEqual(self.meta['fit'], 'Cα')
        np.testing.assert_allclose(default['rmsd'], 0., atol=1e-10)
        cb_x = self.decode(default['xyz'])[:, 4, 0]
        np.testing.assert_allclose(cb_x-reference[4, 0], np.arange(1, 7)/10, atol=1e-5)

    def test_invalid_fit_ids_do_not_fall_back_to_default(self):
        for fit in [None, [], '1,2,3', [1, 2], [1, 2, 2], [0, 1, 2], [1, 2, self.meta['sites']+1],
                    [True, 2, 3], [1, 2, 3.0], [1, 2, []], list(range(1, 4098))]:
            with self.subTest(fit=str(fit)[:20]), self.assertRaisesRegex(ValueError, 'fit'):
                playback.request(q, dict(self.page, align=True, fitIds=fit, block=self.digest))
        with self.assertRaisesRegex(ValueError, 'fit'):
            playback.request(q, dict(self.page, fitIds=[]))


if __name__ == '__main__':
    unittest.main()
