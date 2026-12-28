"""Fixed protocol validation panels, executed as ordinary Scheduler CPU work."""
from pathlib import Path
import json
import hashlib
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parent
TIMED='analysis_cpu_panel'
CHECK='analysis_structure_panel'
FULL='Full frozen panel'
SMOKE='Installation check'
LABELS={TIMED:'Time-matched loop validation',CHECK:'Independent complex validation'}


def specs():
    def task(kind,help_text,choices):
        field=dict(key='mode',kind='choice',label='Protocol',default=choices[0],options=choices,help=help_text)
        return dict(id=kind,title=LABELS[kind],description=help_text,
                    resource='cpu',env='main',fields=[field],presets=[])
    return [
        task(TIMED,'Compare two search methods on the same structures under a fixed CPU budget. '
             'An installation check is too short for conclusions.',[FULL,SMOKE]),
        task(CHECK,'Check assembly, side-chain packing and pose recovery against a separate panel of '
             'known structures. Requires Node.js on the local Scheduler computer.',[FULL])]


def check(kind):
    if kind not in LABELS:
        raise ValueError('Choose a registered validation protocol.')
    return ROOT/('cpu-study' if kind==TIMED else 'structure-study/independent-study')


def validate(kind,p):
    folder=check(kind)
    if p.get('mode')!=FULL and not (kind==TIMED and p.get('mode')==SMOKE):
        raise ValueError('Choose a supported panel mode.')
    if not (folder/'panel.json').is_file():
        raise ValueError('Install the matching validation data with Compute Scheduler.')
    if kind==TIMED and not (folder/'inputs.json.gz').is_file():
        raise ValueError('Missing the bundled CPU validation inputs.')
    if kind==CHECK and not shutil.which('node'):
        raise ValueError('Install Node.js 22 or later to run the structural checks.')


def payload(worker,p):
    validate(TIMED,p)
    files={'worker.py':worker}
    for name in ['studio_evaluation.py','studio_cpu_study.py','studio_loop_model.py',
                 'studio_loop_rank.py','studio_loops.py','studio_variants.py','studio_surface.py',
                 'cpu-study/panel.json','cpu-study/inputs.json.gz']:
        files[name]=ROOT/name
    return dict(kind=TIMED,params=p,prepare=False),files


def progress(pct,message):
    print(f'PROGRESS {min(99,max(0,int(pct)))} {message}',flush=True)


def run(kind,p,out):
    validate(kind,p)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    progress(1,'Checking frozen panel')
    if kind==TIMED:
        import studio_cpu_study
        result=studio_cpu_study.evaluate(check(kind),progress=progress,smoke=p['mode']==SMOKE)
    else:
        program=ROOT/'structure-study/independent_study.py'
        subprocess.run([sys.executable,'-B','-X','utf8',str(program),'--scheduler',str(ROOT),'--out',str(out)],
                       cwd=program.parent,check=True)
        result=json.loads((out/'results.json').read_bytes())
    if result.get('version')!=1 or not result.get('results' if kind==TIMED else 'rows'):
        raise ValueError('The validation report is empty or incompatible.')
    data=json.dumps(result,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
    tmp=out/'evaluation.partial'
    tmp.write_bytes(data)
    tmp.replace(out/'evaluation.json')
    print('PROGRESS 100 Recorded validation report',flush=True)


def reports(q,req):
    """Return only an explicitly selected validation report belonging to this queue."""
    kind=req.get('kind')
    check(kind)
    key=req.get('id')
    with q.db() as c:
        if not key:
            jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                       progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(kind,))]
            return dict(jobs=jobs)
        row=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=?',(key,kind)).fetchone()
    if not row or row['state']!='Complete':
        raise ValueError('Select a completed validation task from this queue.')
    path=q.folder(row)/'evaluation.json'
    if not path.is_file() or not path.resolve().is_relative_to(q.HOME.resolve()) or path.stat().st_size>4000000:
        raise ValueError('The saved report is missing or too large.')
    raw=path.read_bytes()
    result=json.loads(raw)
    try:
        if kind==TIMED:
            import studio_cpu_study
            studio_cpu_study.validate(result,check(kind),smoke=json.loads(row['params'])['mode']==SMOKE)
        else:
            import importlib.util
            path=ROOT/'structure-study/independent_study.py'
            spec=importlib.util.spec_from_file_location('independent_study',path)
            study=importlib.util.module_from_spec(spec)
            spec.loader.exec_module(study)
            if result['version']!=1 or result['panelHash']!=study.PANEL_HASH:
                raise ValueError('Unknown structural validation panel.')
            study.validate(result['rows'],study.load_panel())
    except (KeyError,IndexError,TypeError,AttributeError,ValueError) as error:
        raise ValueError('Cannot verify the saved validation report against the frozen panel.') from error
    return dict(id=key,kind=kind,report=result,sha256=hashlib.sha256(raw).hexdigest())
