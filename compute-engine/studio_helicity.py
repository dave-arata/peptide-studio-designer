"""Production-only backbone geometry across completed Designer dynamics replicas.

The three-residue phi/psi criterion is a display convention. It does not use
hydrogen bonds and is not a DSSP assignment or a measurement of stability.
"""
import math
import re
import statistics

import studio_playback as playback
from studio_topology import AMINO


def layout(lines):
    """Map playback atom indices to N, CA, C. Never pick an ambiguous location."""
    sites, rows, seen = [], [], set()
    previous = None
    for i, line in enumerate(lines):
        if not line.startswith('ATOM  ') or line[17:20].strip() not in AMINO:
            previous = None
            continue
        chain, number, code, name = line[21].strip(), str(int(line[22:26])), line[26].strip(), line[17:20].strip()
        if code and not re.fullmatch('[A-Za-z0-9]', code):
            raise ValueError('Invalid insertion code in the protein map.')
        position = number + code
        if previous != (chain, position, name):
            if (chain, position) in seen:
                raise ValueError('Repeated author position in the protein map.')
            seen.add((chain, position))
            previous = (chain, position, name)
            rows.append({})
            sites.append(dict(chain=chain, position=position, name=name))
        atom = line[12:16].strip()
        if atom in ('N', 'CA', 'C'):
            ambiguous = (atom in rows[-1] or line[16].strip() or line[76:78].strip() not in ('', atom[0])
                         or not 0 < float(line[54:60].strip() or 1) <= 1)
            rows[-1][atom] = -1 if ambiguous else i
    backbone = [tuple(r.get(a, -1) for a in ('N', 'CA', 'C')) for r in rows]
    return sites, backbone


