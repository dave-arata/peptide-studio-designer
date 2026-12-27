import {Viewport} from './viewport.js'
import {parsePDB} from './model.js'
import {parseSDF} from './ligand.js'
import {flexReceptor,recordBox} from './dock-model.js'
import {csv} from './reports.js'
import {checkDiagnostics,diagnosticTable,diagnosticCSV} from './diagnosis.js'

const fmt=(n,d=2)=>n.toFixed(d)
const methods={redock:'Redocking',crossdock:'Cross-docking',flex:'Flexible control'}

export function recoveryCounts(data) {
  return Object.entries(methods).filter(([key])=>data.cases.some(c=>c.method===key)).map(([key,label])=>{
    const runs=data.cases.filter(c=>c.method===key).flatMap(c=>c.searches)
    const hits=field=>runs.filter(r=>r[field]).length
    return [label,runs.length,hits('rank1_hit'),hits('top5_hit')]
  })
}

export function measurementCSV(data) {
  return csv([['method','receptor','ligand_source','ligand','flexible_sites','seed','rank','vina_kcal_mol',
    'ordered_rmsd_A','symmetry_rmsd_A','recovered','protein_ca_fit_A','heavy_pairs_below_2_A','target'],
    ...data.cases.flatMap(c=>c.poses.map(p=>[c.method,c.receptor,c.ligand,data.inputs[c.ligand].name,
      c.settings.flex.join(','),p.seed,p.rank,p.vina_kcal_mol,p.ordered_A,p.symmetry_A,p.recovered,c.caFit,p.clashPairs,data.target||'BRD4']))])
}

export function replayInputs(data,entry) {
  const protein=data.inputs[entry.receptor],ligand=data.inputs[entry.ligand]
  return [protein.pdb,ligand.input,(data.target||'BRD4')+' '+entry.receptor+' · '+ligand.name,structuredClone(entry.settings)]
}

function surrounding(model,atoms) {
  return model.residues.flatMap((r,i)=>r.atoms.some(index=>{
    const a=model.atoms[index]
    return atoms.some(b=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2<=3.8**2)
  })?[i]:[])
}

