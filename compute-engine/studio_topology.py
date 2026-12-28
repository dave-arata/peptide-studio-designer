"""Review a prepared chain or protein complex against Designer's frozen atom map.

The PDB check covers identity, ordering and local peptide continuity. It does
not infer chemistry from coordinates or certify unreported bonds or charges.
"""
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
# This module travels with the preparation worker over SSH.
AMINO=frozenset('ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split())


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(',',':'), allow_nan=False).encode()


def atoms(pdb):
    for s in pdb.splitlines():
        if s.startswith('ENDMDL'):
            break
        if s.startswith(('ATOM  ','HETATM')):
            yield ((s[21].strip(),int(s[22:26]),s[26].strip(),s[17:20].strip(),
                    s[12:16].strip(),s[76:78].strip().upper()),s)


def match_map(rows, original):
    if not rows or len(rows)!=len(original):
        raise ValueError('Incomplete Designer atom map.')
    occurrences=Counter()
    sites=Counter()
    prev=None
    for ((chain,n,ic,res,name,element),s),entry in zip(rows,original):
        index=(chain,n,ic,s.startswith('HETATM'))
        if (index,res)!=prev:
            occurrences[index]+=1
            prev=(index,res)
        site=(*index,occurrences[index]-1,name,element,s[16].strip())
        expected=[*site,sites[site]]
        sites[site]+=1
        key=json.loads(entry['key'])
        xyz=entry['position']
        if (key!=expected or entry.get('serial')!=int(s[6:11]) or len(xyz)!=3 or
                not all(abs(x-float(s[30+8*i:38+8*i]))<=0.000501 for i,x in enumerate(xyz))):
            raise ValueError('The atom map does not match the exported PDB. Resolve ambiguous atoms.')


def chain_sites(rows, label, errors):
    """Preserve contiguous residue runs, even when an identifier occurs twice."""
    residues=[]
    xyz={}
    for key,s in rows:
        residue=key[:4]
        if not residues or residue!=residues[-1]:
            residues.append(residue)
        # Match both atom name and element. Reprotonation can change hydrogen
        # sites and counts without affecting heavy-atom backbone continuity.
        if key[4:] in {('CA','C'),('C','C'),('N','N')}:
            xyz[key[:5]]=tuple(float(s[i:i+8]) for i in (30,38,46))
    if len({r[:3] for r in residues})!=len(residues):
        errors.append(label+' contains repeated or interleaved residue positions.')
    if any(r+('CA',) not in xyz for r in residues):
        errors.append(label+' contains residues without an alpha carbon (CA).')
    for a,b in zip(residues,residues[1:]):
        c,n=xyz.get(a+('C',)),xyz.get(b+('N',))
        if c is None or n is None or not 1.0<=math.dist(c,n)<=1.8:
            errors.append(label+' has a missing or out-of-range peptide C–N link (1.0–1.8 Å).')
            break
    return residues



def _point(s):
    return tuple(float(s[i:i+8]) for i in (30,38,46))


def _contacts(points):
    """Unique interchain pairs with a common heavy-atom minimum <= 4 A."""
    from itertools import product
    pairs=set()
    cells={}
    offsets=list(product((-1,0,1),repeat=3))
    for site,xyz in points.items():
        x,y,z=(math.floor(v/4) for v in xyz)
        for a,b,c in offsets:
            for other,to in cells.get((x+a,y+b,z+c),()):
                if site[0]!=other[0] and math.dist(xyz,to)<=4:
                    pairs.add(tuple(sorted((site[:4],other[:4]))))
        cells.setdefault((x,y,z),[]).append((site,xyz))
    return pairs


def _disulfides(raw,rows):
    """Collect only explicitly identified CYS-SG links, including interchain links."""
    ss=set()
    sg={k[:3]:_point(s) for k,s in rows if k[3:]==('CYS','SG','S')}
    serials={int(s[6:11]):k[:3] for k,s in rows if k[3:]==('CYS','SG','S')}
    def add(a,b):
        if a==b or a not in sg or b not in sg or not 1.5<math.dist(sg[a],sg[b])<3.0:
            raise ValueError('Disulfide sites are ambiguous, missing or outside the supported distance range.')
        ss.add(tuple(sorted((a,b))))
    for line in raw.splitlines():
        if line.startswith(('LINK  ','MODRES')):
            raise ValueError('Explicit links and modified residues require separate preparation.')
        if line.startswith('SSBOND'):
            if (line[11:14]!='CYS' or line[25:28]!='CYS' or
                    any(line[i:i+6].strip() not in ('','1555') for i in (59,66))):
                raise ValueError('Only CYS disulfides within the supplied coordinates are supported.')
            add((line[15:16].strip(),int(line[17:21]),line[21:22].strip()),
                (line[29:30].strip(),int(line[31:35]),line[35:36].strip()))
        if line.startswith('CONECT'):
            ids=[int(line[i:i+5]) for i in range(6,len(line),5) if line[i:i+5].strip()]
            if len(ids)!=2 or not all(i in serials for i in ids):
                raise ValueError('Only single CYS SG–SG CONECT links are supported in all-chain mode.')
            add(*(serials[i] for i in ids))
    if len({s for pair in ss for s in pair})!=2*len(ss):
        raise ValueError('A sulfur participates in multiple disulfide assignments.')
    return ss


