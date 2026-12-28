"""CPU-only visualization of arbitrary protein dynamics from Peptide Studio."""
import csv
from functools import lru_cache
import json
from pathlib import Path
import re


VIEWER = 'visual_viewer'
MOVIE = 'visual_movie'
COMPARE = 'visual_compare'


def specs():
    from studio_dynamics import field, number, choice

    common = [
        field('folder', 'Dynamics output', 'folder', '', 'Select a task folder containing protocol.json, models and runs.'),
        field('model', 'Model', 'text', '', 'Leave blank for the first model, or enter a name from the models folder.', optional=True),
        number('replica', 'Run number', 0, 0, 100000, '0 selects the first run.'),
    ]
    second = [
        field('second_folder', 'Second dynamics output', 'folder', '', 'Leave blank to use another run in the same folder.', optional=True),
        field('second_model', 'Second model', 'text', '', 'Leave blank for the same model or the first model in a second folder.', optional=True),
        number('second_replica', 'Second run number', 0, 0, 100000, '0 selects the first other run.'),
    ]
    selection = [
        choice('stage', 'Stage', ['Production', 'Equilibration']),
        number('start_ps', 'Start after (ps)', 0, 0, 100000000, 'Time within the selected stage.'),
        number('end_ps', 'End at (ps)', 0, 0, 100000000, '0 includes the rest of the stage.'),
        field('chain', 'Chain ID', 'text', '', 'Leave blank to include all chains.', optional=True),
        field('residues', 'Residue numbers', 'text', '', 'Use comma-separated PDB numbers or ranges. Leave blank for the whole chain.', optional=True),
        number('frames', 'Maximum sampled frames', 120, 2, 1000, 'Sample evenly across the selected time window.'),
    ]
    movie = [
        number('fps', 'Frames per second', 20, 5, 60),
        number('seconds', 'Duration (seconds)', 12, 1, 120),
        field('rotate', 'Rotate camera', 'bool', True),
    ]

    def task(key, title, description, extra=(), options=()):
        return dict(id=key, title=title, description=description, env='main', resource='cpu',
                    fields=[*common, *extra, *selection, *options], presets=[])

    return [
        task(VIEWER, 'Interactive trajectory viewer',
             'Export a self-contained 3D viewer. Rotate the alpha-carbon trace, inspect residues and step through saved frames.'),
        task(MOVIE, 'Trajectory movie',
             'Export a 1280 × 720 MP4 with the alpha-carbon trace, RMSD and radius of gyration over time.', options=movie),
        task(COMPARE, 'Replica comparison plots',
             'Compare two runs using alpha-carbon RMSD from each run’s first selected frame and radius of gyration. Save a PNG and sampled values as CSV.', extra=second),
    ]


def _ranges(value):
    result = []
    for term in value.split(',') if value.strip() else []:
        match = re.fullmatch(r'\s*(-?\d+)(?:\s*-\s*(-?\d+))?\s*', term)
        if not match:
            raise ValueError('Enter PDB residue numbers or ascending ranges separated by commas.')
        low = int(match[1])
        high = int(match[2] or low)
        if low > high:
            raise ValueError('Use ascending residue ranges.')
        result.append((low, high))
    return result


def _selection(topology, p):
    """Map OpenMM atom order to contiguous alpha-carbon segments, splitting at chains and gaps."""
    indices, labels, segments = [], [], []
    ranges = _ranges(p['residues'])
    if len(p['chain']) > 1:
        raise ValueError('Enter a single PDB chain ID or leave it blank.')
    count = 0
    last = None
    for line in topology.read_text(encoding='utf-8').splitlines():
        if line.startswith('TER'):
            last = None
        if not line.startswith(('ATOM  ', 'HETATM')):
            continue
        count += 1
        if line[12:16].strip() != 'CA' or line[76:78].strip().upper() not in ('', 'C'):
            continue
        chain, name = line[21].strip(), line[17:20].strip()
        number = int(line[22:26])
        if (p['chain'] and chain != p['chain']) or (ranges and not any(a <= number <= b for a,b in ranges)):
            last = None
            continue
        indices.append(count - 1)
        labels.append(f'{chain or "–"} {name} {line[22:27].strip()}')
        segments.append(last == chain)
        last = chain
    if len(indices) < 2:
        raise ValueError('Select at least two alpha carbons. Check the chain and PDB residue numbers.')
    return count, indices, labels, segments


