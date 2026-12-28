"""Scheduler contract for masked, anchor-constrained loop ensembles."""
import csv
import json
from itertools import combinations
import math
from pathlib import Path
from statistics import median

from studio_variants import SIDE, encoded, number, sha

TASK='analysis_loops'
METHOD='anchored-loop-v1'
MULTI='anchored-loop-v2'
LONG='anchored-loop-v3'
CONSENSUS='consensus-v1'
BACKBONE={'N','CA','C','O'}


def specs():
    return [dict(id=TASK,title='Predict loop conformations',resource='cpu',env='main',
        description='Predict an observed loop between fixed anchors. Designer offers a long-loop search and optional consensus ranking across three or five independent seeds. Select a CDR there or reuse a saved plan and matching PDB.',
        fields=[
            dict(key='peptide',label='Parent structure',kind='peptide',default='',allowPdb=True,models=True,
                 options=[],help='Use the exact parent PDB from a Designer loop prediction.'),
            dict(key='batch',label='Loop plan JSON',kind='file',default='',
                 help='Use batch.json from the same frozen job. It specifies templates, starts per seed, seed, and optional repetitions and ranking.')])]


def settings(opts):
    keys={'sites','seed','attempts','keep'}
    guided=keys|{'method','repeats'}
    if not isinstance(opts,dict) or set(opts) not in (keys,guided,guided|{'ranking'}):
        raise ValueError('Expected loop sites, seed, attempt count and ensemble size.')
    for key,lo,hi in [('seed',0,2147483647),('attempts',16,4096),('keep',1,20)]:
        if type(opts[key])!=int or not lo<=opts[key]<=hi:
            raise ValueError(f'Choose an integer {key} between {lo} and {hi}.')
    if opts['keep']>opts['attempts']:
        raise ValueError('Cannot keep more models than attempts.')
    if 'method' in opts:
        if opts['method'] not in (MULTI,LONG) or type(opts['repeats'])!=int or opts['repeats'] not in (1,3,5):
            raise ValueError('Choose the supported loop method and 1, 3 or 5 seeds.')
        if opts['attempts']*opts['repeats']>4096:
            raise ValueError('Reduce starts per seed or repetitions to at most 4,096 total starts.')
        if 'ranking' in opts and (opts['ranking']!=CONSENSUS or opts['repeats']<3):
            raise ValueError('Consensus ranking requires three or five Guided or Long-loop seeds.')
    if not isinstance(opts['sites'],list) or not 2<=len(opts['sites'])<=18:
        raise ValueError('Select a loop of 2 to 18 residues.')
    prev=None
    for site in opts['sites']:
        if (not isinstance(site,dict) or set(site)!={'ri','atoms'} or type(site['ri'])!=int or
                not 1<=site['ri']<100000 or (prev is not None and prev+1!=site['ri']) or
                not isinstance(site['atoms'],list) or not 4<=len(site['atoms'])<=14):
            raise ValueError('Choose a contiguous internal loop with heavy atom templates.')
        prev=site['ri']
        names=set()
        for atom in site['atoms']:
            if (not isinstance(atom,dict) or set(atom)!={'name','element','x','y','z'} or
                    not isinstance(atom['name'],str) or not atom['name'] or atom['name'] in names or
                    atom['element']!=atom['name'][0] or
                    any(not number(atom[axis]) or abs(atom[axis])>=10000 for axis in 'xyz')):
                raise ValueError('Invalid atom in loop template.')
            names.add(atom['name'])
        if not BACKBONE<=names or names-BACKBONE not in SIDE.values():
            raise ValueError('Provide one complete standard heavy atom template per site.')
    return opts


