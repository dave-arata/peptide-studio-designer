"""Cross-seed ranking of existing loop models, with fixed-environment contacts.

All terms are geometric heuristics. Scores are comparable only among models
in this result. Support measures repeatability, not experimental confidence.
"""
import math

import numpy as np

import studio_surface


def _environment(raw, sites):
    rows, xyz, _, owner, _, _ = studio_surface.structure(raw)
    # Exclude the parent loop and both flanking anchors. Use all remaining
    # ATOM residues, including other chains. Heterogens cannot earn contacts.
    first, last = sites[0]['ri'] - 1, sites[-1]['ri'] + 1
    indices = [i for i, residue in enumerate(owner)
               if not rows[residue]['hetero'] and not first <= rows[residue]['ri'] <= last]
    return np.asarray(xyz, dtype=float)[indices], np.asarray(owner)[indices]


def _contacts(sites, fixed, owners):
    """Count residue pairs with nearest heavy atoms in [3,4.5) angstroms."""
    total = 0
    for site in sites:
        pts = np.array(list(site['positions'].values()), dtype=float)
        # Use one pair per residue regardless of how many atom pairs lie in
        # this shell. Reject the entire pair if any separation is too short.
        near = np.all((fixed >= pts.min(axis=0)-4.5) &
                      (fixed <= pts.max(axis=0)+4.5), axis=1)
        ids = np.flatnonzero(near)
        contacts, short = set(), set()
        for start in range(0, len(ids), 1024):
            ix = ids[start:start+1024]
            delta = pts[:, None, :] - fixed[ix]
            d2 = np.min(np.einsum('...i,...i->...', delta, delta), axis=0)
            contacts.update(owners[ix[d2 < 4.5**2]])
            short.update(owners[ix[d2 < 3.**2]])
        total += len(contacts - short)
    return total


def rank(raw, opts, runs):
    """Return a permutation of every retained (seed, 1-based rank) pair.

    Only other successful seeds may support a model. Within each such seed
    take its nearest C-alpha trace, without fitting the moving residues.
    This gives each seed equal weight even when model counts differ.
    """
    successful = sorted((r for r in runs if r['models']), key=lambda r: r['seed'])
    if len(successful) < 2 or len({r['seed'] for r in successful}) != len(successful):
        raise ValueError('Ranking needs two or more distinct successful seeds.')
    sites = opts['sites']
    ids = [s['ri'] for s in sites]
    if not 2 <= len(ids) <= 18 or ids != list(range(ids[0], ids[0] + len(ids))):
        raise ValueError('Expected a contiguous loop.')
    fixed, owners = _environment(raw, sites)
    entries, traces, counts = [], [], []
    for run in successful:
        for k, model in enumerate(run['models'], 1):
            coords = model['sites']
            if [s['ri'] for s in coords] != ids:
                raise ValueError('Prediction does not cover the loop in order.')
            traces.append([s['positions']['CA'] for s in coords])
            counts.append(_contacts(coords, fixed, owners))
            entries.append((run['seed'], k, model))
    traces = np.asarray(traces, dtype=float)
    seeds = np.array([seed for seed, _, _ in entries])
    maximum = max(counts)
    ranking = []
    for i, (seed, k, model) in enumerate(entries):
        dr = traces - traces[i]
        ms = np.sum(dr * dr, axis=(1, 2)) / len(ids)
        nearest = [float(np.min(ms[seeds == run['seed']]))
                   for run in successful if run['seed'] != seed]
        distance = math.sqrt(sum(nearest) / len(nearest))
        support = sum(value <= 2.0**2 for value in nearest)
        score = (maximum - counts[i] + model['score']/len(ids)
                 + 2.0*distance + 100.0*model['clashes'])
        if not math.isfinite(score) or score < 0:
            raise ValueError('Invalid geometric ranking score.')
        ranking.append(dict(seed=seed, rank=k, score=score, distance=distance, support=support))
    return sorted(ranking, key=lambda row: (row['score'], row['seed'], row['rank']))
