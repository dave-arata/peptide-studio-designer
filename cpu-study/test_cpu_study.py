"""Offline tests of the frozen H3 comparison. Never schedule or run a search."""
from copy import deepcopy
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from types import SimpleNamespace

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
import cpu_study as study


def example(code,group,guided,long):
    def model(value):
        return dict(selected=value,closest=value,confidence=None,agreement=.1,
                    status='complete' if value is not None else 'failed',
                    cpuSeconds=1,clashes=0,closure=.05)
    return dict(code=code,group=group,guided=model(guided),long=model(long))


class Study(unittest.TestCase):
    def setUp(self):
        self.panel,self.inputs=study.panel(HERE)

    def test_deposited_coordinates_are_masked(self):
        for item in self.inputs.values():
            first=item['sites'][0]['ri']
            last=item['sites'][-1]['ri']
            positions=[]
            residue=-1
            previous=None
            for line in item['pdb'].splitlines():
                if line.startswith('TER'):
                    previous=None
                if line[:6].strip() not in ('ATOM','HETATM'):
                    continue
                identity=(line[:6],line[17:27])
                if identity!=previous:
                    previous=identity
                    residue+=1
                if first<=residue<=last:
                    self.assertEqual(float(line[30:38]),8000)
                    self.assertEqual(float(line[46:54]),8000)
                    if line[12:16].strip()=='CA':
                        positions.append(residue)
            self.assertEqual(len(positions),len(item['reference']))
            self.assertEqual(positions,list(range(first,last+1)))

    def test_panel_and_input_drift(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            for name in ('panel.json','inputs.json.gz'):
                (root/name).write_bytes((HERE/name).read_bytes())
            (root/'panel.json').write_text('{}')
            with self.assertRaisesRegex(ValueError,'panel'):
                study.panel(root)
            (root/'panel.json').write_bytes((HERE/'panel.json').read_bytes())
            (root/'inputs.json.gz').write_bytes(study.gzip.compress(b'{}'))
            with self.assertRaisesRegex(ValueError,'masked'):
                study.panel(root)

    def test_confidence_never_uses_own_group_or_seed_agreement(self):
        rows=[example('a','1',1,3),example('b','1',5,1),example('c','2',1,4)]
        report=study.summarize(rows,self.panel['plan'])
        self.assertEqual(report['paired'],3)
        self.assertEqual(rows[0]['guided']['confidence'],2/3)
        self.assertEqual(rows[0]['long']['confidence'],1/3)
        self.assertEqual(rows[0]['guided']['confidenceGroups'],['2'])
        rows[0]['guided']['selected']=7
        rows[1]['guided']['selected']=.5
        rows[2]['guided']['agreement']=55
        study.summarize(rows,self.panel['plan'])
        self.assertEqual(rows[0]['guided']['confidence'],2/3)

    def test_failures_preserved_without_zero_imputation(self):
        rows=[example('a','1',None,None),example('b','2',1,None)]
        result=study.summarize(rows,self.panel['plan'])
        self.assertEqual(result['total'],2)
        self.assertEqual(result['paired'],0)
        self.assertIsNone(result['medianDelta'])
        self.assertEqual(result['interval'],[None,None])
        self.assertIsNone(result['guided']['brier'])
        self.assertEqual(result['long']['failed'],2)

    def test_exclude_late_batches_even_with_lower_score(self):
        # The second batch returns just after the cap. None of its models may win.
        clock=[0]
        def predict(raw,opts,progress):
            clock[0]+=4_000_000_000
            return [dict(score=10-clock[0]/1e9)]
        engine=SimpleNamespace(predict=predict)
        with patch.dict(sys.modules,studio_loop_model=engine), \
             patch.object(study.time,'process_time_ns',lambda:clock[0]):
            record,models=study._search(b'',[],'test',13,self.panel['plan'])
        self.assertEqual(models,[dict(score=6.)])
        self.assertEqual(record['acceptedSeconds'],4.)
        self.assertEqual(record['cpuSeconds'],8.)
        self.assertEqual(record['started'],2)

    def test_bundled_report_and_negative_controls(self):
        data=json.loads((HERE/'report.json').read_bytes())
        study.validate(data,HERE)
        for change in ('missing','relabel','overrun','agreement'):
            report=deepcopy(data)
            row=report['results'][0]
            if change=='missing':
                report['results'].pop()
            elif change=='relabel':
                row['group']='other'
            elif change=='overrun':
                row['guided']['runs'][0]['acceptedSeconds']=99
            else:
                row['guided']['confidence']=2.
            with self.subTest(change=change),self.assertRaises(ValueError):
                study.validate(report,HERE)


if __name__=='__main__':
    unittest.main()