def plan(meta, sites, p):
    """Select production timestamps only. Production time zero is not sampled."""
    stride, production = meta['stride'], meta['production']
    start, end, every, wanted = (p.get(k) for k in ('startPs', 'endPs', 'every', 'runs'))
    if not 5 <= len(sites) <= 5000:
        raise ValueError('Select a protein with 5–5,000 mapped residues.')
    if (not all(type(k) is int for k in (stride, production, start, end, every))
            or not 1 <= stride <= 1_000_000 or not 1 <= production <= 1_000_000_000
            or not 1 <= every <= 1_000_000 or not 0 <= start <= (end or production) <= production):
        raise ValueError('Choose a valid production time window and frame stride.')
    first = max(1, (start+stride-1)//stride)*stride
    times = range(first, (end or production)+1, stride*every)
    if not times:
        raise ValueError('No production frames in this interval.')
    if wanted == 'all':
        runs = list(meta['replicas'])
    elif isinstance(wanted, str) and re.fullmatch(r'[1-9][0-9]{0,6}(,[1-9][0-9]{0,6}){0,31}', wanted):
        runs = [int(v) for v in wanted.split(',')]
    else:
        raise ValueError('Select all replicas or comma-separated replica numbers.')
    if (not 1 <= len(runs) <= 32 or len(runs) != len(set(runs)) or
            not all(type(r) is int and 1 <= r <= 1_000_000 and r in meta['replicas'] for r in runs)):
        raise ValueError('Select unique replicas from this simulation.')
    frames = len(times)*len(runs)
    if frames > 100_000 or len(sites)*len(runs) > 100_000 or frames*len(sites) > 5_000_000:
        raise ValueError('Use fewer replicas, a shorter interval or a larger frame stride.')
    return runs, times


def _angles(a, b, c, d):
    """Signed dihedral in degrees from vectors projected perpendicular to b–c."""
    import numpy as np
    axis = c-b
    norm = np.linalg.norm(axis, axis=-1)
    axis = axis / np.where(norm > 1e-9, norm, 1)[..., None]
    def dot(x, y):
        return np.einsum('...i,...i->...', x, y)
    u, v = a-b, d-c
    u = u - dot(u, axis)[..., None]*axis
    v = v - dot(v, axis)[..., None]*axis
    good = (norm > 1e-9) & (dot(u, u) > 1e-16) & (dot(v, v) > 1e-16)
    return np.where(good, np.degrees(np.arctan2(dot(np.cross(axis, u), v), dot(u, v))), np.nan)


def _classify(phi, psi, known):
    import numpy as np
    # Both endpoints of a peptide link must have their own two valid angles
    # before they can be part of a consecutive helical segment.
    known = known & np.isfinite(phi) & np.isfinite(psi)
    alpha = known & (phi >= -90) & (phi <= -30) & (psi >= -77) & (psi <= -17)
    triples = alpha[:, :-2] & alpha[:, 1:-1] & alpha[:, 2:]
    helical = np.zeros_like(alpha)
    for i in range(3):
        helical[:, i:i+triples.shape[1]] |= triples
    return np.where(known, helical.astype('i1'), -1)


def _frames(xyz, same_chain):
    """Input shape (frame, site, 3 backbone atoms, xyz) in angstroms."""
    import numpy as np
    n, ca, c = (xyz[:, :, i] for i in range(3))
    gap = np.linalg.norm(c[:, :-1]-n[:, 1:], axis=-1)
    links = same_chain & (gap >= 0.95) & (gap <= 1.85)
    known = links[:, :-1] & links[:, 1:]
    phi = _angles(c[:, :-2], n[:, 1:-1], ca[:, 1:-1], c[:, 1:-1])
    psi = _angles(n[:, 1:-1], ca[:, 1:-1], c[:, 1:-1], n[:, 2:])
    return np.pad(_classify(phi, psi, known), ((0, 0), (1, 1)), constant_values=-1)


def _stats(values):
    xs = [v for v in values if v is not None]
    return dict(mean=statistics.fmean(xs) if xs else None, n=len(xs),
                sd=statistics.stdev(xs) if len(xs) > 1 else None)


def calculate(q, p, progress=print):
    import numpy as np
    meta, lines, _, _, ids, out, hashes, info = playback._read_record(q, p['parent'])
    sites, backbone = layout(lines)
    runs, times = plan(meta, sites, p)
    stride, step, eq = meta['stride'], meta['step'], meta['eq']
    index = np.asarray(backbone, dtype=np.intp)
    take = np.asarray(ids, dtype=np.intp)[np.maximum(index, 0)]
    same_chain = np.array([a['chain'] == b['chain'] for a, b in zip(sites, sites[1:])])
    notes = [
        'Alpha-like geometry requires at least three consecutive residues with phi -90 to -30 and psi -77 to -17 degrees.',
        'Termini, broken peptide links and unmeasurable angles are excluded. Coordinates are used as saved, without periodic imaging.',
        'Mean and sample SD give equal weight to each measurable replica. Replicas with no measurements are excluded.'
    ]
    results = []
    total, done, last = len(times)*len(runs), 0, -1
    if (step//stride)*info['nprotein'] > 16_000_000:
        raise ValueError('The saved trajectory blocks exceed the local helicity analysis memory limit.')
    for replica in runs:
        kept, states, missing = [], [], []
        counts = np.zeros(len(sites), dtype=np.int64)
        hits = np.zeros_like(counts)
        i = 0
        while i < len(times):
            end = ((eq+times[i]-1)//step+1)*step
            stop = min(len(times), 1+(end-eq-times.start)//times.step)
            selected = times[i:stop]
            path = out / 'runs' / f'PDB_{replica}' / f'part_{end:07d}.npz'
            if not path.exists():
                if missing and missing[-1]['endPs'] + times.step == selected[0]:
                    missing[-1]['endPs'] = selected[-1]
                else:
                    missing.append(dict(startPs=selected[0], endPs=selected[-1]))
            else:
                expected = np.arange(end-step+stride, end+1, stride)
                part = playback._part(path, hashes['system.xml'], info['nprotein'], expected)
                batch = max(1, 60_000//len(sites))
                for k in range(0, len(selected), batch):
                    window = selected[k:k+batch]
                    indices = (np.asarray(window) + eq - expected[0])//stride
                    xyz = part[indices[:, None, None], take].astype(np.float64)*10.
                    if np.max(np.abs(xyz)) > 1e6:
                        raise ValueError('Trajectory coordinates are outside supported bounds.')
                    xyz[:, index < 0] = np.nan
                    flags = _frames(xyz, same_chain)
                    counts += (flags >= 0).sum(axis=0)
                    hits += (flags == 1).sum(axis=0)
                    states.extend(row.tobytes().decode('ascii') for row in np.array([48, 49, 45], 'u1')[flags])
                    kept.extend(window)
                del part
            done += len(selected)
            i = stop
            pct = 5 + done*90//total
            if pct > last:
                progress(f'PROGRESS {pct} Replica {replica} production samples {i}/{len(times)}')
                last = pct
        if missing:
            notes.append(f'Replica {replica} missing {len(times)-len(kept)} scheduled frames across {len(missing)} intervals.')
        if not counts.any():
            notes.append(f'Replica {replica} has no measurable backbone angles.')
        elif len(kept) < 3:
            notes.append(f'Replica {replica} has only {len(kept)} retained frames.')
        results.append(dict(replica=replica, times=kept, states=states, missing=missing,
                            fraction=int(hits.sum())/int(counts.sum()) if counts.any() else None,
                            perSite=[int(h)/int(c) if c else None for h, c in zip(hits, counts)]))
    overall = _stats(r['fraction'] for r in results)
    if overall['n'] < 2:
        notes.append('Fewer than two replicas have measurable data. Between-run variation is unavailable.')
    residues = [_stats(values) for values in zip(*(r['perSite'] for r in results))]
    return dict(version=1, kind='helicity', name='Backbone helicity', parent=p['parent'],
                digest=meta['digest'], token=meta['token'], sites=sites, runs=results,
                stride=stride, startPs=p['startPs'], endPs=p['endPs'] or meta['production'],
                every=p['every'], mean=overall['mean'], sd=overall['sd'], perSite=residues, warnings=notes)
