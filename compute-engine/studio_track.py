"""Local, read-only feature tracks on a completed Designer dynamics archive.

Numbers in the definition are one-based playback positions, never PDB serials.
We read and fingerprint only the blocks that contain requested production times.
"""
from collections import Counter
import csv
import json
from pathlib import Path
import re
import tempfile

import studio_playback as playback
from studio_topology import encoded, sha
import studio_track_metrics as metrics

KIND = 'analysis_feature_track'
VERSION = 'ps-track/1'
LIMIT = 16 * 1024 * 1024
MAX_DEFINITION = 96000
SCALARS = ('distance', 'torsion', 'contact', 'closest', 'shape', 'rmsd', 'matched')
POCKET_SCALARS = ('freeA3', 'maskedA3', 'obstructionA3')


def specs():
    def number(key, label, default, lo, hi, help):
        return dict(key=key, kind='int', label=label, default=default, min=lo, max=hi, help=help)
    return [dict(id=KIND, title='Trajectory feature tracks', resource='cpu', env='dock', pausable=False,
                 description='Measure distances, torsions, contacts, shape, pocket volume and feature motion in saved Designer trajectories on the local CPU.',
                 fields=[
                     dict(key='parent', label='Completed dynamics task', kind='text', default='',
                          help='Select a completed Designer trajectory in Feature tracks.'),
                     dict(key='token', label='Playback fingerprint', kind='text', default='',
                          help='Use the matching playback token from Designer.'),
                     dict(key='runs', label='Replicas', kind='text', default='all',
                          help='Use all or comma-separated replica numbers.'),
                     number('startPs', 'Start (ps)', 0, 0, 10**9, 'Inclusive production time. Zero starts with the first saved production frame.'),
                     number('endPs', 'End (ps)', 0, 0, 10**9, 'Inclusive production time. Zero includes the end of production.'),
                     number('every', 'Every Nth saved frame', 1, 1, 10**6, 'Count from the first frame in the selected interval.'),
                     dict(key='definition', label='Measurements (JSON)', kind='text', default='', maxLength=MAX_DEFINITION,
                          help='Choose one-based playback atoms in Designer. Atom numbers refer to the verified map for this trajectory.')])]


def _job(key):
    if not isinstance(key, str) or not re.fullmatch('[a-f0-9]{32}', key):
        raise ValueError('Select a Scheduler task ID.')
    return key


def _inside(root, path):
    """Reject paths redirected through directory links as well as leaf symlinks."""
    if path.is_symlink() or path.resolve() != root.resolve() / path.relative_to(root):
        raise ValueError('Unexpected link in the Scheduler archive.')
    return path


