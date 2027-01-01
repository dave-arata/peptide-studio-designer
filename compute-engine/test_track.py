"""Archived production trajectory analysis in a disposable, offline Scheduler."""
import csv
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

import studio_link as link
import studio_playback as playback
import studio_queue as q
from studio_topology import atoms, encoded, sha


def archive(queue):
    """Seed a temporary queue with synthetic frames on a short public 1UBQ fragment."""
    copy = (queue.ROOT.name == 'proof-scheduler' and queue.ROOT.parent.name.startswith('designer-test-')
            and (queue.ROOT / 'test-copy').is_file())
    if (queue.HOME / 'jobs').exists() or (not copy and queue.HOME.resolve() == (queue.ROOT / 'runs/studio-queue').resolve()):
        raise ValueError('Select an unused temporary Scheduler home.')
    source = Path(__file__).with_name('molecule-examples') / '1UBQ.pdb'
    lines = [s for s in source.read_text(encoding='ascii').splitlines()
             if s.startswith('ATOM  ') and int(s[22:26]) <= 10]
    pdb = '\n'.join([*lines, 'TER', 'END', ''])
    reference = []
    for (chain, pos, code, _, name, element), line in atoms(pdb):
        key = [chain, pos, code, False, 0, name, element, '', 0]
        reference.append(dict(serial=int(line[6:11]), key=json.dumps(key),
                              position=[float(line[i:i+8]) for i in (30, 38, 46)]))
    digest = sha(pdb.encode())
    parent, prep = 'a'*32, 'b'*32
    out, previous = (queue.HOME / 'jobs' / key for key in (parent, prep))
    model = out / 'models' / 'PDB'
    model.mkdir(parents=True)
    previous.mkdir(parents=True)
    # Preparation inserted a hydrogen between N and CA. Its coordinates must
    # not be mistaken for playback site 2 just because it has array index 1.
    extra = 'ATOM  99999  H   MET A   1      27.332  23.639   2.002  1.00  0.00           H  '
    protein = '\n'.join([lines[0], extra, *lines[1:], 'TER', 'END', '']).encode()
    (model / 'protein.pdb').write_bytes(protein)
    xyz = np.insert(np.asarray([a['position'] for a in reference]), 1, [27.332, 23.639, 2.002], axis=0)
    start = model / 'start_nm.npy'
    np.save(start, xyz/10)
    system = sha(b'test system')
    structure = encoded(dict(nprotein=len(xyz), atoms=len(xyz), system_sha256=system, reference_sha256=digest))
    (model / 'model.json').write_bytes(structure)
    hashes = {'protein.pdb':sha(protein), 'model.json':sha(structure),
              'system.xml':system, 'start_nm.npy':sha(start.read_bytes())}
    review = dict(source=digest, topology=dict(ok=True, matched=len(reference)), token='c'*64,
                  inputs=dict(hashes=hashes),
                  mapping=[[i, i+int(i>0), 'matched'] for i in range(len(reference))])
    protocol = dict(replicas=[1, 2], task='md_dynamics', pdb_sha256=digest, production_ps=12, eq_ps=4,
                    parameters=dict(interval=4, eq_stride=1, stride=2))
    for replica in protocol['replicas']:
        folder = out / 'runs' / f'PDB_{replica}'
        folder.mkdir(parents=True)
        for end in (4, 8, 12, 16):
            step = 1 if end == 4 else 2
            times = np.arange(end-4+step, end+1, step)
            frames = np.stack([xyz + t/10 for t in times])
            frames[:, 5, 0] += replica*(times-4)/20
            np.savez(folder / f'part_{end:07d}.npz', system=system, time_ps=times, xyz_nm=frames/10)
    with queue.db(True) as c:
        for seq, (task, tool, folder, data) in enumerate([
            (prep, 'prepare', previous, review), (parent, 'dynamics', out, protocol)
        ], 1):
            key = sha(task.encode())
            stored = queue.HOME / 'designer-inputs' / key
            stored.mkdir(parents=True)
            settings = dict(review=review['token']) if tool == 'dynamics' else {}
            manifest = dict(key=key, revision=3, identity='d'*64, digest=digest, units='angstrom',
                            settings=settings, atoms=reference)
            (stored / 'manifest.json').write_bytes(encoded(manifest))
            (stored / 'structure.pdb').write_bytes(pdb.encode())
            params = dict(peptide=str(stored / 'structure.pdb'))
            if task == parent:
                params['previous'] = str(previous)
            title = '1UBQ · synthetic ' + tool
            c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                      (task, seq, link.KINDS[tool], title, title, json.dumps(params),
                       'cpu', 0, 'Complete', 'OK', 100, seq, seq))
            link.link(c, task, dict(manifest, kind=tool, snapshot=sha(encoded(manifest))), params)
            (folder / link.filename({'tool':tool})).write_bytes(encoded(data))
            c.execute('UPDATE designer_links SET output=? WHERE id=?', (sha(encoded(data)), task))
    meta = playback._read_record(queue, parent)[0]
    definition = dict(distance=[1, 5], torsion=[1, 2, 5, 6], groupA=[1, 2], groupB=[5, 6],
                      cutoff=4., fit=[1, 2, 3, 4], shape=[],
                      features=[dict(id=1, type='Hydrophobe', atoms=[5], tolerance=.5)])
    return dict(action='track', op='submit', id=parent, token=meta['token'], runs=[1, 2],
                startPs=0, endPs=0, every=1, definition=definition)


