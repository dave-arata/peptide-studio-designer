"""Paired ligand ranking. All poses locked before scoring."""
import gzip
import json
import math
from pathlib import Path
import studio_recovery as old
from studio_recovery import require, sha, encode, atomic
from studio_docking_audit import diagnose

ROOT=Path(__file__).resolve().parent
STUDY=ROOT/'flex-study'
KIND='analysis_flex_validation'
LABEL='Four new receptors and two prior controls'
PANEL='c58e0570a3fb17f4fcdfa5686a7dc414da902b909c810656fed49433e0a729fb'
ARMS=('rigid','reranked','flexible')
CONTROLS=('1STP','2DRI')


def specs():
    return [dict(id=KIND,title='Receptor flexibility and pose ranking',resource='cpu',env='main',
        description='Compare three ranking methods on the same ligand placements with four independent receptors and two prior controls.',
        fields=[dict(key='protocol',label='Study',kind='choice',default=LABEL,options=[LABEL],
        help='Local CPU. All planned seeds, including failures. No user data.')],presets=[])]


def protocol():
    raw=(STUDY/'panel.json').read_bytes().replace(b'\r\n',b'\n')
    require(sha(raw)==PANEL,'Validation manifest changed.')
    p=json.loads(raw)
    prior=old.plan()
    rows=[dict(c,seeds=p['seeds']) for c in p['cases']]
    rows.extend(dict(c,split='control',seeds=prior['seeds']) for c in prior['cases'] if c['code'] in CONTROLS)
    return p,rows


def validate(kind,p):
    require(kind==KIND and p==dict(protocol=LABEL))
    protocol()


def material(p,answers=False):
    key='answers' if answers else 'inputs'
    name='references' if answers else 'inputs'
    raw=gzip.decompress((STUDY/(name+'.json.gz')).read_bytes())
    require(sha(raw)==p[key],'Unexpected study data.')
    data=json.loads(raw)
    require(set(data)=={c['code'] for c in p['cases']})
    previous=old.dataset(old.plan(),answers)
    data.update({c:previous[c] for c in CONTROLS})
    return data


def methods():
    return {name:sha((ROOT/name).read_bytes().replace(b'\r\n',b'\n')) for name in
        ('studio_ligand_audit.py','studio_flex_rank.py')}


def independence(p,data):
    prior=old.plan()
    earlier=old.dataset(prior)
    seen={x for c in prior['cases'] for x in [c['code'],*c['inputs']]}
    groups={c['group'] for c in prior['cases']}
    def seq(row):
        return tuple(k for k,_ in old.trace(row['pdb'],'A'))
    chains=[seq(earlier[c['code']]) for c in prior['cases'] if c['track']=='ligand']
    identities={}
    for c in p['cases']:
        code=c['code']
        require(c['group'] and c['group'] not in groups and not seen.intersection([code,*c['inputs']]),'Reused scaffold or structure.')
        q=seq(data[code])
        best=max(len(old.alignment(q,k))/min(len(q),len(k)) for k in chains)
        require(best<.90,'Reused receptor.')
        identities[code]=round(best,5)
        groups.add(c['group'])
        seen.update([code,*c['inputs']])
        chains.append(q)
    return identities


def seal_search(p,rows,data,out):
    from studio_flex_rank import compare
    manifest=dict(panel=PANEL,methods=methods(),similarities=independence(p,data),files={})
    for c in rows:
        code=c['code']
        for seed in c['seeds']:
            name=f'{code}-{seed}.json.gz'
            print('PROGRESS',2+int(81*len(manifest['files'])/18),code,seed,'paired search and ranking',flush=True)
            try:
                trials=compare(data[code],seed)
                require(set(trials)==set(ARMS))
                original=trials['rigid']['trials']
                for a in ARMS:
                    items=trials[a]['trials']
                    require(len(items)==p['samples'] and all(t['rotation']==b['rotation'] and t['translation']==b['translation']
                        and t['id']==b['id'] and math.isfinite(t['score']) for t,b in zip(items,original)))
                raw=encode(trials)
            except (ValueError,ArithmeticError,RuntimeError) as e:
                raw=encode(dict(failure=type(e).__name__+' during paired prediction'))
            atomic(out/name,gzip.compress(raw,compresslevel=2,mtime=0))
            manifest['files'][name]=sha(raw)
    raw=encode(manifest)
    atomic(out/'predictions.json',raw)
    return sha(raw)