def parent(raw,opts):
    """Verify identity and topology, without using the native loop as a geometric target."""
    start=opts['sites'][0]['ri']
    end=opts['sites'][-1]['ri']
    prev=None
    ri=-1
    records={}
    links=[]
    external=[]
    for line in raw.decode('utf8','replace').splitlines():
        record=line[:6].strip()
        if record in ('END','ENDMDL'):
            break
        if record=='TER':
            if start-1<=ri<=end:raise ValueError('The loop and anchors must be in one segment.')
            prev=None
        elif record in ('LINK','SSBOND','MODRES'):
            links.append(line)
        elif record=='CONECT':
            ids=[line[i:i+5].strip() for i in range(6,len(line),5)]
            if ids:external.extend((ids[0],i) for i in ids[1:] if i)
        elif record in ('ATOM','HETATM'):
            if len(line)<54:raise ValueError('Incomplete PDB atom.')
            key=(line[21:27],line[17:20],record)
            if key!=prev:
                ri+=1
                prev=key
            if start-1<=ri<=end+1:
                records.setdefault(ri,[]).append(line)
    if start-1 not in records or end+1 not in records:
        raise ValueError('Both fixed loop anchors must be present.')
    chain=records[start][0][21]
    span=set()
    serials={}
    anchors=[]
    for i,atoms in records.items():
        res=atoms[0][17:20]
        addr=atoms[0][21:27]
        if addr in span or addr[0]!=chain or res not in SIDE or atoms[0][:6]!='ATOM  ':
            raise ValueError('Require one continuous chain of standard amino acids.')
        span.add(addr)
        names={}
        moving=start<=i<=end
        for line in atoms:
            name=line[12:16].strip()
            if (not name or name in names or line[16].strip() or float(line[54:60].strip() or 1)<=0 or
                    (line[76:78].strip() or name[0])!=name[0]):
                raise ValueError('Resolve missing, alternate or unoccupied loop or anchor atoms.')
            names[name]=line
            if moving:
                serials[line[6:11].strip()]=i
        if not BACKBONE<=names.keys():
            raise ValueError('Loop and anchor backbones require N, CA, C and O.')
        if moving:
            planned={a['name'] for a in opts['sites'][i-start]['atoms']}
            if planned!=BACKBONE|SIDE[res] or names.keys()!=planned:
                raise ValueError('Expected complete, matching heavy atoms with no hydrogens in the loop.')
        else:
            anchors.append({k:[float(v[j:j+8]) for j in (30,38,46)] for k,v in names.items() if k in BACKBONE})
    mobile={records[i][0][21:27] for i in range(start,end+1)}
    for line in links:
        if line.startswith('SSBOND'):
            ends=[line[15]+line[17:22],line[29]+line[31:36]]
        elif line.startswith('MODRES'):
            ends=[line[16]+line[18:23]]
        else:
            ends=[line[21:27],line[51:57]]
        if mobile.intersection(ends):
            raise ValueError('Resolve modified or externally linked residues before remodeling.')
    if any((i in serials or j in serials) and serials.get(i)!=serials.get(j) for i,j in external):
        raise ValueError('Resolve explicit cross-residue links before remodeling.')
    return anchors


def inputs(kind,p):
    source,plan=Path(p['peptide']),Path(p['batch'])
    if kind!=TASK or not 0<source.stat().st_size<=12000000 or not 0<plan.stat().st_size<=100000:
        raise ValueError('Choose a PDB up to 12 MB and a loop plan up to 100 kB.')
    raw=source.read_bytes()
    batch=json.loads(plan.read_bytes())
    if not isinstance(batch,dict) or set(batch)!={'digest','settings'} or batch['digest']!=sha(raw):
        raise ValueError('Choose the exact parent PDB used to create the loop plan.')
    opts=settings(batch['settings'])
    parent(raw,opts)
    return raw,opts


def validate(kind,p):
    inputs(kind,p)


def verify(blob,manifest,parent_raw=None):
    opts=settings(manifest['settings'])
    multiple=opts.get('method') in (MULTI,LONG)
    # 18 residues x 14 atoms x 20 models x (5 runs + the compatibility copy).
    if len(blob)>(4_000_000 if multiple else 2_000_000):
        raise ValueError('Unexpected loop result size.')
    data=json.loads(blob)
    keys={'method','units','digest','settings','models'}
    if multiple:keys.add('runs')
    if 'ranking' in opts:keys.add('ranking')
    if (not isinstance(data,dict) or set(data)!=keys or
            data['method']!=opts.get('method',METHOD) or data['units']!='angstrom' or data['digest']!=manifest['digest'] or
            encoded(data['settings'])!=encoded(opts) or not isinstance(data['models'],list) or
            not 1<=len(data['models'])<=opts['keep']):
        raise ValueError('Result does not match this parent or sampling plan.')
    anchors=None
    if parent_raw is not None:
        if sha(parent_raw)!=manifest['digest']:
            raise ValueError('The loop result belongs to a different parent.')
        anchors=parent(parent_raw,opts)
    if not multiple:
        _verify_models(data['models'],opts,anchors)
        return data
    runs=data['runs']
    if not isinstance(runs,list) or len(runs)!=opts['repeats']:
        raise ValueError('Missing or unexpected seed runs.')
    first=None
    for i,run in enumerate(runs):
        if (not isinstance(run,dict) or set(run)!={'seed','models','error'} or
                type(run['seed'])!=int or run['seed']!=_seed(opts,i) or
                not isinstance(run['models'],list) or len(run['models'])>opts['keep'] or
                not isinstance(run['error'],str) or len(run['error'])>180 or
                not run['error'].isprintable() or run['error']!=run['error'].strip() or
                bool(run['models'])==bool(run['error'])):
            raise ValueError('Invalid seed, model count or run status.')
        if run['error']:
            continue
        _verify_models(run['models'],opts,anchors)
        if first is None:first=run['models']
    if first is None or encoded(first)!=encoded(data['models']):
        raise ValueError('The default results must match the first successful seed.')
    if 'ranking' in opts:
        _verify_ranking(runs,data['ranking'])
    return data


