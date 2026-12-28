"""Target-independent, read-only structural measurements for Peptide Studio."""
from collections import defaultdict
import csv
import hashlib
import json
import math
from pathlib import Path
import re

TRACES='Dynamics task output'
STATIC='PDB structure'
CONTACTS='analysis_contacts'
POCKET='analysis_pocket'
TORSION='analysis_torsion'
EXTRACT='analysis_extract'


def field(key,label,kind='text',default='',help='',**extra):
    return dict(key=key,label=label,kind=kind,default=default,help=help,**extra)


def number(key,label,value,lo,hi,help='',**extra):
    return field(key,label,'int' if type(value) is int else 'float',value,help,min=lo,max=hi,**extra)


def specs():
    from studio_trajectory import source_fields
    def task(kind,title,desc,params,dynamic=False):
        inputs=source_fields()
        if not dynamic:
            inputs=[
                field('source','Input','choice',TRACES,options=[TRACES,STATIC]),
                field('peptide','Peptide or protein','peptide',options=[],allowPdb=True,
                      help='Uses the first model, protein ATOM records and primary alternate locations.',
                      when={'source':STATIC}),
                *[dict(f,when=dict(source=TRACES,**f.get('when',{}))) for f in inputs]]
        return dict(id=kind,title=title,description=desc,fields=inputs+params,resource='cpu',env='main',presets=[])
    pair=[
        field('site_a','First site',help='Use a residue such as A:24 or one atom such as A:24:CA. Omit the chain if unique or use _ for a blank chain.'),
        field('site_b','Second site',help='Use PDB numbering. A residue selects all its heavy atoms.'),
        number('contact','Contact cutoff (Å)',3.5,0.1,50.0,'A contact is a minimum distance at or below this value.')]
    return [
        task(CONTACTS,'Residue contacts and distances',
             'Measure the shortest distance between two sites and the fraction of sampled frames in contact.',pair),
        task(POCKET,'Pocket volume and obstruction',
             'Measure free space for a spherical probe, then optionally exclude selected residues from the calculation.',
             [field('center','Sphere center',help='Enter X, Y, Z in Å in the input PDB frame, or a reference site such as A:24:CA.'),
              number('radius','Sphere radius (Å)',5.0,0.5,30.0),
              number('grid','Grid spacing (Å)',0.5,0.2,3.0),
              number('probe','Probe radius (Å)',1.4,0.0,5.0),
              field('mask','Residues to exclude',optional=True,help='Optional comma-separated list such as A:24, B:30. Compares the same coordinates with and without these residues.'),
              field('anchors','Alignment residues',optional=True,when={'source':TRACES},
                    help='Leave blank to align all Cα atoms. Otherwise list at least three noncollinear residues, separated by commas.'),
              field('condition','Track a contact pair','bool',False),
              *[dict(f,when={'condition':True}) for f in pair],
              number('interval','Block length (ps)',1000,1,10000000,'Use complete time blocks for the contact-conditioned regression.',when={'source':TRACES,'condition':True}),
              number('minimum','Minimum contact fraction',0.5,0.,1.,when={'source':TRACES,'condition':True})]),
        task(TORSION,'Side-chain rotation',
             'Measure a signed dihedral and summarize time spent in each angular sector.',
             [field('residue','Residue',help='Enter the PDB chain and residue number, including any insertion code. For example, A:24.'),
              field('atoms','Dihedral atoms',optional=True,help='Leave blank for standard χ1 or list four atoms in order within this residue, such as N, CA, CB, CG.')]),
        task(EXTRACT,'Ensemble extraction',
             'Extract protein structures at evenly spaced times from one trajectory. Each frame is saved as a PDB file.',
             [number('frames','Maximum snapshots',12,1,500,'Uses all selected frames if fewer are available.')],True)
    ]