def _groups(rows):
    result={}
    for k,s in rows:
        if s.startswith('ATOM  '):
            result.setdefault(k[0],[]).append((k,s))
    return result


# Verified OpenMM amber14/tip3p.xml monatomic templates only. No bond,
# coordination, protonation or oxidation-state inference from geometry.
# Values are (charge e, mass Da, sigma nm, epsilon kJ/mol).
ION_TEMPLATES={'NA':(1,22.99,0.2439280690268249,0.3658460312),
               'CL':(-1,35.45,0.4477656957373345,0.148912744)}


def input_ions(rows):
    """Require a unique one-atom residue and explicit PDB formal charge."""
    sites=Counter(k[:3] for k,s in rows)
    found=[]
    for i,(k,s) in enumerate(rows):
        if not s.startswith('HETATM') or (k[3] in {'HOH','WAT'} and k[5] in {'O','H','D'}):
            continue
        name=k[3]
        if name not in ION_TEMPLATES:
            raise ValueError('Unsupported heterogens in intact complex. Only water and explicit nonbonded Na+ or Cl- are supported.')
        expected='1+' if name=='NA' else '1-'
        if (k[4:]!=(name,name) or s[78:80]!=expected or s[16]!=' ' or sites[k[:3]]!=1
                or float(s[54:60])!=1 or not all(map(math.isfinite,_point(s)))):
            raise ValueError('Check '+name+' at '+k[0]+':'+str(k[1])+k[2]+'. Require a unique site, matching atom and element, '
                             'full occupancy, no alternate location and explicit '+expected+' charge.')
        found.append(dict(source=i,serial=int(s[6:11]),chain=k[0],number=k[1],icode=k[2],
                          name=name,xyz_A=list(_point(s))))
    return found


def add_ions(model,ions):
    """Append explicit ions after the trajectory protein and before bulk solvent."""
    from openmm import app, unit as u, Vec3
    top=app.Topology()
    positions=[]
    chain=None
    for ion in ions:
        label=ion['chain']
        if chain is None or label!=chain.id:
            chain=top.addChain(label)
        name=ion['name']
        residue=top.addResidue(name,chain,str(ion['number']),ion['icode'] or ' ')
        top.addAtom(name,app.Element.getBySymbol(name.title()),residue,formalCharge=ION_TEMPLATES[name][0])
        positions.append(Vec3(*ion['xyz_A']))
    model.add(top,positions*u.angstrom)


def check_ions(model,system,protein,ions):
    """Check actual order, coordinates, particle parameters and absence of bonding after solvation."""
    from openmm import NonbondedForce,unit as u
    atoms_by_index=list(model.topology.atoms())
    indexes=set(range(protein,protein+len(ions)))
    if any(a.index in indexes or b.index in indexes for a,b in model.topology.bonds()):
        raise ValueError('The ion model does not support bonded interactions.')
    if any(indexes.intersection(system.getConstraintParameters(i)[:2]) for i in range(system.getNumConstraints())):
        raise ValueError('Unexpected constraint on an input ion.')
    forces=[f for f in system.getForces() if isinstance(f,NonbondedForce)]
    if len(forces)!=1:
        raise ValueError('Cannot verify nonbonded parameters.')
    force=forces[0]
    if any(indexes.intersection(force.getExceptionParameters(i)[:2]) for i in range(force.getNumExceptions())):
        raise ValueError('Unexpected nonbonded exception on an input ion.')
    checked=[]
    positions=model.positions.value_in_unit(u.angstrom)
    for index,item in enumerate(ions,protein):
        atom=atoms_by_index[index]
        res=atom.residue
        name=item['name']
        if ((res.chain.id,int(res.id),res.insertionCode.strip(),res.name,atom.name,atom.element.symbol.upper())
                !=(item['chain'],item['number'],item['icode'],name,name,name)
                or math.dist(positions[index],item['xyz_A'])>1e-5):
            raise ValueError('Input ion identity or coordinates changed before minimization.')
        charge,sigma,epsilon=force.getParticleParameters(index)
        values=(charge.value_in_unit(u.elementary_charge),system.getParticleMass(index).value_in_unit(u.dalton),
                sigma.value_in_unit(u.nanometer),epsilon.value_in_unit(u.kilojoule_per_mole))
        if not all(math.isclose(a,b,rel_tol=1e-7) for a,b in zip(values,ION_TEMPLATES[name])):
            raise ValueError('The installed ion parameters differ from the verified Amber14 TIP3P template.')
        checked.append(dict(item,particle=index,charge_e=values[0],mass_Da=values[1],
                            sigma_nm=values[2],epsilon_kJ_mol=values[3]))
    return checked


