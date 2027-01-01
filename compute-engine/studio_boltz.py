"""CPU, GPU, SSH and notebook jobs for paired structure prediction and pose agreement."""
import base64
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

from studio_recovery import require, sha, encode, atomic
import studio_boltz_panel as panel
import studio_boltz_cli as cli
from studio_boltz_worker import predict

ROOT=Path(__file__).resolve().parent
KIND='analysis_boltz'
DIRECT='Predict complex'
PANEL='Five-protein comparison'
RANK='Rank saved Vina poses'
CPU='CPU'
GPU='CUDA'
SSH='Linux CPU via SSH'
SSH_GPU='Linux GPU via SSH'
COLAB='Export Colab notebook'
IMPORT='Import Colab results'
CIF='Import Boltz-2 model'
CHAI='Import Chai-1 model'
PLATFORMS=(CPU,GPU,SSH,SSH_GPU,COLAB,IMPORT,CIF,CHAI)
AUTO='Standard on CPU, paired on GPU'
PAIR='With and without potentials'
ON='With potentials'
OFF='Without potentials'
LABEL='Boltz-2 prediction and pose ranking'
CLOUD=(COLAB,IMPORT)
BASE=Path(os.getenv('LOCALAPPDATA',Path.home()))/'Peptide Studio'/'Boltz'
REMOTE=BASE/'linux.json'


def specs():
    def choice(key,label,options,**kw):
        return dict(key=key,kind='choice',label=label,options=list(options),default=options[0],**kw)
    return [dict(id=KIND,title=LABEL,resource='gpu',env='dock',pausable=False,presets=[],
        description='Predict a protein and ligand together with Boltz-2. A saved Vina search is only needed to reorder docking poses.',
        fields=[choice('study','Task',[DIRECT,RANK,PANEL]),choice('platform','Prediction source',PLATFORMS,
            help='CPU and CUDA use a separate Python environment. SSH uses the configured Boltz host. Colab export creates a notebook without uploading data.'),
            dict(key='sequence',kind='text',label='Protein sequence',default='',maxLength=5000,when={'study':DIRECT},
                 help='One chain, 4–5000 standard amino acids in one-letter notation. No alignment or template is sent.'),
            dict(key='smiles',kind='text',label='Ligand SMILES',optional=True,default='',when={'study':DIRECT},
                 help='Enter one connected molecule or choose a ligand file below. Include stereochemistry and charge.'),
            dict(key='ligandFile',kind='file',label='Ligand file',optional=True,default='',when={'study':DIRECT},
                 help='One molecule in SDF, MOL or SMI format. Leave empty when using SMILES.'),
            dict(key='molBlock',kind='text',label='Embedded ligand',optional=True,default='',maxLength=128000,when={'study':DIRECT}),
            dict(key='referenceProtein',kind='file',label='Reference protein (optional)',optional=True,default='',when={'study':DIRECT},
                 help='Local comparison after prediction only. Supply one complete matching chain in a PDB file and its bound ligand.'),
            dict(key='referenceLigand',kind='file',label='Bound reference ligand (optional)',optional=True,default='',when={'study':DIRECT},
                 help='A single 3D SDF or MOL in the same coordinate frame as the reference protein.'),
            dict(key='planKey',kind='text',label='Evaluation receipt (optional)',optional=True,default='',maxLength=140,
                 when={'study':DIRECT},help='Filled by Evaluation plan for paired local comparisons. Leave blank for regular predictions.'),
            dict(key='job',kind='text',label='Designer docking task ID',default='',when={'study':RANK}),
            dict(key='chain',kind='text',label='Source protein chain',optional=True,default='',when={'study':[DIRECT,RANK]}),
            choice('physics','Physics potentials',[AUTO,ON,OFF,PAIR],when={'study':[DIRECT,RANK]}),
            dict(key='seed',kind='int',min=1,max=2147483647,label='Seed',default=149,when={'study':[DIRECT,RANK]}),
            dict(key='samples',kind='int',min=1,max=5,label='Predictions per setting',default=1,when={'study':[DIRECT,RANK]},
                 help='Keep the top confidence prediction before any comparison.'),
            dict(key='prediction',kind='file',default='',label='Downloaded results ZIP or selected mmCIF',
                 when={'platform':[IMPORT,CIF,CHAI]})])]


def python_for(platform):
    key='PEPTIDE_BOLTZ_'+('GPU' if platform==GPU else 'CPU')+'_PYTHON'
    return Path(os.environ.get(key,BASE/('gpu' if platform==GPU else 'cpu')/('Scripts/python.exe' if os.name=='nt' else 'bin/python')))


