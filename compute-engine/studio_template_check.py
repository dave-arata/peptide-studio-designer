"""Offline template assignment and short loop regression checks on the local CPU."""
import csv
import hashlib
import json
import math
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
KIND = 'analysis_template_panel'
FULL = 'Full frozen panel'
TIMEOUT = 300
PAIRS = (('1HHO', '2HHB'), ('1MSO', '1TRZ'))
MASKS = (
    (('A', 43, 6), ('A', 74, 4), ('B', 43, 5)),
    (('A', 8, 3), ('B', 20, 4)),
)


def specs():
    description = ('Test sequence-only chain assignment and rebuild ten masked short segments '
                   'in four fixed PDB entries. Local CPU only. Requires Node.js 22 or later.')
    return [dict(id=KIND, title='Template and loop validation', description=description,
                 resource='cpu', env='main', presets=[],
                 fields=[dict(key='mode', kind='choice', label='Protocol', default=FULL,
                              options=[FULL], help=description)])]


def validate(kind, p):
    if kind != KIND or p != {'mode': FULL}:
        raise ValueError('Choose the full template validation panel.')
    folder = ROOT / 'template-study'
    files = ['panel.mjs', 'package.json', 'model.js', 'loop.js', 'chain-matching.js']
    files.extend(code + '.pdb' for pair in PAIRS for code in pair)
    if any(not (folder / name).is_file() for name in files):
        raise ValueError('Install the complete template-study folder with Compute Scheduler.')
    node = shutil.which('node')
    if not node:
        raise ValueError('Install Node.js 22 or later on the local Scheduler computer.')
    return node


def check_report(result):
    """Verify panel identity and denominators without requiring a particular accuracy."""
    def require(condition):
        if not condition:
            raise ValueError('Incomplete or inconsistent template validation report.')

    def distance(x):
        return type(x) in (int, float) and math.isfinite(x) and x >= 0

    folder = ROOT / 'template-study'
    expected = {code: hashlib.sha256((folder / (code + '.pdb')).read_bytes()).hexdigest()
                for pair in PAIRS for code in pair}
    require(result['version'] == 1 and result['manifest'] == expected)
    assignments, loops = result['assignment'], result['loops']
    tests = [(a, b, duplicate) for a, b in PAIRS for duplicate in (False, True)]
    require(len(assignments) == len(tests))
    for row, (a, b, duplicate) in zip(assignments, tests):
        require(row['reference'] == a and row['moving'] == b and row['duplicate'] is duplicate)
        require(row['expected'] == ([] if duplicate else [['A', 'Y'], ['B', 'X']]))
        require(isinstance(row['matched'], list) and type(row['ambiguous']) is int)
        valid = row['matched'] == row['expected'] and (not duplicate or row['ambiguous'] == 6)
        require(row['pass'] is valid)
    sites = [(code, *site) for pair, masks in zip(PAIRS, MASKS) for code in pair for site in masks]
    require(len(loops) == len(sites))
    first = []
    for row, site in zip(loops, sites):
        require((row['id'], row['chain'], row['start'], row['length']) == site)
        require(type(row['retained']) is int and row['retained'] >= 0)
        if not row['retained']:
            require(row['first'] is None and row['closest'] is None and row['reason'])
            continue
        require(all(distance(row[name]) for name in ('first', 'closest', 'anchorError')))
        require(row['closest'] <= row['first'] and len(row['letters']) == site[-1])
        first.append(row['first'])
    require(result['summary'] == dict(
        assignments=sum(r['pass'] for r in assignments), panels=len(tests),
        attempted=len(sites), closed=len(first), firstWithin2A=sum(x <= 2 for x in first),
        medianFirstA=statistics.median(first) if first else None))


def save_report(out, result):
    summary = result['summary']
    median = summary['medianFirstA']
    description = [
        'Template and loop validation',
        '',
        f"Chain assignment checks passed: {summary['assignments']}/{summary['panels']}",
        f"Masked segments closed: {summary['closed']}/{summary['attempted']}",
        f"First-ranked Cα RMSD ≤ 2 Å: {summary['firstWithin2A']}/{summary['attempted']} attempted",
        'Median first-ranked Cα RMSD over closed segments: ' +
        (f'{median:.3f} Å' if median is not None else 'unavailable'),
        '',
        'Duplicate chains must be left unassigned. Loop RMSD uses the fixed anchor frame.',
        'The closest candidate uses the held-out answer and does not measure ranking accuracy.',
        'This panel covers two related sets of short segments (3–6 residues).',
        'It cannot establish general accuracy on new proteins or longer loops.',
        'See assignments.csv, loops.csv and evaluation.json for all cases and the input hashes.',
    ]
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as scratch:
        base = Path(scratch)
        with (base / 'assignments.csv').open('w', encoding='utf-8', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['reference', 'moving', 'duplicate', 'expected', 'matched', 'ambiguous', 'pass'])
            for r in result['assignment']:
                writer.writerow([r['reference'], r['moving'], r['duplicate'], json.dumps(r['expected']),
                                 json.dumps(r['matched']), r['ambiguous'], r['pass']])
        with (base / 'loops.csv').open('w', encoding='utf-8', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['pdb', 'chain', 'start', 'length', 'letters', 'retained',
                             'first_ca_rmsd_A', 'closest_ca_rmsd_A', 'anchor_error_A', 'failure'])
            for r in result['loops']:
                writer.writerow([r['id'], r['chain'], r['start'], r['length'], r.get('letters'), r['retained'],
                                 r['first'], r['closest'], r.get('anchorError'), r.get('reason')])
        (base / 'report.txt').write_text('\n'.join(description) + '\n', encoding='utf-8')
        (base / 'evaluation.json').write_text(json.dumps(result, allow_nan=False), encoding='utf-8')
        for name in ('assignments.csv', 'loops.csv', 'report.txt', 'evaluation.json'):
            (base / name).replace(out / name)


def run(kind, p, out):
    node = validate(kind, p)
    folder = ROOT / 'template-study'
    print('PROGRESS 2 Checking frozen inputs and running template validation', flush=True)
    try:
        task = subprocess.run(
            [node, str(folder / 'panel.mjs')], cwd=folder, timeout=TIMEOUT, check=True,
            stdin=subprocess.DEVNULL, capture_output=True, encoding='utf-8', errors='replace',
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f'Template validation timed out after {TIMEOUT} seconds.') from error
    except subprocess.CalledProcessError as error:
        raise RuntimeError('Template validation failed. ' + (error.stderr or '')[:600]) from error
    print('PROGRESS 93 Verifying assignments and masked segment results', flush=True)
    try:
        result = json.loads(task.stdout)
        check_report(result)
    except (TypeError, KeyError, IndexError, ValueError) as error:
        raise ValueError('The template validation report is incomplete or inconsistent.') from error
    save_report(Path(out), result)
    print('PROGRESS 100 Saved validation report and case tables', flush=True)
