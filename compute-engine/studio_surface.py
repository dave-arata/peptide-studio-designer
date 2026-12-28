"""Deterministic heavy-atom Shrake–Rupley SASA. CPU queue task, also used on SSH workers."""
from collections import defaultdict
from pathlib import Path
import csv
import hashlib
import itertools
import json
import math
import re

TASK='analysis_surface'
RADII={'C':1.7,'N':1.55,'O':1.52,'P':1.8,'S':1.8,'F':1.47,'CL':1.75,'BR':1.85,'I':1.98,'SE':1.9}
WATER={'HOH','DOD','WAT','H2O'}
METHOD='heavy-atom-sr-v1'

def specs():
    return [dict(id=TASK,title='Solvent-accessible surface area',resource='cpu',env='main',
        description='Estimate exposed area per residue and burial by other chains with a spherical probe. First PDB model, all chains. Includes ligands and excludes water and hydrogen.',
        fields=[
            dict(key='peptide',label='Structure',kind='peptide',default='',allowPdb=True,models=True,options=[],help='Select a PDB file including all chains to analyze.'),
            dict(key='probe',label='Probe radius (Å)',kind='float',default=1.4,min=0,max=3,help='Use 1.4 Å for a water-sized probe, 0 for the van der Waals envelope.'),
            dict(key='points',label='Points per atom',kind='int',default=960,min=96,max=4096,help='Higher sampling density takes longer. Use 960 for routine review or 3840 for a finer check.')])]

def settings(p):
    if (type(p.get('points'))!=int or not 96<=p['points']<=4096 or
            type(p.get('probe')) not in (float,int) or not 0<=p['probe']<=3):
        raise ValueError('Require 96–4096 integer samples and a probe from 0 to 3 Å.')
    return dict(probe=float(p['probe']),points=p['points'])

def validate(kind,p):
    if kind!=TASK or not 0<Path(p['peptide']).stat().st_size<=12000000:
        raise ValueError('Choose a PDB file of up to 12 MB.')
    settings(p)

def structure(raw,*,labels=None):
    groups=[]
    prev=None
    for line in raw.decode('utf-8','replace').splitlines():
        rec=line[:6].strip()
        if rec in ('END','ENDMDL'):break
        if rec=='TER':
            prev=None
        if rec not in ('ATOM','HETATM'):continue
        if len(line)<54:raise ValueError('Incomplete PDB atom record.')
        info=(line[21].strip(),int(line[22:26]),line[26].strip(),line[17:20].strip(),rec=='HETATM')
        if prev!=info:
            groups.append((info,[]))
            prev=info
        name=line[12:16].strip()
        guess=re.match('[A-Za-z]{1,2}',name) if info[-1] and line[12]!=' ' else None
        elem=(line[76:78].strip() or (guess.group() if guess else name.lstrip('0123456789')[:1]) or 'X').upper()
        occ=float(line[54:60].strip() or 1)
        xyz=tuple(float(line[i:i+8]) for i in (30,38,46))
        if not all(math.isfinite(i) for i in (*xyz,occ)):raise ValueError('Non-finite PDB record.')
        groups[-1][1].append((name,line[16].strip(),occ,elem,xyz))
    omitted=defaultdict(int)
    other=defaultdict(int)
    rows=[];coords=[];radii=[];owner=[];seen=set()
    for ri,(key,atoms) in enumerate(groups):
        chain,n,ic,res,hetero=key
        if res.upper() in WATER:
            omitted['water']+=len(atoms)
            continue
        scores=defaultdict(list)
        candidates=[]
        for name,alt,occ,elem,xyz in atoms:
            if elem in ('H','D','T'):omitted['hydrogen']+=1
            elif occ<=0:omitted['unoccupied']+=1
            else:
                if alt:scores[alt].append(occ)
                candidates.append((name,alt,elem,xyz))
        chosen=min(scores,key=lambda k:(-sum(scores[k])/len(scores[k]),k),default='')
        names=set()
        for name,alt,elem,xyz in candidates:
            if alt and alt!=chosen:
                omitted['alternate']+=1
                continue
            if name in names or xyz in seen:raise ValueError('Duplicate atom or coincident centers. Resolve alternate locations or overlapping sites.')
            names.add(name);seen.add(xyz)
            if labels is not None:labels.append((name,elem))
            if elem not in RADII:other[elem]+=1
            owner.append(len(rows));coords.append(xyz);radii.append(RADII.get(elem,1.7))
        if names:
            rows.append(dict(ri=ri,chain=chain,number=n,icode=ic,name=res,hetero=hetero,altloc=chosen,atoms=len(names)))
    if not 0<len(coords)<=100000:raise ValueError('Expected 1 to 100,000 occupied heavy atoms outside water.')
    return rows,coords,radii,owner,dict(omitted),dict(other)

