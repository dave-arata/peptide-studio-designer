"""Read completed Designer trajectories in bounded, read-only coordinate pages.

Files are resolved from the linked Scheduler job. No client-supplied paths. The
view uses only atoms with a verified identity in both the input and the protein
topology. Distances from the engine are in nm and cross the IPC boundary in Å.
"""
import base64
import json
from pathlib import Path
import re
import zipfile

import io
from studio_topology import atoms, encoded, match_map, sha

MAX_SITES = 48000
MAX_PAGE_BYTES = 1_200_000
MAX_PAGE_FRAMES = 160


def _timeline(p):
    eq,prod = p['eq_ps'],p['production_ps']
    params = p['parameters']
    interval,a,b = params['interval'],params['eq_stride'],params['stride']
    if (not all(type(i)==int for i in (eq,prod,interval,a,b))
            or eq<0 or prod<=0 or min(a,b,interval)<1 or interval>1000
            or eq%interval or prod%interval or (eq and interval%a) or interval%b):
        raise ValueError('The trajectory sampling schedule is inconsistent.')
    return dict(eq=eq,production=prod,step=interval,eqStride=a,stride=b,frames=1+eq//a+prod//b)


def _time(t,i):
    n=t['eq']//t['eqStride']
    return t['eq']+(i-n)*t['stride'] if i>n else i*t['eqStride']


def _read_record(q,job):
    import studio_link as link
    if not isinstance(job,str) or not re.fullmatch('[a-f0-9]{32}',job):
        raise ValueError('Select a valid Scheduler task.')
    with q.db() as con:
        row=link.one(con,job)
        if not row or row['state']!='Complete' or row['tool']!='dynamics':
            raise ValueError('Playback requires a completed Designer dynamics job.')
        params=json.loads(row['params'])
        prep=link.one(con,Path(params['previous']).name)
    if (not prep or prep['state']!='Complete' or prep['tool']!='prepare'
            or any(prep[k]!=row[k] for k in ('digest','identity','revision'))):
        raise ValueError('The original preparation is unavailable for this revision.')
    out=q.folder(row)
    link.check(row,params)
    pdb=Path(params['peptide']).read_bytes()
    manifest=link.snapshot(q,row)
    protocol=json.loads(link.artifact(row,out))
    review=json.loads(link.artifact(prep,q.folder(prep)))
    if (manifest['units']!='angstrom' or manifest['key']!=row['request']
            or any(manifest[k]!=row[k] for k in ('digest','identity','revision'))
            or protocol['pdb_sha256']!=row['digest'] or protocol['task']!='md_dynamics'
            or review['source']!=row['digest'] or not review['topology']['ok']
            or review['token']!=manifest['settings']['review']):
        raise ValueError('Simulation files do not match the submitted revision.')
    replicas=protocol['replicas']
    if (not replicas or len(replicas)>32 or len(set(replicas))!=len(replicas)
            or not all(type(r)==int and r>0 for r in replicas)):
        raise ValueError('Invalid simulation replica list.')
    hashes=review['inputs']['hashes']
    folder=out/'models'/'PDB'
    protein=(folder/'protein.pdb').read_bytes()
    model=(folder/'model.json').read_bytes()
    info=json.loads(model)
    if (sha(protein)!=hashes['protein.pdb'] or sha(model)!=hashes['model.json']
            or info['system_sha256']!=hashes['system.xml'] or info['reference_sha256']!=row['digest']):
        raise ValueError('Prepared protein or system identity changed after review.')
    source=list(atoms(pdb.decode('utf8')))
    match_map(source,manifest['atoms'])
    dest=list(atoms(protein.decode('utf8')))
    if len(dest)!=info['nprotein']:
        raise ValueError('Unexpected protein atom count.')
    # Sorted by destination index so playback data follows the exported PDB.
    pairs=sorted((j,i) for i,j,action in review['mapping'] if action=='matched')
    if (not pairs or len(pairs)>MAX_SITES or len(pairs)!=review['topology']['matched']
            or any(not (0<=j<len(dest) and 0<=i<len(source) and source[i][0]==dest[j][0])
                   for j,i in pairs) or len(set(i for j,i in pairs))!=len(pairs)
            or len(set(j for j,i in pairs))!=len(pairs)):
        raise ValueError('Expected a one-to-one map of up to 48,000 heavy atoms.')
    metadata=dict(id=job, preparation=prep['id'], name=row['name'],revision=row['revision'],digest=row['digest'],
                  token=sha(encoded([job,row['snapshot'],row['output'],review['token']])),
                  replicas=replicas, sites=len(pairs),units='angstrom',**_timeline(protocol))
    metadata['chunk']=min(MAX_PAGE_FRAMES,MAX_PAGE_BYTES//(len(pairs)*12))
    lines=[dest[j][1] for j,i in pairs]
    xyz=[manifest['atoms'][i]['position'] for j,i in pairs]
    ca=[k for k,(j,i) in enumerate(pairs) if dest[j][0][4:]==('CA','C')]
    return metadata,lines,xyz,ca,[j for j,i in pairs],out,hashes,info


def _encode(array):
    return base64.b64encode(array.astype('<f4',copy=False).tobytes()).decode('ascii')


def _part(path,system,sites,expected,fingerprints=None,boxes=None):
    import numpy as np
    if not path.is_file():
        raise ValueError('Missing trajectory block '+path.name+'.')
    try:
        count=len(expected)
        source=path
        if fingerprints is not None:
            if path.stat().st_size>24*count*sites+10_000_000:
                raise ValueError('Oversized trajectory block.')
            raw=path.read_bytes()
            fingerprints.append(sha(raw))
            source=io.BytesIO(raw)
        with zipfile.ZipFile(source) as z:
            if (z.getinfo('xyz_nm.npy').file_size>24*count*sites+1024 or
                    (boxes is not None and 'box_nm.npy' in z.namelist() and z.getinfo('box_nm.npy').file_size>72*count+1024) or
                    z.getinfo('time_ps.npy').file_size>8*count+1024 or
                    z.getinfo('system.npy').file_size>4096):
                raise ValueError('Unrecognized trajectory block dimensions.')
        if fingerprints is not None:
            source.seek(0)
        with np.load(source,allow_pickle=False) as arr:
            if str(arr['system'])!=system or not np.array_equal(arr['time_ps'],expected):
                raise ValueError('Incorrect simulation system or frame times in '+path.name+'.')
            xyz=arr['xyz_nm']
            if boxes is not None and 'box_nm' in arr:
                box=arr['box_nm']
                if (box.shape!=(count,3,3) or box.dtype.kind!='f' or not np.isfinite(box).all()
                        or np.any(np.linalg.det(box)<=1e-10)):
                    raise ValueError('Invalid simulation unit cell.')
                boxes.extend(box)
            if (xyz.shape!=(count,sites,3) or xyz.dtype.kind!='f' or not np.isfinite(xyz).all()):
                raise ValueError('Invalid atom count or coordinates in '+path.name+'.')
            return xyz
    except (zipfile.BadZipFile,KeyError,OSError,EOFError) as exc:
        raise ValueError('Cannot read trajectory block '+path.name+'.') from exc


def _positions(meta,folder,out,hashes,info,ids,replica,start,block=None):
    import numpy as np
    part=None
    end=0
    for i in range(start,min(meta['frames'],start+(1 if block else meta['chunk']))):
        t=_time(meta,i)
        if t==0:
            path=folder/'start_nm.npy'
            if sha(path.read_bytes())!=hashes[path.name]:
                raise ValueError('Minimized coordinates changed after review.')
            xyz=np.load(path,mmap_mode='r',allow_pickle=False)
            if xyz.shape!=(info['atoms'],3) or xyz.dtype.kind!='f' or not np.isfinite(xyz[ids]).all():
                raise ValueError('Invalid minimized starting coordinates.')
            yield xyz[ids]*10.
            continue
        stride=meta['eqStride'] if t<=meta['eq'] else meta['stride']
        if t>end:
            step=meta['step']
            end=((t+step-1)//step)*step
            expected=np.arange(end-step+stride,end+1,stride)
            path=out/'runs'/f'PDB_{replica}'/f'part_{end:07d}.npz'
            fingerprints=[] if block else None
            part=_part(path,hashes['system.xml'],info['nprotein'],expected,fingerprints)
            if block and fingerprints!=[block]:
                raise ValueError('This trajectory block changed since analysis. Recompute the track before opening this frame.')
        yield part[-1-(end-t)//stride,ids].astype(np.float64)*10.


def _fit(xyz,reference,indices):
    """Rigid, determinant-positive least-squares superposition. Never morph."""
    import numpy as np
    points=xyz[indices]
    target=reference[indices]
    origin=points.mean(axis=0)
    center=target.mean(axis=0)
    u,s,vt=np.linalg.svd((points-origin).T@(target-center))
    if s[1]<1e-10:
        raise ValueError('Alignment needs three non-collinear sites. Choose recorded coordinates.')
    if np.linalg.det(u@vt)<0:
        u[:,-1]*=-1
    return (xyz-origin)@(u@vt)+center


def request(q,req):
    """Request metadata with id, then a page with id, token, replica, start and align."""
    import numpy as np
    meta,lines,xyz,ca,ids,out,hashes,info=_read_record(q,req.get('id'))
    reference=np.asarray(xyz,dtype=np.float64)
    indices=np.asarray(ca if len(ca)>=3 else list(range(len(ids))),dtype=np.intp)
    meta['fit']='Cα' if len(ca)>=3 else 'heavy atoms'
    if 'start' not in req:
        return dict(meta,pdb='\n'.join([*lines,'TER','END','']),source=_encode(reference))
    start,replica,align=req['start'],req.get('replica'),req.get('align')
    if (req.get('token')!=meta['token'] or type(start)!=int or not 0<=start<meta['frames']
            or type(replica)!=int or replica not in meta['replicas'] or type(align)!=bool):
        raise ValueError('Unexpected frame request. Reopen this simulation from Scheduler.')
    if 'fitIds' in req:
        fit=req['fitIds']
        if (not isinstance(fit,list) or not 3<=len(fit)<=4096
                or any(type(i)!=int or not 1<=i<=len(ids) for i in fit)
                or len(set(fit))!=len(fit)):
            raise ValueError('Choose 3–4096 distinct playback atoms for the trajectory fit.')
        indices=np.asarray(fit,dtype=np.intp)-1
    # A chart jump must verify the bytes it actually displays. Load just the selected
    # frame so that a missing neighboring block cannot hide a valid observation.
    block=req.get('block')
    if 'block' in req and (not isinstance(block,str) or not re.fullmatch('[a-f0-9]{64}',block)
                              or _time(meta,start)<=meta['eq']):
        raise ValueError('Expected a production frame with a saved trajectory block digest.')
    result=[]
    rmsd=[]
    for coords in _positions(meta,out/'models'/'PDB',out,hashes,info,ids,replica,start,block):
        if align:
            coords=_fit(coords,reference,indices)
        if not np.isfinite(coords).all() or np.max(np.abs(coords))>1e6:
            raise ValueError('Frame coordinates are outside the supported range.')
        delta=coords[indices]-reference[indices]
        result.append(coords)
        rmsd.append(float(np.sqrt(np.mean(np.sum(delta*delta,axis=1)))))
    return dict(token=meta['token'],replica=replica,start=start,align=align,rmsd=rmsd,
                xyz=_encode(np.stack(result)),**({'block':block} if block else {}))
