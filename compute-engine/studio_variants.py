"""Compare Designer single substitutions against a fixed parent on a CPU worker.

Only the side chain of one residue changes per row. Other positions, including
other selected positions, always come from the frozen parent PDB.
"""
from collections import defaultdict
from pathlib import Path
import csv
import hashlib
import itertools
import json
import math

import studio_surface

TASK='analysis_variants'
METHOD='fixed-parent-sidechain-v1'
BACKBONE={'CA','N','C','O','OXT'}
SIDE={s.split()[0]:set(s.split()[1:]) for s in (
    'ALA CB','ARG CB CG CD NE CZ NH1 NH2','ASN CB CG OD1 ND2','ASP CB CG OD1 OD2',
    'CYS CB SG','GLN CB CG CD OE1 NE2','GLU CB CG CD OE1 OE2','GLY',
    'HIS CB CG ND1 CE1 NE2 CD2','ILE CB CG2 CG1 CD1','LEU CB CG CD1 CD2',
    'LYS CB CG CD CE NZ','MET CB CG SD CE','PHE CB CG CD1 CE1 CZ CE2 CD2',
    'PRO CD CG CB','SER CB OG','THR CB CG2 OG1','TRP CB CG CD1 NE1 CE2 CZ2 CH2 CZ3 CE3 CD2',
    'TYR CB CG CD1 CE1 CZ OH CE2 CD2','VAL CB CG1 CG2')}


def specs():
    return [dict(id=TASK,title='Variant contact comparison',resource='cpu',env='main',
        description='Compare fixed-backbone single substitutions to one parent. Create the batch in Designer, or use its batch.json with the matching parent PDB. Reports geometry only.',
        fields=[
            dict(key='peptide',label='Parent structure',kind='peptide',default='',allowPdb=True,models=True,
                 options=[],help='Use the exact PDB snapshot saved with the batch.'),
            dict(key='batch',label='Variant batch JSON',kind='file',default='',
                 help='Use batch.json from a Designer variant comparison. Limit 384 independent substitutions.')])]


def encoded(x):
    return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False).encode()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def number(x):
    return type(x) in (int,float) and math.isfinite(x)


def point(values):
    # Integer thousandths of an angstrom give exact comparisons at 2 Å.
    return tuple(round(x*1000) for x in values)


def settings(opts):
    if not isinstance(opts,dict) or set(opts)!={'cutoff','variants'}:
        raise ValueError('Expected contact distance and variants.')
    variants=opts['variants']
    if not number(opts['cutoff']) or not 2<=opts['cutoff']<=8:
        raise ValueError('Use a 2 to 8 Å contact cutoff.')
    if not isinstance(variants,list) or not 1<=len(variants)<=384:
        raise ValueError('Select 1 to 384 distinct single substitutions.')
    seen=set()
    for v in variants:
        if (not isinstance(v,dict) or set(v)!={'ri','to','atoms'} or type(v['ri'])!=int
                or v['ri']<0 or not isinstance(v['to'],str) or v['to'] not in SIDE
                or not isinstance(v['atoms'],list) or not 3<=len(v['atoms'])<=16):
            raise ValueError('Invalid substitution description.')
        key=(v['ri'],v['to'])
        if key in seen:
            raise ValueError('A substitution occurs twice.')
        seen.add(key)
        names=set()
        for a in v['atoms']:
            if (not isinstance(a,dict) or set(a)!={'name','element','x','y','z'}
                    or not isinstance(a['name'],str) or not a['name'] or a['name'] in names
                    or a['element']!=a['name'][0] or
                    any(not number(a[k]) or abs(a[k])>=10000 for k in 'xyz')):
                raise ValueError('Invalid or repeated variant atom.')
            names.add(a['name'])
        if names-BACKBONE!=SIDE[v['to']] or not {'N','CA','C'}<=names:
            raise ValueError('Expected standard side-chain atoms and an unchanged backbone.')
    return opts


def inputs(kind,p):
    source=Path(p['peptide'])
    plan=Path(p['batch'])
    if kind!=TASK or not 0<source.stat().st_size<=12_000_000 or not 0<plan.stat().st_size<=1_000_000:
        raise ValueError('Choose a PDB up to 12 MB and a batch up to 1 MB.')
    raw=source.read_bytes()
    batch=json.loads(plan.read_bytes())
    if not isinstance(batch,dict) or set(batch)!={'digest','settings'} or batch['digest']!=sha(raw):
        raise ValueError('Choose the frozen parent structure used to create this batch.')
    return raw,settings(batch['settings'])


def validate(kind,p):
    inputs(kind,p)


def parent(raw,opts):
    labels=[]
    rows,xyz,_,owners,excluded,_=studio_surface.structure(raw,labels=labels)
    by_index={r['ri']:r for r in rows}
    sites=defaultdict(dict)
    for (name,element),pos,i in zip(labels,xyz,owners):
        sites[rows[i]['ri']][name]=(element,point(pos))
    for v in opts['variants']:
        ri=v['ri']
        site=by_index.get(ri)
        if (not site or site['hetero'] or site['name'] not in SIDE or site['altloc']
                or site['name']==v['to']):
            raise ValueError(f'Choose a different amino acid at one standard, unambiguous parent site (index {ri}).')
        original=sites[ri]
        if set(original)-BACKBONE!=SIDE[site['name']] or any(a[0]!=e for a,(e,_) in original.items()):
            raise ValueError(f'Check missing or nonstandard atoms on parent residue index {ri}.')
        main={a:pos for a,(_,pos) in original.items() if a in BACKBONE}
        variant={a['name']:point(a[k] for k in 'xyz') for a in v['atoms']}
        if (main!={a:pos for a,pos in variant.items() if a in BACKBONE}
                or len(set(variant.values()))!=len(variant)):
            raise ValueError('A variant moved the backbone or contains coincident atoms.')
    return sites,by_index,excluded