def _verify_models(models,opts,anchors):
    previous=-math.inf
    traces=[]
    for model in models:
        if (not isinstance(model,dict) or set(model)!={'score','clashes','closure','sites'} or
                not number(model['score']) or model['score']<max(0,previous) or
                type(model['clashes'])!=int or model['clashes']<0 or
                not number(model['closure']) or not 0<=model['closure']<=0.040001 or
                not isinstance(model['sites'],list) or len(model['sites'])!=len(opts['sites'])):
            raise ValueError('Invalid rank, geometry or loop result.')
        previous=model['score']
        carbon=anchors[0]['C'] if anchors else None
        trace=[]
        for site,template in zip(model['sites'],opts['sites']):
            if (not isinstance(site,dict) or set(site)!={'ri','positions'} or type(site['ri'])!=int or
                    site['ri']!=template['ri'] or not isinstance(site['positions'],dict) or
                    set(site['positions'])!={a['name'] for a in template['atoms']}):
                raise ValueError('Model sites or atoms differ from this loop.')
            xyz=site['positions']
            for v in xyz.values():
                if (not isinstance(v,list) or len(v)!=3 or
                        any(not number(c) or not -999.999<=c<=9999.999 for c in v)):
                    raise ValueError('Invalid loop coordinate.')
            if ((carbon is not None and not 1.26<=math.dist(carbon,xyz['N'])<=1.40) or
                    not 1.40<=math.dist(xyz['N'],xyz['CA'])<=1.52 or
                    not 1.46<=math.dist(xyz['CA'],xyz['C'])<=1.59 or
                    not 1.17<=math.dist(xyz['C'],xyz['O'])<=1.29):
                raise ValueError('Broken peptide backbone in predicted model.')
            # This model preserves every internal distance within the rigid
            # side chain (including CA), even when rotating chi1.
            rigid={a['name']:[a[k] for k in 'xyz'] for a in template['atoms']
                   if a['name'] not in ('N','C','O')}
            for a,b in combinations(rigid,2):
                if abs(math.dist(xyz[a],xyz[b])-math.dist(rigid[a],rigid[b]))>.01:
                    raise ValueError('Distorted side chain in predicted model.')
            carbon=xyz['C']
            trace.append(xyz['CA'])
        if anchors and not 1.26<=math.dist(carbon,anchors[1]['N'])<=1.40:
            raise ValueError('Loop does not meet its fixed anchor.')
        for other in traces:
            if sum(math.dist(a,b)**2 for a,b in zip(trace,other))<.24999*len(trace):
                raise ValueError('Duplicate backbone in loop ensemble.')
        traces.append(trace)


def _seed(opts,i):
    return (opts['seed']+i)%(2**31)


def _rms(a,b):
    """C-alpha displacement in the shared anchor frame, without a loop fit."""
    return math.sqrt(sum(math.dist(i['positions']['CA'],j['positions']['CA'])**2
                         for i,j in zip(a['sites'],b['sites']))/len(a['sites']))