def measure(raw,p,notify=lambda n:None):
    import numpy as np
    opts=settings(p)
    rows,coords,radii,owner,omitted,other=structure(raw)
    centers=np.asarray(coords)
    inflated=np.asarray(radii)+opts['probe']
    # A cell covers the largest possible overlap distance. Only the adjacent
    # 27 cells can obstruct a point on the current atom's sphere.
    cell=2*inflated.max()
    keys=np.floor(centers/cell).astype(int)
    cells=defaultdict(list)
    for i,k in enumerate(keys):cells[tuple(k)].append(i)
    offsets=list(itertools.product((-1,0,1),repeat=3))
    count=opts['points']
    j=np.arange(count,dtype=float)
    z=1-(2*j+1)/count
    theta=j*(math.pi*(3-math.sqrt(5)))
    r=np.sqrt(1-z*z)
    sphere=np.stack((r*np.cos(theta),r*np.sin(theta),z),axis=1)
    areas=np.zeros((len(rows),2))
    chains=np.asarray([rows[i]['chain'] for i in owner])
    for i,(x,y,z) in enumerate(keys):
        if i%max(1,len(keys)//50)==0:notify(int(98*i/len(keys)))
        adjacent=[v for a,b,c in offsets for v in cells.get((x+a,y+b,z+c),()) if v!=i]
        if len(adjacent)>12000:raise ValueError('Excessive local atom density. Check input units.')
        free=np.ones(count,dtype=bool)
        alone=free.copy()
        radius=inflated[i]
        if adjacent:
            adjacent=np.asarray(adjacent)
            d=centers[adjacent]-centers[i]
            d2=np.sum(d*d,axis=1)
            touch=np.flatnonzero(d2<(radius+inflated[adjacent])**2)
            # Dot product form of |r*u - delta|² >= neighbor_radius².
            for start in range(0,len(touch),64):
                ix=touch[start:start+64]
                indices=adjacent[ix]
                cut=(d2[ix]+radius**2-inflated[indices]**2)/(2*radius)
                exposed=(sphere@d[ix].T)<=cut
                free &= np.all(exposed,axis=1)
                same=chains[indices]==chains[i]
                alone &= np.all(exposed[:,same],axis=1) if not same.all() else np.all(exposed,axis=1)
        areas[owner[i]]+=np.array([free.sum(),alone.sum()])*(4*math.pi*radius*radius/count)
    for row,(exposed,isolated) in zip(rows,areas):
        row.update(area_A2=round(float(exposed),6),isolated_A2=round(float(isolated),6),
                   buried_A2=round(float(isolated-exposed),6))
    return dict(method=METHOD,digest=hashlib.sha256(raw).hexdigest(),settings=opts,units='angstrom^2',
                atoms=len(coords),excluded=omitted,fallback=other,rows=rows,
                **{key:round(sum(row[key] for row in rows),6) for key in ('area_A2','isolated_A2','buried_A2')})

def verify(raw,manifest):
    data=json.loads(raw)
    if (data['method']!=METHOD or data['digest']!=manifest['digest'] or data['settings']!=manifest['settings']
            or data['units']!='angstrom^2' or not data['rows'] or len(data['rows'])>100000):
        raise ValueError('Surface result does not match the requested calculation.')
    last=-1
    for row in data['rows']:
        if not last<row['ri'] or row['atoms']<=0 or abs(row['area_A2']+row['buried_A2']-row['isolated_A2'])>0.00001:
            raise ValueError('Inconsistent residue area or identity.')
        last=row['ri']
    for key in ('atoms','area_A2','isolated_A2','buried_A2'):
        if any(not math.isfinite(r[key]) or r[key]<0 for r in data['rows']) or not math.isclose(sum(r[key] for r in data['rows']),data[key],abs_tol=.00001):
            raise ValueError('Invalid surface total.')
    return data

def run(kind,p,out):
    validate(kind,p)
    raw=Path(p['peptide']).read_bytes()
    result=measure(raw,p,lambda n:print(f'PROGRESS {n} Sampling solvent exposure',flush=True))
    fields=list(result['rows'][0])
    def safe(x):
        return "'"+x if isinstance(x,str) and x.startswith(('=','+','-','@')) else x
    with (out/'surface.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.writer(f)
        w.writerow(fields)
        for row in result['rows']:w.writerow([safe(row[k]) for k in fields])
    text=json.dumps(result,allow_nan=False,separators=(',',':'))
    (out/'design-result.json').write_text(text,encoding='utf-8')
    (out/'report.txt').write_text(
        f"Heavy atom SASA {result['area_A2']:.2f} A²\nChain burial {result['buried_A2']:.2f} A² (sum of losses, both faces counted)\n"
        f"Probe {p['probe']} Å with {p['points']} points per atom. See surface.csv for residue values.\n"
        f"Excluded atom records {result['excluded']}. Elements using 1.70 Å fallback {result['fallback']}.\n"
        "First model, one alternate per residue. Ligands use their PDB chain ID. Includes enclosed cavities.\n",encoding='utf-8')
    print('PROGRESS 100 Surface and residue areas saved',flush=True)