class Tracks(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(q, 'HOME', Path(self.enterContext(tempfile.TemporaryDirectory()))))
        self.enterContext(patch.object(q, 'wake', lambda: None))
        self.enterContext(patch.dict(q.PY, dock=Path(sys.executable)))
        self.req = archive(q)
        self.source = q.HOME / 'jobs' / self.req['id']

    def call(self, **req):
        import studio_panel
        return studio_panel.request(q, 'request', dict(req, action='track'))

    def submit(self, **changes):
        from studio_track import KIND
        receipt = self.call(**dict(self.req, **changes))
        self.assertTrue(receipt['created'])
        key = receipt['id']
        with q.db() as c:
            row = c.execute(q.ROWS + 'WHERE j.id=?', (key,)).fetchone()
        self.assertEqual((row['kind'], row['device'], row['target'], row['state']),
                         (KIND, 'cpu', 'local', 'Queued'))
        self.assertEqual(self.call(op='list')[0]['id'], key)
        with self.assertRaises(ValueError):
            self.call(op='result', id=key)
        self.out = q.folder(row)
        self.out.mkdir(parents=True)
        self.params = json.loads(row['params'])

    def finish(self):
        import studio_track as track
        track.run(track.KIND, self.params, self.out)
        with q.db(True) as c:
            q.setstate(c, self.out.name, 'Complete', 'Done')
        return self.call(op='result', id=self.out.name)

    def block(self, replica, end):
        return self.source / 'runs' / f'PDB_{replica}' / f'part_{end:07d}.npz'

    def edit(self, replica, end, change):
        path = self.block(replica, end)
        with np.load(path, allow_pickle=False) as arrays:
            data = dict(arrays)
        change(data)
        np.savez(path, **data)

    def test_verified_map_window_and_csv(self):
        req = dict(startPs=3, endPs=10, every=2, runs=[2, 1])
        self.submit(**req)
        with patch.object(playback, '_part', wraps=playback._part) as read:
            r = self.finish()
        self.assertEqual(read.call_count, 4)
        self.assertEqual([a['replica'] for a in r['runs']], [2, 1])
        self.assertEqual([a['timePs'] for a in r['runs'][0]['frames']], [4, 8])
        self.assertEqual([a['index'] for a in r['runs'][0]['frames']], [6, 8])
        self.assertEqual([a['endPs'] for a in r['runs'][0]['blocks']], [8, 12])
        self.assertEqual(r['atoms'][1], dict(id=2, prepared=3, residue='MET', name='CA',
                                              chain='A', position='1', element='C'))
        for run in r['runs']:
            for f in run['frames']:
                self.assertEqual(f['status'], 'ok')
                displacement = run['replica'] * f['timePs'] / 20
                self.assertAlmostEqual(f['features'][0]['distance'], displacement)
                self.assertAlmostEqual(f['distance'], np.linalg.norm(np.array([25.112+displacement, 24.880, 3.649])
                                                                    - [27.340, 24.430, 2.614]))
                self.assertEqual(f['matched'], int(displacement <= .5))
        self.assertEqual(set(p.name for p in self.out.iterdir()), {'track.json', 'track.csv'})
        with (self.out / 'track.csv').open(newline='') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 4)
        self.assertAlmostEqual(float(rows[-1]['feature_1_distance_A']), .4)
        self.assertNotIn('pocket', r)
        self.assertNotIn('freeA3', r['runs'][0]['frames'][0])
        self.assertNotIn('pocket_free_A3', rows[0])

    def test_pocket_only_map_mask_and_unavailable_frames(self):
        pocket = dict(atoms=[5], xyz=[], mask=[6, 7, 8], radius=3, grid=.5, probe=0)
        definition = dict(self.req['definition'], distance=[], torsion=[], groupA=[], groupB=[],
                          features=[], pocket=pocket)
        self.submit(definition=definition)
        self.block(1, 12).unlink()
        self.block(2, 8).write_bytes(b'corrupt')
        r = self.finish()
        self.assertEqual(r['definition'], definition)
        self.assertEqual([a['id'] for a in r['atoms']], list(range(1, 9)))
        self.assertEqual(r['atoms'][-1]['prepared'], 9)
        info = r['pocket']
        np.testing.assert_allclose(info['center'], [25.112, 24.880, 3.649])
        self.assertEqual((info['voxels'], info['voxelA3'], info['sites']), (925, .125, 78))
        self.assertEqual(info['radii']['C'], 1.70)
        a, b = r['runs']
        self.assertEqual([v['endPs'] for v in a['blocks']], [8, 16])
        self.assertEqual([v['endPs'] for v in b['blocks']], [12, 16])
        with (self.out / 'track.csv').open(newline='') as f:
            rows = list(csv.DictReader(f))
        frames = a['frames'] + b['frames']
        self.assertEqual(len(rows), len(frames))
        fields = [('freeA3', 'pocket_free_A3'), ('maskedA3', 'pocket_masked_A3'),
                  ('obstructionA3', 'pocket_obstruction_A3')]
        for i, (frame, row) in enumerate(zip(frames, rows)):
            status = 'missing' if i in (2, 3) else 'failed' if i in (6, 7) else 'ok'
            self.assertEqual((frame['status'], row['status']), (status, status))
            if status == 'ok':
                self.assertGreater(frame['obstructionA3'], 0)
                self.assertEqual(frame['maskedA3'] - frame['freeA3'], frame['obstructionA3'])
                for field, header in fields:
                    self.assertEqual(float(row[header]), frame[field])
                    self.assertEqual(frame[field] % info['voxelA3'], 0)
            else:
                self.assertTrue(row['issues'])
                for field, header in fields:
                    self.assertIsNone(frame[field])
                    self.assertEqual(row[header], '')

    def test_fixed_pocket_without_mask_and_feature_export(self):
        pocket = dict(atoms=[], xyz=[25, 25, 4], mask=[], radius=3, grid=1, probe=.5)
        self.submit(definition=dict(self.req['definition'], pocket=pocket), runs=[1])
        r = self.finish()
        self.assertEqual(r['preparation'], 'b'*32)
        self.assertEqual(r['pocket']['center'], pocket['xyz'])
        with (self.out / 'track.csv').open(newline='') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 6)
        for frame, row in zip(r['runs'][0]['frames'], rows):
            self.assertEqual(frame['status'], 'ok')
            self.assertEqual(float(row['pocket_free_A3']), frame['freeA3'])
            self.assertIsNone(frame['maskedA3'])
            self.assertIsNone(frame['obstructionA3'])
            self.assertEqual(row['pocket_masked_A3'], '')
            self.assertEqual(row['pocket_obstruction_A3'], '')
            self.assertAlmostEqual(float(row['feature_1_distance_A']), frame['timePs']/20)

    def test_gaps_invalid_and_partial(self):
        self.submit()
        self.block(1, 12).unlink()
        self.block(2, 16).write_bytes(b'corrupt')
        self.edit(2, 8, lambda d: d.update(system='unrelated'))
        self.edit(2, 12, lambda d: d['xyz_nm'].fill(np.nan))

        def degenerate(d):
            d['xyz_nm'][0, 2] = d['xyz_nm'][0, 0]
        self.edit(1, 8, degenerate)
        r = self.finish()
        a, b = r['runs']
        self.assertEqual([f['status'] for f in a['frames']], ['partial', 'ok', 'missing', 'missing', 'ok', 'ok'])
        self.assertIsNone(a['frames'][0]['torsion'])
        self.assertIsNotNone(a['frames'][0]['distance'])
        self.assertEqual([v['endPs'] for v in a['blocks']], [8, 16])
        self.assertFalse(b['blocks'])
        self.assertTrue(all(f['status'] == 'failed' and f['issues'] and f['distance'] is None
                            and not f['features'] for f in b['frames']))
        self.assertGreaterEqual(len(r['warnings']), 3)
        with (self.out / 'track.csv').open(newline='') as f:
            rows = list(csv.reader(f))
        self.assertEqual(len(set(map(len, rows))), 1)
        self.assertEqual(len(rows), 13)

    def test_frame_jump_ignores_neighbors_but_checks_digest(self):
        self.submit(runs=[1], endPs=4)
        run = self.finish()['runs'][0]
        block = run['blocks'][0]
        self.assertEqual(block['sha256'], sha(self.block(1, 8).read_bytes()))
        self.block(1, 12).unlink()
        jump = dict(id=self.req['id'], token=self.req['token'], start=run['frames'][0]['index'],
                    replica=1, block=block['sha256'], align=False)
        self.assertEqual(len(playback.request(q, jump)['rmsd']), 1)
        self.edit(1, 8, lambda d: d['xyz_nm'].fill(1.))
        with self.assertRaisesRegex(ValueError, 'changed'):
            playback.request(q, jump)

    def test_invalid_request_and_mismatched_archive(self):
        d = self.req['definition']
        for changes in (dict(id='../other'), dict(token='0'*64), dict(runs=[1, 1]), dict(runs=[]),
                        dict(runs=[3]), dict(runs=[True]), dict(startPs=3, endPs=3),
                        dict(every=0), dict(startPs=1.5), dict(endPs=14), dict(definition=dict(d, distance=[1, 1000]))):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.call(**dict(self.req, **changes))
        self.submit()
        (self.source / 'models/PDB/protein.pdb').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'identity changed'):
            self.finish()

    def test_offline_report_rejects_tampering(self):
        self.submit()
        r = self.finish()
        self.block(1, 8).unlink()
        self.assertEqual(self.call(op='result', id=r['id']), r)
        with q.db(True) as c:
            c.execute('UPDATE jobs SET params=? WHERE id=?', (json.dumps(dict(self.params, every=4)), r['id']))
        with self.assertRaisesRegex(ValueError, 'settings'):
            self.call(op='result', id=r['id'])
        (self.out / 'track.json').write_bytes(b'{}')
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.call(op='result', id=r['id'])

    def test_paths_outside_queue_rejected_even_with_matching_hashes(self):
        key = self.req['id']
        with q.db(True) as c:
            row = link.one(c, key)
            p = json.loads(row['params'])
            p['previous'] = str(q.HOME.parent / Path(p['previous']).name)
            c.execute('UPDATE jobs SET params=? WHERE id=?', (json.dumps(p), key))
            c.execute('UPDATE designer_links SET frozen=? WHERE id=?', (sha(encoded(p)), key))
        with self.assertRaisesRegex(ValueError, 'archive'):
            self.call(**self.req)

    @unittest.skipUnless(importlib.util.find_spec('rdkit'), 'RDKit required for shape')
    def test_shape_scoring_on_cached_pdb(self):
        key = self.req['id']
        with q.db(True) as c:
            row = link.one(c, key)
            p = json.loads(row['params'])
            cached = q.HOME / 'structures' / ('structure-' + row['digest'][:12] + '.pdb')
            cached.parent.mkdir()
            cached.write_bytes(Path(p['peptide']).read_bytes())
            p['peptide'] = str(cached)
            c.execute('UPDATE jobs SET params=? WHERE id=?', (json.dumps(p), key))
            c.execute('UPDATE designer_links SET frozen=? WHERE id=?', (sha(encoded(p)), key))
        self.submit(definition=dict(self.req['definition'], shape=[1, 2, 3, 5]), runs=[2])
        frames = self.finish()['runs'][0]['frames']
        self.assertEqual(len(frames), 6)
        self.assertTrue(all(f['status']=='ok' and 0 <= f['shape'] <= 1 for f in frames))
        self.assertAlmostEqual(frames[0]['rmsd'], .1)
        self.assertAlmostEqual(frames[-1]['rmsd'], .6)

    def test_window_limits(self):
        from studio_track import _plan
        p = dict(startPs=0, endPs=0, every=1, runs='all')
        meta = dict(stride=2, production=10000, replicas=[1, 2])
        for size, count, shape in ((10002, 0, []), (2002, 0, [1]), (10000, 16, [])):
            with self.assertRaisesRegex(ValueError, 'stride'):
                _plan(dict(meta, production=size), p, dict(features=[{}]*count, shape=shape))
        _, times = _plan(meta, p, dict(features=[{}]*15, shape=[]))
        self.assertEqual(len(times), 5000)
        pocket = dict(features=[], shape=[], pocket=dict(atoms=[1], xyz=[], radius=3, grid=1, probe=0, mask=[]))
        with self.assertRaisesRegex(ValueError, 'pocket'):
            _plan(dict(meta, production=2002), p, pocket)
        runs, times = _plan(dict(meta, production=2000), p, pocket)
        self.assertEqual(len(runs)*len(times), 2000)


if __name__ == '__main__':
    unittest.main()
