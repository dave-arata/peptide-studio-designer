"""CPU, GPU, SSH and notebook jobs for paired structure prediction and pose agreement."""
import base64
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

from studio_recovery import require, sha, encode, atomic
import studio_boltz_panel as panel
import studio_boltz_cli as cli
from studio_boltz_worker import predict

ROOT=Path(__file__).resolve().parent
KIND='analysis_boltz'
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
        description='Compare the same five public complexes with and without physics potentials, or rank an existing docking search. Requires a separate Boltz runtime for direct inference.',
        fields=[choice('study','Task',[PANEL,RANK]),choice('platform','Prediction source',PLATFORMS,
            help='CPU and CUDA use a separate Python environment. SSH uses the configured Boltz host. Colab export creates a notebook without uploading data.'),
            dict(key='job',kind='text',label='Designer docking task ID',default='',when={'study':RANK}),
            dict(key='chain',kind='text',label='Receptor chain',optional=True,default='',when={'study':RANK}),
            choice('physics','Physics potentials',[PAIR,ON,OFF],when={'study':RANK}),
            dict(key='seed',kind='int',min=1,max=2147483647,label='Seed',default=149,when={'study':RANK}),
            dict(key='samples',kind='int',min=1,max=5,label='Predictions per setting',default=1,when={'study':RANK},
                 help='Keep the top confidence prediction before any comparison.'),
            dict(key='prediction',kind='file',default='',label='Downloaded results ZIP or selected mmCIF',
                 when={'platform':[IMPORT,CIF,CHAI]})])]


def python_for(platform):
    key='PEPTIDE_BOLTZ_'+('GPU' if platform==GPU else 'CPU')+'_PYTHON'
    return Path(os.environ.get(key,BASE/('gpu' if platform==GPU else 'cpu')/('Scripts/python.exe' if os.name=='nt' else 'bin/python')))


def validate(kind,p):
    require(kind==KIND and p.get('study') in (PANEL,RANK) and p.get('platform') in PLATFORMS,
            'Select a Boltz study and inference source.')
    provider=p['platform']
    require(type(p['samples']) is int and type(p['seed']) is int,'Seed and sample count must be integers.')
    if p['study']==RANK:
        require(re.fullmatch('[0-9a-f]{32}',p['job']) and re.fullmatch('[A-Za-z0-9]?',p['chain']),
                'Choose a completed Designer docking task and a single receptor chain.')
        require(p['physics'] in (PAIR,ON,OFF) and type(p['samples']) is int and 1<=p['samples']<=5
                and type(p['seed']) is int and 1<=p['seed']<=2147483647,'Check sampling options.')
    else:
        require(provider not in (CIF,CHAI),'Import a complete paired validation ZIP, not a single model.')
        require(p['physics']==PAIR and p['seed']==149 and p['samples']==1,'Frozen sampling budget changed.')
        panel.protocol()
    if provider in (CPU,GPU):
        require(python_for(provider).is_file(),'Boltz '+provider+' runtime unavailable. Run setup-boltz.ps1 for that device or export the Colab notebook.')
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


def study_enabled():
    try:
        return json.loads(REMOTE.read_bytes()).get('study') is True
    except (ValueError, OSError):
        return False


def live(tag=None):
    require(study_enabled(),'A Linux study is not configured on this computer.')
    proc=subprocess.run(ssh_args()+['cd ~/PeptideStudio/boltz-034 && cat work/progress.json'],capture_output=True,
                        timeout=20,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    require(proc.returncode==0 and len(proc.stdout)<150000,'The Linux study is unavailable. Check the connection.')
    data=json.loads(proc.stdout)
    require(data['panel']==panel.PANEL and data['state'] in ('Running','Complete','Stopped','Evaluating'))
    tags={code+'_'+arm for code in panel.CASES for arm in panel.ARMS}
    require(type(data['records']) is dict and set(data['records'])<=tags and
            data['finished']==len(data['records']) and data['total']==len(tags))
    if data['state']=='Complete':
        require(data['finished']==data['total'] and data['validation']['panel']==panel.PANEL)
    if tag is not None:
        require(type(tag) is str and tag in tags and data['state']=='Complete' and
                data['records'][tag], 'Select a model from a completed validation.')
        code=tag.split('_')[0]
        path=f'work/{tag}/boltz_results_{code}/predictions/{code}/{code}_model_0.cif'
        model=subprocess.run(ssh_args()+['cd ~/PeptideStudio/boltz-034 && head -c '+str(panel.LIMIT+1)+' '+path],
                             capture_output=True,timeout=30,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        require(model.returncode==0 and 0<len(model.stdout)<=panel.LIMIT and sha(model.stdout)==data['records'][tag],
                'The saved Linux prediction is unavailable or changed.')
        return dict(model=model.stdout.decode('utf8'),sha256=sha(model.stdout))
    return dict(progress=data)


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
        return {('docking','imported'):data},{}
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
                    data=predict(python_for(provider),ROOT/'studio_boltz_cli.py',source,out/tag,arm,
                                 p['seed'],p['samples'],'gpu' if provider==GPU else 'cpu',out/(tag+'.log'),False)
                require(type(data) is bytes and 0<len(data)<=panel.LIMIT,'Invalid model size.')
                predictions[name,arm]=data
            except (ValueError,RuntimeError,OSError,subprocess.SubprocessError) as e:
                issues[tag]=str(e)[:300]
                predictions[name,arm]=None
                print('Prediction failed',tag,issues[tag],flush=True)
    if not any(predictions.values()):
        raise RuntimeError('No predictions. '+next(iter(issues.values()),'Check the runtime.'))
    return predictions,issues


def analyze(q,p,inputs,arms,blobs,out,issues):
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
    atomic(out/'locked.json',encode(run))
    print('PROGRESS 92 Predictions locked. Checking coordinates.',flush=True)
    if p['study']==PANEL:
        run['validation']=panel.evaluate(blobs)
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
    if p['study']==PANEL:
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
                    job=p['job'],seed=p['seed'],samples=p['samples'],arms=list(arms))
    else:
        blobs,errors=calculate(inputs,arms,p,out)
        result=analyze(q,p,inputs,arms,blobs,out,errors)
    atomic(out/'boltz.json',encode(result))
    print('PROGRESS 100', 'Colab notebook prepared. No upload.' if p['platform']==COLAB else 'Prediction review saved.',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'boltz.json').read_bytes()
    require(json.loads(raw)['version']==1)
    with q.db(True) as c:
        q.put(c,'boltz:'+key,sha(raw))


def reports(q,req):
    if req.get('live') is True:return live(req.get('model'))
    key=req.get('id')
    with q.db() as c:
        if not key:
            rows=c.execute(q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 120',(KIND,)).fetchall()
            return dict(live=study_enabled(),host=REMOTE.is_file(),cpu=python_for(CPU).is_file(),gpu=python_for(GPU).is_file(),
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
        require(isinstance(tag,str) and isinstance(result.get('records'),dict) and result['records'].get(tag) and re.fullmatch('[a-zA-Z0-9_]+',tag))
        f=folder/(tag+'.cif')
        require(f.is_file() and not f.is_symlink() and f.resolve().parent==folder.resolve() and f.stat().st_size<=panel.LIMIT,'Prediction unavailable.')
        model=f.read_bytes()
        require(sha(model)==result['records'][tag],'Prediction changed.')
        return dict(model=model.decode('utf8'),sha256=sha(model))
    return dict(report=result,id=key,sha256=expected)
