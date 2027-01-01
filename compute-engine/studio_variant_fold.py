"""Single substitutions on verified human UniProt references, local Scheduler only."""
import hashlib
import io
import json
import math
import os
from pathlib import Path
import random
import re
import shutil
import subprocess
import urllib.request

KIND = 'design_variant_fold'
REFINE = 'AlphaFold DB + OpenMM'
PREDICT = 'ColabFold single sequence'
AA = dict(zip('ACDEFGHIKLMNPQRSTVWY','ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split()))
LETTERS = {v:k for k,v in AA.items()}

def specs():
    return [dict(id=KIND,title='Variant structure model',resource='cpu',env='main',
        description='Model a human protein substitution. Fetches public reference data by UniProt ID only. Local CPU. Review numbering first.',
        fields=[dict(key='accession',kind='text',label='Reviewed human UniProt ID',default=''),
                dict(key='change',kind='text',label='Substitution (one-letter notation)',default=''),
                dict(key='method',kind='choice',label='Model',options=[REFINE,PREDICT],default=REFINE),
                dict(key='digest',kind='text',label='Expected reference SHA-256',default='',optional=True,
                     help='Filled by Investigator to check the reference sequence. Leave blank when entering manually.')])]

def validate(kind,p):
    if kind!=KIND or not re.fullmatch(r'[A-Z0-9]{6}(?:[A-Z0-9]{4})?',p['accession']):
        raise ValueError('Choose a canonical UniProt accession.')
    s=p['change']
    if not re.fullmatch(r'[ACDEFGHIKLMNPQRSTVWY][1-9]\d{0,4}[ACDEFGHIKLMNPQRSTVWY]',s) or s[0]==s[-1]:
        raise ValueError('Use one amino acid substitution, for example G42A.')
    if p.get('digest') and not re.fullmatch('[0-9a-f]{64}',p['digest']):
        raise ValueError('Reference sequence checksum is invalid.')
    if p['method']==PREDICT:
        if not shutil.which('colabfold_batch'):
            raise ValueError('Local colabfold_batch is unavailable. Install ColabFold with model weights or use the template method.')
    elif p['method']==REFINE:
        import studio_designer
        studio_designer.require_openmm(True)
    else:
        raise ValueError('Choose a supported model.')

def read_public(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'PeptideStudio/0.23'}),timeout=35) as r:
        data=r.read(4000001)
    if len(data)>4000000:raise ValueError('Reference too large.')
    return data.decode('utf-8')

def reference(p,text):
    lines=text.strip().splitlines()
    if not lines or not lines[0].startswith('>sp|'+p['accession']+'|') or ' OX=9606 ' not in lines[0]+' ':
        raise ValueError('A reviewed canonical human sequence is required.')
    seq=''.join(lines[1:])
    if not 2<=len(seq)<=1600 or not set(seq)<=set(AA):
        raise ValueError('Use 2–1600 standard residues.')
    digest=hashlib.sha256(seq.encode()).hexdigest()
    if p.get('digest') and digest!=p['digest']:
        raise ValueError('Reference changed. Check the accession and numbering in Investigator.')
    s=p['change']
    pos=int(s[1:-1])
    if pos>len(seq) or seq[pos-1]!=s[0]:
        raise ValueError('Reference residue mismatch. Verify isoform and numbering.')
    return seq,seq[:pos-1]+s[-1]+seq[pos:],pos,digest

def check_chain(text,seq):
    ca=[l for l in text.splitlines() if l.startswith('ATOM  ') and l[12:16].strip()=='CA']
    if ''.join(LETTERS.get(l[17:20],'?') for l in ca)!=seq or any(l[21]!='A' or l[22:27].strip()!=str(i+1) for i,l in enumerate(ca)):
        raise ValueError('Coordinates do not match the requested sequence and numbering.')
    if not all(all(math.isfinite(float(l[j:j+8])) for j in (30,38,46)) for l in text.splitlines() if l.startswith('ATOM  ')):
        raise ValueError('Invalid model coordinates.')
    return ca

