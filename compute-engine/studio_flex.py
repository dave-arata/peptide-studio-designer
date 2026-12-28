"""Validation and coordinate mapping for Vina movable side chains.

Designer names the flexible residues by PDB chain and author number. Meeko
prepares two paired files. Preserve those identities through preparation,
the search, and review. Flexible and ligand serials can overlap in Vina.
"""
import math
import re

from studio_topology import AMINO, atoms, sha

ALLOWED = AMINO - {'GLY', 'ALA', 'PRO', 'CYS'}
BACKBONE = {'N', 'C', 'O', 'OXT'}
HYDROGEN = {'H','HD','HS'}
FILENAME = 'target_flex.pdbqt'


def validate(s):
    selected=s.get('flex', [])
    if (type(selected)!=list or len(selected)>4 or
            not all(type(k)==str and re.fullmatch('[A-Za-z0-9]:[1-9][0-9]{0,3}',k)
                    and k[0] in s['chains'] for k in selected)
            or len(set(selected))!=len(selected)):
        raise ValueError('Choose up to four distinct flexible side chains on the selected receptor, e.g. A:6.')


def coords(line):
    pos=tuple(float(line[i:i+8]) for i in (30,38,46))
    if not all(math.isfinite(v) for v in pos):
        raise ValueError('Invalid flexible atom coordinates.')
    return pos


def in_box(pos,center,size):
    return all(abs(x-c)<=length/2+1e-6 for x,c,length in zip(pos,center,size))


def sites(s,protein):
    """Check the unambiguous heavy-atom subset before launching any worker."""
    selected=s.get('flex')
    if not selected:
        return {}
    expected={}
    for (chain,num,ic,res,name,element),line in atoms(protein):
        site=f'{chain}:{num}'
        if site not in selected or ic:
            continue
        if res not in ALLOWED:
            raise ValueError('Choose a flexible side chain other than Gly, Ala, Pro or Cys at '+site+'.')
        if name in BACKBONE or element in ('H','D','T'):
            continue
        position=coords(line)
        if not in_box(position,s['center'],s['size']):
            raise ValueError('Include the alpha carbon and full side chain of '+site+' in the search box.')
        expected[site,name]=(res,position)
    for site in selected:
        names={name for k,name in expected if k==site}
        if not {'CA','CB'}<=names or len(names)<3:
            raise ValueError('Missing or incomplete flexible residue '+site+'. Use a positive number without an insertion code.')
    return expected


def split(block):
    """Vina emits the ligand first, then each BEGIN_RES ... END_RES group."""
    idx=block.find('BEGIN_RES ')
    return (block,'') if idx<0 else (block[:idx],block[idx:])


def _atom(line):
    if line[26].strip():
        raise ValueError('Insertion codes are unsupported for flexible side chains.')
    return (line[21]+':'+str(int(line[22:26])),line[12:16].strip())


def parse(text):
    current=None
    mapped={}
    residues=set()
    for line in text.splitlines():
        if line.startswith('BEGIN_RES '):
            _,res,chain,n=line.split()
            current_id=chain+':'+n
            if (current or current_id in residues or res not in ALLOWED or
                    not re.fullmatch('[A-Za-z0-9]:[1-9][0-9]{0,3}',current_id)):
                raise ValueError('Unsupported or duplicate residue in the flexible receptor.')
            current=(current_id,res)
            residues.add(current_id)
        elif line.startswith('END_RES '):
            _,res,chain,n=line.split()
            if current!=(chain+':'+n,res):
                raise ValueError('Invalid flexible residue boundary.')
            current=None
        elif line.startswith(('ATOM  ','HETATM')):
            key=_atom(line)
            if current!=(key[0],line[17:20].strip()):
                raise ValueError('An atom does not match its flexible residue.')
            kind=line.split()[-1]
            if kind in HYDROGEN:
                continue
            if key in mapped or key[1] in BACKBONE:
                raise ValueError('Duplicate or misplaced atom in flexible receptor.')
            mapped[key]=(current[1],kind,coords(line))
    if current or not 1<=len(residues)<=4:
        raise ValueError('Supply a flexible PDBQT containing one to four complete residues.')
    for site in residues:
        names={name for k,name in mapped if k==site}
        if not {'CA','CB'}<=names or len(names)<3:
            raise ValueError('Missing CA, CB or movable atoms in '+site+'.')
    return mapped


def prepare(rigid,flex,center,size,expected=None):
    """Check for missing, duplicated, shifted or out-of-box atoms."""
    prepared=parse(flex.read_text(encoding='ascii'))
    if expected is not None:
        if expected.keys()!=prepared.keys() or any(
                expected[k][0]!=res or math.dist(expected[k][1],pos)>.002
                for k,(res,_,pos) in prepared.items()):
            raise ValueError('Meeko side chains do not match the submitted receptor.')
    if any(not in_box(pos,center,size) for _,_,pos in prepared.values()):
        raise ValueError('The prepared flexible side chains must start inside the search box.')
    anchors={k[0]:set() for k in prepared}
    for line in rigid.read_text(encoding='ascii').splitlines():
        if not line.startswith(('ATOM  ','HETATM')) or line[26].strip():
            continue
        site,name=_atom(line)
        if site not in anchors or line.split()[-1] in HYDROGEN:
            continue
        if name not in BACKBONE or line[17:20].strip()!=prepared[site,'CA'][0]:
            raise ValueError('Use the rigid and flexible PDBQT files from the same split receptor.')
        if name in ('N','C') and not 1.1<math.dist(coords(line),prepared[site,'CA'][2])<1.8:
            raise ValueError('Rigid and flexible receptor coordinates do not share the same backbone.')
        anchors[site].add(name)
    if any(not {'N','C','O'}<=names for names in anchors.values()):
        raise ValueError('A flexible side chain has no matching rigid backbone.')
    return prepared


def positions(text,prepared):
    moved=parse(text)
    if moved.keys()!=prepared.keys() or any(
            prepared[k][:2]!=entry[:2] or
            (k[1] in ('CA','CB') and math.dist(prepared[k][2],entry[2])>.002)
            for k,entry in moved.items()):
        raise ValueError('Vina changed a flexible atom identity or backbone anchor.')
    return [dict(chain=site[0],number=int(site[2:]),name=name,x=x,y=y,z=z)
            for (site,name),(_,_,(x,y,z)) in sorted(moved.items()) if name!='CA']


def staged(out,pro):
    """Use the same paired input and hash for local and SSH workers."""
    if 'flex_sha256' not in pro:
        return None
    path=out/FILENAME
    if sha(path.read_bytes())!=pro['flex_sha256']:
        raise ValueError('Flexible receptor changed since the start of the search.')
    return path
