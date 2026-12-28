"""Offline Windows acceptance test. Run with the Scheduler's OpenMM interpreter."""
from pathlib import Path
import csv
import shutil
import subprocess
import sys
import tempfile
import time
import venv


def check(ok, message):
    if not ok:
        raise AssertionError(message)


def exercise(root, mode):
    check(root == Path.cwd().resolve() and root.name.startswith('ps-recovery-') and
          (root / '.isolated').exists(), 'Refusing to exercise an installed Scheduler.')
    sys.path.insert(0, str(root))
    import studio_dispatch as dispatcher
    import studio_campaigns as plans
    import studio_queue as q
    import studio_dynamics as md
    import numpy as np
    check(q.ROOT == root and q.HOME.is_relative_to(root), 'Unexpected queue location')
    q.wake = lambda: None  # Explicit coordinator ticks only.
    active = {}
    def request(op, **data):
        return plans.request(q, dict(action='plans', op=op, **data))

    def tick():
        dispatcher.tick(active)
        run = request('list')['runs'][0]
        first, second = run['stages']
        if first['state'] in ('Failed', 'Cancelled') or second['state'] in ('Failed', 'Cancelled'):
            raise RuntimeError(run['stages'])
        return first, second

    def poll(predicate):
        deadline = time.monotonic() + 300
        while True:
            first, second = tick()
            if predicate(first, second):
                return first, second
            check(time.monotonic() < deadline, (first, second))
            time.sleep(.2)

    def output(stage):
        return q.folder({'id':stage['taskId']})

    if mode == 'crash':
        from test_complex import dimer
        source = root / 'fixture.pdb'
        source.write_bytes(dimer()[0].encode())
        settings = dict(peptide=str(source), chain='*', platform='CPU', threads=1,
                        source=md.BUILD, iterations=100, salt=0, padding=1., box='cube',
                        eq_ps=0, strong_ps=0, weak_ps=0, production_ns=.010,
                        interval=2, stride=1, first=1, replicas=1, portable=True)
        def stage(kind, name, params, deps, gate):
            return dict(id=name, name=name, kind=kind, params=params, target='local',
                        depends=deps, gate=gate, computeHours=.5, storageMB=100)
        plan = dict(version=1, name='Recovery proof', targets=['local'], storageMB=500, computeHours=2,
                    stages=[stage(md.MD, 'simulation', settings, [], 'review'),
                            stage('analysis_contacts', 'distances',
                                  dict(folder='@simulation',site_a='A:1',site_b='B:2'),
                                  ['simulation'], 'verified')])
        preview = request('preview', plan=plan)
        request('launch', plan=plan, token=preview['token'])
        def first_block(s, _):
            if s['state'] == 'Blocked':
                raise ValueError(s)
            return s['state'] == 'Running' and s['checkpoint']
        stage, _ = poll(first_block)
        proc, handle = active.pop(stage['taskId'])
        check(proc.poll() is None, 'The test run was too short to interrupt.')
        proc.kill()
        proc.wait(timeout=15)
        if handle:
            dispatcher.close(handle)
        print('Stopped isolated worker after', stage['checkpoint'], flush=True)
        return

    run = request('list')['runs'][0]
    key = run['id']
    if mode == 'pause':
        task = run['stages'][0]['taskId']
        poll(lambda s, _: task in active and s['state']=='Running')
        request('pause', id=key)
        item, _ = poll(lambda s, _: not active and s['state']=='Paused')
        print('Paused after recovery', item['checkpoint'], flush=True)
        return
    check(run['state']=='Paused', 'Pause lost on restart')
    for _ in range(3):
        check(tick()[0]['state']=='Paused' and not active, 'Unintended restart')
    request('resume', id=key)
    item, _ = poll(lambda s, _: s['state']=='Review')
    blocks = sorted(output(item).glob('runs/*/part_*.npz'))
    check(len(blocks)==5, 'Incomplete blocks')
    times = []
    for block in blocks:
        with np.load(block, allow_pickle=False) as frame:
            times.extend(frame['time_ps'].tolist())
    check(times==list(range(1,11)), times)
    pristine = blocks[0].read_bytes()
    blocks[0].write_bytes(b'damaged')
    try:
        request('approve', id=key, stage='simulation')
    except ValueError as exc:
        check('changed' in str(exc), exc)
    else:
        raise AssertionError('Approval accepted a damaged archive')
    for _ in range(3):
        first, second = tick()
        check(first['state']=='Blocked' and not second['taskId'], (first,second))
    print('Damaged block held downstream analysis. Restoring copy.', flush=True)
    blocks[0].write_bytes(pristine)
    poll(lambda s, _: s['state']=='Review')
    request('approve', id=key, stage='simulation')
    _, analysis = poll(lambda s, t: t['state']=='Complete')
    tick()
    with q.db() as c:
        check(c.execute('SELECT COUNT(*) FROM jobs').fetchone()[0]==2, 'Duplicate task')
        check(c.execute('SELECT SUM(continuations) FROM plan_stages').fetchone()[0]==1, 'Unexpected continuations')
    with (output(analysis)/'measurements.csv').open() as f:
        check(len(list(csv.DictReader(f)))==10, 'Unexpected analysis length')
    check(request('list')['runs'][0]['state']=='Complete', 'Campaign incomplete')
    print('PASS: 1 automatic continuation, pause persisted, frame times', times, 'ps, 1 analysis.')


def main():
    source = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix='ps-recovery-') as tmp:
        root = Path(tmp).resolve()
        for path in source.glob('*.py'):
            shutil.copyfile(path, root/path.name)
        venv.EnvBuilder(with_pip=False).create(root/'.venv')
        (root/'.venv/Lib/site-packages/engine.pth').write_text(str(Path(sys.prefix)/'Lib/site-packages')+'\n')
        (root/'.isolated').touch()
        for mode in ('crash','pause','finish'):
            subprocess.run([sys.executable, '-I', '-B', '-X', 'utf8', root/Path(__file__).name, mode],
                           cwd=root, check=True)


if __name__ == '__main__':
    if len(sys.argv)==1:
        main()
    else:
        exercise(Path(__file__).resolve().parent,sys.argv[1])