class Structure:
    """Maintain the input atom order so that indices are valid in trajectory arrays."""
    def __init__(self,path,trajectory=False):
        lines=[]
        # The simulation writes one protein model. Keep the exact atom order,
        # including any modified protein residues written as HETATM by OpenMM.
        prefixes=('ATOM  ','HETATM') if trajectory else ('ATOM  ',)
        self.atoms=[]
        self.residues=defaultdict(dict)
        self.xyz=[]
        self.heavy=[]
        for line in Path(path).read_text(encoding='ascii',errors='replace').splitlines():
            if line.startswith('ENDMDL'):
                break
            if not line.startswith(prefixes):
                continue
            if len(line)<54:
                raise ValueError('The selected PDB has a truncated atom record.')
            if line[16:17] not in (' ','A'):
                continue
            label=(line[21].strip() or '_')+':'+line[22:26].strip()+line[26].strip()
            name=line[12:16].strip()
            element=line[76:78].strip().upper() or name.lstrip('0123456789')[:1]
            if not name or name in self.residues[label]:
                raise ValueError('Ambiguous atom in the primary PDB model at '+label+'.')
            self.residues[label][name]=len(lines)
            self.atoms.append((label,name,element))
            self.heavy.append(element not in ('H','D','T'))
            try:
                self.xyz.append([float(line[i:i+8]) for i in (30,38,46)])
            except ValueError:
                raise ValueError('The selected PDB has invalid coordinates at '+label+'.') from None
            lines.append(line)
        if not lines or not all(math.isfinite(x) for row in self.xyz for x in row):
            raise ValueError('The first model needs finite ATOM coordinates.')
        self.lines=lines

    def residue(self,value):
        text=value.strip()
        if ':' not in text:
            choices=[key for key in self.residues if key.split(':')[1]==text]
            if len(choices)>1:
                raise ValueError(f'Residue {text} is ambiguous. Include its chain, for example A:{text}.')
            if choices:
                return choices[0]
        if text not in self.residues:
            raise ValueError(f'Residue {text} was not found. Check chain and PDB numbering.')
        return text

    def labels(self,value):
        return list(dict.fromkeys(self.residue(x) for x in value.split(','))) if value.strip() else []

    def site(self,value):
        parts=value.strip().rsplit(':',1)
        if len(parts)==2 and (':' in parts[0] or (value.strip() not in self.residues
                                                and re.fullmatch(r'-?\d+[A-Za-z]?',parts[0]))):
            key=self.residue(parts[0])
            atom=parts[1].strip().upper()
            if atom not in self.residues[key]:
                raise ValueError(f'No {atom} atom in {key}.')
            return [self.residues[key][atom]]
        key=self.residue(value)
        ids=[i for i in self.residues[key].values() if self.heavy[i]]
        if not ids:
            raise ValueError('No heavy atoms in '+key+'.')
        return ids

    def chi(self,p):
        key=self.residue(p['residue'])
        group=self.residues[key]
        if p['atoms'].strip():
            atoms=re.split(r'[\s,]+',p['atoms'].strip().upper())
        else:
            fourth=next((a for a in ['CG','CG1','OG','OG1','SG'] if a in group),None)
            if not fourth:
                raise ValueError('No standard χ1 for '+key+'. Select four available atoms or a different residue.')
            atoms=['N','CA','CB',fourth]
        if len(set(atoms))!=4 or len(atoms)!=4 or not all(a in group for a in atoms):
            raise ValueError('Choose four distinct atoms in '+key+'. Available atoms include '+', '.join(group)+'.')
        return [group[a] for a in atoms]

    def center(self,text):
        parts=re.split(r'[,\s]+',text.strip())
        if len(parts)==1:
            selected=self.site(text)
            return [sum(self.xyz[i][j] for i in selected)/len(selected) for j in range(3)]
        try:
            values=list(map(float,parts))
        except ValueError:
            values=[]
        if len(values)!=3 or not all(math.isfinite(x) for x in values):
            raise ValueError('Enter three finite coordinates in Å or a single reference site.')
        return values

    def anchors(self,p):
        chosen=self.labels(p['anchors'])
        if chosen and any('CA' not in self.residues[k] for k in chosen):
            raise ValueError('Every alignment residue must contain a Cα atom.')
        indices=[self.residues[k]['CA'] for k in chosen or self.residues if 'CA' in self.residues[k]]
        if len(indices)<3:
            raise ValueError('Trajectory alignment requires at least three Cα atoms.')
        return indices

    def snapshot(self,path,xyz):
        with path.open('w',encoding='ascii') as f:
            for line,point in zip(self.lines,xyz,strict=True):
                coords=''.join(f'{x:8.3f}' for x in point)
                if len(coords)!=24:
                    raise ValueError('Coordinates exceed PDB format limits.')
                f.write(line[:30]+coords+line[54:]+'\n')
            f.write('END\n')