def _fit(xyz):
    """Kabsch fit to the first selected frame, with equal weight per selected Cα."""
    import numpy as np
    centered = np.asarray(xyz, dtype=float)
    centered = centered - centered.mean(axis=1, keepdims=True)
    u, _, vt = np.linalg.svd(centered.transpose(0, 2, 1) @ centered[0])
    u[:, :, -1] *= np.linalg.det(u @ vt)[:, None]
    fitted = centered @ u @ vt
    rmsd = np.sqrt(np.sum((fitted - centered[0]) ** 2, axis=2).mean(axis=1))
    rg = np.sqrt(np.sum(centered ** 2, axis=2).mean(axis=1))
    return fitted, rmsd, rg


def _compare(traces, out):
    from matplotlib.figure import Figure
    fig = Figure(figsize=(10, 6), layout='constrained', facecolor='white')
    axes = fig.subplots(2, 1, sharex=True)
    for ax, key, title in zip(axes, ('rmsd', 'rg'), ('Cα RMSD from each run’s first sampled frame (Å)', 'Cα radius of gyration (Å)')):
        for trace, color, style in zip(traces, ('#006b66', '#a04317'), ('-', '--')):
            ax.plot(trace['time'], trace[key], style, label=trace['title'], color=color, linewidth=1.8)
        ax.set_title(title, loc='left', color='#12323e', fontsize=12)
        ax.grid(axis='y', color='#dbe3e6')
        ax.spines[['top','right']].set_visible(False)
        ax.tick_params(colors='#3b5361')
    axes[0].legend(frameon=False, ncols=2)
    axes[1].set_xlabel(f"{traces[0]['stage']} time (ps)")
    fig.savefig(out/'comparison.png', dpi=160)