def _plan(meta, p, definition):
    stride, production = meta['stride'], meta['production']
    start, end, every = (p.get(k) for k in ('startPs', 'endPs', 'every'))
    if (any(type(v) is not int for v in (start, end, every))
            or not 0 <= start <= (end or production) <= production <= 10**9
            or not 1 <= every <= 10**6):
        raise ValueError('Choose a valid production window and positive frame stride.')
    first = max(1, (start + stride - 1)//stride)*stride
    times = range(first, (end or production) + 1, stride*every)
    if not times:
        raise ValueError('No saved production frames in that window.')
    text = p.get('runs')
    if text == 'all':
        runs = meta['replicas']
    elif isinstance(text, str) and re.fullmatch(r'[1-9][0-9]{0,6}(,[1-9][0-9]{0,6}){0,31}', text):
        runs = list(map(int, text.split(',')))
    else:
        raise ValueError('Choose all replicas or comma-separated replica numbers.')
    if len(set(runs)) != len(runs) or any(r > 10**6 or r not in meta['replicas'] for r in runs):
        raise ValueError('Choose unique replicas from this trajectory.')
    samples = len(times)*len(runs)
    if (samples > (2000 if definition['shape'] or 'pocket' in definition else 10000)
            or samples*len(definition['features']) > 150000):
        raise ValueError('Shorten the window or increase the stride. Limit 10,000 samples, 2,000 with shape or pocket volume, and 150,000 feature measurements.')
    return runs, times


def _archive_paths(q, parent):
    """Only allow Scheduler-owned inputs, including cached Designer structures."""
    import studio_link as link
    with q.db() as c:
        row = link.one(c, parent)
    if (not row or row['tool'] != 'dynamics' or row['state'] != 'Complete'
            or not isinstance(row['request'], str) or not link.HEX.fullmatch(row['request'])):
        raise ValueError('Choose completed Designer dynamics from this Scheduler.')
    params = json.loads(row['params'])
    previous = Path(params['previous'])
    expected = q.HOME / 'jobs' / _job(previous.name)
    source = link.storage(q, row)
    pdb = Path(params['peptide'])
    if (previous != expected or pdb.parent not in (source, q.HOME / 'structures') or pdb.suffix.lower() != '.pdb'):
        raise ValueError('The preparation or input structure belongs to another archive.')
    for path in (expected / 'topology-review.json', source / 'manifest.json', pdb):
        _inside(q.HOME, path)
    folder = _inside(q.HOME, q.HOME / 'jobs' / parent)
    for filename in ('protocol.json', 'models/PDB/protein.pdb', 'models/PDB/model.json'):
        _inside(folder, folder / filename)
    return folder


def _source(q, kind, p):
    if kind != KIND:
        raise ValueError('Invalid feature tracking task.')
    parent = _job(p.get('parent'))
    folder = _archive_paths(q, parent)
    record = playback._read_record(q, parent)
    meta, lines, _, _, _, out, _, info = record
    if out != folder or meta['id'] != parent or meta['token'] != p.get('token'):
        raise ValueError('The playback fingerprint changed. Reopen the original trajectory.')
    if meta['eq'] > 10**9 or meta['eqStride'] > 10**6:
        raise ValueError('Use a supported equilibration schedule.')
    if meta['step']//meta['stride'] * info['nprotein'] > 16000000:
        raise ValueError('These trajectory blocks exceed the local memory limit.')
    text = p.get('definition')
    if not isinstance(text, str) or len(text) > MAX_DEFINITION:
        raise ValueError('Use a bounded JSON measurement definition from Designer.')
    definition = metrics.validate(lines, json.loads(text))
    runs, times = _plan(meta, p, definition)
    return record, definition, runs, times


def validate(kind, p):
    import studio_queue as q
    _, _, runs, _ = _source(q, kind, p)
    p['runs'] = ','.join(map(str, runs))


def _labels(lines, ids, d):
    selected = set()
    for key in ('distance', 'torsion', 'groupA', 'groupB', 'fit', 'shape'):
        selected.update(d[key])
    for feature in d['features']:
        selected.update(feature['atoms'])
    if 'pocket' in d:
        selected.update(d['pocket']['atoms'])
        selected.update(d['pocket']['mask'])
    result = []
    for i in sorted(selected):
        s = lines[i-1]
        if not all(text.strip() for text in (s[17:20], s[12:16], s[76:78])):
            raise ValueError(f'Incomplete residue, atom or element label at playback atom {i}.')
        result.append(dict(id=i, prepared=ids[i-1]+1, chain=s[21].strip(),
                           position=str(int(s[22:26])) + s[26].strip(), residue=s[17:20].strip(),
                           name=s[12:16].strip(), element=s[76:78].strip().upper()))
    return result


def _columns(definition):
    return SCALARS + POCKET_SCALARS if 'pocket' in definition else SCALARS


def _block(out, replica, end, meta, hashes, info):
    """Hash the exact bytes parsed by playback. A failed block has no trusted digest."""
    import numpy as np
    path = _inside(out, out / 'runs' / f'PDB_{replica}' / f'part_{end:07d}.npz')
    path.stat()  # distinguish a missing file from invalid content or access failure
    expected = np.arange(end - meta['step'] + meta['stride'], end + 1, meta['stride'])
    fingerprints = []
    part = playback._part(path, hashes['system.xml'], info['nprotein'], expected, fingerprints)
    return part, dict(endPs=end, sha256=fingerprints[0])


def calculate(q, kind, p, progress=print):
    import numpy as np
    record, definition, replicas, times = _source(q, kind, p)
    meta, lines, xyz, _, ids, out, hashes, info = record
    labels = _labels(lines, ids, definition)
    measure = metrics.prepare(lines, xyz, definition)
    mapped = np.asarray(ids, dtype=np.intp)
    eq, step, stride = meta['eq'], meta['step'], meta['stride']
    runs = []
    columns = _columns(definition)

    def unavailable(status, reason):
        return dict.fromkeys(columns) | dict(status=status, issues=[reason], features=[])

    warnings = ['Coordinates are measured as saved, without periodic imaging. Gaps are retained and never interpolated.']
    if 'pocket' in definition:
        warnings.append('Pocket volume counts free grid points in a fixed sphere after alignment. Only matched protein heavy atoms obstruct the probe.')
    done, total, last = 0, len(times)*len(replicas), -1
    for replica in replicas:
        blocks, frames = [], []
        i = 0
        while i < len(times):
            end = ((eq + times[i] - 1)//step + 1)*step
            stop = min(len(times), 1 + (end - eq - times.start)//times.step)
            part = None
            try:
                part, fingerprint = _block(out, replica, end, meta, hashes, info)
                blocks.append(fingerprint)
            except FileNotFoundError:
                gap = unavailable('missing', f'Missing trajectory block ending at {end} ps.')
            except (ValueError, OSError, EOFError, OverflowError, RuntimeError) as exc:
                reason = str(exc)[:160] if isinstance(exc, ValueError) else type(exc).__name__
                gap = unavailable('failed', f'Cannot verify block ending at {end} ps. {reason}')
            for t in times[i:stop]:
                if part is None:
                    values = gap
                else:
                    coords = part[-1-(end-eq-t)//stride, mapped].astype(np.float64)
                    if np.max(np.abs(coords)) > 1e5:
                        values = unavailable('failed', 'Frame coordinates exceed playback limits.')
                    else:
                        values = measure(coords*10.)
                        values['status'] = 'partial' if values['issues'] else 'ok'
                frames.append(dict(timePs=t, index=eq//meta['eqStride'] + t//stride, **values))
                done += 1
                pct = 5 + done*90//total
                if pct > last:
                    progress(f'PROGRESS {pct} Replica {replica}, frame {len(frames)}/{len(times)}')
                    last = pct
            del part
            i = stop
        counts = Counter(f['status'] for f in frames)
        if counts['ok'] < len(frames):
            warnings.append(f"Replica {replica} has {counts['missing']} missing, {counts['failed']} failed and {counts['partial']} partial frames.")
        runs.append(dict(replica=replica, frames=frames, blocks=blocks))
    report = dict(version=VERSION, parent=p['parent'], preparation=meta['preparation'], name=meta['name'], startPs=p['startPs'],
                  endPs=p['endPs'] or meta['production'], every=p['every'], definition=definition,
                  atoms=labels, runs=runs, warnings=warnings,
                  **{k:meta[k] for k in ('token', 'digest', 'revision', 'stride', 'production', 'eq', 'eqStride', 'step')})
    if 'pocket' in definition:
        report['pocket'] = measure.pocket
    return report


def _csv(path, report):
    features = report['definition']['features']
    columns = _columns(report['definition'])
    volumes = ('pocket_free_A3', 'pocket_masked_A3', 'pocket_obstruction_A3') if 'pocket' in report else ()
    extra = [f"feature_{f['id']}_{key}" for f in features for key in ('distance_A', 'match')]
    with path.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['task_id', 'parent_id', 'replica', 'production_ps', 'playback_index', 'status',
                         'distance_A', 'torsion_deg', 'contact', 'closest_A', 'shape', 'rmsd_A',
                         'features_matched', *volumes, *extra, 'issues'])
        for run in report['runs']:
            for f in run['frames']:
                values = [v[k] for v in f['features'] for k in ('distance', 'match')]
                writer.writerow([report['id'], report['parent'], run['replica'], f['timePs'], f['index'], f['status'],
                                 *(f[k] for k in columns), *(values or ['']*len(extra)), ' | '.join(f['issues'])])


def run(kind, p, out):
    import studio_queue as q
    folder = _inside(q.HOME, Path(out))
    key = _job(folder.name)
    if folder.parent != q.HOME / 'jobs':
        raise ValueError('Expected a local Scheduler output directory.')
    report = dict(id=key, **calculate(q, kind, p))
    data = encoded(report)  # also rejects non-finite output
    if len(data) > LIMIT:
        raise ValueError('Use fewer samples to fit the report size limit.')
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        staged = Path(tmp)
        (staged / 'track.json').write_bytes(data)
        _csv(staged / 'track.csv', report)
        for filename in ('track.csv', 'track.json'):
            (staged / filename).replace(folder / filename)
    with q.db(True) as c:
        job = c.execute('SELECT params FROM jobs WHERE kind=? AND id=?', (kind, key)).fetchone()
        if not job or encoded(json.loads(job['params'])) != encoded(p):
            raise ValueError('Queued measurements changed during analysis.')
        q.put(c, 'track:'+key, sha(data))
    print('PROGRESS 100 Saved feature tracks and frame measurements', flush=True)


def _report(q, key):
    with q.db() as c:
        row = c.execute("SELECT * FROM jobs WHERE id=? AND kind=? AND state='Complete'", (key, KIND)).fetchone()
        expected = q.setting(c, 'track:'+key)
    if not row or not expected:
        raise ValueError('Choose a completed Scheduler feature track with a verified report.')
    path = _inside(q.HOME, q.folder(row) / 'track.json')
    if not path.is_file() or path.stat().st_size > LIMIT:
        raise ValueError('Missing or oversized feature track report.')
    raw = path.read_bytes()
    if sha(raw) != expected:
        raise ValueError('The completed feature track report changed. Run the analysis again.')
    report = json.loads(raw)
    p = json.loads(row['params'])
    # Preserve access to the sealed measurements if the original trajectory is
    # archived later. Playback separately verifies the source and block hash.
    runs = ','.join(str(r['replica']) for r in report['runs'])
    if (report['version'] != VERSION or report['id'] != key
            or any(report[k] != p[k] for k in ('parent', 'token', 'startPs', 'every'))
            or report['endPs'] != (p['endPs'] or report['production'])
            or p['runs'] != runs
            or encoded(report['definition']) != encoded(json.loads(p['definition']))):
        raise ValueError('Feature track settings differ from the Scheduler record.')
    return report


def request(q, req):
    op = req.get('op')
    if op == 'list':
        with q.db() as c:
            rows = c.execute('SELECT id,name,state,pct,message,params FROM jobs WHERE kind=? ORDER BY seq DESC',
                             (KIND,)).fetchall()
        return [dict(id=r['id'], name=r['name'], state=r['state'], progress=r['pct'],
                     message=r['message'], parent=json.loads(r['params'])['parent']) for r in rows]
    key = _job(req.get('id'))
    if op == 'result':
        return _report(q, key)
    if op != 'submit':
        raise ValueError('Unknown feature track request.')
    runs = req.get('runs')
    if (not isinstance(runs, list) or not 1 <= len(runs) <= 32
            or any(type(i) is not int for i in runs)
            or any(type(req.get(k)) is not int for k in ('startPs', 'endPs', 'every'))
            or not isinstance(req.get('definition'), dict)
            or not isinstance(req.get('token'), str) or not re.fullmatch('[a-f0-9]{64}', req['token'])):
        raise ValueError('Choose a trajectory, replicas, time window and measurement definition.')
    params = dict(parent=key, token=req['token'], runs=','.join(map(str, runs)),
                  startPs=req['startPs'], endPs=req['endPs'], every=req['every'],
                  definition=encoded(req['definition']).decode())
    return q.submit(dict(kind=KIND, params=params, target='local', receipt=True,
                         name='Feature tracks · ' + key[:10]))