export function benchmark({body,actions,dialog,api,run,apply,fail,clearError,cancel}) {
  const io=window.studio
  body.innerHTML=[
    '<section id="bmStage"><div id="bmHeading"><b id="bmIdentity"></b><span id="bmKind"></span></div>',
    '<div class="dkViewport" id="bmCanvas" aria-label="Experimental and predicted poses"></div>',
    '<div class="dkViewBar"><select id="bmStyle" aria-label="Receptor display">',
    '<option value="sticks">Pocket sticks</option><option value="cartoon">Whole protein</option>',
    '<option value="none">Ligands only</option></select><button id="bmFit">Fit poses</button>',
    '<label class="bmPrediction"><input type="checkbox" id="bmDocked" checked>Predicted</label>',
    '<label class="bmCrystal"><input type="checkbox" id="bmCrystal" checked>X-ray</label>',
    '<label><input type="checkbox" id="bmBox">Box</label></div>',
    '<div id="bmReadout" role="status"></div></section>',
    '<section class="dkForms" id="bmSide">',
    '<label class="toolField">Experimental panel<select id="bmPanel"><option value="benchmark">BRD4 · First bromodomain</option><option value="benchmark2">CDK2 · Held-out kinase</option></select></label>',
    '<table><thead><tr><th>Test</th><th>Searches</th><th>Rank 1</th><th>Top 5</th></tr></thead><tbody id="bmTotals"></tbody></table>',
    '<p id="bmProtocol" class="bmMetric"></p><p id="bmConclusion"></p>',
    '<div class="dkRow"><label>Receptor and ligand<select id="bmCase"></select></label><label>Seed<select id="bmSeed"></select></label></div>',
    '<details id="bmDiagnosis" hidden><summary id="bmSummary"></summary>',
    '<p id="bmReason"></p><p id="bmHinge"></p>',
    '<table><thead><tr><th>Input · effort</th><th>Rank 1 Å</th><th>First ≤2 Å</th><th>Closest pose</th></tr></thead><tbody id="bmControlRows"></tbody></table>',
    '<div class="dkRow"><button id="bmOriginal">Original rank 1</button><button id="bmControlsCSV">All controls CSV</button></div>',
    '<p id="bmControlInfo" role="status"></p><p id="bmScoring"></p><p id="bmOverall"></p>',
    '<p>Select a closest pose to overlay it against the gray X-ray reference. The angle compares the aromatic-to-cyclohexyl ring direction. Hinge proximity is a distance test only. The table below retains the original search.</p></details>',
    '<p class="bmObservation" id="bmOutcome"></p>',
    '<div id="bmRanks"><table id="bmTable"><thead><tr><th>Rank</th><th>kcal/mol</th><th>Ordered Å</th><th>Sym. Å</th><th>≤2 Å</th><th title="Ligand–receptor heavy atom pairs closer than 2 Å">Clashes</th></tr></thead><tbody></tbody></table></div>',
    '<details><summary>How to read these results</summary>',
    '<p id="bmAlignment"></p>',
    '<p>RMSD measures the distance between poses. Ordered uses the original atom order. Sym. allows equivalent atoms to exchange while preserving the chemical graph and chirality.</p>',
    '<p>Clashes count ligand–receptor heavy atom pairs closer than 2 Å, including any moved side chains. Even a pose without clashes can miss its reference. Searches share structures and differ by seed. The counts do not represent independent experimental measurements.</p>',
    '<p>Open in Docking loads the protein, original 2D ligand and both seeds for review. The search generates its own 3D starting coordinates in a 26 Å cube at effort 2. The X-ray pose is reserved for evaluation.</p>',
    '<p id="bmSource"></p></details></section>'
  ].join('')
  actions.innerHTML='<button id="bmPNG">Save PNG</button><button id="bmCSV">All poses CSV</button><button class="primary" id="bmReplay">Open in Docking</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#bm'+id)
  const guard=fn=>async()=>{try{clearError();await fn()}catch(e){if(dialog.open)fail(e.message)}}
  let view,data,entry,receptor,reference,pose,record,model,fit
  function draw(reset=false) {
    const mode=get('Style').value
    const opts={style:mode==='cartoon'?'cartoon':'sticks',color:'chain',
      isolate:mode==='none'?[]:mode==='cartoon'?null:surrounding(model,[...record.atoms,...reference.atoms]),
      highlight:entry.method==='flex'?model.residues.flatMap((r,i)=>r.number===146?[i]:[]):[]}
    if(view.model!==model){
      const camera=view.model&&!reset?view.getCamera():null
      view.setModel(model,opts)
      if(camera)view.setCamera(camera)
    }else view.update(opts)
    view.dockOverlay({record:get('Docked').checked?record:null,reference:get('Crystal').checked?reference:null,
      grid:get('Box').checked?entry.settings:null})
    if(reset)view.fitGrid(fit)
  }
  function show(item,reset=false){
    pose=item
    get('ControlInfo').textContent=pose.control?'Selected pose · '+fmt(pose.theta,1)+'° from reference · '+pose.hinge+' of 2 hinge residues nearby':''
    record=parseSDF(pose.mol)[0]
    model=flexReceptor(receptor,entry.settings,pose)
    fit=recordBox({atoms:[...record.atoms,...reference.atoms]},2)
    draw(reset)
    get('Readout').textContent=(pose.control?pose.control+' · ':'')+'Seed '+pose.seed+' · pose '+pose.rank+'   /   '+fmt(pose.vina_kcal_mol)+
      ' kcal/mol   /   RMSD '+fmt(pose.symmetry_A)+' Å · '+(pose.recovered?'recovered':'outside 2 Å')
    for(const row of get('Table').tBodies[0].rows){
      const active=(!pose.arm||pose.arm==='baseline')&&row.sectionRowIndex===pose.rank-1
      row.classList.toggle('chosen',active)
      row.querySelector('button').setAttribute('aria-pressed',String(active))
    }
  }
  function selectSeed(){
    const seed=+get('Seed').value
    const poses=entry.poses.filter(p=>p.seed===seed),search=entry.searches.find(r=>r.seed===seed)
    const table=get('Table').tBodies[0]
    table.replaceChildren()
    for(const p of poses){
      const row=table.insertRow(),b=document.createElement('button')
      b.textContent=p.rank
      b.setAttribute('aria-label','Inspect pose '+p.rank)
      b.onclick=guard(()=>show(p))
      row.insertCell().append(b)
      for(const value of [fmt(p.vina_kcal_mol),fmt(p.ordered_A),fmt(p.symmetry_A),p.recovered?'Yes':'No'])
        row.insertCell().textContent=value
      if(p.recovered)row.lastChild.className='bmHit'
      const clashes=row.insertCell()
      clashes.textContent=p.clashPairs??'—'
      if(p.clashPairs)clashes.className='bmClash'
      row.onclick=e=>{if(!e.target.closest('button'))b.click()}
    }
    get('Ranks').scrollTop=0
    const hit=poses.find(p=>p.recovered)
    let outcome=hit?'First recovery at rank '+hit.rank+' ('+fmt(hit.symmetry_A)+' Å).':
      'None of the '+poses.length+' poses reached 2 Å. Closest was '+fmt(search.best_any_A)+' Å.'
    if(entry.method==='flex'){
      const pair=data.paired.find(p=>p.seed===seed)
      outcome+=' Rigid rank 1 was '+fmt(pair.rigid_rank1_A)+' Å. Ile146 moved up to '+fmt(pair.rank1_max_atom_shift_A)+' Å at rank 1.'
    }else if(entry.method==='crossdock')outcome+=' Protein fit RMSD '+fmt(entry.caFit)+' Å.'
    diagnosticTable(get,data,entry,seed,item=>guard(()=>show(item,true))())
    get('ControlsCSV').onclick=guard(()=>io.write('csv','CDK2 paired controls',diagnosticCSV(data.diagnostics),null))
    get('Outcome').textContent=outcome
    show(poses[0],true)
  }
  function selectCase(){
    entry=data.cases.find(c=>c.id===get('Case').value)
    receptor=parsePDB(data.inputs[entry.receptor].pdb)
    reference=parseSDF(entry.reference)[0]
    get('Identity').textContent=entry.receptor+'  ·  '+data.inputs[entry.ligand].name+' from '+entry.ligand
    get('Kind').textContent=methods[entry.method]
    selectSeed()
  }
  function start(panel) {
    data=panel
    const kinase=data.target==='CDK2'
    get('CSV').textContent=kinase?'Original poses CSV':'All poses CSV'
    get('Diagnosis').open=false
    get('Panel').value=kinase?'benchmark2':'benchmark'
    for(const key of ['Case','Totals','Seed'])get(key).replaceChildren()
    get('Protocol').textContent=(kinase?'Two':'Three')+' X-ray complexes · two seeds per pair · recovery within 2 Å of the X-ray ligand.'+(kinase?'':' Flexible control with Ile146 movable.')
    get('Conclusion').textContent=(kinase?'Original searches at effort 2 · 0/8 recovered. The closest of 69 poses was 2.55 Å away.':'Four cross-docking searches recovered a pose in the top five, all missed at rank 1.')+' Affinity ranking remains disabled.'
    get('Alignment').textContent='Redocking uses the original receptor. Cross-docking uses a different complex of the same target. The X-ray ligand follows the alignment of '+(kinase?290:125)+' protein Cα positions. No ligand fit is applied.'
    get('Source').textContent='Source · wwPDB '+(kinase?'1E1V and 1E1X. Both lack residues 36–43. The two related ligands come from one study.':'4BJX, 4LRG and 4CLB.')+' See the Scheduler benchmarks folder for inputs and methods.'
    for(const cells of recoveryCounts(data)){
      const row=get('Totals').insertRow()
      for(const value of cells)row.insertCell().textContent=value
    }
    for(const [key,label] of Object.entries(methods)){
      const group=document.createElement('optgroup')
      group.label=label
      for(const c of data.cases.filter(c=>c.method===key)){
        const title=c.receptor+'  ·  '+data.inputs[c.ligand].name+' from '+c.ligand+(key==='flex'?' · Ile146':'')
        group.append(new Option(title,c.id))
      }
      if(group.childElementCount)get('Case').append(group)
    }
    get('Case').value=kinase?data.cases[0].id:'4LRG-4LRG'
    for(const seed of data.cases[0].settings.seeds)get('Seed').add(new Option(String(seed),String(seed)))
    view??=new Viewport(get('Canvas'))
    selectCase()
    get('Case').onchange=guard(selectCase)
    get('Seed').onchange=guard(selectSeed)
    get('Style').onchange=guard(()=>get('Style').value==='cartoon'?(draw(),view.fit()):draw(true))
    get('Fit').onclick=guard(()=>view.fitGrid(get('Box').checked?entry.settings:fit))
    for(const key of ['Crystal','Docked','Box'])get(key).onchange=guard(()=>{
      if(!get('Crystal').checked&&!get('Docked').checked)get(key==='Crystal'?'Docked':'Crystal').checked=true
      draw()
      if(key==='Box')view.fitGrid(get('Box').checked?entry.settings:fit)
    })
    get('CSV').onclick=guard(()=>io.write('csv',(data.target||'BRD4')+' pose recovery',measurementCSV(data),null))
    get('PNG').onclick=guard(()=>io.write('png',entry.id+' seed '+pose.seed+' pose '+pose.rank,view.snapshot(),null))
    get('Replay').onclick=()=>apply('Opening search inputs…',()=>api.replaySearch(...replayInputs(data,entry)))
  }
  dialog.addEventListener('close',()=>view?.dispose(),{once:true})
  function load(key){
    return run('Loading experimental structures…',async()=>{
      try{
        const next=JSON.parse(await io.example(key))
        if(key==='benchmark2')next.diagnostics=checkDiagnostics(next,JSON.parse(await io.example('diagnostics')))
        return next
      }
      catch(error){get('Panel').value=data?.target==='CDK2'?'benchmark2':'benchmark';throw error}
    },start)
  }
  get('Panel').onchange=()=>load(get('Panel').value)
  return ()=>load('benchmark')
}