def source(p):
    if p.get('source')==STATIC:
        return dict(topology=Path(p['peptide']),stage=STATIC,count=1,offset=0)
    from studio_trajectory import trajectory
    return trajectory(p)


def validate(kind,p):
    if kind not in (CONTACTS,POCKET,TORSION,EXTRACT):
        raise ValueError('Unknown measurement type.')
    src=source(p)
    s=Structure(src['topology'],trajectory=src['stage']!=STATIC)
    if src.get('atoms',len(s.atoms))!=len(s.atoms):
        raise ValueError('Trajectory topology requires one location per protein atom in the original order.')
    if kind==CONTACTS or kind==POCKET and p['condition']:
        if set(s.site(p['site_a'])) & set(s.site(p['site_b'])):
            raise ValueError('The two sites must use different atoms.')
    if kind==TORSION:
        s.chi(p)
    if kind==POCKET:
        s.center(p['center'])
        s.labels(p['mask'])
        if p['grid']>p['radius'] or p['radius']/p['grid']>40:
            raise ValueError('Choose a spacing between 1/40 of the sphere radius and the radius.')
        if p['source']!=STATIC:
            s.anchors(p)
            if p['condition'] and p['interval']%src['stride']:
                raise ValueError('Block length must be a multiple of the selected frame spacing.')
    return src,s


class Pocket:
    """Count free voxel centers in a fixed sphere, retaining common coordinates for masks."""
    radii={'C':1.70,'O':1.52,'N':1.55,'S':1.80,'P':1.80,'SE':1.90}

    def __init__(self,p,s):
        import numpy as np
        from scipy.spatial import cKDTree
        self.center=np.array(s.center(p['center']))
        self.radius=p['radius']
        self.probe=p['probe']
        self.voxel=p['grid']**3
        n=math.floor(self.radius/p['grid'])
        axis=np.arange(-n,n+1)*p['grid']
        points=np.stack(np.meshgrid(axis,axis,axis,indexing='ij'),axis=-1).reshape(-1,3)
        self.grid=cKDTree(points[np.sum(points**2,axis=1)<=self.radius**2]+self.center)
        self.ids=np.flatnonzero(s.heavy)
        labels=set(s.labels(p['mask']))
        self.mask=np.array([s.atoms[i][0] in labels for i in self.ids],dtype=bool)
        try:
            self.exclude=np.array([self.radii[s.atoms[i][2]] for i in self.ids])+self.probe
        except KeyError as err:
            raise ValueError('No protein exclusion radius defined for '+str(err)+'.') from None
        self.align=p['source']!=STATIC
        if self.align:
            self.anchors=s.anchors(p)
            ref=np.asarray(s.xyz)[self.anchors]
            self.origin=ref.mean(axis=0)
            self.reference=ref-self.origin
            if np.linalg.matrix_rank(self.reference)<2:
                raise ValueError('Alignment requires at least three noncollinear Cα atoms.')

    def measure(self,xyz):
        import numpy as np
        if self.align:
            x=xyz[self.anchors].astype(float)
            origin=x.mean(axis=0)
            u,sv,vh=np.linalg.svd((x-origin).T @ self.reference)
            if sv[1]<1e-9:
                raise ValueError('Degenerate alignment geometry in trajectory.')
            if np.linalg.det(u@vh)<0:
                u[:,-1]*=-1
            xyz=(xyz-origin)@(u@vh)+self.origin
        atoms=xyz[self.ids]
        d2=np.sum((atoms-self.center)**2,axis=1)
        nearby=d2<=(self.radius+self.exclude)**2
        free=np.ones(self.grid.n,dtype=bool)
        for masked in (False,True):
            selected=nearby & (self.mask==masked)
            for indices in self.grid.query_ball_point(atoms[selected],self.exclude[selected],return_sorted=False):
                free[indices]=False
            if not masked:
                without=int(free.sum())
        count=int(free.sum())
        values=dict(free_A3=count*self.voxel)
        if self.mask.any():
            values.update(without_mask_A3=without*self.voxel,obstruction_A3=(without-count)*self.voxel,
                          mask_distance_A=math.sqrt(d2[self.mask].min()))
        return values


