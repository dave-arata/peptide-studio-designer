"""Read saved Studio protein trajectories independently of sequence or residue numbering."""
from pathlib import Path
import hashlib
import json
import re


def source_fields():
    from studio_dynamics import field, number, choice
    return [
        field('folder', 'Dynamics output', 'folder', '', 'Choose the task folder containing protocol.json, models and runs.'),
        field('model', 'Model', 'text', '', 'Enter a subfolder name from models. Leave blank for a single model.', optional=True),
        number('replica', 'Run number', 0, 0, 100000, '0 selects the only run in a single-run task.'),
        choice('stage', 'Stage', ['Production', 'Equilibration']),
        number('start_ps', 'Start after (ps)', 0, 0, 100000000, 'Time within the selected stage.'),
        number('end_ps', 'End at (ps)', 0, 0, 100000000, '0 includes the rest of the stage.'),
        number('stride_frames', 'Use every nth frame', 1, 1, 100000, '1 reads every saved frame in the interval.'),
    ]


def _json(path):
    try:
        data=json.loads(path.read_bytes())
        if not isinstance(data,dict):
            raise ValueError('Metadata must be an object.')
        return data
    except (ValueError, OSError) as exc:
        raise ValueError('Cannot read '+path.name+'. Choose a complete Studio dynamics output.') from exc


def trajectory(p):
    """Validate metadata without loading frames. All reported times are absolute ps."""
    root = Path(p['folder']).resolve()
    protocol = _json(root/'protocol.json')
    try:
        options = protocol['parameters']
        variants, runs = protocol['variants'], protocol['replicas']
        stage = p.get('stage', 'Production')
        production = stage == 'Production'
        eq = protocol['eq_ps']
        length = protocol['production_ps'] if production else eq
        block = options['interval']
        spacing = options['stride' if production else 'eq_stride']
    except (KeyError, TypeError) as exc:
        raise ValueError('Select a dynamics task folder with saved trajectory frames.') from exc
    if (protocol.get('task', 'md_dynamics') != 'md_dynamics' or stage not in ('Production', 'Equilibration')
            or not isinstance(variants, list) or not variants or not isinstance(runs, list) or not runs
            or any(type(r) is not int or r < 1 for r in runs)
            or any(not isinstance(v,str) or not re.fullmatch('[A-Za-z0-9_-]+', v) for v in variants)):
        raise ValueError('Invalid trajectory metadata. Select a complete dynamics task folder.')
    model = p.get('model', '').strip()
    if not model and len(variants) == 1:
        model = variants[0]
    model = next((v for v in variants if v.casefold() == model.casefold()), None)
    if not model:
        raise ValueError('Choose a model from this task. Available models include ' + ', '.join(variants[:20]) + '.')
    replica = p.get('replica', 0) or (runs[0] if len(runs) == 1 else 0)
    if replica not in runs:
        raise ValueError('Choose a run number from this task. Available runs include ' + ', '.join(map(str, runs[:32])) + '.')
    topology = root/'models'/model/'protein.pdb'
    parts = root/'runs'/f'{model}_{replica}'
    if (not topology.is_file() or not parts.is_dir() or not topology.resolve().is_relative_to(root)
            or not parts.resolve().is_relative_to(root)):
        raise ValueError('Missing protein structure or trajectory folder for the selected run.')
    info = _json(topology.parent/'model.json')
    system = info.get('system_sha256')
    if not system or not isinstance(system, str):
        raise ValueError('Missing model system fingerprint.')
    integrity = topology.parent/'integrity.json'
    if integrity.is_file() and _json(integrity).get('protein.pdb') != hashlib.sha256(topology.read_bytes()).hexdigest():
        raise ValueError('The protein file has changed since the simulation.')
    atoms = sum(line.startswith((b'ATOM  ', b'HETATM')) for line in topology.read_bytes().splitlines())
    if atoms == 0 or info.get('nprotein', atoms) != atoms:
        raise ValueError('Protein atom count does not match the model.')
    every = p.get('stride_frames', 1)
    if (any(type(x) is not int for x in (block,spacing,every,eq,length))
            or min(block,spacing,every)<1 or eq<0 or block%spacing or eq%block or length%block):
        raise ValueError('Incompatible trajectory and checkpoint timing.')
    if length <= 0:
        raise ValueError('This simulation has no selected stage. Choose a different stage.')
    start, end = p.get('start_ps',0), p.get('end_ps',0) or length
    if not 0 <= start < end <= length:
        raise ValueError(f'Choose a window within 0–{length} ps of the selected stage.')
    offset = eq if production else 0
    first = offset + (start//spacing+1)*spacing
    stride = spacing * every
    count = 1 + (offset + end - first)//stride
    if count < 1:
        raise ValueError('There are no saved frames in this time window.')
    last = first + stride*(count-1)
    return dict(topology=topology, model=model, replica=replica, stage=stage, count=count,
                stride=stride, first=first, last=last, offset=offset, length=length, system=system,
                parts=parts, atoms=atoms, spacing=spacing, block=block)


def frames(p, sample=None):
    """Yield absolute times in ps and protein coordinates in Å, one block at a time."""
    import numpy as np
    t = trajectory(p)
    block, spacing = t['block'], t['spacing']
    if sample is None:
        selected = range(t['first'], t['last']+1, t['stride'])
    else:
        if sample <= 0:
            raise ValueError('Select at least one frame.')
        selected = t['first'] + t['stride']*np.linspace(0, t['count']-1, min(sample, t['count']), dtype=int)
    i = 0
    while i < len(selected):
        end = int((selected[i]+block-1)//block*block)
        j = i+1
        while j<len(selected) and selected[j] <= end:
            j += 1
        path = t['parts']/f'part_{end:07d}.npz'
        if not path.is_file() or not path.resolve().is_relative_to(t['parts'].resolve()):
            raise ValueError(f'Missing trajectory block at {end} ps. Choose a completed run or an earlier interval.')
        with np.load(path,allow_pickle=False) as data:
            if not {'time_ps','system','k_hold','xyz_nm'}.issubset(data.files):
                raise ValueError('Incomplete trajectory in '+path.name+'.')
            times = data['time_ps']
            if (str(data['system']) != t['system'] or
                    not np.array_equal(times, np.arange(end-block+spacing, end+1, spacing))):
                raise ValueError('Unexpected system or times in '+path.name+'.')
            if t['stage']=='Production' and data['k_hold'].item() != 0:
                raise ValueError('Expected unrestrained production frames.')
            xyz = data['xyz_nm']
            if xyz.shape != (len(times), t['atoms'], 3) or not np.isfinite(xyz).all():
                raise ValueError('Invalid protein coordinates in '+path.name+'.')
            which = np.searchsorted(times, selected[i:j])
            yield times[which], xyz[which].astype(float) * 10.0
        i = j