@lru_cache(maxsize=20)
def _font(size, bold=False):
    from PIL import ImageFont
    for name in (('segoeuib.ttf', 'DejaVuSans-Bold.ttf') if bold else ('segoeui.ttf', 'DejaVuSans.ttf')):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def _movie(trace, p, out):
    import numpy as np
    from PIL import Image, ImageDraw
    import imageio_ffmpeg
    points = trace['xyz']
    times = trace['time']
    radius = max(np.linalg.norm(points, axis=2).max(), .01)
    base = Image.new('RGB', (1280, 720), '#f8faf9')
    ink, muted, teal, copper = '#122e3a', '#48616e', '#00746b', '#a14922'
    pen = ImageDraw.Draw(base)
    pen.text((40, 28), trace['title'][:45], fill=ink, font=_font(32, True))
    pen.text((42, 80), f"{trace['stage']}   /   {len(trace['labels'])} alpha carbons   /   {len(times)} sampled frames",
             fill=muted, font=_font(20))
    pen.text((43, 671), 'Fitted to the first sampled frame. Color follows sequence order.', fill=muted, font=_font(17))
    charts = []
    for key, title, color, y in [('rmsd', 'Cα RMSD', teal, 128), ('rg', 'Cα radius of gyration', copper, 396)]:
        values = trace[key]
        xvals = 837 + (times - times[0]) * 390 / (times[-1] - times[0])
        yvals = y + 211 - (values - values.min()) * 93 / max(.01, np.ptp(values))
        pen.text((835, y), title, fill=ink, font=_font(22, True))
        pen.line((837, y+216, 1227, y+216), fill='#adbdc2', width=1)
        pen.line(list(zip(xvals, yvals)), fill=color, width=3)
        pen.text((837, y+224), f'{times[0]:g} ps', fill=muted, font=_font(15))
        pen.text((1227, y+224), f'{times[-1]:g} ps', fill=muted, font=_font(15), anchor='ra')
        charts.append((values, xvals, yvals, color, y))

    colors = np.linspace([56, 216, 205], [255, 181, 96], len(trace['labels']))
    count = p['fps'] * p['seconds']
    file = out/'rendering.mp4'
    encoder = imageio_ffmpeg.write_frames(str(file), base.size, fps=p['fps'], codec='libx264',
                                         quality=8, output_params=['-threads', '1'])
    encoder.send(None)
    try:
        for i in range(count):
            phase = i / (count - 1)
            frame = round(phase * (len(times) - 1))
            angle = 2 * np.pi * phase if p['rotate'] else 0
            c, s = np.cos(angle), np.sin(angle)
            coords = points[frame] @ np.array([[c,0,s], [0,1,0], [-s,0,c]]) / radius
            scene = Image.new('RGB', (1470, 1050), '#102937')
            draw = ImageDraw.Draw(scene)
            xy = coords[:,:2] * [476,-476] + [735,525]
            for n in np.argsort(coords[:,2]):
                color = tuple((colors[n] * (.76 + .24 * coords[n,2])).astype(int))
                a, b = xy[n]
                if trace['links'][n]:
                    draw.line([tuple(xy[n-1]), (a,b)], fill=color, width=10)
                draw.ellipse((a-7,b-7,a+7,b+7), fill=color)
            current = base.copy()
            current.paste(scene.resize((735,525), Image.Resampling.LANCZOS), (40,123))
            draw = ImageDraw.Draw(current)
            draw.text((60,141), f'{times[frame]:g} ps', fill='white', font=_font(22,True))
            for values, xs, ys, color, y in charts:
                draw.text((835,y+37), f'{values[frame]:.3f} Å', fill=color, font=_font(36,True))
                x, v = xs[frame], ys[frame]
                draw.line((x,y+105,x,y+216), fill=muted)
                draw.ellipse((x-6,v-6,x+6,v+6), fill=color)
            encoder.send(current.tobytes())
            if i % p['fps'] == 0:
                print(f'PROGRESS {40+int(59*phase)} Rendering frame {i+1} of {count}', flush=True)
    finally:
        encoder.close()
    if not file.exists() or not file.stat().st_size:
        raise ValueError('The movie encoder produced no output.')
    file.replace(out/'trajectory.mp4')



def _sources(task, p):
    """Resolve defaults only after a concrete task folder has been selected."""
    import studio_trajectory as source
    if task not in (VIEWER, MOVIE, COMPARE):
        raise ValueError('Unknown visualization task.')
    choices = [p.copy()]
    if task == COMPARE:
        second = p.copy()
        second.update(folder=p['second_folder'] or p['folder'],
                      model=p['second_model'] or ('' if p['second_folder'] else p['model']),
                      replica=p['second_replica'])
        choices.append(second)
    selected = set()
    for item in choices:
        root = Path(item['folder']).resolve()
        try:
            protocol = json.loads((root/'protocol.json').read_bytes())
            model = item['model'] or protocol['variants'][0]
            replica = item['replica'] or next((r for r in protocol['replicas']
                                                if (root, model.casefold(), r) not in selected), 0)
        except (IndexError, KeyError, ValueError, TypeError, AttributeError, OSError) as exc:
            raise ValueError('Choose a Studio dynamics output folder containing protocol.json, models and runs.') from exc
        if not replica or (root, model.casefold(), replica) in selected:
            raise ValueError('Select a different second run, model or task folder for comparison.')
        selected.add((root, model.casefold(), replica))
        item.update(replica=replica, model=model)
        meta = source.trajectory(item)
        if meta['count'] < 2:
            raise ValueError('Select a time window containing at least two saved frames.')
        _, indices, labels, links = _selection(meta['topology'], item)
        yield item, meta, indices, labels, links


def validate(task_id, params):
    list(_sources(task_id, params))


