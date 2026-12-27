"""Narrow integration with an explicitly selected, trusted local Scheduler.
Every submission starts Held. Status calls never start or release a worker.
"""
import hashlib
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import sys
import uuid


def inspector(q, req):
    if 'site' in req or 'taskId' in req or 'site' in req.get('settings',{}):
        raise ValueError('Exact sites and linked task IDs require the version 2 Scheduler bridge.')
    raw = req['pdb'].encode('utf-8')
    digest = hashlib.sha256(raw).hexdigest()
    key = req['key']
    if (req['digest'] != digest or not re.fullmatch('[0-9a-f]{64}',key)
            or not isinstance(req['revision'], int) or not 0 <= req['revision'] <= 5000):
        raise ValueError('Invalid snapshot identifier.')
    positions = str(req['positions'])
    if positions and not re.fullmatch(r'-?\d{1,4}(,-?\d{1,4}){0,31}',positions):
        raise ValueError('Enter up to 32 comma-separated residue numbers.')
    radius = float(req['radius'])
    if not 1 <= radius <= 10:
        raise ValueError('Contact radius must be 1–10 Å.')
    root = q.HOME / 'designer-inputs' / key
    name = 'Designer · r'+str(req['revision'])+' · '+key[:20]
    def locate():
        db = q.HOME / 'tasks.sqlite3'
        if not db.exists():
            return None
        with closing(sqlite3.connect(db.resolve().as_uri()+'?mode=ro',uri=True)) as con:
            con.row_factory = sqlite3.Row
            row = con.execute("SELECT * FROM jobs WHERE kind='inspect' AND name=? ORDER BY seq DESC LIMIT 1",(name,)).fetchone()
        if row is None:
            return None
        params = json.loads(row['params'])
        if (params.get('chain') or params['positions']!=positions or float(params['radius'])!=radius
                or hashlib.sha256(Path(params['peptide']).read_bytes()).hexdigest()!=digest):
            raise ValueError('The Scheduler copy has changed. Its results cannot be attached to this revision.')
        report = ''
        if row['state']=='Complete':
            p = q.folder(row) / 'report.txt'
            if p.is_file():
                report = p.read_text(encoding='utf-8')[:12000]
                if 'SHA256 '+digest not in report:
                    raise ValueError('The result belongs to a different structure.')
        return dict(id=row['id'],state=row['state'],progress=row['pct'],message=row['message'],report=report,
                    digest=digest,key=key,revision=req['revision'])
    match=locate()
    if match:
        return match
    if req['action']=='status':
        return dict(state='Not submitted',digest=digest,key=key,revision=req['revision'])
    if req['action']!='submit':
        raise ValueError('Unexpected Scheduler action.')
    root.mkdir(parents=True,exist_ok=True)
    # Serialize duplicate clicks across app windows. A stale lock can be inspected
    # and removed manually after checking the queue for this key.
    lock=root / 'submit.lock'
    try:
        lock.touch(exist_ok=False)
    except FileExistsError:
        raise ValueError('Submission already in progress. Check status before retrying.') from None
    try:
        match=locate()
        if match:
            return match
        pdb=root/'structure.pdb'
        if pdb.exists() and pdb.read_bytes()!=raw:
            raise ValueError('Stored snapshot failed its integrity check.')
        settings=dict(chain='',positions=positions,radius=radius)
        manifest=dict(format='designer-inspection',version=1,units='angstrom',revision=req['revision'],
                      sha256=digest,key=key,settings=settings,atoms=req['atoms'])
        for path,blob in ((pdb,raw),(root/'manifest.json',json.dumps(manifest).encode())):
            tmp=root/(uuid.uuid4().hex+'.tmp')
            tmp.write_bytes(blob)
            tmp.replace(path)
        q.submit(dict(kind='inspect',target='local',hold=True,name=name,params=dict(settings,peptide=str(pdb))))
        result=locate()
        if not result:
            raise ValueError('Verify the task in Compute Scheduler before retrying.')
        return result
    finally:
        lock.unlink(missing_ok=True)


if __name__=='__main__':
    try:
        sys.path.insert(0,str(Path(sys.argv[1]).resolve()))
        import studio_queue
        req=json.load(sys.stdin)
        if req.get('version')==3:
            if req['action'] in ('docking','partner','ensemble','request') and req['data'].get('action') in ('submit','pair'):
                req['data']['receipt']=True
            try:
                import studio_panel
            except ImportError:
                raise ValueError('Update Compute Scheduler for Designer 0.5 support.') from None
            result=studio_panel.request(studio_queue,req['action'],req['data'])
        elif req.get('version')==2:
            if req.get('action')=='submit':
                req['receipt']=True
            try:
                import studio_link
            except ImportError:
                raise ValueError('Update Peptide Studio Compute Scheduler to a version supporting Designer 0.4.') from None
            if ('taskId' in req or 'site' in req.get('settings',{})) and not hasattr(studio_link,'verify_inspection'):
                raise ValueError('Update Compute Scheduler to the Designer 0.17 release before reviewing a linked site.')
            result=studio_link.execute(studio_queue,req)
        else:
            result=inspector(studio_queue,req)
        print(json.dumps(result,allow_nan=False))
    except Exception as exc:
        print(json.dumps({'error':str(exc)[:320]}))
        sys.exit(1)