def measure(raw,opts,notify=lambda n:None):
    settings(opts)
    sites,rows,excluded=parent(raw,opts)
    cutoff=opts['cutoff']
    size=math.ceil(cutoff*1000)
    radius2=(cutoff*1000)**2
    cells=defaultdict(list)
    for ri,atoms in sites.items():
        for name,(_,xyz) in atoms.items():
            cells[tuple(x//size for x in xyz)].append((ri,name,xyz))
    if max(map(len,cells.values()))>4096:
        raise ValueError('Excessive local atom density. Check parent coordinates.')
    offsets=list(itertools.product((-1,0,1),repeat=3))

    def scan(ri,sidechain):
        best={}
        clashes=0
        for name,(x,y,z) in sidechain:
            ix,iy,iz=x//size,y//size,z//size
            for a,b,c in offsets:
                for other,atom,(u,v,w) in cells.get((ix+a,iy+b,iz+c),()):
                    if other==ri:continue
                    d2=(x-u)**2+(y-v)**2+(z-w)**2
                    if d2<=radius2:
                        hit=(d2,name,atom)
                        best[other]=min(best.get(other,hit),hit)
                        if d2<4_000_000:clashes+=1
        return {other:(round(math.sqrt(d2)/1000,6),[name,atom])
                for other,(d2,name,atom) in best.items()},clashes

    controls={}
    results=[]
    for i,v in enumerate(opts['variants']):
        if i%max(1,len(opts['variants'])//50)==0:notify(99*i//len(opts['variants']))
        ri=v['ri']
        if ri not in controls:
            controls[ri]=scan(ri,[(name,p) for name,(_,p) in sites[ri].items() if name not in BACKBONE])
        before,old=controls[ri]
        after,new=scan(ri,[(a['name'],point(a[k] for k in 'xyz')) for a in v['atoms'] if a['name'] not in BACKBONE])
        contacts=[]
        for j in sorted(before.keys()|after.keys()):
            contact=dict(ri=j,dist=None,before=before[j][0] if j in before else None)
            if j in after:contact['dist'],contact['pair']=after[j]
            contacts.append(contact)
        if len(contacts)>512:raise ValueError('Too many neighbors. Check sample units and overlapping chains.')
        results.append(dict(ri=ri,to=v['to'],parent=rows[ri]['name'],contacts=contacts,
                            clashes=new,beforeClashes=old))
    return dict(method=METHOD,digest=sha(raw),settingsHash=sha(encoded(opts)),units='angstrom',
                cutoff=cutoff,results=results,excluded=excluded)


def verify(raw,manifest):
    d=json.loads(raw)
    opts=settings(manifest['settings'])
    if (d['method']!=METHOD or d['digest']!=manifest['digest'] or d['units']!='angstrom'
            or d['settingsHash']!=sha(encoded(opts)) or d['cutoff']!=opts['cutoff']
            or len(d['results'])!=len(opts['variants'])):
        raise ValueError('Variant comparison does not match the frozen batch.')
    for row,v in zip(d['results'],opts['variants']):
        if (row['ri']!=v['ri'] or row['to']!=v['to'] or row['parent'] not in SIDE or row['parent']==row['to']
                or any(type(row[k])!=int or row[k]<0 for k in ('clashes','beforeClashes'))
                or not isinstance(row['contacts'],list) or len(row['contacts'])>512):
            raise ValueError('Invalid variant result.')
        last=-1
        for c in row['contacts']:
            pair=[c['dist'],c['before']]
            if c['dist'] is not None and (not isinstance(c.get('pair'),list) or len(c['pair'])!=2
                    or c['pair'][0] not in SIDE[v['to']] or not isinstance(c['pair'][1],str)):
                raise ValueError('Invalid closest atom pair.')
            if (type(c['ri'])!=int or c['ri']<=last or c['ri']==v['ri'] or pair==[None,None]
                    or any(x is not None and (not number(x) or not 0<=x<=opts['cutoff']+1e-6) for x in pair)):
                raise ValueError('Invalid contact distance or site.')
            last=c['ri']
    return d


def run(kind,p,out):
    raw,opts=inputs(kind,p)
    data=measure(raw,opts,lambda n:print(f'PROGRESS {n} Comparing variant contacts',flush=True))
    with (out/'variants.csv').open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f)
        w.writerow(['site_index','parent','variant','neighbor_index','parent_distance_A','variant_distance_A',
                    'parent_pairs_lt_2_A','variant_pairs_lt_2_A','cutoff_A','parent_sha256'])
        for r in data['results']:
            for c in r['contacts'] or [{}]:
                w.writerow([r['ri'],r['parent'],r['to'],c.get('ri'),c.get('before'),c.get('dist'),
                            r['beforeClashes'],r['clashes'],data['cutoff'],data['digest']])
    (out/'design-result.json').write_bytes(encoded(data))
    (out/'report.txt').write_text(
        f"{len(data['results'])} independent substitutions at {len(set(r['ri'] for r in data['results']))} sites.\n"
        f"Side-chain heavy atoms to other residues within {data['cutoff']} Å. Clashes count pairs under 2 Å.\n"
        "Each comparison uses the same parent coordinates. Glycine has no side-chain heavy atoms.\n"
        "Zero-based PDB residue indices. Blank distances indicate no contact within the cutoff.\n"
        "Ligands included. Water and hydrogens omitted. Highest mean occupancy alternate outside edited sites.\n"
        "Fixed geometry only. No energy calculation, relaxation or affinity prediction.\n",encoding='utf8')
    print('PROGRESS 100 Variant comparison saved',flush=True)
