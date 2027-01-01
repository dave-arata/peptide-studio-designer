import {poseCanvas} from './pose-canvas.js'
import {readRecords,heavyCopy,fitCopy} from './pose-compare-model.js'
import {examples} from './pose-examples.js'
import {fromScaffold,toScaffold} from './pharmacophore-scaffold.js'
import {types,siteName,emptyPattern,patternCopy,derivePattern,withoutSite,withRange,distance,addSite,
  patternFile,readPattern,generationSummary,testRows,matchCsv} from './pharmacophore-model.js'

const el=(tag,...values)=>{const node=document.createElement(tag);node.append(...values);return node}
const fmt=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'—'
const options=(select,items)=>select.replaceChildren(...items.map(([label,value])=>new Option(label,value)))
const tabs=['Sites','Limits','Results','Exchange']
const shell=`
<header><h2 id="ph4Title">Pharmacophore builder</h2>
<button id="ph4Example">Example</button><button id="ph4File">Add MOL / SDF…</button>
<span class="ph4Flex"></span><button id="ph4Load">Open pattern…</button><button class="outline" id="ph4Save">Save pattern</button><button id="ph4Close">Done</button></header>
<div id="ph4Inputs">
  <label class="ph4Ref">Reference<select id="ph4Ref"></select></label>
  <label class="ph4Pro">Probe<select id="ph4Probe"></select></label>
  <label>Frame<select id="ph4Frame"><option value="current">Original</option><option value="shape">Fit by shape</option><option value="feature">Fit by shape + features</option></select></label>
  <button id="ph4Match" class="primary">Test probe</button>
</div>
<div id="ph4Body">
  <section id="ph4Left">
    <div class="ph4Row"><strong id="ph4Info"></strong><span class="ph4Flex"></span><button id="ph4Undo">Undo</button><button id="ph4Redo">Redo</button><button id="ph4Reset">Reset view</button></div>
    <div id="ph4Scene"><canvas id="ph4Canvas" tabindex="0" aria-label="3D pharmacophore and molecules"></canvas>
      <div id="ph4Empty"><strong>Where should a molecule make contact?</strong><p>Start with a 3D molecule or place your own sites. A pattern describes where features such as a hydrogen bond donor or an aromatic ring should be.</p>
      <button id="ph4Try" class="primary">Compare salicylic acid and aspirin</button></div>
    </div>
    <div class="ph4Row" id="ph4Legend">
      <label><input type="checkbox" id="ph4Radii" checked>Tolerances</label>
      <label><input type="checkbox" id="ph4ShowRef" checked>Reference</label>
      <label><input type="checkbox" id="ph4ShowProbe" checked>Probe</label>
      <label><input type="checkbox" id="ph4ShowSites">Probe sites</label>
      <label><input type="checkbox" id="ph4Numbers">Atom IDs</label>
    </div>
    <p class="ph4Help">Teal sites define the pattern. Dashed circles are optional. Purple ! marks a missing site. Red X marks excluded space. Click a site to edit or an atom to set a position.</p>
    <div class="ph4Row" id="ph4Placer"><span id="ph4Picked">Place at origin</span><select id="ph4NewType" aria-label="Type of new site"></select><button id="ph4Add" class="outline">Add site</button><button id="ph4KeepOut">Exclude volume</button></div>
    <details id="ph4Audit"><summary id="ph4AuditTitle">Sources &amp; checks</summary><div id="ph4AuditBody"></div></details>
  </section>
  <section id="ph4Right">
    <nav class="ph4Row"><button id="ph4Sites">Sites</button><button id="ph4Limits">Distances</button><button id="ph4Results">Results</button><button id="ph4Exchange">Easy-Scaffold</button></nav>
    <div id="ph4Panel"></div>
  </section>
</div>
<footer><span id="ph4Status" role="status"></span><button id="ph4CSV">Table CSV</button><button id="ph4Report" class="outline">Full report</button></footer>`

function button(name,fn,id){
  const b=el('button',name)
  b.type='button'
  if(id)b.id='ph4'+id
  b.onclick=fn
  return b
}
function line(...items){const n=el('div',...items);n.className='ph4Row';return n}
function textLine(value,cls='ph4Help'){const n=el('p',value);n.className=cls;return n}
function number(name,value,min,max,id){
  const input=el('input');input.type='number';input.step='any'
  input.min=min;input.max=max;input.value=Number(value.toFixed(5));input.id='ph4'+id
  return el('label',name,input)
}
function makeTable(columns,rows){
  const wrap=el('div'),table=el('table')
  wrap.className='ph4Table';wrap.append(table)
  const h=table.createTHead().insertRow()
  for(const name of columns){const th=el('th',name);th.scope='col';h.append(th)}
  const body=table.createTBody()
  for(const row of rows){
    const tr=body.insertRow()
    for(const v of row)tr.insertCell().append(v)
  }
  return wrap
}

