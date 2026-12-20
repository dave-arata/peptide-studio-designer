"""Standalone contract check. A temporary queue and PDB cache own all test data."""
from pathlib import Path
import hashlib
import json
import sys
import tempfile

HERE = Path(__file__).resolve().parent

def test(root):
    sys.path.insert(0,str(root.resolve()))
    sys.path.insert(0,str(HERE))
    import studio_queue as q
    import studio_pdb
    import studio_structure
    from handoff import inspector
    with tempfile.TemporaryDirectory() as temp:
        work=Path(temp)
        q.HOME=work/'queue'
        q.PY['main']=Path(sys.executable)
        studio_pdb.CACHE=work/'cache'
        q.wake=lambda: (_ for _ in ()).throw(AssertionError('Unexpected background worker'))
        text=(HERE/'examples'/'1UBQ.pdb').read_text(encoding='ascii')
        digest=hashlib.sha256(text.encode()).hexdigest()
        payload=dict(pdb=text,digest=digest,key=hashlib.sha256(b'test').hexdigest(),
                     positions='48',radius=4,revision=0,action='submit',atoms=[])
        first=inspector(q,payload)
        assert first['state']=='Held'
        assert inspector(q,payload)['id']==first['id']
        with q.db() as c:
            row=c.execute('select * from jobs').fetchone()
            assert c.execute('select count(*) from jobs').fetchone()[0]==1
        out=q.folder(row)
        out.mkdir(parents=True)
        studio_structure.run('inspect',json.loads(row['params']),out)
        with q.db(True) as c:
            c.execute("update jobs set state='Complete', pct=100 where id=?",(first['id'],))
        payload['action']='status'
        assert 'LYS' in inspector(q,payload)['report']
        (out/'report.txt').write_text('other job')
        try:
            inspector(q,payload)
        except ValueError:
            pass
        else:
            raise AssertionError('Unverified report accepted')
        print('Held, duplicate, CPU worker, verified report and rejected mismatched report passed.')

if __name__=='__main__':
    test(Path(sys.argv[1]))