def review_ions(info,mapping,raw,model,protein):
    ions=input_ions(list(atoms(raw)))
    audit=model['complex'].get('ions',[])
    if len(audit)!=len(ions):
        raise ValueError('Missing or unexpected input ions in the prepared system.')
    for j,(expected,item) in enumerate(zip(ions,audit)):
        source=expected['source']
        values=[item[k] for k in ('charge_e','mass_Da','sigma_nm','epsilon_kJ_mol')]
        if (any(item[k]!=v for k,v in expected.items()) or item['particle']!=protein+j
                or item['particle']>=model['atoms']
                or not all(math.isclose(a,b,rel_tol=1e-7) for a,b in zip(values,ION_TEMPLATES[expected['name']]))
                or mapping[source]!=[source,None,'excluded']):
            raise ValueError('Input ion map or parameters do not match the submitted complex.')
        # A system particle is not a protein trajectory index.
        mapping[source]=[source,None,'retained-ion']
    if ions:
        info['summary']+=f' {len(ions)} nonbonded input ions retained in the simulation. Playback covers protein atoms only.'
        info['retainedIons']=len(ions)


def _assembly(raw,rows,single=False):
    groups=_groups(rows)
    if len(groups)<(1 if single else 2) or '' in groups or '*' in groups:
        raise ValueError('Choose at least two protein chains with distinct nonblank IDs for all-chain mode.')
    input_ions(rows)
    if sum(s.startswith('MODEL ') for s in raw.splitlines())>1:
        raise ValueError('Choose one coordinate model for preparation.')
    if len({int(s[6:11]) for k,s in rows})!=len(rows):
        raise ValueError('Resolve duplicate atom serials.')
    active=None
    seen=set()
    for s in raw.splitlines():
        if s.startswith(('TER','HETATM')):
            active=None
        elif s.startswith('ATOM  ') and s[21]!=active:
            active=s[21]
            if active in seen:
                raise ValueError('A chain ID occurs in multiple segments. Resolve duplicate segments before preparation.')
            seen.add(active)
    for label,group in groups.items():
        if any(k[3] not in AMINO or not k[5] or s[16]!=' ' or not float(s[54:60])>0
               or not all(map(math.isfinite,_point(s))) for k,s in group):
            raise ValueError('Chain '+label+' needs standard, unambiguous protein atoms with elements and positive occupancy.')
        if len(set(k[:5] for k,s in group))!=len(group):
            raise ValueError('Duplicate atom sites on chain '+label+'.')
        errors=[]
        chain_sites(group,'Chain '+label,errors)
        if errors:
            raise ValueError(errors[0])
    return _disulfides(raw,rows)


def validate_complex(raw):
    """Cheap PDB-only checks for held all-chain requests before dispatch."""
    _assembly(raw,list(atoms(raw)))


def prepare_complex(raw,fix,single=False):
    """Validate the supplied assembly without canonical replacements or gap grafts."""
    rows=list(atoms(raw))
    ss=_assembly(raw,rows,single=single)
    fix.removeHeterogens(False)
    def site(r):
        return (r.chain.id,int(r.id),r.insertionCode.strip())
    actual={tuple(sorted((site(a.residue),site(b.residue)))) for a,b in fix.topology.bonds()
            if a.name==b.name=='SG'}
    if ss!=actual:
        raise ValueError('Disulfides in the parsed topology differ from the supplied SSBOND/CONECT records.')
    fix.findMissingResidues()
    if fix.missingResidues:
        raise ValueError('Resolve missing residues before preparing an intact complex.')
    fix.findMissingAtoms()
    if fix.missingAtoms or any(set(v)-{'OXT'} for v in fix.missingTerminals.values()):
        raise ValueError('Intact preparation requires complete heavy atoms except terminal OXT.')
    print('Keeping all protein chains',', '.join(_groups(rows)),'and',len(ss),'disulfides.',flush=True)
    return input_ions(rows)