def torsion(xyz):
    import numpy as np
    a,b,c,d=xyz.astype(float)
    axis=c-b
    if np.linalg.norm(axis)<1e-8:
        raise ValueError('Undefined dihedral with coincident central atoms.')
    axis/=np.linalg.norm(axis)
    u=a-b-np.dot(a-b,axis)*axis
    v=d-c-np.dot(d-c,axis)*axis
    if min(np.linalg.norm(u),np.linalg.norm(v))<1e-8:
        raise ValueError('Undefined dihedral with collinear atoms.')
    return math.degrees(math.atan2(np.dot(np.cross(axis,u),v),np.dot(u,v)))


def save(path,rows):
    with path.open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def blocks(p,src,rows,out):
    import numpy as np
    n=p['interval']//src['stride']
    predictor='mask_distance_A' if 'mask_distance_A' in rows[0] else 'distance_A'
    responses=[k for k in rows[0] if k.endswith('_A3')]
    intervals=[]
    for pos in range(0,len(rows),n):
        block=rows[pos:pos+n]
        yes=[r for r in block if r['contact']]
        ok=len(block)==n and len(yes)>0 and len(yes)>=len(block)*p['minimum']
        intervals.append(dict(start_ps=block[0]['stage_ps'],end_ps=block[-1]['stage_ps'],
            frames=len(block),contacts=len(yes),eligible=ok,
            median_distance_A=np.median([r[predictor] for r in yes]) if ok else None,
            **{k:np.mean([r[k] for r in yes]) if ok else None for k in responses}))
    save(out/'intervals.csv',intervals)
    valid=[r for r in intervals if r['eligible']]
    lines=[f'{len(valid)} of {len(intervals)} time blocks passed the contact threshold and were complete.',
           f'The predictor is median {predictor} within contact frames per block. The response is mean volume in those frames.']
    x=np.array([r['median_distance_A'] for r in valid])
    if len(valid)<3 or np.ptp(x)<1e-8:
        return lines+['A descriptive linear fit requires three eligible blocks with varying distance.']
    fits=[]
    for key in responses:
        y=np.array([r[key] for r in valid])
        slope,intercept=np.polyfit(x,y,1)
        total=np.sum((y-y.mean())**2)
        fits.append(dict(response=key,predictor=predictor,blocks=len(x),intercept_A3=intercept,
                    slope_A3_per_A=slope,r_squared=1-((y-(slope*x+intercept))**2).sum()/total if total>1.e-12 else None))
    save(out/'slopes.csv',fits)
    return lines+['Ordinary least squares estimates describe within-run association. Time blocks may be correlated.']


def summarize(kind,p,src,s,rows,out,pocket,dihedral):
    import numpy as np
    summary=dict(stage=src['stage'],frames=len(rows))
    lines=[f"Input structure {src['topology'].name}",f"Stage {src['stage']} · {len(rows):,} sampled frame(s)"]
    if src['stage']==STATIC:
        lines+=['First PDB model only. Primary ATOM coordinates are in Å. HETATM records are excluded.']
    else:
        lines+=[f"Model {src['model']} · Run {src['replica']}",
                f"Sampling interval {src['stride']} ps before optional snapshot subsampling.",
                'Time is measured in ps. Stage time starts at the beginning of the chosen stage.']
    if 'contact' in rows[0]:
        summary['contact_fraction']=np.mean([r['contact'] for r in rows])
        summary['mean_distance_A']=np.mean([r['distance_A'] for r in rows])
        lines+=[f"Minimum separation of {p['site_a']} and {p['site_b']} averaged {summary['mean_distance_A']:.3f} Å.",
                f"Contact within {p['contact']:g} Å occurred in {summary['contact_fraction']:.2%} of sampled frames."]
    if kind==POCKET:
        summary['sphere_grid_A3']=pocket.grid.n*pocket.voxel
        for k in rows[0]:
            if k.endswith('_A3'):
                summary['mean_'+k]=np.mean([r[k] for r in rows])
        lines+=[f"Mean free volume {summary['mean_free_A3']:.2f} Å³, out of {summary['sphere_grid_A3']:.2f} Å³ in the gridded sphere.",
                f"Reference center {tuple(map(float,pocket.center))} Å. Sphere radius {p['radius']:g} Å, spacing {p['grid']:g} Å and probe radius {p['probe']:g} Å.",
                'Counts voxel centers beyond heavy-atom radii plus the probe radius. Bulk space and disconnected voids can contribute.',
                'The result measures local geometry only. It cannot establish binding affinity or accessibility from solvent.']
        if 'obstruction_A3' in rows[0]:
            lines+=[f"Excluding {p['mask']} increased mean free volume by {summary['mean_obstruction_A3']:.2f} Å³.",
                    'The mask removes atoms from the geometric calculation with no structural relaxation.',
                    'Mask distance is the shortest separation between the reference center and any masked heavy atom.']
        if p['condition'] and p['source']!=STATIC:
            lines+=blocks(p,src,rows,out)
    elif kind==TORSION:
        names=', '.join(s.atoms[i][1] for i in dihedral)
        lines+=[f"Dihedral of {p['residue']} using atoms {names}.",
                'Plus spans [0°, 120°), minus spans [−120°, 0°), and trans covers the remaining angles.']
        for state in ('plus','minus','trans'):
            pct=np.mean([r['sector']==state for r in rows])
            summary[state+'_fraction']=pct
            lines.append(f'{state.capitalize()} {pct:.2%}')
    elif kind==EXTRACT:
        lines+=['Snapshots are spaced across the selected time window. They preserve the protein coordinates in the saved frame.']
    save(out/'summary.csv',[summary])
    (out/'report.txt').write_text('\n'.join(lines)+'\n',encoding='utf-8')


