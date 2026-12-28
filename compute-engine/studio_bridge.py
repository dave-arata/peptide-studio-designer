"""Project-independent, read-only dashboard for a local Scheduler queue."""
from datetime import datetime
import json
from pathlib import Path
import shutil
import sys
import studio_queue as queue


def snapshot():
    state = queue.view()
    tasks = [r for r in state['items'] if not r['finished']]
    jobs,history,outputs = [],[],[]
    for row in sorted(state['items'], key=lambda r:r['updated'], reverse=True):
        path = Path(row['folder'])
        record = dict(sourceId='job:'+row['id'], title=row['name'], taskType=row['title'],
                      state=row['state'], detail=row['caption']+' · '+(row['peptide'] or row['message']),
                      stamp=row['stamp'], path=str(path) if path.is_dir() else '')
        history.append(record)
        if path.is_dir():
            outputs.append(dict(record,detail=row['message']))
    for row in sorted(tasks,key=lambda r:r['state'] not in queue.ACTIVE):
        status = row['state']
        actions = []
        if status in ('Paused','Held'):
            actions.append('resume')
        if status=='Running' and row['pausable']:
            actions.append('pause')
        if status!='Cancelling':
            actions.append('cancel')
        jobs.append(dict(id=row['id'],key=int(row['id'][:7],16),gpu=row['caption'],
                         name=row['name'],role=row['title'],state=status,rate=row['device'].upper(),
                         eta='#'+str(row['seq']),checkpoint=datetime.fromtimestamp(row['updated']).strftime('%H:%M:%S'),
                         where='Local time',memory='',message=row['message'] or status,
                         folder=row['folder'],log=row['log'],actions=actions,pct=row['pct']))
    active = sum(r['state'] in queue.ACTIVE for r in tasks)
    completed = sum(r['state']=='Complete' for r in state['items'])
    if jobs:
        percent = sum(j['pct'] for j in jobs)/len(jobs)
        note = 'Mean progress of unfinished tasks, including held tasks'
    else:
        percent = 0
        note = 'Add a task or open a saved configuration in Task history.'
    return dict(queue=state,jobs=jobs,history=history,backups=outputs,active=active,
                percent=percent,free=shutil.disk_usage(queue.ROOT).free/1024**3,
                total=f'{completed} completed', remaining=f'{len(tasks)} unfinished',note=note,
                updated=datetime.now().strftime('%H:%M:%S'))


if __name__=='__main__':
    for line in sys.stdin:
        if line.strip()!='read':
            continue
        try:
            result = json.dumps(snapshot(), allow_nan=False)
        except Exception as exc:
            result = json.dumps(dict(error=str(exc)))
        print(result,flush=True)
