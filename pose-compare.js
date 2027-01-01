import {poseCanvas} from './pose-canvas.js'
import {methods,strategies,metrics,readRecords,heavyCopy,comparisonRequest,fitCopy,featureRows,poseCSV,reviewJSON,fittedSDF} from './pose-compare-model.js'
import {examples} from './pose-examples.js'

const el=(tag,...values)=>{const node=document.createElement(tag);node.append(...values);return node}
const num=(n,d=3)=>Number.isFinite(n)?n.toFixed(d):'—'
const mark=(button,active)=>button.setAttribute('aria-pressed',String(active))
const shell=`
<header><h2 id="pcmpTitle">Compare poses &amp; shapes</h2>
<button id="pcmpPose">Atom positions</button><button id="pcmpShape">Shape &amp; features</button>
<button id="pcmpPharm" class="outline">Pharmacophore…</button><span id="pcmpVersion"></span><button id="pcmpClose">Done</button></header>
<div id="pcmpInputs">
  <label class="pcmpRef">Reference<select id="pcmpReference"></select></label>
  <button id="pcmpSwap" title="Swap reference and probe" aria-label="Swap reference and probe">⇄</button>
  <label class="pcmpPro">Probe<select id="pcmpProbe"></select></label>
  <button class="outline" id="pcmpFile">Add MOL / SDF…</button><button id="pcmpExample">Example</button>
</div>
<div id="pcmpBody">
  <div id="pcmpView">
    <div class="pcmpLine" id="pcmpBar"><div id="pcmpPoseFrames"><button id="pcmpFrame">Original</button><button id="pcmpAligned">Fitted copy</button></div>
      <label id="pcmpShapeFrames">Show<select id="pcmpStrategy" aria-label="Alignment to display"></select></label>
      <span id="pcmpCaption"></span><button id="pcmpReset">Reset view</button></div>
    <div id="pcmpScene"><canvas id="pcmpCanvas" aria-label="3D comparison, reference in teal and probe in orange" tabindex="0"></canvas>
      <div id="pcmpEmpty"><strong>Start with two 3D molecules</strong><p>Open a MOL or SDF, choose two shapes in Conformer lab or try the built-in example.</p>
      <p>Use 2–96 heavy atoms. Ordinary hydrogens can be removed on separate copies. Check the bond orders before comparing.</p><button class="primary" id="pcmpTry">Try a moved ligand</button></div>
    </div>
    <div class="pcmpLine" id="pcmpChecks">
      <label><input type="checkbox" id="pcmpNumbers">Atom numbers</label>
      <label id="pcmpErrorLabel"><input type="checkbox" id="pcmpErrors" checked>Pair distances</label>
      <label id="pcmpFeatureLabel"><input type="checkbox" id="pcmpFeatures" checked>Chemical features</label>
      <span id="pcmpPick" role="status"></span>
    </div>
    <div id="pcmpKey"></div>
    <details id="pcmpNotes"><summary>Sources, checks &amp; controls</summary><div id="pcmpDetail"></div>
      <p>Drag or use arrow keys to rotate. Scroll or press + / − to zoom. Home resets the camera. [ and ] cycle atoms, Enter selects.</p>
      <p>Use 3D V2000 files. Measurements use the numbers of the heavy-atom copies. Click a pair in the table to locate it. Calculations use a local CPU.</p></details>
  </div>
  <section id="pcmpSide">
    <div class="pcmpLine" id="pcmpOptions">
      <label id="pcmpMethodLabel">Method<select id="pcmpMethod"></select></label>
      <label id="pcmpToleranceLabel">Match centers within<input id="pcmpTolerance" type="number" min="0.1" max="5" step="any" value="1.5">Å</label>
      <button id="pcmpRun" class="primary">Compare</button>
    </div>
    <label id="pcmpMapLabel">Probe : reference<input id="pcmpMap" placeholder="1:1 2:2 3:3" maxlength="900" autocomplete="off"></label>
    <p id="pcmpHint"></p>
    <div id="pcmpSummary"></div>
    <div id="pcmpTable" tabindex="0" aria-label="Measurements"></div>
    <div id="pcmpCaveat"></div>
  </section>
</div>
<footer><span role="status" id="pcmpStatus"></span>
<button id="pcmpCSV">Measurements CSV</button><button id="pcmpReport">Full report</button><button id="pcmpSDF" class="outline">Save fitted SDF</button></footer>`

