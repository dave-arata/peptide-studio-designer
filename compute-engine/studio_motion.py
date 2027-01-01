"""Local analysis of archived dynamics. Reports remain available offline."""
import json
from pathlib import Path
import re
import studio_playback as playback
import studio_modes as modes
from studio_topology import sha

KIND = 'analysis_helicity'
LIMIT = 16*1024*1024


def specs():
    def number(key,label,default,lo,hi,help):
        return dict(key=key,kind='int',label=label,default=default,min=lo,max=hi,help=help)
    return [dict(id=KIND,title='Peptide helicity',resource='cpu',env='main',
                 description='Compare alpha-helical backbone geometry across production frames and replicas on the local CPU.',
                 fields=[
                     dict(key='parent',label='Completed Designer dynamics',kind='text',default='',
                          help='Choose a completed trajectory from this queue.'),
                     dict(key='runs',label='Replicas',kind='text',default='all',
                          help='Use all or a comma-separated list of replica numbers.'),
                     number('startPs','Start (ps)',0,0,10**9,'Inclusive production time. Zero begins at the first production sample.'),
                     number('endPs','End (ps)',0,0,10**9,'Inclusive production time. Zero uses the entire run.'),
                     number('every','Every Nth saved frame',1,1,10**6,'Apply to saved frames after filtering the start.')])]


def completed(q):
    import studio_link as link
    with q.db() as c:
        return c.execute(link.JOIN+"WHERE d.tool='dynamics' AND j.state='Complete' ORDER BY j.created DESC").fetchall()


def populate(result,q):
    form=next((f for f in result['types'] if f['id']==KIND),None)
    if form is None:
        return
    choices={r['id']:r['name']+' ['+r['id']+']' for r in completed(q)}
    form['fields'][0].update(kind='choice',options=list(choices.values()))
    saved=result.get('saved')
    if saved and saved['kind']==KIND:
        p=saved['params']
        p['parent']=choices.get(p.get('parent'),'')


def validate(kind,p):
    import studio_queue as q
    import studio_helicity as helix
    match=re.fullmatch(r'(?:.* \[([0-9a-f]{32})\]|([0-9a-f]{32}))',p['parent'])
    if kind!=KIND or not match:
        raise ValueError('Choose a completed trajectory.')
    p['parent']=match[1] or match[2]
    meta,lines,*_=playback._read_record(q,p['parent'])
    sites,_=helix.layout(lines)
    helix.plan(meta,sites,p)


def run(kind,p,out):
    import studio_queue as q
    import studio_helicity as helix
    if kind!=KIND:
        raise ValueError('Invalid motion task.')
    report=helix.calculate(q,p)
    raw=json.dumps(report,allow_nan=False,separators=(',',':')).encode()
    if len(raw)>LIMIT:
        raise ValueError('Use a smaller analysis window for a portable report.')
    tmp=Path(out)/'motion-report.tmp'
    tmp.write_bytes(raw)
    tmp.replace(Path(out)/modes.RESULT)
    print('PROGRESS 100 Saved helicity and frame states',flush=True)


def read(path):
    if path.stat().st_size>LIMIT:
        raise ValueError('Unexpected motion report size.')
    return path.read_bytes()


def seal(q,key,kind,params,out):
    """Bind the worker output to this exact task, separately from the report files."""
    raw=read(Path(out)/modes.RESULT)
    r=json.loads(raw)
    if kind==modes.KIND:
        modes.verify(r)
        if (r['digest']!=sha(Path(params['peptide']).read_bytes()) or
                any(r[k]!=params[k] for k in ('cutoff','count'))):
            raise ValueError('Normal-mode result differs from the queued structure or settings.')
    else:
        meta,*_=playback._read_record(q,params['parent'])
        runs=meta['replicas'] if params['runs']=='all' else list(map(int,params['runs'].split(',')))
        if (r['kind']!='helicity' or r['version']!=1 or r['digest']!=meta['digest'] or r['token']!=meta['token']
                or [a['replica'] for a in r['runs']]!=runs or r['stride']!=meta['stride']
                or any(r[k]!=params[k] for k in ('parent','every','startPs'))
                or r['endPs']!=(params['endPs'] or meta['production'])):
            raise ValueError('Helicity report differs from the selected trajectory or settings.')
    with q.db(True) as c:
        q.put(c,'motion:'+key,sha(raw))


def request(q,req):
    op=req.get('op')
    if op=='dynamics':
        records=[]
        for row in completed(q):
            try:
                meta,*_=playback._read_record(q,row['id'])
                records.append({k:meta[k] for k in ('id','name','token','replicas','production','stride')})
            except (ValueError,KeyError,OSError,TypeError,IndexError):
                continue
        return records
    if op=='list':
        with q.db() as c:
            rows=c.execute('SELECT id,name,kind,state,pct,message FROM jobs WHERE kind IN (?,?) ORDER BY created DESC',
                           (modes.KIND,KIND)).fetchall()
        return [dict(id=r['id'],name=r['name'],kind='modes' if r['kind']==modes.KIND else 'helicity',
                     state=r['state'],progress=r['pct'],message=r['message']) for r in rows]
    if op=='modes':
        import studio_pdb
        pdb=req.get('pdb')
        if not isinstance(pdb,str) or len(pdb)>12*1024*1024:
            raise ValueError('Choose a smaller PDB structure.')
        path=studio_pdb.store(pdb.encode(),'Motion')
        return q.submit(dict(kind=modes.KIND,target='local',receipt=True,
                             name='Normal modes · '+Path(path).stem.split('-')[-1],
                             params=dict(peptide=path,count=req.get('count'),cutoff=req.get('cutoff'))))

    key=req.get('id')
    if not isinstance(key,str) or not re.fullmatch(r'[a-f0-9]{32}',key):
        raise ValueError('Choose a Scheduler record.')
    if op=='helicity':
        meta,*_=playback._read_record(q,key)
        runs=req.get('runs')
        if (meta['token']!=req.get('token') or not isinstance(runs,list) or not 1<=len(runs)<=32 or
                any(type(i) is not int or i not in meta['replicas'] for i in runs) or len(set(runs))!=len(runs)):
            raise ValueError('Select replicas from the original trajectory.')
        p=dict(parent=key,runs=','.join(map(str,runs)),startPs=req.get('startPs'),endPs=req.get('endPs'),every=req.get('every'))
        return q.submit(dict(kind=KIND,params=p,target='local',receipt=True,name='Helicity · '+key[:10]))
    if op=='result':
        with q.db() as c:
            r=c.execute('SELECT * FROM jobs WHERE id=? AND state=? AND kind IN (?,?)',
                        (key,'Complete',modes.KIND,KIND)).fetchone()
            expected=q.setting(c,'motion:'+key)
        if not r or not expected:
            raise ValueError('Choose a completed motion analysis with a verified report.')
        raw=read(q.folder(r)/modes.RESULT)
        if sha(raw)!=expected:
            raise ValueError('The completed report changed. Run the analysis again.')
        return json.loads(raw)
    raise ValueError('Unknown motion report request.')
