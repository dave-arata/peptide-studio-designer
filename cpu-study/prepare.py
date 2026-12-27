"""Recreate masked H3 inputs from Designer's sampling panel before any search."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import h3_validation
import sampling_validation
from rank_panel import profile, distance

PROTOCOL = dict(secondsPerSeed=6, seeds=[13, 14, 15], threshold=2.0, batch=16, keep=5,
                grouping={'h3': .60, 'heavyVariable': .75, 'pairedVariable': .70},
                confidence='leave-group-out-smoothed-closure-v1',
                selection='consensus-v1', bootstrapSeed=1800, bootstrapReplicates=3000,
                methods={'guided':'anchored-loop-v2', 'long':'anchored-loop-v3'})


def assign(profiles):
    """Connected components of the prespecified sequence-similarity graph."""
    group = {code:code for code in profiles}
    links = []
    for a in sorted(profiles):
        for b in sorted(profiles):
            if a >= b:
                continue
            matches = {}
            for field, minimum in PROTOCOL['grouping'].items():
                first, second = profiles[a][field], profiles[b][field]
                similarity = 1-distance(first, second)/max(len(first),len(second))
                if similarity >= minimum:
                    matches[field] = round(similarity,6)
            if matches:
                links.append(dict(pair=[a,b],similarity=matches))
                keep, lose = sorted([group[a],group[b]])
                group = {k: keep if v==lose else v for k,v in group.items()}
    return group, links


def masked(entry):
    data = h3_validation.desktop(entry, plan=sampling_validation.PLAN)
    sites = data['options'][0]['sites']
    ids = {s['ri'] for s in sites}
    lines, reference = [], []
    previous, ri = None, -1
    for i,line in enumerate(data['pdb'].splitlines()):
        if line.startswith('TER'):
            previous = None
        if line[:6].strip() in ('ATOM','HETATM'):
            label = (line[:6],line[17:27])
            if label != previous:
                previous,ri = label,ri+1
            if ri in ids:
                if line[21]!=entry['heavy']:
                    raise ValueError('Unexpected chain')
                if line[12:16].strip()=='CA':
                    reference.append([float(line[j:j+8]) for j in (30,38,46)])
                # Preserve names and connectivity. Distinct artificial coordinates
                # are excluded from the fixed environment by both engine modules.
                line = line[:30]+f'{8000.:8.3f}{i/10:8.3f}{8000.:8.3f}'+line[54:]
        lines.append(line)
    if len(reference)!=entry['length'] or len(ids)!=len(reference):
        raise ValueError('Missing C-alpha')
    return dict(pdb='\n'.join(lines)+'\n',sites=sites,reference=reference)


def make(dest):
    source = sampling_validation.PANEL
    entries = sampling_validation.entries()
    domains = json.loads((source/'domains.json').read_bytes())
    groups, links = assign({k:profile(v) for k,v in domains.items()})
    rows, inputs = [], {}
    for e in entries:
        code = e['code']
        inputs[code] = masked(e)
        row = {k:e[k] for k in ('code','context','length','source','doi','sha256','label','heavy')}
        rows.append(dict(row,group=groups[code]))
    raw = json.dumps(inputs,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
    plan = dict(version=1,plan=PROTOCOL,entries=rows,links=links,
                inputsSha256=sha256(raw).hexdigest())
    dest.mkdir(exist_ok=True,parents=True)
    with (dest/'inputs.json.gz').open('xb') as f:
        f.write(gzip.compress(raw,mtime=0))
    with (dest/'panel.json').open('x',encoding='utf8',newline='\n') as f:
        f.write(json.dumps(plan,indent=2,allow_nan=False)+'\n')
    print(groups,links)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination',type=Path,help='new empty folder')
    make(parser.parse_args().destination)
