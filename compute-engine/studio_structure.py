"""Inspect residue identities and nearby contacts before launching a long job."""
import csv
import hashlib
import json
import math
import re
from pathlib import Path

MODELS={}


def specs():
    return [dict(id='inspect',title='Structure inspection',env='main',resource='cpu',
        description='Check chains, residue identities and nearby heavy-atom contacts in the first coordinate model before starting a run.',
        fields=[
            dict(key='peptide',kind='peptide',label='Peptide or protein',options=list(MODELS),default='',allowPdb=True),
            dict(key='chain',kind='text',label='Chain ID',default='',optional=True,help='Leave blank to examine all chains.'),
            dict(key='positions',kind='text',label='Residue numbers',default='',optional=True,help='Comma-separated PDB numbers. Clear to report chain coverage only.'),
            dict(key='site',kind='text',label='Exact site (optional)',default='',optional=True,
                 help='Enter chain:number:insertion, for example A:42:B or A:42: with no insertion. Leave Chain ID and Residue numbers empty to include partners from every chain.'),
            dict(key='radius',kind='float',label='Contact radius (Å)',default=4.0,min=1,max=10)
        ])]


def site_key(site):
    if not isinstance(site,str) or not re.fullmatch(r'[!-9;-~]?:(?:0|-?[1-9][0-9]{0,2}|[1-9][0-9]{3}):[!-9;-~]?',site):
        raise ValueError('Use an exact PDB site such as A:42:B, A:42: or :42: for a blank chain.')
    chain,number,code=site.split(':')
    return chain,int(number),code


def validate(task_id,p):
    positions=[int(n.strip()) for n in p['positions'].split(',') if n.strip()]
    if len(positions)>32 or len(p['chain'])>1:
        raise ValueError('Select up to 32 residue numbers and a single chain ID.')
    if p.get('site','')!='':
        # Catch a missing or duplicated author address before releasing a job.
        read_structure(MODELS.get(p['peptide'],Path(p['peptide'])).read_bytes(),p)
    else:
        # Dispatch validates again. Keep pre-0.17 frozen parameter hashes valid.
        p.pop('site',None)


def read_structure(raw,p):
    site=p.get('site','')
    exact=site_key(site) if site!='' else None
    if exact and (p['positions'] or p['chain']):
        raise ValueError('Clear Chain ID and Residue numbers when using an exact site.')
    residues={}
    chains={}
    selected=previous=None
    seen=set()
    for line in raw.decode('ascii','replace').splitlines():
        if line.startswith('ENDMDL'):
            break
        if line.startswith('TER'):
            previous=None
            continue
        if not line.startswith('ATOM  ') or line[16] not in ' A' or line[76:78].strip() in ('H','D'):
            continue
        ch=line[21].strip()
        if p['chain'] and ch!=p['chain']:
            continue
        n=int(line[22:26])
        key=(ch,n,line[26].strip(),line[17:20].strip())
        if exact==key[:3]:
            atom=line[12:16].strip()
            if (selected and previous!=key) or atom in seen:
                raise ValueError('Ambiguous exact site '+site+'. Resolve duplicate residue or atom records.')
            selected=key
            seen.add(atom)
        previous=key
        coords=tuple(float(line[i:i+8]) for i in (30,38,46))
        if exact and not all(math.isfinite(x) for x in coords):
            raise ValueError('Non-finite protein coordinates. Check the selected model.')
        residues.setdefault(key,[]).append(coords)
        chains.setdefault(ch,set()).add(n)
    if exact and (not selected or 'CA' not in seen):
        raise ValueError('Exact site '+site+' is missing a protein C-alpha in the first model.')
    if not residues:
        raise ValueError('No protein atoms matched the selected chain.')
    return residues,chains,selected


def run(task_id,p,out):
    path=MODELS.get(p['peptide'],Path(p['peptide']))
    raw=path.read_bytes()
    residues,chains,selected=read_structure(raw,p)
    print('PROGRESS 25 Reading protein coordinates',flush=True)
    summary=[path.name, 'SHA256 '+hashlib.sha256(raw).hexdigest(), 'First model, alternate A where present. PDB residue numbering.']
    if selected:
        summary.extend(['Exact site '+p['site'],'Radius '+str(float(p['radius']))+' Å',
                        'Residue '+selected[3]+' · Heavy-atom contacts across all chains'])
        partners=[]
    contact_rows=0
    coverage=[]
    for ch,nums in chains.items():
        ns=sorted(nums)
        coverage.append(f'Chain {ch or "(blank)"}   {len(ns)} positions   {ns[0]}–{ns[-1]}')
    if not selected:
        summary.extend(coverage)
    positions=[selected[1]] if selected else [int(n.strip()) for n in p['positions'].split(',') if n.strip()]
    with (out/'contacts.csv').open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(['chain','residue','insertion','name','neighbor_chain','neighbor_residue','neighbor_insertion','neighbor_name','min_distance_A'])
        for n in positions:
            keys=[selected] if selected else [k for k in residues if k[1]==n]
            if not selected:
                summary.append(str(n)+'   '+(', '.join(k[0]+' '+k[3]+k[2] for k in keys) or 'absent'))
            for key in keys:
                for adjacent,xyz in residues.items():
                    if key==adjacent:
                        continue
                    distance=min(math.dist(a,b) for a in residues[key] for b in xyz)
                    if distance<=p['radius']:
                        w.writerow([*key,*adjacent,round(distance,4)])
                        contact_rows+=1
                        if selected:
                            partners.append((distance,adjacent))
    if selected:
        summary.append(f'{len(partners)} contacting residues. Full table in contacts.csv.')
        for distance,(ch,n,ic,name) in sorted(partners)[:30]:
            summary.append(f'{ch or "(blank)"}:{n}:{ic}  {name}  {distance:.3f} Å')
        summary.extend(['',*coverage])
    summary.extend(['','Contacts include adjacent residues. Distances describe these coordinates only.'])
    (out/'report.txt').write_text('\n'.join(summary),encoding='utf-8')
    counts=dict(chains=len(chains),residues=len(residues),atoms=sum(map(len,residues.values())),
                contacts=contact_rows if positions else None)
    (out/'inspection.json').write_text(json.dumps(counts,allow_nan=False),encoding='utf8')
    print('PROGRESS 100 Chain report and contact table saved',flush=True)