function table(headers,rows,select){
  const node=el('table'),head=node.createTHead().insertRow(),body=node.createTBody()
  for(const h of headers){const cell=el('th',h);cell.scope='col';head.append(cell)}
  for(const [i,row] of rows.entries()){
    const tr=body.insertRow()
    for(const [k,value] of row.entries()){
      const cell=tr.insertCell()
      if(select&&k===0){
        const button=el('button',value)
        button.onclick=()=>select(i)
        button.setAttribute('aria-label','Inspect '+row.join(' · '))
        cell.append(button)
      }else cell.textContent=value
    }
    if(select)tr.onclick=e=>{if(!e.target.closest('button'))select(i)}
  }
  return node
}

export function openPoseCompare({io,records=[],save,method='fixed',context='',initialShape=false}){
  const dialog=el('dialog')
  dialog.id='poseCompare'
  dialog.setAttribute('aria-labelledby','pcmpTitle')
  dialog.innerHTML=shell
  const $=k=>dialog.querySelector('#pcmp'+k)
  const click=(k,fn)=>{$(k).onclick=async()=>{try{await fn()}catch(e){say(e.message,true)}}}
  const say=(message,warning=false)=>{$('Status').textContent=message;$('Status').classList.toggle('pcmpBad',warning)}
  const choices=[],omitted=[]
  let shape=initialShape,epoch=0,busy=false,review=null,fit=null,highlight=null,before=true,active=null,inputs=[],rows=[],modeResult={}
  const reference=()=>choices[Number($('Reference').value)]
  const probe=()=>choices[Number($('Probe').value)]
  const pair=()=>probe()&&reference()&&probe()!==reference()
  const needsHeavy=()=>[reference(),probe()].some(m=>m&&m.atoms.length>m.heavyAtoms)
  const canvas=poseCanvas($('Canvas'),pick)
  const data=()=>review?.data
  for(const [key,[label]] of Object.entries(methods))$('Method').add(new Option(label,key))
  $('Method').value=Object.hasOwn(methods,method)?method:'fixed'
  function selectedRow(i,focus=false){
    const tr=$('Table').querySelectorAll('tbody tr')
    tr.forEach((n,j)=>{
      n.classList.toggle('pcmpSelected',j===i)
      mark(n.querySelector('button'),j===i)
    })
    if(focus&&tr[i])tr[i].scrollIntoView({block:'nearest'})
  }
  function inspect(i,focus=false){
    const r=rows[i]
    if(!r)return
    selectedRow(i,focus)
    if(shape){
      const f=x=>x?.atoms.join(', ')||'—'
      highlight={probe:r.probe?.atoms[0],reference:r.reference?.atoms[0]}
      $('Pick').textContent=r.type+' · P '+f(r.probe)+' / R '+f(r.reference)
    }else{
      highlight=r
      $('Pick').textContent='P '+r.probe+' → R '+r.reference+' · '+num(before?r.before:r.after)+' Å'
    }
    draw()
  }
  function pick({side,atom}){
    if(!shape&&$('Method').value==='map'&&!needsHeavy()&&!active&&!busy){
      const other=side==='probe'?'reference':'probe'
      if(highlight?.[other]){
        const pair={...highlight,[side]:atom}
        const map=$('Map')
        map.value=[map.value.trim(),pair.probe+':'+pair.reference].filter(Boolean).join(' ')
        settings()
        $('Pick').textContent='Added P '+pair.probe+' → R '+pair.reference
        say('Click a probe atom and its reference partner to add another pair.')
        return
      }
      say('Now click the corresponding '+other+' atom.')
    }
    const i=rows.findIndex(r=>shape?r[side]?.atoms.includes(atom):r[side]===atom)
    if(i>=0)return inspect(i,true)
    const mol=side==='probe'?probe():reference()
    highlight={[side]:atom}
    selectedRow(-1)
    $('Pick').textContent=(side==='probe'?'Probe ':'Reference ')+mol.atoms[atom-1].element+atom
    draw()
  }
  function draw(){
    const visible=!!pair()
    $('Empty').hidden=visible
    $('Canvas').hidden=!visible
    if(!visible)return
    canvas.show({reference:reference(),probe:before?probe():fit,pairs:active?.pairs||[],before,highlight,
      referenceFeatures:active?.referenceFeatures||[],probeFeatures:active?.probeFeatures||[],matches:active?.matches||[],
      showFeatures:shape&&$('Features').checked,showErrors:!shape&&$('Errors').checked,showNumbers:$('Numbers').checked})
  }
  function controls(){
    mark($('Pose'),!shape);mark($('Shape'),shape)
    mark($('Frame'),before);mark($('Aligned'),!before)
    for(const id of ['MethodLabel','ErrorLabel','PoseFrames'])$(id).hidden=shape
    for(const id of ['ToleranceLabel','FeatureLabel','ShapeFrames'])$(id).hidden=!shape
    const m=$('Method').value
    $('MapLabel').hidden=shape||m!=='map'||needsHeavy()
    $('Hint').textContent=shape?'Compare both fits against the same original. A feature match needs the same type and a center within the chosen distance.':methods[m][1]
    $('Key').textContent=shape?'D donor · A acceptor · Ar aromatic · + / − charge · H hydrophobic. Dashed outlines indicate unmatched sites. Directions are estimates.':
      'Teal stays fixed. Orange is the probe. Only the original view preserves both input positions.'
    $('Caption').textContent=!pair()?'':shape&&active?active.matches.length+' feature matches':before?'Input coordinates':'Probe moved to reference'
    $('Frame').disabled=!fit
    $('Aligned').disabled=!fit
    $('Strategy').disabled=!review
    $('Errors').disabled=!active?.pairs?.length
    $('Features').disabled=!active
    $('Swap').disabled=!pair()
    $('Pharm').disabled=busy||!reference()
    $('Run').disabled=busy||!pair()
    $('Run').textContent=busy?'Working…':needsHeavy()?'Make heavy copies':'Compare'
    if(!shape&&m==='map'&&!active)$('Hint').textContent='Click a probe atom, then its reference partner. You can also type at least three non-collinear pairs.'
    if(needsHeavy())$('Hint').textContent='Remove ordinary hydrogen atoms on a copy before comparing. Heavy atoms retain their coordinates. Check the original numbers under Sources.'
    $('SDF').disabled=!save||!fit||before
    $('SDF').title=before?'Select a fitted copy first':'Write the fitted probe as a separate record'
    $('CSV').disabled=$('Report').disabled=!save||!review
    const source=mol=>mol?[mol.name,mol.source,mol.atoms.length+' atoms'].filter(Boolean).join(' · '):'Choose a structure'
    const note=$('Detail')
    note.replaceChildren(el('p','Reference · '+source(reference())),el('p','Probe · '+source(probe())))
    for(const [side,mol] of [['Reference',reference()],['Probe',probe()]])if(mol?.sourceAtoms)
      note.append(el('p',side+' · copy → original atom numbers · '+mol.sourceAtoms.map((v,i)=>(i+1)+'→'+v).join('  ')))
    if(context)note.append(el('p',context))
    if(active?.stereo)note.append(el('p',active.stereo))
    if(active?.bestFixedMap?.length)note.append(el('p','Lowest fixed-frame map · '+active.bestFixedMap.map(p=>p.join(':')).join(' ')))
    if(active?.grid)note.append(el('p','Volumes use weighted heavy-atom shells on a '+active.grid.spacing+' Å lattice. USR and USRCAT compare shape descriptors independently of orientation.'))
    for(const item of [...(active?.warnings||[]),...Object.values(data()?.unavailable||{})])note.append(el('p',item))
    for(const issue of omitted.slice(0,12))note.append(el('p',issue))
    $('Notes').querySelector('summary').textContent='Sources, checks & controls'+(omitted.length?' · '+omitted.length+' skipped':'')
  }
  function reset(clearCache=true){
    epoch++
    if(clearCache)modeResult={}
    busy=false
    review=fit=active=highlight=null;rows=[];before=true
    $('Pick').textContent=$('Caveat').textContent=$('Version').textContent=''
    $('Table').replaceChildren();$('Summary').replaceChildren()
    $('Strategy').replaceChildren(new Option('Original','current'))
    controls();draw()
    if(pair()){
      const tips=probe().origin==='generated'||reference().origin==='generated'?'Generated conformers have no receptor frame.':
        'Original-frame RMSD is meaningful only if both records share a coordinate frame.'
      say(tips)
    }else say(omitted.length?'Skipped '+omitted.length+' incompatible record(s). '+omitted[0]:'Add two 3D records or try the example.',!!omitted.length)
  }
  function positions(){
    const d=data()
    const overview=$('Summary')
    const measure=(label,value)=>el('div',el('span',label),el('strong',value))
    const line=el('div',measure('Original RMSD',num(d.originalRmsd)+' Å'))
    line.className='pcmpMeasures'
    if(fit)line.append(measure('Fitted RMSD',num(d.alignedRmsd)+' Å'))
    if(d.tfd!=null)line.append(measure('TFD · '+d.torsions+' torsions',num(d.tfd,4)))
    if(d.o3a!=null)line.append(measure('O3A score',num(d.o3a,2)))
    if(d.bestFixedRmsd!=null)line.append(measure('Best fixed map',num(d.bestFixedRmsd)+' Å'))
    rows=d.pairs
    const n=d.counts
    const maps=d.method==='symmetry'?' · '+d.limits.matchesEvaluated+' maps (limit '+d.limits.maxMatches+')':''
    overview.replaceChildren(line,el('p',d.mapping+' · '+rows.length+' pairs from '+n.probe+' probe / '+n.reference+' reference atoms'+maps))
    const atom=(mol,i)=>mol.atoms[i-1].element+i
    const body=table(['Probe','Reference','Original · Å',...(fit?['Fitted · Å']:[])],rows.map(r=>[
      atom(probe(),r.probe),atom(reference(),r.reference),num(r.before),...(fit?[num(r.after)]:[])]),inspect)
    $('Table').replaceChildren(body)
    $('Caveat').textContent=d.warnings[0]||'Select a row or atom to inspect the pair.'
  }
  function shapes(){
    const d=data(),m=active
    const keys=Object.keys(strategies)
    const summary=table(['Measure',...Object.values(strategies)],metrics.map(([id,label,digits,pct])=>[label,...keys.map(key=>{
      const score=d.variants[key]?.after[id]
      return pct&&Number.isFinite(score)?num(score*100,digits)+'%':num(score,digits)
    })]))
    for(const tr of summary.rows)tr.cells[keys.indexOf(m.method)+1].classList.add('pcmpSelected')
    rows=featureRows(m.referenceFeatures,m.probeFeatures,m.matches)
    const unmatched=rows.filter(x=>!x.reference||!x.probe).length
    $('Summary').replaceChildren(summary,el('p',m.matches.length+' matched · '+unmatched+' unmatched · '+d.tolerance+' Å tolerance'))
    const list=table(['Feature','Probe','Ref.','Gap · Å','Angle · °'],rows.map(r=>[
      r.type,r.probe?.atoms.join(',')||'—',r.reference?.atoms.join(',')||'—',num(r.distance,2),num(r.angle,1)]),inspect)
    for(const [i,row] of rows.entries())if(!row.probe||!row.reference)list.tBodies[0].rows[i].className='pcmpAbsent'
    $('Table').replaceChildren(rows.length?list:el('p','No display features detected.'))
    $('Caveat').textContent=Object.keys(d.unavailable).length?'Some fits failed. See Sources, checks & controls.':
      'Angles describe direction only. The fit uses RDKit chemical colors, scored separately from the feature list.'
  }
  function display(){
    highlight=null;$('Pick').textContent=''
    active=shape?data().variants[$('Strategy').value]:data()
    fit=fitCopy(probe(),active)
    before=!fit
    if(shape)shapes()
    else positions()
    $('Version').textContent='RDKit '+active.rdkit
    controls();draw()
    const issue=active.warnings?.find(s=>/no shared|no display|partial|unsupported/i.test(s))
    const generated=probe().origin==='generated'||reference().origin==='generated'
    say(issue||(generated?'Generated conformers have no receptor frame. The fit compares geometry only.':'Only the probe copy can move. A fitted overlay cannot establish docking recovery or binding strength.'),!!issue)
  }
  function result(value){
    review=value
    if(shape){
      const strategiesAvailable=Object.keys(strategies).filter(k=>data().variants[k])
      $('Strategy').replaceChildren(...strategiesAvailable.map(k=>new Option(strategies[k],k)))
      $('Strategy').value=strategiesAvailable.at(-1)
    }
    display()
  }
  function settings(){
    const next=shape?'shape':'pose'
    delete modeResult[next]
    reset(false)
  }
  function switchTo(next){
    if(next===shape)return
    shape=next;reset(false)
    const cached=modeResult[shape?'shape':'pose']
    if(cached)result(cached)
  }
  async function compare(){
    if(busy)return
    if(needsHeavy()){
      const token=++epoch
      busy=true;controls();say('Checking ordinary hydrogens and preserving heavy-atom positions…')
      try{
        const converted=[]
        for(const side of ['Reference','Probe']){
          const index=$(side).selectedIndex,record=choices[index]
          if(record.atoms.length===record.heavyAtoms)continue
          const heavy=await io.compute('request',{action:'chemistry',op:'poseHeavy',params:{mol:record.mol}})
          if(!dialog.open||token!==epoch)return
          converted.push([index,heavyCopy(record,heavy)])
        }
        for(const [i,record] of converted){
          choices[i]=record
          for(const k of ['Reference','Probe'])$(k).options[i].text=(i+1)+' · '+record.name
        }
        change()
        say('Heavy copies ready. Review the original numbers under Sources, then choose Compare.')
      }catch(e){if(dialog.open&&token===epoch)say(e.message,true)}
      finally{if(token===epoch){busy=false;controls()}}
      return
    }
    const request=comparisonRequest({reference:reference(),probe:probe(),shape,method:$('Method').value,map:$('Map').value,tolerance:$('Tolerance').valueAsNumber})
    settings()
    const token=epoch
    busy=true;controls();say('Comparing on the local Scheduler CPU…')
    try{
      const response=await io.compute('request',{action:'chemistry',...request})
      if(!dialog.open||token!==epoch)return
      if(response?.version!=='ps-pose-review/1'||response.method!==(shape?'shapes':request.params.method))throw Error('Update the Scheduler chemistry tools and try again.')
      const reviewed={reference:reference(),probe:probe(),data:response}
      result(reviewed)
      modeResult[shape?'shape':'pose']=reviewed
    }catch(e){
      if(dialog.open&&token===epoch){reset(false);say(e.message,true)}
    }finally{if(token===epoch){busy=false;controls()}}
  }
  function frame(flag){
    if(!fit)return
    before=flag;controls();draw()
    if(highlight&&rows.includes(highlight))inspect(rows.indexOf(highlight))
  }
  function change(){
    $('Map').value=''
    reset()
    canvas.reset()
  }
  function load(items,start=false){
    const {records:added,errors}=readRecords(items,{allowHydrogens:true})
    const index=choices.length
    omitted.push(...errors)
    if(!added.length&&index){
      controls();say(errors[0]||'No 3D molecules found.',true);return
    }
    if(index+added.length>2000)throw Error('Load at most 2,000 structures per comparison window.')
    const previous=$('Reference').value
    choices.push(...added)
    for(const key of ['Reference','Probe']){
      $(key).replaceChildren(...choices.map((r,i)=>new Option((i+1)+' · '+r.name,i)))
      if(!choices.length)$(key).add(new Option('No 3D records',''))
      $(key).disabled=!choices.length
    }
    $('Reference').selectedIndex=start||!index||added.length>1?index:Number(previous)
    $('Probe').selectedIndex=added.length>1?index+1:index
    change()
    if(errors.length&&added.length)say('Added '+added.length+'. Skipped '+errors.length+' record(s). See Sources, checks & controls.')
  }
  function demo(){
    if(!inputs.length){
      const at=choices.length
      load(examples,true)
      inputs=examples.map((_,i)=>at+i)
    }
    $('Reference').selectedIndex=inputs[shape?3:0];$('Probe').selectedIndex=inputs[shape?4:1]
    $('Method').value='fit'
    change()
    return compare()
  }
  click('Example',demo);click('Try',demo)
  click('File',async()=>{
    const file=await io.open('ligand')
    if(dialog.open&&file)load([{text:file.text,source:file.name+file.ext}])
  })
  click('Pharm',async()=>{
    const items=[reference(),...(pair()?[probe()]:[])].map(r=>({text:r.mol,name:r.name,source:r.source,origin:r.origin}))
    const alignment=shape&&active?active.method:'current'
    const {openPharmacophore}=await import('./pharmacophore.js')
    if(dialog.open)openPharmacophore({io,records:items,save,alignment})
  })
  click('Swap',()=>{
    const index=$('Reference').selectedIndex
    $('Reference').selectedIndex=$('Probe').selectedIndex
    $('Probe').selectedIndex=index
    change()
  })
  $('Reference').onchange=$('Probe').onchange=change
  $('Map').oninput=$('Tolerance').oninput=settings
  $('Method').onchange=()=>{if($('Method').value==='map')$('Numbers').checked=true;settings()}
  $('Strategy').onchange=display
  for(const id of ['Numbers','Features','Errors'])$(id).onchange=draw
  click('Frame',()=>frame(true));click('Aligned',()=>frame(false))
  click('Reset',()=>canvas.reset())
  click('Pose',()=>switchTo(false));click('Shape',()=>switchTo(true));click('Run',compare)
  async function exportFile(file,content){
    const token=epoch
    if(await save(file,content)&&dialog.open&&token===epoch)say('Saved '+file+'.')
  }
  click('CSV',()=>exportFile('pose-measurements.csv',poseCSV(review)))
  click('Report',()=>exportFile('pose-comparison.json',reviewJSON(review)))
  click('SDF',()=>exportFile('fitted-probe.sdf',fittedSDF(review,active)))
  click('Close',()=>dialog.close())
  dialog.onclose=()=>{epoch++;canvas.destroy();dialog.remove()}
  document.body.append(dialog)
  dialog.showModal()
  load(records)
  return dialog
}