def identity(info):
    runner=sha((ROOT/'studio_boltz_cli.py').read_bytes().replace(b'\r\n',b'\n'))
    fields=[info[k] for k in ('sequenceSha256','smilesSha256','referenceInputs','rdkit','scaffoldSha256')]
    modules=('studio_boltz_profile.py','studio_boltz_worker.py','studio_boltz_direct.py','studio_boltz_rank.py','studio_boltz.py')
    implementation=[sha((ROOT/name).read_bytes().replace(b'\r\n',b'\n')) for name in modules]
    return dict(inputSha256=sha(encode(fields+[cli.ENGINE,cli.WEIGHT_SHA,runner,implementation])),
                release=cli.ENGINE,weights=cli.WEIGHT_SHA,runner=runner)


def preview(q,p):
    info=_preview(q,p)
    return dict(info,evaluation=identity(info))


def _preview(q,p):
    """Local RDKit checks use the docking environment even when Boltz is absent."""
    require(isinstance(p,dict),'Check the protein and ligand inputs.')
    exe=Path(q.PY['dock'])
    require(exe.is_file(),'The docking environment is missing. Install the docking package to validate the ligand.')
    if exe.samefile(sys.executable):
        import studio_boltz_direct as direct
        return direct.prepare(p)[0]
    body=encode(p)
    require(len(body)<=1_000_000,'The molecule request is too large.')
    proc=subprocess.run([str(exe),'-I','-B','-X','utf8',str(ROOT/'studio_boltz_direct.py')],
        input=body,capture_output=True,timeout=35,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    require(0<len(proc.stdout)<128_000,'The docking environment could not prepare this ligand.')
    info=json.loads(proc.stdout)
    require(proc.returncode==0 and 'error' not in info,info.get('error','Invalid ligand.'))
    return info


def preflight(provider):
    """Report local availability. Never invoke a model or contact a remote worker here."""
    cache=Path(os.environ.get('BOLTZ_CACHE',str(Path.home()/'.boltz'))).expanduser().resolve()
    exe=python_for(provider)
    installing=(exe.parent.parent/'.peptide-boltz-installing').exists()
    ready=exe.is_file() and not installing
    disk=ram=total=None
    issues=[]
    try:
        import psutil
        memory=psutil.virtual_memory()
        ram=round(memory.available/2**30,2)
        total=round(memory.total/2**30,2)
    except (OSError,ImportError):
        pass
    cached=False
    try:
        root=next(path for path in (cache,*cache.parents) if path.is_dir())
        disk=round(shutil.disk_usage(root).free/2**30,2)
        weights=cache/'boltz2_conf.ckpt'
        cached=weights.is_file() and weights.stat().st_size>0 and (cache/'mols').is_dir() and any((cache/'mols').iterdir())
    except (StopIteration,OSError):
        issues.append('The local cache location could not be checked.')
    if installing:
        issues.append('Boltz installation is incomplete. Finish setup-boltz.ps1 before launching this task.')
    elif not ready:
        issues.append('Boltz '+provider+' runtime is missing. Run setup-boltz.ps1 for this device or choose another source.')
    available=disk is None or disk>=(.25 if cached else 10)
    if not available:
        issues.append('Insufficient estimated cache space. Choose a larger BOLTZ_CACHE or install the offline weights.')
    if not cached:
        issues.append('First inference may download model weights and molecule data. Reserve about 10 GiB.')
    if ram is not None and ram<4:
        issues.append('Less than 4 GiB of RAM currently available. A large prediction may fail.')
    return dict(ready=ready and available,cache=str(cache),diskGiB=disk,ramGiB=ram,totalRamGiB=total,
                cached=cached,downloadGiB=0 if cached else 10,issues=issues)


def check_plan(p,info):
    key=p.get('planKey','')
    if not key:
        return
    require(p['study']==DIRECT and p['platform'] in (CPU,GPU) and p['physics']==PAIR
            and p['samples']==1 and info['referenceInputs'] and not info['warnings'],
            'Planned tasks need both physics settings, one sample and a fully specified local reference.')
    require(isinstance(key,str) and re.fullmatch('[a-f0-9]{64}[.][0-9]{2}[.][a-f0-9]{64}',key)
            and key.split('.')[2]==identity(info)['inputSha256'],
            'Planned input, reference or runtime changed. Review the evaluation plan.')


def validate(kind,p):
    require(kind==KIND and p.get('study') in (DIRECT,PANEL,RANK) and p.get('platform') in PLATFORMS,
            'Select a Boltz study and inference source.')
    provider=p['platform']
    if p['physics']==AUTO:
        p['physics']=ON if p['study']==DIRECT else OFF if p['study']==RANK and provider in (CPU,SSH) else PAIR
    require(type(p['samples']) is int and type(p['seed']) is int,'Seed and sample count must be integers.')
    if p['study'] in (DIRECT,RANK):
        if p['study']==RANK:
            require(re.fullmatch('[0-9a-f]{32}',p['job']) and re.fullmatch('[A-Za-z0-9]?',p['chain']),
                    'Choose a completed Designer docking task and a single receptor chain.')
        else:
            import studio_queue as q
            info=preview(q,p)
            check_plan(p,info)
            # Freeze the exact graph in the job. A later edit to the input file
            # cannot silently change the molecule on release or retry.
            p.update(smiles=info['smiles'],sequence=info['sequence'],molBlock='',ligandFile='')
        require(p['physics'] in (PAIR,ON,OFF) and type(p['samples']) is int and 1<=p['samples']<=5
                and type(p['seed']) is int and 1<=p['seed']<=2147483647,'Check sampling options.')
    else:
        require(provider not in (CIF,CHAI),'Import a complete paired validation ZIP, not a single model.')
        require(p['physics']==PAIR and p['seed']==149 and p['samples']==1,'Frozen sampling budget changed.')
        panel.protocol()
    if provider in (CPU,GPU):
        require(python_for(provider).is_file(),'Boltz '+provider+' runtime unavailable. Run setup-boltz.ps1 for that device or export the Colab notebook.')
        if p['study']==DIRECT:
            checks=preflight(provider)
            require(checks['ready'],' '.join(checks['issues']))
            if p.get('planKey'):
                require(checks['cached'],'Stage the matching local weights and molecule cache before paired evaluation.')
    if provider in (SSH,SSH_GPU):
        require(REMOTE.is_file(),'Configure a verified Linux host in Boltz/linux.json first.')
    if provider in (IMPORT,CIF,CHAI):
        f=Path(p['prediction'])
        require(f.is_file() and not f.is_symlink() and f.suffix.lower() in (('.zip',) if provider==IMPORT else ('.cif','.mmcif'))
                and 0<f.stat().st_size<90000000,'Select an existing model CIF or the matching Colab ZIP.')


def ssh_args():
    cfg=json.loads(REMOTE.read_bytes())
    host=cfg['host']
    require(re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*',host),'Invalid SSH host.')
    key,known=Path(cfg['key']),Path(cfg['knownHosts'])
    require(key.is_file() and known.is_file() and key.is_absolute() and known.is_absolute(),'Missing host key or client key.')
    port=cfg.get('port',22)
    require(type(port)==int and 1<=port<=65535,'Invalid port.')
    binary=shutil.which('ssh')
    require(binary,'Install OpenSSH Client for this backend.')
    argv=[binary,'-T','-F','none','-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes',
          '-o','ConnectTimeout=15','-o','ServerAliveInterval=30','-o','UserKnownHostsFile="'+known.as_posix()+'"',
          '-i',str(key),'-p',str(port),host]
    return argv


def ssh_predict(data,arm,p):
    argv=ssh_args()+['cd ~/PeptideStudio/boltz-034 && exec runtime/bin/python -I -B studio_boltz_worker.py --serve']
    body=dict(input=base64.b64encode(data).decode(),seed=p['seed'],samples=p['samples'],arm=arm,
              cli=sha((ROOT/'studio_boltz_cli.py').read_bytes().replace(b'\r\n',b'\n')),
              backend='gpu' if p['platform']==SSH_GPU else 'cpu')
    proc=subprocess.run(argv,input=encode(body),capture_output=True,timeout=43300,
                        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if proc.returncode:
        why=proc.stderr.decode('utf8','replace').strip().splitlines()
        raise RuntimeError('Linux inference failed. '+(why[-1][:240] if why else 'Check the SSH host and prediction log.'))
    require(0<len(proc.stdout)<=panel.LIMIT,'Invalid response from Boltz worker.')
    return proc.stdout


def calculate(sources,arms,p,out):
    provider=p['platform']
    if provider==IMPORT:
        import studio_boltz_colab as colab
        return colab.load(Path(p['prediction']),sources,arms,p['seed'],p['samples']),{}
    if provider in (CIF,CHAI):
        with Path(p['prediction']).open('rb') as f:
            data=f.read(panel.LIMIT+1)
        require(0<len(data)<=panel.LIMIT,'File too large.')
        return {(next(iter(sources)),'imported'):data},{}
    predictions,issues={},{}
    total=len(sources)*len(arms)
    for name,raw in sources.items():
        source=out/(name+'.yaml')
        atomic(source,raw)
        for arm in arms:
            tag=name+'_'+arm
            print('PROGRESS',4+int(84*len(predictions)/total),tag,'· predicting with',provider,flush=True)
            try:
                if provider in (SSH,SSH_GPU):
                    data=ssh_predict(raw,arm,p)
                else:
                    offline=p['study']==DIRECT and preflight(provider)['cached']
                    runner=ROOT/'studio_boltz_cli.py'
                    if p.get('planKey'):
                        require(offline,'The paired model cache is missing.')
                        runner=ROOT/'studio_boltz_profile.py'
                        (out/(tag+'.profile.json')).unlink(missing_ok=True)
                    data=predict(python_for(provider),runner,source,out/tag,arm,
                                 p['seed'],p['samples'],'gpu' if provider==GPU else 'cpu',out/(tag+'.log'),offline)
                require(type(data) is bytes and 0<len(data)<=panel.LIMIT,'Invalid model size.')
                predictions[name,arm]=data
            except (ValueError,RuntimeError,OSError,subprocess.SubprocessError) as e:
                issues[tag]=str(e)[:300]
                predictions[name,arm]=None
                print('Prediction failed',tag,issues[tag],flush=True)
    if not any(predictions.values()):
        raise RuntimeError('No predictions. '+next(iter(issues.values()),'Check the runtime.'))
    return predictions,issues


def _confidence(out,tag):
    """Only report the top-ranked model confidence if supplied by this local run."""
    files=list((out/tag).glob('boltz_results_*/predictions/*/confidence_complex_model_0.json'))
    if len(files)==1 and files[0].stat().st_size<1_000_000:
        try:
            value=json.loads(files[0].read_bytes())['confidence_score']
            if type(value) in (int,float) and 0<=value<=1:return value
        except (ValueError,TypeError,KeyError,OSError):
            pass
    return None


def analyze(q,p,inputs,arms,blobs,out,issues,prepared=None,elapsed=None):
    require(set(blobs)=={(name,arm) for name in inputs for arm in arms},'Incomplete prediction ledger.')
    records={}
    for (name,arm),raw in blobs.items():
        tag=name+'_'+arm
        if raw is not None:
            require(type(raw) is bytes and 0<len(raw)<=panel.LIMIT,'Invalid predicted file.')
            atomic(out/(tag+'.cif'),raw)
        records[tag]=sha(raw) if raw else None
    run=dict(version=1,study=p['study'],platform=p['platform'],records=records,
             seed=p['seed'],samples=p['samples'],arms=list(arms),issues=issues,
             engine='Chai-1' if p['platform']==CHAI else 'Boltz-2',
             release=None if p['platform'] in (CIF,CHAI) else cli.ENGINE,
             inputs={k:sha(v) for k,v in inputs.items()})
    if p['study']==DIRECT:
        require(prepared is not None,'Missing direct prediction inputs.')
        imported=p['platform'] in (CIF,CHAI)
        run.update(physics=None if imported else p['physics'],elapsedSeconds=elapsed,
                   weightsRelease=None if imported else 'boltz2_conf.ckpt',
                   expectedWeightsSha256=None if imported else cli.WEIGHT_SHA,
                   runnerSha256=None if imported else sha((ROOT/'studio_boltz_cli.py').read_bytes().replace(b'\r\n',b'\n')),
                   alignment=None if imported else 'Single sequence, no MSA or templates',
                   referenceInputs=prepared[0]['referenceInputs'])
        if p.get('planKey'):
            check_plan(p,prepared[0])
            run['planKey']=p['planKey']
            run['resources']={}
            for arm in arms:
                profile=out/('complex_'+arm+'.profile.json')
                if profile.is_file() and not profile.is_symlink() and profile.stat().st_size<2048:
                    run['resources'][arm]=json.loads(profile.read_bytes())
        if imported:
            run.update(samples=None,seed=None)
    atomic(out/'locked.json',encode(run))
    print('PROGRESS 92 Predictions locked. Checking coordinates.',flush=True)
    if p['study']==PANEL:
        run['validation']=panel.evaluate(blobs)
    elif p['study']==DIRECT:
        import studio_boltz_direct as direct
        models={}
        for arm in arms:
            raw=blobs['complex',arm]
            if raw is None:continue
            tag='complex_'+arm
            try:
                confidence=_confidence(out,tag) if p['platform'] in (CPU,GPU) else None
                models[arm]=direct.review(prepared,raw,run['engine'],tag,confidence)
            except (ValueError,RuntimeError,IndexError,TypeError) as exc:
                issues[tag]=str(exc)[:300]
        require(models,'No usable prediction. '+next(iter(issues.values()),'Check model geometry.'))
        run['direct']=dict(prepared[0],models=models)
    else:
        import studio_boltz_rank as ranking
        ranks={}
        for arm in arms:
            raw=blobs['docking',arm]
            if raw is None:continue
            try:
                r=ranking.rank(q,p['job'],raw,p['chain'] or None,run['engine'])
                require(r['yamlSha256']==run['inputs']['docking'],'Docking job changed during prediction.')
                require(r['predictionSha256']==records['docking_'+arm])
                ranks[arm]=r
            except (ValueError,RuntimeError) as e:
                issues['docking_'+arm]=str(e)[:300]
        require(ranks,'No usable prediction. '+next(iter(issues.values()),'Check the atom map.'))
        run['rankings']=ranks
        run['job']=p['job']
    return run


def run(kind,p,out):
    import studio_queue as q
    validate(kind,p)
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=True)
    prepared=None
    if p['study']==DIRECT:
        import studio_boltz_direct as direct
        prepared=direct.prepare(p)
        check_plan(p,prepared[0])
        inputs={'complex':direct.source(prepared[0])}
        atomic(out/'complex.yaml',inputs['complex'])
    elif p['study']==PANEL:
        inputs={k:panel.input_bytes(k) for k in panel.CASES}
    else:
        import studio_boltz_rank
        inputs={'docking':studio_boltz_rank.prepare(q,p['job'],p['chain'] or None)['yaml'].encode()}
    arms={PAIR:panel.ARMS,ON:('potentials',),OFF:('plain',)}[p['physics']]
    if p['platform'] in (CIF,CHAI):arms=('imported',)
    if p['platform']==COLAB:
        import studio_boltz_colab as colab
        path=colab.export(out,inputs,arms,p['seed'],p['samples'])
        result=dict(version=1,study=p['study'],platform=COLAB,notebook=sha(Path(path).read_bytes()),
                    job=p.get('job',''),seed=p['seed'],samples=p['samples'],arms=list(arms))
        if prepared:
            result.update(physics=p['physics'],inputs={'complex':sha(inputs['complex'])})
    else:
        start=time.monotonic()
        blobs,errors=calculate(inputs,arms,p,out)
        result=analyze(q,p,inputs,arms,blobs,out,errors,prepared,round(time.monotonic()-start,3))
    atomic(out/'boltz.json',encode(result))
    print('PROGRESS 100', 'Colab notebook prepared. No upload.' if p['platform']==COLAB else 'Prediction review saved.',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'boltz.json').read_bytes()
    require(json.loads(raw)['version']==1)
    with q.db(True) as c:
        q.put(c,'boltz:'+key,sha(raw))


def reports(q,req):
    require(not req.get('live') and not req.get('rerank'),'Use Compute Scheduler for task progress.')
    if 'preview' in req:return preview(q,req['preview'])
    if 'plan' in req:
        plan=req['plan']
        require(isinstance(plan,str) and re.fullmatch('[0-9a-f]{64}',plan),'Invalid evaluation plan.')
        # Return attempts in submission order, including failures and retries.
        # The ordinary result path still verifies each report before use.
        with q.db() as c:
            rows=c.execute("SELECT id,created,state,params FROM jobs WHERE kind=? AND params LIKE ? ORDER BY created,seq LIMIT 513",
                           (KIND,'%'+plan+'.%')).fetchall()
        require(len(rows)<=512,'Too many matching tasks. Review the Scheduler records.')
        jobs=[]
        for row in rows:
            tag=json.loads(row['params']).get('planKey','')
            if tag.startswith(plan+'.'):
                jobs.append(dict(id=row['id'],created=row['created'],state=row['state'],key=tag))
        return dict(jobs=jobs)
    key=req.get('id')
    with q.db() as c:
        if not key:
            rows=c.execute(q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 120',(KIND,)).fetchall()
            docking=[]
            for item in c.execute("SELECT j.id,j.name,d.settings FROM designer_links d JOIN jobs j ON j.id=d.id WHERE j.state='Complete' AND d.tool='docking' ORDER BY j.updated DESC"):
                try:
                    settings=json.loads(item['settings'])
                    chains=settings['chains']
                    if type(chains) is list and chains and all(type(ch) is str for ch in chains):
                        docking.append(dict(id=item['id'],name=item['name'],chains=chains))
                except (TypeError,KeyError,ValueError):
                    continue
            return dict(docking=docking,host=REMOTE.is_file(),cpu=python_for(CPU).is_file(),gpu=python_for(GPU).is_file(),
                        preflight={platform:preflight(platform) for platform in (CPU,GPU)},
                        jobs=[dict(id=r['id'],name=r['name'],state=r['state'],progress=r['pct'],message=r['message'],
                                   job=json.loads(r['params']).get('job'),platform=json.loads(r['params'])['platform']) for r in rows])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'boltz:'+key)
    require(r and expected,'Select a completed Boltz task.')
    folder=q.folder(r)
    file=folder/'boltz.json'
    require(file.is_file() and file.resolve().is_relative_to(q.HOME.resolve()) and file.stat().st_size<5000000)
    raw=file.read_bytes()
    require(sha(raw)==expected,'Boltz report changed. Run the task again.')
    result=json.loads(raw)
    if result.get('notebook'):
        notebook=folder/'boltz.ipynb'
        require(notebook.is_file() and not notebook.is_symlink() and notebook.stat().st_size<=2000000 and
                sha(notebook.read_bytes())==result['notebook'],'Notebook changed since export.')
    tag=req.get('model')
    if tag:
        if result.get('direct'):
            require(any(item['tag']==tag for item in result['direct']['models'].values()),'The requested model failed geometry checks.')
        require(isinstance(tag,str) and isinstance(result.get('records'),dict) and result['records'].get(tag) and re.fullmatch('[a-zA-Z0-9_]+',tag))
        f=folder/(tag+'.cif')
        require(f.is_file() and not f.is_symlink() and f.resolve().parent==folder.resolve() and f.stat().st_size<=panel.LIMIT,'Prediction unavailable.')
        model=f.read_bytes()
        require(sha(model)==result['records'][tag],'Prediction changed.')
        return dict(model=model.decode('utf8'),sha256=sha(model))
    return dict(report=result,id=key,sha256=expected)


def command(argv=None):
    """Queue a direct calculation using exactly the same protocol as the desktop."""
    import argparse
    import studio_queue as q
    ap=argparse.ArgumentParser(description='Predict one complex in the local Peptide Studio queue.')
    ap.add_argument('--sequence',required=True,help='One protein sequence in one-letter notation')
    ligand=ap.add_mutually_exclusive_group(required=True)
    ligand.add_argument('--smiles',default='')
    ligand.add_argument('--ligand-file',dest='ligandFile',default='')
    ap.add_argument('--chain',default='')
    ap.add_argument('--reference-protein',dest='referenceProtein',default='')
    ap.add_argument('--reference-ligand',dest='referenceLigand',default='')
    ap.add_argument('--platform',choices=PLATFORMS,default=CPU)
    ap.add_argument('--prediction',default='',help='CIF or ZIP for import only')
    ap.add_argument('--seed',type=int,default=149)
    ap.add_argument('--samples',type=int,default=1)
    setting=ap.add_mutually_exclusive_group()
    setting.add_argument('--without-potentials',dest='physics',action='store_const',const=OFF)
    setting.add_argument('--paired',dest='physics',action='store_const',const=PAIR)
    ap.set_defaults(physics=ON)
    ap.add_argument('--hold',action='store_true',help='Save without launching')
    ap.add_argument('--preview',action='store_true',help='Only check local inputs, without submitting a task')
    values=vars(ap.parse_args(argv))
    hold=values.pop('hold')
    preview_only=values.pop('preview')
    values['study']=DIRECT
    if preview_only:
        info=preview(q,values)
        return dict(inputs=info,physics=values['physics'],platform=values['platform'],
                    preflight=preflight(values['platform']) if values['platform'] in (CPU,GPU) else None)
    return q.submit(dict(kind=KIND,params=values,target='local',name='Boltz-2 · Predict complex',hold=hold))


if __name__=='__main__':
    try:
        print(json.dumps(command(),allow_nan=False))
    except (OSError,ValueError,RuntimeError,subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