def complex_audit(raw,protein,xyz_nm,scope='*'):
    """Check the pre-solvation coordinates and record physical changes on minimization."""
    rows=list(atoms(raw))
    result,_=_compare(raw,rows,protein,scope)
    if not result['ok']:
        raise ValueError(' '.join(result['issues']))
    original={k:_point(s) for k,s in rows if s.startswith('ATOM') and k[5] not in ('H','D','T')}
    final={k:tuple(float(x)*10 for x in xyz_nm[i])
           for i,(k,s) in enumerate(atoms(protein)) if k in original}
    before,after=_contacts(original),_contacts(final)
    return dict(chains=result['chains'],disulfides=result['disulfides'],cutoff_A=4,
                input_contacts=len(before),minimized_contacts=len(after),
                retained=len(before&after),lost=len(before-after),gained=len(after-before))


def compare(source, original, protein, chain):
    src=list(atoms(source))
    match_map(src,original)
    return _compare(source,src,protein,chain)


def _compare(source,src,protein,chain):
    cofactor=chain in ('@ATP','@ADP')
    assembly=chain=='*' or cofactor
    dst=list(atoms(protein))
    if not chain:
        chain=next((k[0] for k,s in src if s.startswith('ATOM') and k[4:] == ('CA','C')),None)
    def chosen(k,s):
        return (assembly or k[0]==chain) and s.startswith('ATOM')
    def heavy(k):
        return k[-1] not in ('H','D','T')
    mobile=[(k,s) for k,s in src if chosen(k,s)]
    if not mobile or not dst:
        raise ValueError('No matching prepared protein chain.')
    errors=[]
    if any(not s.startswith('ATOM') or s[16]!=' ' or not float(s[54:60])>0 for k,s in dst):
        errors.append('Prepared protein contains unexpected record types, alternates or zero occupancy.')
    if any(s[16]!=' ' or not float(s[54:60])>0 for k,s in mobile):
        errors.append('Resolve alternate or zero-occupancy sites on the selected chain.')
    if any(k[3] not in AMINO for k,s in mobile):
        errors.append('Only standard protein residues are supported.')
    if not assembly and any(k[0]==chain and s.startswith('HETATM') and
           (k[3] in AMINO or k[3] in {'MSE','ACE','NME','NH2','SEP','TPO','PTR','HYP','CSO'} or
            k[4:]==('CA','C')) for k,s in src):
        errors.append('Selected chain includes modified or capped residues.')
    links=set()
    if assembly:
        try:
            if cofactor:
                from studio_cofactor import parse
                clean=parse(source,chain)['raw']
                links=_assembly(clean,list(atoms(clean)),single=True)
            else:
                links=_assembly(source,src)
            if links!=_assembly(protein,dst,single=cofactor):
                errors.append('Disulfides changed between the input and the prepared protein.')
        except ValueError as exc:
            errors.append(str(exc))
    for label,raw in ([] if assembly else [('Input',source),('Prepared protein',protein)]):
        lines=raw.splitlines()
        if any(s.startswith(('LINK  ','SSBOND','CONECT','MODRES')) for s in lines):
            errors.append(label+' contains explicit links, disulfides or modifications requiring review.')
        active=None
        segments=0
        for s in lines:
            if s.startswith('ENDMDL'):
                break
            if s.startswith('TER'):
                active=None
            elif s.startswith('ATOM  '):
                current=s[21:22].strip()
                if current==chain and current!=active:
                    segments+=1
                active=current
        if segments>1:
            errors.append(label+' contains multiple segments with the selected chain ID.')
    before=Counter(k for k,s in mobile if heavy(k))
    after=Counter(k for k,s in dst if heavy(k))
    if not before or any(c!=1 for c in [*before.values(),*after.values()]):
        errors.append('Empty or ambiguous heavy-atom identities.')
    missing=before-after
    added=after-before
    if missing:
        errors.append('Missing or renamed protein heavy atoms. Inspect the atom map.')
    chains=_groups(mobile)
    ends={rows[-1][0][:4] for rows in chains.values()}
    if any(k[4:]!=('OXT','O') or k[:4] not in ends for k in added):
        errors.append('New heavy atoms beyond the terminal oxygen need review.')
    if assembly:
        residues=list(dict.fromkeys(k[:4] for k,s in mobile))
        matches=residues==list(dict.fromkeys(k[:4] for k,s in dst))
        fixed={k:_point(s) for k,s in mobile if heavy(k)}
        if any(math.dist(fixed[k],_point(s))>0.002 for k,s in dst if k in fixed):
            errors.append('Protein coordinates changed before minimization. Check the interface.')
    else:
        residues=chain_sites(mobile,'Input',errors)
        matches=residues==chain_sites(dst,'Prepared protein',errors)
    if not matches:
        errors.append('Residue sequence, chain or insertion codes changed.')
    # Retain indices into the frozen map and prepared topology, even for exclusions.
    by_site={k:i for i,(k,s) in enumerate(dst) if heavy(k)}
    matched=set()
    mapping=[]
    for i,(k,s) in enumerate(src):
        j=by_site.get(k) if chosen(k,s) else None
        if j is not None:
            matched.add(j)
        status=('excluded' if not chosen(k,s) else 'reprotonated' if not heavy(k)
                else 'missing' if j is None else 'matched')
        mapping.append([i,j,status])
    mapping.extend([None,j,'added'] for j in range(len(dst)) if j not in matched)
    drop=Counter((k[0] or 'blank') for k,s in src if not chosen(k,s)
                 and not (assembly and k[3] in ION_TEMPLATES and not errors))
    removed=sum(drop.values())
    label='Chains '+', '.join(chains) if assembly else 'Chain '+(chain or 'blank')
    notes=f'{label} · {len(residues)} residues · {len(matched)} heavy atoms mapped. '
    if assembly:
        notes+=f'{len(links)} verified disulfides. ' if not errors else ''
    notes+=f'{len(dst)-len(matched)} added (including {sum(not heavy(k) for k,s in dst)} hydrogens). '
    notes+=f'{sum(not heavy(k) for k,s in mobile)} input hydrogens replaced. '
    if not cofactor:
        notes+=f'{removed} excluded water atoms.' if assembly and not errors else f'{removed} atoms excluded from other chains or HETATM records.'
    if removed and not cofactor:
        notes+=' Excluded by chain: '+', '.join(f'{k} ({v})' for k,v in sorted(drop.items()))+'.'
    return dict(ok=not errors,summary=notes,issues=errors,matched=len(matched),
                chains=list(chains),disulfides=len(links),
                missing=sum(missing.values()),added=len(dst)-len(matched),excluded=removed),mapping


