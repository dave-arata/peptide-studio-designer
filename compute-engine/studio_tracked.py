"""Read local status files from independent workers. No dispatch, SSH or shell here."""
import json
import math
import re
import time
from pathlib import Path

FINAL={'Complete','Failed','Cancelled','Interrupted'}
STATES=FINAL|{'Running','Analyzing','Offline','Paused','Waiting'}
KEY=re.compile('[0-9a-f]{32}')
def ensure(ok):
    if not ok:raise ValueError('Invalid tracked computation record.')

def field(data,key,limit=200):
    value=data.get(key,'')
    ensure(type(value) is str and len(value)<=limit)
    return value.strip()

def read(q,identifier):
    ensure(type(identifier) is str and KEY.fullmatch(identifier))
    root=q.HOME/'tracked'
    f=root/(identifier+'.json')
    ensure(f.is_file() and not f.is_symlink() and not root.is_symlink()
           and f.resolve().parent==q.HOME.resolve()/'tracked' and f.stat().st_size<=2_000_000)
    def reject(_):
        raise ValueError('Nonfinite JSON')
    v=json.loads(f.read_bytes(),parse_constant=reject)
    ensure(type(v) is dict and v['version']==1 and v['id']==identifier)
    return v

def report(q,key,kind):
    ensure(type(key) is str and key.startswith('tracked:'))
    data=read(q,key[8:])
    ensure(data['kind']==kind and data['state']=='Complete' and type(data['report']) is dict)
    return dict(report=data['report'])

def entry(data,now):
    identity='tracked:'+data['id']
    name=field(data,'name')
    host=field(data,'host')
    kind=field(data,'kind')
    state=field(data,'state')
    resource=field(data,'device')
    ensure(state in STATES and name and host and host!='auto' and kind and resource in ('cpu','gpu'))
    pct=data['pct']
    stamp=data['updated']
    ensure(type(pct) in (int,float) and math.isfinite(pct) and 0<=pct<=100)
    ensure(type(stamp) in (int,float) and 0<stamp<=now+300)
    steps=data.get('steps',[])
    ensure(type(steps) is list and len(steps)<=1000 and all(type(s) is dict for s in steps))
    steps=[dict(label=field(s,'label'),state=field(s,'state',60),detail=field(s,'detail',300)) for s in steps]
    message=field(data,'message',2000)
    if state not in FINAL and now-stamp>150:
        state='Offline'
        message='No fresh update. Last reported progress is shown. '+message
    return dict(id=identity,kind=kind,name=name,title=field(data,'title') or 'External computation',
                state=state,pct=pct,updated=stamp,stamp=time.strftime('%b %d, %I:%M %p',time.localtime(stamp)),
                device=resource,assigned=host,target=host,tracked=True,steps=steps,message=message,
                completed=field(data,'completed'),hasReport=state=='Complete' and type(data.get('report')) is dict,
                eta=field(data,'eta'),rate=None,canMove=False,canEdit=False,canLog=False,canOpen=False,
                targets=[],pausable=False,idle=False,fastest=False,playable=False,designer=False)

def append(q,items,history):
    root=getattr(q,'HOME',None)
    if root is None or not (root/'tracked').is_dir():return
    now=time.time()
    tracked=[]
    for f in (root/'tracked').glob('*.json'):
        try:
            tracked.append(entry(read(q,f.stem),now))
        except (OSError,ValueError,TypeError,KeyError,OverflowError,RecursionError):
            continue
    tracked.sort(key=lambda t:t['updated'],reverse=True)
    items.extend(tracked)
    past=[dict(id='external-'+j['id'][8:],sourceId='job:'+j['id'],title=j['name'],taskType=j['title'],
               detail=j['message'],stamp=j['stamp'],state=j['state'],event=False,canOpen=False,
               tracked=True) for j in tracked if j['state'] in FINAL]
    history[0:0]=past

def overview(jobs,campaign,base,active):
    """An old campaign must not mask a current job on another device."""
    live=[j for j in jobs if j['state'] in active and not j.get('idle')]
    if not live:
        if any(x['state'] in active for x in campaign):return base
        live=[t for t in jobs if t.get('tracked') and t['state']=='Offline']
    if not live:
        latest=max((t for t in jobs if t['state'] in FINAL),key=lambda x:x['updated'],default=None)
        if not latest or not latest.get('tracked'):return base
        live=[latest]
    j=live[0]
    return dict(name=j['name'],percent=j['pct'],total=j.get('completed') or j['state'],
                remaining=j.get('eta') or j['state'],note=j.get('message',''))