export function openPharmacophore({io,records=[],save,scaffold,report,alignment='current'}){
  const dialog=el('dialog')
  dialog.id='pharmacophoreBuilder';dialog.setAttribute('aria-labelledby','ph4Title');dialog.innerHTML=shell
  const $=key=>dialog.querySelector('#ph4'+key)
  const generation=generationSummary(report)
  const models=[],errors=[],past=[],future=[]
  const ref=()=>models[Number($('Ref').value)],probe=()=>models[Number($('Probe').value)]
  const chem=(op,params)=>io.compute('request',{action:'chemistry',op,params})
  const warn=(s,bad=false)=>{$('Status').textContent=s;$('Status').classList.toggle('ph4Bad',bad)}
  const safe=fn=>async(...args)=>{try{await fn(...args)}catch(e){warn(e.message||String(e),true)}}
  const action=(k,fn)=>{$(k).onclick=safe(fn)}
  const btn=(name,fn,k)=>button(name,safe(fn),k)
  const body=$('Panel')
  let pattern=emptyPattern(),digest='',label='New pattern',tab='Sites',result=null,geometry=null,shifted=null
  let selected=null,excluded=null,point=null,working=false,epoch=0,exampleIndices=null,pending=false
  let notes=[],selection=null
  const canvas=poseCanvas($('Canvas'),pick)
  const any=()=>pattern.features.length+pattern.excluded.length
  const source=()=>pattern.features.find(f=>f.id===selected)
  function center(){
    if(point)return point
    const atoms=(ref()||shifted||probe())?.atoms
    const coords=atoms?.map(a=>[a.x,a.y,a.z])||[...pattern.features,...pattern.excluded].map(x=>x.position)
    return [0,1,2].map(i=>coords.length?coords.reduce((s,p)=>s+p[i],0)/coords.length:0)
  }
  const fresh=()=>{point=null;$('Picked').textContent=ref()||probe()||any()?'Place at center':'Place at origin'}
  function pick({side,atom}){
    const model=side==='reference'?ref():shifted||probe()
    const a=model?.atoms[atom-1]
    if(!a)return
    point=[a.x,a.y,a.z]
    $('Picked').textContent=(side==='reference'?'Reference ':'Probe ')+a.element+atom
    warn('Selected position · '+point.map(v=>fmt(v,3)).join(', ')+' Å. Choose Add site or Exclude volume.')
    draw()
  }
  function draw(){
    const shown=$('ShowProbe').checked,showRef=$('ShowRef').checked
    const p=shown?(shifted||probe()):null,r=showRef?ref():null
    $('Empty').hidden=!!(p||r||any())
    $('Canvas').hidden=!$('Empty').hidden
    if(!p&&!r&&!any())return
    canvas.show({reference:r,probe:p,pattern,selectedFeature:selected,selectedExclusion:excluded,showRadii:$('Radii').checked,
      matches:result?.matches||[],missing:result?.missing||[],probeFeatures:p?geometry?.probeFeatures||[]:[],
      showFeatures:!!p&&$('ShowSites').checked,showNumbers:$('Numbers').checked,
      onSite:({feature,excluded})=>select(feature,excluded)})
  }
  function select(id,x){
    selected=id??null;excluded=x??null
    selection=null;tab='Sites';render()
    const active=body.querySelector('.ph4Chosen')
    if(active)active.scrollIntoView({block:'nearest'})
  }
  function snapshot(){
    return {pattern,ref:$('Ref').value,probe:$('Probe').value,alignment:$('Frame').value,digest,label,notes,selected,excluded}
  }
  function invalidate(input=false){
    epoch++;working=false;result=null;selection=null
    if(input){geometry=shifted=null;fresh()}
  }
  function commit(p,name,mode='Sites',meta){
    const next=patternCopy(p)
    past.push(snapshot());if(past.length>60)past.shift()
    future.length=0
    invalidate(!!meta)
    pattern=next
    if(meta){
      digest=meta.digest||'';label=meta.label;notes=meta.notes||[]
      if(meta.ref!=null)$('Ref').value=meta.ref
      if(meta.probe!=null)$('Probe').value=meta.probe
      if(meta.alignment)$('Frame').value=meta.alignment
      selected=null;excluded=null
    }
    if(!source()&&!pattern.excluded[excluded-1]){
      selected=pattern.features[0]?.id??null
      excluded=selected==null&&pattern.excluded.length?1:null
    }
    tab=mode
    warn(name);render()
  }
  function step(undo){
    const src=undo?past:future,dst=undo?future:past
    if(!src.length)return
    dst.push(snapshot())
    const st=src.pop()
    invalidate(true)
    pattern=st.pattern;digest=st.digest;label=st.label;notes=st.notes
    $('Ref').value=st.ref;$('Probe').value=st.probe;$('Frame').value=st.alignment
    selected=st.selected;excluded=st.excluded
    if(!source()&&!pattern.excluded[excluded-1]){
      selected=pattern.features[0]?.id??null;excluded=!selected&&pattern.excluded.length?1:null
    }
    tab='Sites';render();warn('Restored the pattern. Test the probe again to update results.')
  }
  function addInputs(items){
    const {records:added,errors:issues}=readRecords(items,{allowHydrogens:true})
    if(models.length+added.length>2000)throw Error('Use up to 2,000 3D records per window.')
    errors.push(...issues)
    const ids=[]
    for(const r of added){
      const index=models.length
      models.push(r);ids.push(index)
      for(const key of ['Ref','Probe'])$(key).add(new Option((index+1)+' · '+r.name,index))
    }
    return ids
  }
  function audit(){
    const fp=geometry?.fingerprint
    const details=$('AuditBody')
    $('AuditTitle').textContent='Sources & checks'+(fp?' · 2D Tanimoto '+fmt(fp.tanimoto,3):'')+(generation?' · '+generation.embedding+' failed embeddings':'')+(errors.length?' · '+errors.length+' skipped':'')
    details.replaceChildren(el('p',label+' · '+(digest?'Sketch '+digest.slice(0,12):'No locked sketch frame')))
    for(const [name,item] of [['Reference',ref()],['Probe',probe()]])if(item){
      details.append(el('p',name+' · '+item.name+' · '+item.atoms.length+' atoms · '+(item.source||'Current records')))
      if(item.sourceAtoms)details.append(el('p','Original atom numbers · '+item.sourceAtoms.join(', ')))
    }
    if(geometry)details.append(el('p','RDKit '+geometry.rdkit+' · '+(shifted?'Rigid probe copy':'Original coordinates')))
    if(generation)details.append(el('p','Conformer task · '+generation.kept+' retained, '+generation.embedding+' embedding failures, '+generation.pruned+' pruned and '+generation.other+' other failures. Only the selected probe is tested.'))
    for(const line of [...notes,...(geometry?.warnings||[]),...errors.slice(0,10)])details.append(el('p',line))
    details.append(el('p','Drag to rotate and scroll to zoom. Use [ and ] to cycle sites or atoms, then Enter to choose. Home resets the view.'))
  }
  function render(){
    const paired=!!(ref()&&probe())
    if(!paired)$('Frame').value='current'
    $('Frame').disabled=!paired||working
    for(const k of ['Ref','Probe'])$(k).disabled=working||!models.length
    for(const k of ['Example','File','Load','Try'])$(k).disabled=working
    $('Save').disabled=!save||!any()||working
    $('Report').disabled=!save||!geometry||working
    $('CSV').disabled=!save||!result||working
    $('Undo').disabled=!past.length||working;$('Redo').disabled=!future.length||working
    $('Match').disabled=working||!probe()||!pattern.features.length
    $('Match').textContent=working?'Working…':'Test probe'
    $('Match').title=!pattern.features.length?'Choose at least one chemical feature.':!probe()?'Select a 3D probe.':'Check this pose against the current pattern'
    $('ShowRef').disabled=!ref();$('ShowProbe').disabled=!probe()
    $('ShowSites').disabled=!geometry?.probeFeatures.length
    if(!point)fresh()
    const count=(n,name)=>n+' '+name+(n===1?'':'s')
    $('Info').textContent=[count(pattern.features.length,'site'),count(pattern.distances.length,'distance'),count(pattern.excluded.length,'exclusion')].join(' · ')
    for(const k of tabs)$(k).setAttribute('aria-pressed',String(tab===k))
    $('Add').disabled=$('KeepOut').disabled=working
    body.inert=working
    body.replaceChildren()
    if(tab==='Sites')sites()
    if(tab==='Limits')ranges()
    if(tab==='Results')results()
    if(tab==='Exchange')exchange()
    audit();draw()
  }
  async function run(mode,next){
    if(working||!dialog.open)return
    if(!ref()&&!probe())throw Error('Add a 3D molecule or use the example.')
    const token=++epoch
    working=true;selection=null;result=geometry=shifted=null;fresh()
    render();warn('Checking the selected structures on the local Scheduler CPU…')
    try{
      for(const side of ['Ref','Probe']){
        const index=Number($(side).value),item=models[index]
        if(!item||item.atoms.length===item.heavyAtoms)continue
        const copy=await chem('poseHeavy',{mol:item.mol})
        if(!dialog.open||token!==epoch)return
        models[index]=heavyCopy(item,copy)
        for(const k of ['Ref','Probe'])$(k).options[index+1].text=(index+1)+' · '+models[index].name
      }
      const payload={mode,reference:ref()?.mol||'',probe:probe()?.mol||'',alignment:$('Frame').value}
      if(mode==='match')payload.pattern=pattern
      const value=await chem('pharmacophore',payload)
      if(!dialog.open||token!==epoch)return
      if(value?.version!=='ps-pharmacophore/1'||value.mode!==mode)throw Error('Update the local Scheduler chemistry tools and try again.')
      shifted=value.alignedMol?fitCopy(probe(),value):null
      geometry=value;working=false
      if(mode==='match'){
        result=value;tab='Results'
        const first=value.missing.find(id=>pattern.features.some(f=>f.required&&f.id===id))
        if(first){selected=first;excluded=null}
        warn('Checked one '+(shifted?'fitted copy':'supplied pose')+'. A geometric match does not establish binding or biological activity.')
      }else if(next==='derive'){
        tab='Sites'
        selection=new Set(value.referenceFeatures.slice(0,32).map(f=>f.id))
        warn('Choose centers to build the pattern. Existing sites and rules can be restored with Undo.')
      }else if(next==='auto'&&value.referenceFeatures.length&&value.referenceFeatures.length<=32){
        commit(derivePattern(value.referenceFeatures),'Reference sites ready. Select a site to edit its position, tolerance or priority.')
        label='Detected sites · '+ref().name;digest='';notes=[]
        audit()
      }else{
        tab='Results'
        warn('Inspected the full 2D fingerprint and 3D sites. Use Find sites to choose a subset.')
      }
    }catch(e){
      if(dialog.open&&token===epoch)warn('No test result. '+e.message,true)
    }finally{
      if(dialog.open&&token===epoch){working=false;render()}
    }
  }
  function sites(){
    if(selection){
      const apply=btn('Use selected sites',()=>{
        const values=geometry.referenceFeatures.filter(f=>selection.has(f.id))
        const next=derivePattern(values)
        selected=next.features[0].id;excluded=null
        commit(next,'Reference pattern created. Each selected site starts as required.')
        label='Selected sites · '+ref().name;notes=[];digest='';audit()
      },'Use')
      apply.className='primary'
      const choose=on=>{selection=new Set(on?geometry.referenceFeatures.slice(0,32).map(x=>x.id):[]);render()}
      body.append(line(el('strong','Detected sites'),btn('First 32',()=>choose(true)),btn('None',()=>choose(false)),
        btn('Cancel',()=>{selection=null;render()})))
      const rows=geometry.referenceFeatures.map(f=>{
        const box=el('input');box.type='checkbox';box.checked=selection.has(f.id)
        box.setAttribute('aria-label','Include '+f.type+' '+f.id)
        box.onchange=()=>{if(box.checked)selection.add(f.id);else selection.delete(f.id);sync()}
        return [box,siteName(f),f.type,f.atoms.join(', ')]
      })
      function sync(){
        apply.textContent='Use '+selection.size+' sites'
        apply.disabled=!selection.size||selection.size>32
      }
      sync()
      body.append(rows.length?makeTable(['Use','Site','Type','Reference atoms'],rows):textLine('No supported chemical centers found. Place a site at a selected atom instead.'),
        textLine('Choose up to 32 centers. This replaces the current pattern, including distances and exclusions. Undo restores it.'),line(apply))
      return
    }
    const derive=btn('Find sites',()=>run('inspect','derive'),'Inspect')
    derive.disabled=!ref();derive.className='outline'
    const inspect=btn('2D fingerprints',()=>run('inspect'),'Fingerprint')
    inspect.disabled=!ref()&&!probe()
    body.append(line(el('strong','Pattern'),el('span',pattern.features.filter(f=>f.required).length+' required'),derive,inspect))
    if(!any()){
      body.append(textLine('Use Find sites to select donors, acceptors, rings, charged centers and hydrophobic groups from the reference. You can also place a new site or excluded sphere at an atom.'))
      if(!ref())body.append(textLine('Use Add MOL / SDF to load a 3D ligand. For a sketch without a reference, add a probe in the same coordinate frame.'))
      return
    }
    const rows=[]
    function jump(name,id,x){
      const b=btn(name,()=>select(id,x))
      b.setAttribute('aria-label','Edit '+name)
      return b
    }
    for(const f of pattern.features){
      const required=el('input');required.type='checkbox';required.checked=f.required
      required.setAttribute('aria-label','Require '+siteName(f))
      required.onchange=safe(()=>{
        const next=patternCopy(pattern)
        next.features.find(z=>z.id===f.id).required=required.checked
        selected=f.id;excluded=null
        commit(next,siteName(f)+(required.checked?' is required.':' is optional.')+' Test the updated pattern.')
        const box=body.querySelector('.ph4Chosen input')
        box?.focus()
      })
      rows.push([jump(siteName(f),f.id,null),f.type,required,fmt(f.tolerance),f.position.map(v=>fmt(v,1)).join('  ')])
    }
    pattern.excluded.forEach((x,i)=>rows.push([jump('X'+(i+1),null,i+1),'Keep clear','—',fmt(x.radius),x.position.map(v=>fmt(v,1)).join('  ')]))
    const table=makeTable(['Site','Type','Required','Radius Å','Center · x y z'],rows)
    const at=selected?pattern.features.findIndex(f=>f.id===selected):pattern.features.length+excluded-1
    const tr=table.querySelectorAll('tbody tr')[at]
    tr?.classList.add('ph4Chosen');body.append(table)
    if(tr)table.scrollTop=Math.max(0,tr.offsetTop-table.clientHeight+tr.offsetHeight+4)
    const f=source(),item=f||pattern.excluded[excluded-1]
    if(!item)return
    const name=f?siteName(f):'X'+excluded
    const kind=el('select');kind.id='ph4Kind';kind.setAttribute('aria-label','Feature type')
    if(f){options(kind,types.map(t=>[t,t]));kind.value=f.type}
    const edit=el('form')
    edit.className='ph4Editor'
    function stage(){
      for(const key of ['Save','Match','CSV','Report'])$(key).disabled=true
      warn('Apply the site edits to include them in the pattern, or reset this form to discard them.')
    }
    edit.oninput=stage
    const usePick=btn('Use picked atom',()=>{
      if(!point)throw Error('Pick a reference or probe atom first.')
      point.forEach((v,i)=>$('Pos'+i).value=v)
      stage()
      warn('Coordinates filled in. Choose Apply to update the site.')
    },'Move')
    const remove=btn('Remove',()=>{
      const next=f?withoutSite(pattern,f.id):{...pattern,excluded:pattern.excluded.filter((_,i)=>i+1!==excluded)}
      selected=excluded=null;commit(next,'Removed '+name+' and its distance rules.')
    },'Delete')
    const apply=el('button','Apply');apply.type='submit';apply.id='ph4Apply';apply.className='outline'
    edit.append(line(el('strong',name),f?kind:el('span','Excluded volume'),number(f?'Tolerance Å':'Radius Å',f?f.tolerance:item.radius,.01,30,'Radius')),
      line(...item.position.map((v,i)=>number('XYZ'[i],v,-999,999,'Pos'+i))),line(usePick,remove,btn('Reset',()=>{render();warn('Site edits discarded.')}),apply))
    edit.onsubmit=safe(e=>{
      e.preventDefault()
      const next=patternCopy(pattern),value=f?next.features.find(x=>x.id===selected):next.excluded[excluded-1]
      value.position=item.position.map((v,i)=>Number(v.toFixed(5))===$('Pos'+i).valueAsNumber?v:$('Pos'+i).valueAsNumber)
      if(f){value.type=kind.value;value.tolerance=$('Radius').valueAsNumber}
      else value.radius=Number(item.radius.toFixed(5))===$('Radius').valueAsNumber?item.radius:$('Radius').valueAsNumber
      commit(next,'Updated '+name+'. Test the edited pattern.')
    })
    body.append(edit,textLine(f?'The tolerance is the largest allowed gap between the requested and observed centers.':'Any probe heavy-atom center on or inside the sphere fails the test.'))
  }
  function ranges(){
    const fs=pattern.features
    body.append(el('strong','Site-to-site distance limits'))
    if(fs.length<2){body.append(textLine('Add at least two sites to set a distance.'));return}
    const makeSelect=id=>{
      const n=el('select');n.id='ph4'+id
      options(n,fs.map(f=>[siteName(f)+' · '+f.type,f.id]))
      return n
    }
    const a=makeSelect('A'),b=makeSelect('B'),note=textLine('')
    const get=id=>fs.find(f=>f.id===Number(id))
    const low=number('Min Å',0,0,4000,'Low'),high=number('Max Å',0,0,4000,'High')
    const set=btn('Set range',()=>{
      const edge={a:Number(a.value),b:Number(b.value),min:$('Low').valueAsNumber,max:$('High').valueAsNumber}
      const next=withRange(pattern,edge)
      selected=edge.a;excluded=null
      commit(next,'Updated the distance limit. Test the pattern again.','Limits')
      $('A').value=edge.a;$('B').value=edge.b;$('A').onchange()
    },'SetRange')
    set.className='outline'
    low.lastChild.oninput=high.lastChild.oninput=()=>{
      for(const key of ['Save','Match','CSV','Report'])$(key).disabled=true
      warn('Use Set range to apply the displayed limits before testing or saving.')
    }
    body.append(line(el('label','From',a),el('label','To',b)),line(low,high,set),note)
    function update(){
      const first=get(a.value),last=get(b.value)
      set.disabled=first===last
      if(set.disabled){note.textContent='Select two different sites.';return}
      selected=first.id;excluded=null
      const d=distance(first,last)
      const current=pattern.distances.find(x=>[x.a,x.b].includes(first.id)&&[x.a,x.b].includes(last.id))
      $('Low').value=current?.min??fmt(Math.max(0,d-.5));$('High').value=current?.max??fmt(d+.5)
      note.textContent='Pattern centers are '+fmt(d)+' Å apart. '+(current?'Edit the existing interval.':'Suggested bounds allow 0.5 Å on each side.')
      draw()
    }
    if(selected)a.value=selected
    b.value=fs.find(f=>f.id!==Number(a.value)).id
    a.onchange=b.onchange=update;update()
    if(pattern.distances.length)body.append(makeTable(['Pair','Min Å','Max Å',''],pattern.distances.map(d=>[
      btn(siteName(get(d.a))+' ↔ '+siteName(get(d.b)),()=>{a.value=d.a;b.value=d.b;update()}),
      fmt(d.min),fmt(d.max),btn('Remove',()=>commit({...pattern,distances:pattern.distances.filter(x=>x!==d)},'Removed the interval.','Limits'))])))
    body.append(textLine('Tests use the distance between the two assigned probe centers. If an optional site is absent, its pair is left untested.'))
  }
  function results(){
    if(result){
      const pass=result.status==='match',unknown=result.status==='inconclusive'
      const heading=el('strong',pass?'Pattern matched':unknown?'Inconclusive':'Pattern mismatch')
      heading.className=pass?'ph4Good':'ph4Bad'
      body.append(line(heading,el('span',result.matches.length+' / '+pattern.features.length+' sites · '+result.clashes.length+' clashes')))
      for(const reason of result.violations.slice(0,3))body.append(textLine(reason,'ph4Bad'))
      if(result.violations.length>3)body.append(textLine('See Full report for all '+result.violations.length+' issues.'))
      const rows=testRows(pattern,result)
      const t=makeTable(['Site','Type','Probe atoms','Gap Å','Max Å'],rows.map(r=>[
        btn(r.site,()=>select(r.id)),r.type+(r.required?'':' · opt.'),r.atomIds.join(', ')||(unknown?'Unresolved':'Missing'),fmt(r.distance),fmt(r.tolerance)]))
      rows.forEach((r,i)=>{
        const tr=t.querySelectorAll('tbody tr')[i]
        if(!r.atomIds.length)tr.className='ph4Missing'
        tr.title=r.description
      })
      body.append(t)
      const names=id=>siteName(pattern.features.find(f=>f.id===id))
      for(const d of result.checks)body.append(textLine(names(d.a)+' ↔ '+names(d.b)+' · '+(d.distance==null?'Unassigned':fmt(d.distance)+' Å')+' · allowed '+fmt(d.min)+'–'+fmt(d.max)+' Å'))
      if(result.clashes.length)body.append(textLine('Occupied · '+result.clashes.slice(0,8).map(c=>'X'+c.excluded+' by atom '+c.atom+' at '+fmt(c.distance)+' Å').join(' / '),'ph4Bad'))
      body.append(textLine('One-to-one feature assignment · '+result.search.examined+' of '+result.search.limit.toLocaleString('en-US')+' maximum search steps. Select a site to edit it.'))
    }else body.append(textLine('No current test. Use Test probe to check the chosen 3D pose.'))
    if(geometry){
      const fp=geometry.fingerprint
      body.append(el('h3','2D fingerprint · whole ligands'),line(el('strong','Tanimoto '+fmt(fp.tanimoto,3)),el('span',fp.name)))
      const counts=fp.available.map(side=>(side==='probe'?'Probe ':'Reference ')+fp[side].length+' bits')
      if(fp.available.length===2)counts.push(fp.shared.length+' shared')
      body.append(textLine(counts.join(' · ')||'Fingerprint unavailable.'))
      const bits=el('details',el('summary','Bit indices & method'))
      bits.append(textLine('The signature uses chemical types and bond paths across the whole structure. Editing a 3D site does not change it. Bit numbers start at zero.'))
      for(const key of [...fp.available,'shared'])bits.append(el('p',key+' · '+(fp[key].join(', ')||'None')))
      body.append(bits)
    }else if(ref()||probe())body.append(btn('Inspect 2D fingerprints',()=>run('inspect')))
    if(generation)body.append(textLine('Conformer lab · '+generation.embedding+' embedding failures and '+generation.pruned+' pruned shapes. Neither counts as a mismatch.'))
  }
  function exchange(){
    body.append(el('strong','Easy-Scaffold constraints'))
    if(!scaffold){
      body.append(textLine('Save the pattern, then open Easy-Scaffold on the structure that shares its coordinate frame. Choose Pharmacophore → Open pattern to preview an addition.'))
      return
    }
    const from=btn('Use sketch regions',()=>{
      const {pattern:p,warnings}=fromScaffold(scaffold.regions)
      if(!p.features.length&&!p.excluded.length)throw Error('No compatible regions were found in this sketch.')
      commit(p,'Using regions from the sketch. Review the conversion notes.','Exchange',
        {digest:scaffold.digest,notes:warnings,label:'Easy-Scaffold',ref:-1,alignment:'current'})
    },'From')
    from.disabled=!scaffold.regions.length
    body.append(line(el('span',scaffold.regions.length+' existing regions'),from))
    for(const item of notes)body.append(textLine(item))
    if(!any()){body.append(textLine('Add a site, open a pattern or use sketch regions first.'));return}
    let preview
    try{preview=toScaffold(pattern,scaffold.regions)}catch(e){body.append(textLine(e.message,'ph4Bad'));return}
    body.append(el('h3','Preview · '+preview.regions.length+' new boxes'))
    for(const item of preview.warnings)body.append(textLine(item))
    if(!preview.regions.length)return
    body.append(makeTable(['Box','Priority','Minimum · Å','Size · Å'],preview.regions.map(b=>[b.kind,b.kind==='avoid'?'excluded':b.priority||'required',b.min.join(', '),b.size.join(' × ')])))
    if(digest&&digest!==scaffold.digest){body.append(textLine('This pattern belongs to another sketch frame. Reopen its source structure before transferring.','ph4Bad'));return}
    const agree=el('input');agree.type='checkbox';agree.id='ph4Confirm'
    const apply=btn('Append boxes to sketch',async()=>{
      if(pending||!agree.checked)return
      pending=true;apply.disabled=true
      try{
        const result=await scaffold.apply(preview.regions)
        if(!result?.added)throw Error('No regions were added.')
        dialog.close()
      }finally{pending=false;apply.disabled=!agree.checked}
    },'Append')
    apply.className='primary';apply.disabled=true
    agree.onchange=()=>apply.disabled=!agree.checked
    body.append(el('label',agree,'I verified that these coordinates use the sketch frame.'),line(apply),
      textLine('Adds the boxes in one undoable edit. Save the pattern first to keep precise limits and unsupported features.'))
  }
  function addAt(keepClear){
    const next=patternCopy(pattern)
    const pos=center().slice()
    if(keepClear){
      next.excluded.push({position:pos,radius:1})
      if(next.excluded.length>32)throw Error('Use at most 32 excluded volumes.')
      selected=null;excluded=next.excluded.length
      commit(next,'Added an exclusion sphere. Adjust the center and radius, then choose Apply.')
    }else{
      const p=addSite(next,pos,$('NewType').value)
      selected=p.features.at(-1).id;excluded=null
      commit(p,'Added a site. Adjust the center and tolerance, then choose Apply.')
    }
  }
  function inputsChanged(){
    invalidate(true)
    warn('The pattern stays in its original frame. Choose Find sites to replace it or Test probe to check it.')
    render()
  }
  async function demo(){
    if(!exampleIndices)exampleIndices=addInputs(examples.slice(3,5))
    commit(emptyPattern(),'Loading two example molecules…','Sites',{label:'Example',ref:exampleIndices[0],probe:exampleIndices[1],alignment:'feature'})
    $('ShowRef').checked=$('ShowProbe').checked=true
    await run('inspect','auto')
    if(dialog.open&&any())await run('match')
  }
  function setInput(ids){
    const [first,second]=ids
    if(first==null){audit();warn(errors.at(-1)||'Choose a readable 3D V2000 record.',true);return}
    if(!ref()&&!any()){
      $('Ref').value=first
      if(second!=null)$('Probe').value=second
    }else $('Probe').value=first
    inputsChanged()
    if(!any()&&ref())return run('inspect','derive')
    warn('Loaded '+ids.length+' structure(s). Select a probe in the same coordinate frame or fit it to your reference.')
  }
  action('File',async()=>{
    const file=await io.open('ligand')
    if(!file||!dialog.open)return
    await setInput(addInputs([{text:file.text,source:file.name+file.ext}]))
  })
  action('Save',async()=>{
    if(await save('pharmacophore.json',patternFile(pattern,ref(),digest)))warn('Saved the pattern and its reference, if present.')
  })
  action('Load',async()=>{
    const file=await io.open('pharmacophore')
    if(!file||!dialog.open)return
    const decoded=readPattern(file.text)
    const id=decoded.reference?addInputs([decoded.reference])[0]:-1
    commit(decoded.pattern,'Opened the saved pattern. Previous results are cleared.',scaffold?'Exchange':'Sites',
      {label:'Saved pattern',digest:decoded.digest,ref:id,alignment:'current'})
  })
  action('Report',async()=>{
    const data={version:'ps-pharmacophore-review/1',units:'angstrom',pattern,frame:digest,origin:label,
      reference:ref()?.mol||'',probe:probe()?.mol||'',referenceAtoms:ref()?.sourceAtoms,probeAtoms:probe()?.sourceAtoms,
      generation,review:geometry,notes}
    if(await save('pharmacophore-report.json',JSON.stringify(data,null,2)))warn('Saved the detailed review. Use Save pattern for an editable pattern file.')
  })
  action('CSV',async()=>{
    if(await save('pharmacophore-test.csv',matchCsv(pattern,result,generation)))warn('Saved the pattern test table.')
  })
  for(const k of tabs)action(k,()=>{tab=k;selection=null;render()})
  for(const k of ['ShowProbe','ShowRef','ShowSites','Radii','Numbers'])$(k).onchange=draw
  for(const k of ['Probe','Ref','Frame'])$(k).onchange=inputsChanged
  action('Reset',()=>canvas.reset())
  action('Add',()=>addAt(false));action('KeepOut',()=>addAt(true))
  action('Example',demo);action('Try',demo)
  action('Undo',()=>step(true));action('Redo',()=>step(false))
  action('Match',()=>run('match'))
  action('Close',()=>{if(!pending)dialog.close()})
  dialog.oncancel=e=>{if(pending)e.preventDefault()}
  dialog.onclose=()=>{epoch++;canvas.destroy();dialog.remove()}
  options($('NewType'),types.map(t=>[t,t]))
  options($('Ref'),[['No reference',-1]])
  options($('Probe'),[['Choose a probe',-1]])
  document.body.append(dialog)
  dialog.showModal()
  const ids=addInputs(records)
  if(scaffold){
    digest=scaffold.digest
    try{
      const converted=fromScaffold(scaffold.regions)
      pattern=patternCopy(converted.pattern);notes=converted.warnings
      if(any())label='Easy-Scaffold'
      selected=pattern.features[0]?.id??null
      excluded=!selected&&pattern.excluded.length?1:null
      tab='Exchange'
    }catch(e){notes=[e.message];tab='Exchange'}
  }
  if(!any()&&ids.length)$('Ref').value=ids[0]
  if(ids.length>1&&!any())$('Probe').value=ids[1]
  if(['current','shape','feature'].includes(alignment))$('Frame').value=alignment
  render()
  if(scaffold)warn('The sketch stays unchanged until you approve an addition.')
  else if(ids.length)safe(()=>run('inspect','auto'))()
  else if(errors.length)warn(errors.length+' record(s) skipped. '+errors[0],true)
  else warn('Use an example or add 3D coordinates. Generate new shapes with Conformer lab in Scheduler.')
  return dialog
}