def evaluate(p,rows,data,out,digest):
    raw=(out/'predictions.json').read_bytes()
    require(sha(raw)==digest,'Changed predictions manifest.')
    saved=json.loads(raw)
    require(saved['methods']==methods() and saved['panel']==PANEL and len(saved['files'])==18)
    targets=material(p,True)
    results=[]
    for c in rows:
        code=c['code']
        measure,limit,n,atoms=old.metric(data[code],targets[code])
        attempts=[]
        for seed in c['seeds']:
            name=f'{code}-{seed}.json.gz'
            raw=gzip.decompress((out/name).read_bytes())
            require(sha(raw)==saved['files'][name],'Changed prediction file.')
            trials=json.loads(raw)
            entry=dict(seed=seed,failure=trials.get('failure',''))
            if not entry['failure']:
                for a in ARMS:
                    search=trials[a]
                    info=diagnose(search,measure,p['samples'])
                    top=search['trials'][info['firstId']-1]
                    info['details']=top.get('details')
                    info['moved']=sum(bool(t.get('details',{}).get('moves')) for t in search['trials'])
                    entry[a]=info
            attempts.append(entry)
        results.append(dict(**c,attempts=attempts,transfer=limit,aligned=n,atoms=atoms))
    return dict(version=1,panel=PANEL,methods=saved['methods'],trialHash=digest,similarities=saved['similarities'],rows=results)


def verify(r):
    p,rows=protocol()
    require(r['version']==1 and r['panel']==PANEL and len(r['trialHash'])==64 and r['methods']==methods())
    require(len(rows)==len(r['rows']))
    for c,row in zip(rows,r['rows']):
        require(all(row[k]==v for k,v in c.items()) and [t['seed'] for t in row['attempts']]==c['seeds'])
        for record in row['attempts']:
            if record['failure']:
                require(set(record)=={'seed','failure'})
                continue
            for a in ARMS:
                d=record[a]
                picks=d['picks']
                require(d['sampled']==p['samples'] and 1<=len(picks)<=5 and d['first']==picks[0]['rmsd'] and d['firstId']==picks[0]['id'])
                require(d['bestSampled']==record['rigid']['bestSampled'] and d['near']==record['rigid']['near'])
                require(0<=d['bestSampled']<=d['bestReturned']==min(t['rmsd'] for t in picks) and 1<=d['bestRank']<=p['samples'])
                require(all(1<=t['id']<=p['samples'] and math.isfinite(t['rmsd']) and math.isfinite(t['score']) for t in picks))
                require(a=='flexible' or d['moved']==0)
    return r


def run(kind,params,out):
    validate(kind,params)
    p,rows=protocol()
    data=material(p)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    digest=seal_search(p,rows,data,out)
    print('PROGRESS 86 Evaluating locked predictions against reference coordinates',flush=True)
    result=verify(evaluate(p,rows,data,out,digest))
    atomic(out/'flex.json',encode(result))
    print('PROGRESS 100 All seeded attempts and controls recorded',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'flex.json').read_bytes()
    result=json.loads(raw)
    verify(result)
    require(result['trialHash']==sha((Path(out)/'predictions.json').read_bytes()))
    with q.db(True) as c:
        q.put(c,'flex_rank:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'flex_rank:'+key)
    require(r and expected,'Choose a completed, verified ranking study.')
    path=q.folder(r)/'flex.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected,'Docking report changed. Run the panel again.')
    report=json.loads(raw)
    verify(report)
    return dict(report=report,id=key,sha256=expected)