def _verify_ranking(runs,ranking):
    """Validate references and distance summaries without running the ranker again."""
    successful={r['seed']:r['models'] for r in runs if r['models']}
    expected={(seed,i) for seed,models in successful.items() for i in range(1,len(models)+1)}
    count=len(expected) if len(successful)>=2 else 0
    if not isinstance(ranking,list) or len(ranking)!=count:
        raise ValueError('Expected exactly one consensus entry per candidate when two or more seeds succeeded.')
    previous=None
    for item in ranking:
        if (not isinstance(item,dict) or set(item)!={'seed','rank','score','support','distance'} or
                any(type(item[k])!=int for k in ('seed','rank','support')) or
                any(not number(item[k]) or item[k]<0 for k in ('score','distance'))):
            raise ValueError('Invalid consensus entry.')
        key=(item['seed'],item['rank'])
        order=(item['score'],*key)
        if key not in expected or (previous is not None and order<previous):
            raise ValueError('Unknown, repeated or out-of-order consensus candidate.')
        expected.remove(key)
        previous=order
        seed,index=key
        candidate=successful[seed][index-1]
        nearest=[min(_rms(candidate,model) for model in models)
                 for other,models in successful.items() if other!=seed]
        distance=math.sqrt(sum(d*d for d in nearest)/len(nearest))
        if (not math.isclose(item['distance'],distance,abs_tol=1e-8,rel_tol=1e-9) or
                item['support']!=sum(d<=2.0 for d in nearest)):
            raise ValueError('Consensus distances or support do not match the returned coordinates.')


def _reports(out,opts,digest,runs,ranking=None):
    winners=[r['models'][0] for r in runs if r['models']]
    spread=[_rms(a,b) for a,b in combinations(winners,2)]
    lines=[f"{len(winners)} of {len(runs)} seeds returned models, {opts['attempts']} starts per seed.",
           f"Fixed anchors, {len(opts['sites'])} mobile residues. Coordinates and distances in angstroms."]
    if spread:
        rms=math.sqrt(sum(d*d for d in spread)/len(spread))
        lines.append(f"Rank-1 CA seed spread (RMS over all pairs) is {rms:.3f} A.")
        lines.append(f"Pairwise rank-1 CA RMSD in the fixed frame across {len(spread)} pairs of successful seeds "
                     f"has median {median(spread):.3f} A and range {min(spread):.3f} to {max(spread):.3f} A.")
    else:
        lines.append('At least two successful seeds are needed to measure between-seed spread.')
    lines.append('Spread measures repeatability only. It cannot establish experimental accuracy or binding affinity.')
    columns=[]
    extra={}
    if 'ranking' in opts:
        columns=['ranking_method','consensus_rank','consensus_score','other_seeds_within_2A',
                 'other_successful_seeds','nearest_per_seed_CA_RMS_A']
        if ranking:
            top=ranking[0]
            lines.append(f"Consensus first choice is seed {top['seed']}, model {top['rank']} "
                         f"with score {top['score']:.4f}. {top['support']} of {len(winners)-1} other "
                         f"successful seeds have a candidate within 2 A. Nearest-per-seed CA RMS is {top['distance']:.3f} A.")
            lines.append("Lower consensus scores are preferred within this job. "
                         "Original geometry ranks are preserved. Sort loops.csv by consensus_rank for the pooled order.")
            for i,entry in enumerate(ranking,1):
                extra[entry['seed'],entry['rank']]=[CONSENSUS,i,entry['score'],entry['support'],
                                                   len(winners)-1,entry['distance']]
        else:
            lines.append('Consensus unavailable. At least two successful seeds are required.')
    blank=[CONSENSUS]+['']*(len(columns)-1) if columns else []
    with (out/'loops.csv').open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f)
        w.writerow(['rank','geometry_score','closure_A','clash_pairs','start_index','end_index',
                    'seed','attempts','requested_models','parent_sha256','method','repeats',
                    'run_status','CA_RMSD_to_first_successful_rank1_A','failure_reason']+columns)
        for run in runs:
            common=[opts['sites'][0]['ri'],opts['sites'][-1]['ri'],run['seed'],opts['attempts'],
                    opts['keep'],digest,opts['method'],opts['repeats']]
            if run['error']:
                lines.append(f"Seed {run['seed']} failed. {run['error']}")
                w.writerow(['']*4+common+['Failed','','Failed. '+run['error']]+blank)
                continue
            top=run['models'][0]
            lines.append(f"Seed {run['seed']} retained {len(run['models'])} models. "
                         f"Rank 1 has {top['clashes']} clashes, closure {top['closure']:.4f} A, "
                         f"CA RMSD to the first successful rank 1 of {_rms(top,winners[0]):.3f} A.")
            for rank,r in enumerate(run['models'],1):
                w.writerow([rank,r['score'],r['closure'],r['clashes']]+common+
                           ['Complete',_rms(r,winners[0]),'']+extra.get((run['seed'],rank),blank))
    (out/'report.txt').write_text('\n'.join(lines)+'\n',encoding='utf8')


