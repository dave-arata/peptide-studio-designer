"""Descriptive statistics for an 8-bit display volume. No scan interpretation."""
import csv
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sqlite3
import sys

KIND='analysis_volume'
LIMIT=64*1024*1024

def specs():
    return [dict(id=KIND,title='MRI display intensity profile',resource='cpu',env='main',
        description='Profile one unsigned 8-bit display volume, including background. Input is raw data in x, y, z order. No clinical thresholds.',
        fields=[dict(key='volume',label='Raw volume (.bin)',kind='file',default='',help='Only de-identified, shareable display data. Choose a local CPU to keep files on this computer.'),
          *[dict(key=k,label=k.upper()+' voxels',kind='int',default=128,min=1,max=4096) for k in 'xyz'],
          dict(key='digest',label='Expected file SHA-256',kind='text',optional=True,default='',help='Investigator binds this to the submitted volume.')])]

def validate(kind,p):
    path=Path(p['volume'])
    if kind!=KIND or any(type(p[k])!=int or not 1<=p[k]<=4096 for k in 'xyz'):
        raise ValueError('Invalid volume dimensions.')
    if path.suffix.lower()!='.bin' or not path.is_file() or not 1<=path.stat().st_size==p['x']*p['y']*p['z']<=LIMIT:
        raise ValueError('Select an uncompressed 8-bit .bin file up to 64 MiB with matching dimensions.')
    if p.get('digest') and not re.fullmatch('[0-9a-f]{64}',p['digest']):
        raise ValueError('Invalid volume checksum.')

def stats(hist):
    if len(hist)!=256 or any(type(n)!=int or n<0 for n in hist):
        raise ValueError('Invalid histogram.')
    total=sum(hist)
    if not 0<total<=LIMIT:raise ValueError('Empty or oversized volume.')
    def rank(remaining):
        for i,n in enumerate(hist):
            remaining-=n
            if remaining<=0:return i
    median=(rank((total+1)//2)+rank(total//2+1))/2
    return dict(histogram=hist,voxels=total,nonzero=total-hist[0],median=median,p95=rank(math.ceil(.95*total)),
                mean=round(sum(i*n for i,n in enumerate(hist))/total,5))

def run(kind,p,out):
    import numpy as np
    validate(kind,p)
    digest=sha256()
    hist=np.zeros(256,dtype=np.int64)
    count=p['x']*p['y']*p['z']
    with Path(p['volume']).open('rb') as f:
        while block:=f.read(524288):
            digest.update(block)
            hist+=np.bincount(np.frombuffer(block,dtype='u1'),minlength=256)
            if hist.sum()>count:raise ValueError('Input grew during measurement.')
            print(f'PROGRESS {int(hist.sum()*95/count)} Reading voxels',flush=True)
    if hist.sum()!=count or (p.get('digest') and p['digest']!=digest.hexdigest()):
        raise ValueError('The volume changed. Select the original input.')
    data=stats(hist.tolist())
    data.update(digest=digest.hexdigest(),dims=[p[k] for k in 'xyz'],method='uint8-all-v1')
    (out/'volume-profile.json').write_text(json.dumps(data,allow_nan=False),encoding='utf8')
    with (out/'intensities.csv').open('w',newline='',encoding='utf8') as f:
        w=csv.writer(f)
        w.writerow(('display_value','voxel_count'))
        w.writerows(enumerate(data['histogram']))
    (out/'report.txt').write_text(f"All {count:,} voxels, including background. Median {data['median']}, 95th percentile {data['p95']}. "
        "These are rescaled 8-bit display values. Do not interpret as scanner measurements or disease markers.\n",encoding='utf8')
    print('PROGRESS 100 Saved histogram',flush=True)

def verify(result,p):
    if (result.get('digest')!=p['digest'] or result.get('method')!='uint8-all-v1' or
            result.get('dims')!=[p[k] for k in 'xyz'] or result.get('voxels')!=math.prod(result['dims'])):
        raise ValueError('Volume report identity mismatch.')
    values=stats(result['histogram'])
    if any(result.get(k)!=v for k,v in values.items()):raise ValueError('Inconsistent profile totals.')
    return values

def request(q,req):
    path=Path(req['file']).resolve()
    params=dict(volume=str(path),digest=req['digest'],**dict(zip('xyz',req['dims'],strict=True)))
    validate(KIND,params)
    if not params['digest']:raise ValueError('Checksum required.')
    db=q.HOME/'tasks.sqlite3'
    if db.exists():
        with sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=3) as c:
            c.row_factory=sqlite3.Row
            rows=c.execute('SELECT * FROM jobs WHERE kind=? ORDER BY created DESC',(KIND,))
            for row in rows:
                if json.loads(row['params'])!=params:continue
                if req['submit'] and row['state'] in ('Failed','Cancelled','Interrupted'):break
                reply=dict(id=row['id'],message=row['message'],progress=row['pct'],state=row['state'])
                if row['state']=='Complete':
                    report=q.folder(row)/'volume-profile.json'
                    reply['result']=verify(json.loads(report.read_bytes()),params)
                return reply
    if not req['submit']:return None
    if sha256(path.read_bytes()).hexdigest()!=params['digest']:raise ValueError('Study volume integrity error.')
    job=q.submit(dict(kind=KIND,params=params,target='local',hold=True,name='MRI display profile · '+req['id']))
    return dict(id=job['id'],state='Held',progress=0,message='Release this CPU task in Scheduler.')

if __name__=='__main__':
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import studio_queue
    try:
        print(json.dumps(request(studio_queue,json.load(sys.stdin))))
    except Exception as exc:
        print(str(exc),file=sys.stderr)
        raise SystemExit(1)
