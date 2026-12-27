"""Build an isolated test copy of a trusted Scheduler for Electron's --proof."""
from pathlib import Path
import shutil
import sys
import venv

root=Path(sys.argv[1]).resolve()
if not root.parent.name.startswith('designer-test-') or root.name!='proof-scheduler':
    raise ValueError('Expected a temporary Designer proof folder.')
if sys.argv[2]=='create':
    source=Path(sys.argv[3]).resolve()
    if source==root or not (source/'studio_link.py').is_file():
        raise ValueError('Select the Scheduler source folder.')
    root.mkdir()
    if (source/'cpu-study').is_dir():
        shutil.copytree(source/'cpu-study',root/'cpu-study')
    if (source/'molecule-examples').is_dir():
        shutil.copytree(source/'molecule-examples',root/'molecule-examples')
    for path in source.glob('*.py'):
        if path.name.startswith('studio_') or path.name in ('gpu.py','pc_link.py','worker.py','interactive_idle.py','campaign_monitor.py'):
            shutil.copyfile(path,root/path.name)
    venv.EnvBuilder(with_pip=False).create(root/'.venv')
    (root/'.venv/Lib/site-packages/engines.pth').write_text(str(Path(sys.prefix)/'Lib/site-packages')+'\n')
    (root/'test-copy').touch()
    if len(sys.argv)==5:
        engines=Path(sys.argv[4]).resolve()
        venv.EnvBuilder(with_pip=False).create(root/'.dockenv')
        packages=[engines/'Lib/site-packages',source/'.venv/Lib/site-packages']
        (root/'.dockenv/Lib/site-packages/proof.pth').write_text(''.join(str(p)+'\n' for p in packages))
        shutil.copyfile(engines/'Scripts/vina.exe',root/'.dockenv/Scripts/vina.exe')
else:
    if not (root/'test-copy').exists():
        raise ValueError('Test Scheduler missing.')
    sys.path.insert(0,str(root))
    import studio_queue as q
    import studio_dispatch as dispatch
    import studio_link as links
    if q.ROOT!=root or not q.HOME.is_relative_to(root):
        raise RuntimeError('Refusing to run in a live queue.')
    with q.db() as c:
        held=c.execute(links.JOIN+"WHERE j.state='Held' AND j.device='cpu'").fetchall()
    if len(held)!=1 or held[0]['tool']!=sys.argv[2] or sys.argv[2] not in ('inspect','relax','numbering','prepare','dynamics','ensemble','docking','partner','surface','variants','loops'):
        raise ValueError('Unexpected held job in the isolated queue.')
    task=held[0]['id']
    if sys.argv[2]=='dynamics':
        import json
        with q.db() as c:
            row=c.execute(q.ROWS+' WHERE j.id=?',(task,)).fetchone()
        p=json.loads(row['params'])
        if (row['target']!='local' or p['platform']!='CPU' or p['replicas']!=2 or p['production_ns']!=0.008
                or p['eq_ps']!=0 or p['interval']!=2):
            raise ValueError('Only two 8 ps local CPU replicas may run.')
    if sys.argv[2] in ('ensemble','docking','partner','surface','variants','loops'):
        with q.db() as c:
            row=c.execute(q.ROWS+' WHERE j.id=?',(task,)).fetchone()
        if row['target']!='local':
            raise ValueError('Only a local CPU comparison may run.')
    q.wake=lambda:None
    q.change('release',task)
    dispatch.dispatch()
    with q.db() as c:
        row=links.one(c,task)
    if row['state']!='Complete':
        raise RuntimeError((q.folder(row)/'task.log').read_text(encoding='utf8')[-700:])
    print(row['title'],row['state'])