def verify_files(out, digest):
    base=Path(out)/'models/PDB'
    protocol=json.loads((out/'protocol.json').read_bytes())
    model=json.loads((base/'model.json').read_bytes())
    files=json.loads((base/'integrity.json').read_bytes())
    if (protocol.get('pdb_sha256')!=digest or model.get('reference_sha256')!=digest or
            set(files)!={'protein.pdb','system.xml','start_nm.npy','model.json'} or
            model.get('system_sha256')!=files['system.xml'] or
            any(sha((base/k).read_bytes())!=v for k,v in files.items())):
        raise ValueError('Prepared system differs from the frozen structure or file checksums.')
    return dict(hashes=files, protocol=sha(encoded(protocol)))


def review(out, manifest, digest, key):
    checks=verify_files(out,digest)
    base=Path(out)/'models/PDB'
    original=(base/'input.pdb').read_bytes()
    if sha(original)!=digest:
        raise ValueError('Preparation used a different input.')
    info,mapping=compare(original.decode(),manifest['atoms'],(base/'protein.pdb').read_text(),
                         manifest['settings']['chain'])
    if manifest['settings']['chain'] in ('*','@ATP','@ADP'):
        model=json.loads((base/'model.json').read_bytes())
        audit=model.get('complex')
        if not audit or audit['chains']!=info['chains'] or audit['disulfides']!=info['disulfides']:
            raise ValueError('Missing or inconsistent complex preparation audit.')
        info['interface']=audit
        if manifest['settings']['chain'] in ('@ATP','@ADP'):
            import studio_cofactor
            studio_cofactor.review(original.decode(),model,mapping,info,manifest['settings']['chain'])
        if audit.get('ions') or any(k[3] in ION_TEMPLATES for k,s in atoms(original.decode())):
            protein=sum(1 for _ in atoms((base/'protein.pdb').read_text()))
            if model['nprotein']!=protein:
                raise ValueError('Inconsistent protein boundary before input ions.')
            review_ions(info,mapping,original.decode(),model,protein)
        info['summary']+=(f" Interchain residue contacts at 4 Å among common heavy atoms · "
                          f"{audit['input_contacts']} before minimization, {audit['minimized_contacts']} after "
                          f"({audit['retained']} retained, {audit['lost']} lost, {audit['gained']} gained).")
    data=dict(version=1,key=key,source=digest,topology=info,inputs=checks,
              columns=['snapshot_index_0','protein_index_0','action'],mapping=mapping)
    data['token']=sha(encoded(data))
    return data