def run(kind,p,out):
    import numpy as np
    src,s=validate(kind,p)
    out=Path(out)
    out.mkdir(parents=True,exist_ok=True)
    if src['stage']==STATIC:
        chunks=[([0],np.array([s.xyz]))]
    else:
        from studio_trajectory import frames
        chunks=frames(p,sample=p.get('frames'))
    total=min(src['count'],p.get('frames',src['count']))
    if kind==CONTACTS or kind==POCKET and p['condition']:
        a,b=s.site(p['site_a']),s.site(p['site_b'])
    pocket=Pocket(p,s) if kind==POCKET else None
    dihedral=s.chi(p) if kind==TORSION else None
    rows=[]
    digest=hashlib.sha256()
    for times,xyz in chunks:
        if xyz.shape!=(len(times),len(s.lines),3) or not np.isfinite(xyz).all():
            raise ValueError('Coordinates must match the protein ATOM records in the selected PDB.')
        digest.update(xyz.tobytes())
        for t,frame in zip(times,xyz,strict=True):
            if len(rows)%max(1,total//40)==0:
                print(f'PROGRESS {len(rows)*95//total} Measuring frame {len(rows)+1} of {total}',flush=True)
            row=dict(time_ps=int(t),stage_ps=int(t)-src['offset'])
            if kind==CONTACTS or kind==POCKET and p['condition']:
                delta=frame[a,None,:]-frame[b]
                distance=math.sqrt(np.min(np.sum(delta**2,axis=-1)))
                row.update(distance_A=distance,contact=distance<=p['contact'])
            if kind==POCKET:
                row.update(pocket.measure(frame))
            elif kind==TORSION:
                angle=torsion(frame[dihedral])
                row.update(angle_deg=angle,sector='plus' if 0<=angle<120 else 'minus' if -120<=angle<0 else 'trans')
            elif kind==EXTRACT:
                row['file']=f'frame_{int(t):09d}.pdb'
                s.snapshot(out/row['file'],frame)
            rows.append(row)
    if len(rows)!=total or not rows:
        raise ValueError('Unexpected number of selected trajectory frames.')
    save(out/'measurements.csv',rows)
    summarize(kind,p,src,s,rows,out,pocket,dihedral)
    metadata=dict(task=kind,parameters=p,topology=str(src['topology']),model=src.get('model'),replica=src.get('replica'),
                  sampled_frames=len(rows),
                  topology_sha256=hashlib.sha256(src['topology'].read_bytes()).hexdigest(),
                  coordinates_A_sha256=digest.hexdigest(),system_sha256=src.get('system'))
    (out/'sources.json').write_text(json.dumps(metadata,indent=2),encoding='utf8')
    print('PROGRESS 100 Measurements saved',flush=True)