def _repeat(raw,opts,out,predict,progress):
    runs=[]
    count=opts['repeats']
    digest=sha(raw)
    # Consensus is a read-only pass on the exact same Guided candidate pool.
    plan={k:v for k,v in opts.items() if k!='ranking'}
    weight=92 if 'ranking' in opts else 98
    for i in range(count):
        seed=_seed(opts,i)
        def update(pct,message):
            progress(1+int((i+max(0,min(100,pct))/100)*weight/count),
                     f'Seed {i+1}/{count} ({seed}) · {message}')
        update(0,'Starting backbone search')
        try:
            models=predict(raw,dict(plan,seed=seed),update)
            if not models:raise ValueError('No models returned.')
        except ValueError as exc:
            # An individual geometric search may fail to close. Contract violations
            # and unexpected worker errors must fail the entire job.
            message=' '.join(''.join(c if c.isprintable() else ' ' for c in str(exc)).split())[:180].strip()
            runs.append(dict(seed=seed,models=[],error=message or 'No models returned.'))
        else:
            runs.append(dict(seed=seed,models=models,error=''))
    first=next((r['models'] for r in runs if r['models']),None)
    if not first:
        _reports(out,opts,digest,runs)
        # A packaged worker snapshots completed files on progress lines.
        # Publish the failure reports before its exception handler takes over.
        progress(99,'No seed returned a model. Failure reports saved.')
        raise ValueError(f"All {count} loop searches failed. "+runs[0]['error'])
    data=dict(method=opts['method'],units='angstrom',digest=digest,settings=opts,models=first,runs=runs)
    if 'ranking' in opts:
        if sum(bool(r['models']) for r in runs)>=2:
            progress(94,'Ranking retained models across successful seeds')
            import studio_loop_rank
            data['ranking']=studio_loop_rank.rank(raw,opts,runs)
        else:
            data['ranking']=[]
        progress(98,'Verifying consensus and original seed results')
    result=encoded(data)
    verify(result,dict(digest=digest,settings=opts),raw)
    _reports(out,opts,digest,runs,data.get('ranking'))
    (out/'design-result.json').write_bytes(result)
    progress(100,f"Loop ensembles saved · {sum(bool(r['models']) for r in runs)}/{count} seeds succeeded")


def run(kind,p,out):
    import studio_loop_model as engine
    raw,opts=inputs(kind,p)
    def progress(pct,message):
        print(f'PROGRESS {pct} {message}',flush=True)
    progress(1,'Reading frozen parent and masking the selected loop')
    if opts.get('method') in (MULTI,LONG):
        version='LONG_METHOD' if opts['method']==LONG else 'MULTI_METHOD'
        if getattr(engine,version,None)!=opts['method']:
            raise ValueError('Install the matching loop prediction worker for this method.')
        return _repeat(raw,opts,out,engine.predict,progress)
    models=engine.predict(raw,opts,progress)
    digest=sha(raw)
    result=encoded(dict(method=METHOD,units='angstrom',digest=digest,settings=opts,models=models))
    verify(result,dict(digest=digest,settings=opts),raw)
    (out/'design-result.json').write_bytes(result)
    with (out/'loops.csv').open('w',encoding='utf8',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['rank','geometry_score','closure_A','clash_pairs','start_index','end_index',
                         'seed','attempts','requested_models','parent_sha256'])
        for rank,r in enumerate(models,1):
            writer.writerow([rank,r['score'],r['closure'],r['clashes'],opts['sites'][0]['ri'],
                             opts['sites'][-1]['ri'],opts['seed'],opts['attempts'],opts['keep'],digest])
    (out/'report.txt').write_text(
        f"Retained {len(models)} of {opts['keep']} requested loop models from {opts['attempts']} trials.\n"
        f"Fixed anchors, {len(opts['sites'])} modeled residues, seed {opts['seed']}.\n"
        "Ranked by geometric and steric penalties. Lower scores are preferred within this ensemble.\n"
        "Coordinates in design-result.json use angstroms and zero-based parent residue indices.\n"
        "These are candidate conformations. Neither the scores nor closure errors estimate binding affinity or experimental accuracy.\n",
        encoding='utf8')
    progress(100,'Loop ensemble saved')