def refine(p,seq,pos,text):
    import openmm as mm
    from openmm import app,unit
    from pdbfixer import PDBFixer
    import numpy as np
    ca=check_chain(text,seq)
    confidence=float(ca[pos-1][60:66])
    cpu=mm.Platform.getPlatformByName('CPU')
    cpu.setPropertyDefaultValue('Threads','2')
    random.seed(5263)
    fix=PDBFixer(pdbfile=io.StringIO(text),platform=cpu)
    for a,b in fix.topology.bonds():
        if a.name==b.name=='SG' and str(pos) in (a.residue.id,b.residue.id):
            raise ValueError('Review the disulfide at this site before substitution.')
    fix.applyMutations([AA[seq[pos-1]]+'-'+str(pos)+'-'+AA[p['change'][-1]]],'A')
    fix.missingResidues={}
    fix.findMissingAtoms()
    if any(r.id!=str(pos) and missing for r,missing in fix.missingAtoms.items()):
        raise ValueError('Unexpected incomplete side chain on the reference.')
    fix.addMissingAtoms(seed=5263)
    print('PROGRESS 45 Preparing hydrogens on local CPU',flush=True)
    model=app.Modeller(fix.topology,fix.positions)
    ff=app.ForceField('amber14/protein.ff14SB.xml')
    model.addHydrogens(ff,pH=7.0,platform=cpu)
    sys=ff.createSystem(model.topology,nonbondedMethod=app.CutoffNonPeriodic,nonbondedCutoff=1.2*unit.nanometer,
                        constraints=None,removeCMMotion=False)
    coords=np.asarray(model.positions.value_in_unit(unit.nanometer))
    atoms=list(model.topology.atoms())
    center=coords[next(a.index for a in atoms if a.residue.id==str(pos) and a.name=='CA')]
    # Relax nearby side chains only. The deposited backbone frame stays fixed.
    mobile=set()
    for a in atoms:
        if (a.residue.id==str(pos) or np.linalg.norm(coords[a.index]-center)<.6) and a.name not in ('N','CA','C','O','OXT'):
            mobile.add(a.index)
        else:sys.setParticleMass(a.index,0)
    print('PROGRESS 70 Minimizing local geometry',flush=True)
    context=mm.Context(sys,mm.VerletIntegrator(.001),cpu)
    context.setPositions(model.positions)
    mm.LocalEnergyMinimizer.minimize(context,10,120)
    model.positions=context.getState(getPositions=True).getPositions()
    model.delete([a for a in atoms if a.element==app.element.hydrogen])
    f=io.StringIO()
    app.PDBFile.writeFile(model.topology,model.positions,f,keepIds=True)
    return f.getvalue(),dict(templateSitePLDDT=confidence,variableAtoms=len(mobile),
        method='AFDB v6 reference, PDBFixer substitution, ff14SB local minimization, backbone fixed. No new fold prediction.',
        caveat='Template confidence describes the original sequence only. No mutant confidence, binding or stability estimate.')

def run(kind,p,out):
    validate(kind,p)
    acc=p['accession']
    src='https://rest.uniprot.org/uniprotkb/'+acc+'.fasta'
    print('PROGRESS 5 Verifying public reference sequence',flush=True)
    seq,changed,pos,digest=reference(p,read_public(src))
    print('PROGRESS 15 Site identity confirmed',flush=True)
    if p['method']==REFINE:
        template='https://alphafold.ebi.ac.uk/files/AF-'+acc+'-F1-model_v6.pdb'
        structure=read_public(template)
        coords,details=refine(p,seq,pos,structure)
        details.update(template=template,templateSHA256=hashlib.sha256(structure.encode()).hexdigest())
    else:
        if len(seq)>600:raise ValueError('Local single-sequence folding is limited to 600 residues.')
        import tempfile
        with tempfile.TemporaryDirectory(dir=out) as temp:
            fa=Path(temp)/'variant.fasta'
            fa.write_text('>variant\n'+changed+'\n',encoding='ascii')
            dest=Path(temp)/'predictions'
            print('PROGRESS 25 Running local ColabFold without a remote MSA',flush=True)
            subprocess.run([shutil.which('colabfold_batch'),'--msa-mode','single_sequence',
                '--model-type','alphafold2_ptm','--num-models','1',str(fa),str(dest)],check=True,
                env=dict(os.environ,CUDA_VISIBLE_DEVICES='',JAX_PLATFORMS='cpu'),cwd=temp,timeout=86400)
            paths=list(dest.glob('*unrelaxed_rank_001*.pdb'))
            if len(paths)!=1:raise ValueError('No unique first-ranked prediction.')
            coords=paths[0].read_text(encoding='ascii')
        details=dict(method='ColabFold AlphaFold2 pTM, one model, single sequence, local CPU',
                     caveat='Predicted coordinates only. No binding or stability estimate.')
    check_chain(coords,changed)
    output='TITLE     '+acc+' '+p['change']+' MODEL - '+p['method']+'\n'+coords
    (out/'variant.pdb').write_text(output,encoding='ascii',newline='\n')
    result=dict(params=p,source=src,referenceSHA256=digest,modelSHA256=hashlib.sha256(output.encode()).hexdigest(),
                length=len(seq),**details)
    (out/'variant.json').write_text(json.dumps(result,allow_nan=False,indent=2),encoding='utf8')
    print('PROGRESS 100 Sequence and model verified',flush=True)

def result(q,req):
    key=req.get('id','')
    if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):raise ValueError('Invalid model ticket.')
    with q.db() as c:
        r=c.execute("SELECT * FROM jobs WHERE id=? AND kind=?",(key,KIND)).fetchone()
    if not r:raise ValueError('Model job unavailable.')
    reply=dict(id=key,state=r['state'],progress=r['pct'],message=r['message'])
    if r['state']=='Complete':
        out=q.folder(r)
        model=out/'variant.pdb'
        report=out/'variant.json'
        if model.stat().st_size>4000000 or report.stat().st_size>24000:raise ValueError('Unexpected result size.')
        data=json.loads(report.read_text(encoding='utf8'))
        text=model.read_text(encoding='ascii')
        if json.loads(r['params'])!=data['params'] or hashlib.sha256(text.encode()).hexdigest()!=data['modelSHA256']:
            raise ValueError('Model or request changed since calculation.')
        reply.update(report=data,text=text)
    return reply