def _traces(task, p):
    import numpy as np
    import studio_trajectory as source
    for n, (item, meta, indices, labels, links) in enumerate(_sources(task, p)):
        print(f'PROGRESS {n*20} Reading run {meta["replica"]}', flush=True)
        pairs = [(time-meta['offset'], coordinates[:,indices]) for time,coordinates in
                 source.frames(item, sample=p['frames'])]
        times = np.concatenate([batch[0] for batch in pairs])
        xyz = np.concatenate([batch[1] for batch in pairs])
        fitted, rmsd, rg = _fit(xyz)
        # Avoid connecting residues across an unresolved gap in the first frame.
        for i in range(1, len(links)):
            if np.linalg.norm(xyz[0,i] - xyz[0,i-1]) > 4.6:
                links[i] = False
        title = f"{meta['model']}  ·  Run {meta['replica']}"
        if task == COMPARE:
            title = ('A  /  ' if n == 0 else 'B  /  ') + title
        yield dict(title=title, model=meta['model'], replica=meta['replica'], stage=meta['stage'],
                   time=times, xyz=fitted, rmsd=rmsd, rg=rg, labels=labels,
                   links=links, system=meta['system'])


_HTML = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trajectory viewer · Peptide Studio</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1120px;padding:2vh 4vw;color:#142e38;background:#fafbf9;
font:16px/1.45 'Segoe UI',sans-serif}header,section,nav{display:flex;align-items:center;gap:1em;flex-wrap:wrap}
header{justify-content:space-between}h1{font-size:1.4rem;margin:.4em 0}small,p,output{color:#41606b}p{margin:.7em 0;font-size:.9rem}
canvas{width:100%;height:clamp(280px,58vh,780px);background:#102937;display:block;touch-action:none;
cursor:grab}nav{margin:14px 0}button{font:inherit;background:white;color:inherit;border:1px solid #b6c5c9;
padding:.45em .9em;border-radius:4px;cursor:pointer}#play{min-width:5em;background:#086c65;color:white}
input{accent-color:#086c65;min-width:110px;flex:1}section{justify-content:space-between;
border-top:1px solid #cddadc;padding-top:.5em;font-size:.9em}b{color:#086c65;font-size:1.1em}
#time{font-variant-numeric:tabular-nums;min-width:6em;text-align:right}
</style>
<header><h1 id="heading"></h1><small>Peptide Studio &nbsp; / &nbsp; Trajectory viewer</small></header>
<canvas id="scene" aria-label="Rotatable three dimensional alpha-carbon trace"></canvas>
<nav><button id="play">Play</button><input type="range" aria-label="Saved frame" id="frame" value="0">
<output id="time"></output><button id="reset">Reset view</button></nav>
<section><span>Frame &nbsp;<b id="position"></b></span>
<span>Cα RMSD &nbsp;<b id="rmsd"></b></span>
<span>Cα radius of gyration &nbsp;<b id="rg"></b></span>
<span>Residue &nbsp;<b id="residue">—</b></span></section>
<p>Drag to rotate. Scroll to zoom. Tap a point to identify a residue.
The trace follows the selected alpha carbons in sequence order. Each frame is fitted to the first sampled frame.</p>
<script>
'use strict';
const data=__DATA__, $=id=>document.getElementById(id);
const canvas=$('scene'),ctx=canvas.getContext('2d'),range=$('frame');
$('heading').textContent=data.title+'  ·  '+data.stage;
range.max=data.xyz.length-1;
let yaw=0,pitch=0,zoom=1,selected=-1,start=null,projected=[],timer=null;
function draw(){
 const i=+range.value,w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(w,h)*.43*zoom;
 const dpi=window.devicePixelRatio||1;
 canvas.width=w*dpi;canvas.height=h*dpi;ctx.scale(dpi,dpi);
 const ax=Math.cos(yaw),bx=Math.sin(yaw),ay=Math.cos(pitch),by=Math.sin(pitch);
 projected=data.xyz[i].map(([x,y,z],j)=>{
   let a=ax*x-bx*z,b=bx*x+ax*z;
   return {x:w/2+scale*a/data.radius,y:h/2-scale*(ay*y-by*b)/data.radius,z:(by*y+ay*b)/data.radius,j};
 });
 ctx.lineCap='round';
 for(const a of [...projected].sort((a,b)=>a.z-b.z)){
   let j=a.j,ratio=j/(data.labels.length-1),shade=.78+.22*a.z;
   let color='rgb('+[60+195*ratio,216-35*ratio,205-109*ratio].map(n=>Math.round(n*shade)).join(',')+')';
   ctx.strokeStyle=color;ctx.lineWidth=4+2*a.z;
   if(data.links[j]){
      let b=projected[j-1];ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   }
   ctx.fillStyle=color;ctx.beginPath();ctx.arc(a.x,a.y,3.2+a.z,0,Math.PI*2);ctx.fill();
 }
 if(selected>=0){
   let a=projected[selected];ctx.strokeStyle='white';ctx.lineWidth=2;
   ctx.beginPath();ctx.arc(a.x,a.y,8,0,Math.PI*2);ctx.stroke();
 }
 $('residue').textContent=data.labels[selected]||'—';
 $('position').textContent=(i+1)+' / '+data.xyz.length;
 $('time').textContent=data.time[i]+' ps';
 for(const key of ['rmsd','rg'])$(key).textContent=data[key][i].toFixed(3)+' Å';
}
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=[e.clientX,e.clientY,yaw,pitch]};
canvas.onpointermove=e=>{if(start){yaw=start[2]+(e.clientX-start[0])*.009;pitch=start[3]+(e.clientY-start[1])*.009;draw()}};
canvas.onpointercancel=()=>start=null;
canvas.onpointerup=e=>{
 if(start && Math.hypot(e.clientX-start[0],e.clientY-start[1])<5){
   let best=14,depth=-Infinity;selected=-1;
   for(const a of projected){
     let dist=Math.hypot(a.x-e.offsetX,a.y-e.offsetY);
     if(dist<best || (dist===best&&a.z>depth)){selected=a.j;best=dist;depth=a.z}
   }
   draw();
 }
 start=null;
};
canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.35,Math.min(10,zoom*Math.exp(-e.deltaY*.001)));draw()};
$('reset').onclick=()=>{yaw=pitch=0;zoom=1;selected=-1;draw()};
$('play').onclick=()=>{
 if(timer){clearInterval(timer);timer=null;$('play').textContent='Play'}
 else{timer=setInterval(()=>{range.value=(+range.value+1)%data.xyz.length;draw()},100);$('play').textContent='Pause'}
};
range.oninput=draw;window.onresize=draw;draw();
</script></html>"""


def _viewer(trace, out):
    import numpy as np
    data = {key:trace[key] for key in ('title','stage','links','labels')}
    data.update(radius=max(.01,float(np.linalg.norm(trace['xyz'],axis=2).max())))
    for key in ('time','xyz','rmsd','rg'):
        data[key] = trace[key].round(5).tolist()
    packed = json.dumps(data,allow_nan=False,separators=(',',':')).replace('<',r'\u003c')
    (out/'viewer.html').write_text(_HTML.replace('__DATA__',packed), encoding='utf-8')


def run(task_id, params, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    traces = list(_traces(task_id,params))
    print('PROGRESS 40 Writing sampled frames and measurements', flush=True)
    with (out/'sampled.csv').open('w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(['trace','model','run','stage','stage_time_ps','alpha_carbons','ca_rmsd_A','ca_radius_of_gyration_A'])
        for n,t in enumerate(traces):
            for time,rmsd,rg in zip(t['time'],t['rmsd'],t['rg']):
                writer.writerow(['AB'[n],t['model'],t['replica'],t['stage'],time,len(t['labels']),rmsd,rg])
    metadata = [dict(title=t['title'],model=t['model'],replica=t['replica'],stage=t['stage'],
                     system_sha256=t['system'],selection=t['labels'],
                     first_ps=int(t['time'][0]),last_ps=int(t['time'][-1]),sampled_frames=len(t['time'])) for t in traces]
    (out/'sources.json').write_text(json.dumps(metadata, indent=2),encoding='utf-8')
    if task_id == COMPARE:
        _compare(traces, out)
    elif task_id == VIEWER:
        _viewer(traces[0], out)
    else:
        _movie(traces[0], params, out)
    print('PROGRESS 100 Visualization complete', flush=True)
