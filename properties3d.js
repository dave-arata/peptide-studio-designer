import {poseCanvas} from './pose-canvas.js'
import {readRecords,heavyCopy} from './pose-compare-model.js'
import {examples} from './pose-examples.js'
import {overlay,propertyCSV,verifiedProperties} from './properties3d-model.js'

const el=(tag,...parts)=>{const n=document.createElement(tag);n.append(...parts);return n}
const fmt=(n,d=3)=>!Number.isFinite(n)?'—':Math.abs(n)>1e5||n!==0&&Math.abs(n)<10**-d?n.toExponential(2):n.toFixed(d)
const methods={gasteiger:'Gasteiger',mmff94:'MMFF94',mmff94s:'MMFF94s',difference:'Gasteiger − MMFF94',area:'Solvent-accessible area'}
const tabs=['Atoms','Shape','Vectors']
const shell=`
<header><h2 id="m3dTitle">3D properties &amp; charges</h2>
<button id="m3dFile">Add MOL / SDF…</button><button id="m3dExample">Example</button>
<span id="m3dVersion"></span><button id="m3dClose">Done</button></header>
<div id="m3dInputs">
  <label>Conformer<select id="m3dRecord"></select></label>
  <label>Solvent probe<input type="number" min="0.1" max="5" step="any" value="1.4" id="m3dRadius">Å</label>
  <button id="m3dRun" class="primary">Calculate</button>
</div>
<div id="m3dBody">
  <section id="m3dView">
    <div class="m3dRow"><label>Color<select id="m3dMetric"></select></label><label><input type="checkbox" id="m3dNumbers" checked>Atom IDs</label><button id="m3dReset">Reset view</button></div>
    <div id="m3dScene"><canvas id="m3dCanvas" tabindex="0" aria-label="3D molecule with per-atom charge or area"></canvas>
      <div id="m3dEmpty"><strong>Inspect a 3D conformer</strong><p>Choose a 3D MOL or SDF with verified bonds, or select a shape in Conformer lab. The calculation uses one structure at a time.</p><button id="m3dTry" class="primary">Try aspirin</button></div>
    </div>
    <div id="m3dLegend"></div><div id="m3dPick" aria-live="polite"></div>
    <details id="m3dAudit"><summary>Conformer, methods &amp; warnings</summary><div id="m3dDetails"></div></details>
  </section>
  <section id="m3dSide">
    <nav class="m3dRow"><button id="m3dAtoms">Atoms</button><button id="m3dShape">Shape &amp; inertia</button><button id="m3dVectors">Descriptor vectors</button></nav>
    <div id="m3dPanel"></div>
  </section>
</div>
<footer><span id="m3dStatus" role="status"></span><button id="m3dCSV">Measurements CSV</button><button class="outline" id="m3dJSON">Full report</button></footer>`

function grid(headings,rows){
  const t=el('table'),h=t.createTHead().insertRow(),b=t.createTBody()
  for(const heading of headings){const th=el('th',heading);th.scope='col';h.append(th)}
  for(const values of rows){
    const row=b.insertRow()
    for(const value of values)row.insertCell().append(value)
  }
  const wrap=el('div',t);wrap.className='m3dTable';wrap.tabIndex=0
  return wrap
}
function note(text,warn=false){
  const n=el('p',text);n.className=warn?'m3dWarn':'m3dNote';return n
}
function stats(entries){
  const result=el('div',...entries.map(([name,value])=>el('div',el('span',name),el('strong',value))))
  result.className='m3dStats';return result
}
export function openProperties3D({io,records=[],save}){
  const dialog=el('dialog')
  dialog.id='properties3D';dialog.setAttribute('aria-labelledby','m3dTitle');dialog.innerHTML=shell
  const $=key=>dialog.querySelector('#m3d'+key)
  const chem=(op,params)=>io.compute('request',{action:'chemistry',op,params})
  const models=[],errors=[],cache=new Map(),body=$('Panel')
  let result=null,tab='Atoms',active=0,family='RDF',exampleId=null,epoch=0,busy=false
  const current=()=>models[$('Record').selectedIndex]
  const radius=()=>$('Radius').valueAsNumber
  const key=()=>$('Record').selectedIndex+'@'+radius()
  const metric=()=>$('Metric').value
  const say=(message,bad=false)=>{$('Status').textContent=message;$('Status').classList.toggle('m3dWarn',bad)}
  const click=(name,fn)=>{$(name).onclick=async()=>{try{await fn()}catch(e){say(e.message,true)}}}
  const view=poseCanvas($('Canvas'),({atom})=>pick(atom-1))
  function add(inputs){
    const {records:added,errors:issues}=readRecords(inputs,{allowHydrogens:true})
    if(added.length+models.length>2000)throw Error('Use at most 2,000 3D records per window.')
    errors.push(...issues)
    const start=models.length
    for(const r of added){
      models.push(r)
      $('Record').add(new Option(models.length+' · '+r.name))
    }
    if(added.length)$('Record').selectedIndex=start
    return added.length
  }
  function draw(){
    const m=current(),record=result?.atoms[active]
    $('Empty').hidden=!!m;$('Canvas').hidden=!m
    $('Pick').replaceChildren();$('Legend').replaceChildren()
    if(!m)return
    const properties=result?overlay(result,metric()):null
    view.show({reference:m,properties,showNumbers:$('Numbers').checked,highlight:record?{reference:active+1}:null})
    if(!record)return
    const {unit,limit,kind,values}=properties
    if(values.some(Number.isFinite)){
      const bar=el('span')
      const charge=kind==='charge'
      bar.className=charge?'m3dCharge':'m3dArea'
      $('Legend').append(el('span',charge?fmt(-limit):'0'),bar,el('span',fmt(limit,charge?3:2)+' '+unit))
    }else $('Legend').append(note(methods[metric()]+' is unavailable for this molecule. Gray means no value.',true))
    const marker=m.sourceAtoms?' · source '+m.sourceAtoms[active]:''
    const selected=values[active]
    $('Pick').append(el('strong',record.element+record.id+marker),el('span',methods[metric()]+' · '+fmt(selected,kind==='area'?2:3)+(selected==null?'':' '+unit)),
      el('span','Radius '+fmt(record.radius,2)+' Å'),el('span','Attached H '+record.hydrogens))
  }
  function pick(i,scroll=true){
    active=i;draw()
    if(tab!=='Atoms')return
    const rows=Array.from(body.querySelectorAll('tbody tr'))
    rows.forEach((tr,j)=>{
      tr.classList.toggle('m3dSelected',j===i)
      tr.querySelector('button').setAttribute('aria-pressed',String(i===j))
    })
    if(scroll&&rows[i]){
      const table=rows[i].closest('.m3dTable')
      table.scrollTop=Math.max(0,rows[i].offsetTop-table.clientHeight/2)
    }
  }
  function atoms(){
    const d=result
    body.append(stats([['Heavy atoms',d.atoms.length],['Formal charge',d.formalCharge+' e'],['Exposed area',fmt(d.sasa.area,2)+' Å²']]))
    const diff=overlay(d,'difference')
    const t=grid(['Atom','Area Å²','Gasteiger','MMFF94','MMFF94s','Δ e'],d.atoms.map((a,i)=>{
      const button=el('button',a.element+a.id);button.onclick=()=>pick(i,false)
      return [button,fmt(a.area,2),fmt(a.gasteiger),fmt(a.mmff94),fmt(a.mmff94s),fmt(diff.values[i])]
    }))
    for(const tr of t.querySelectorAll('tbody tr'))tr.onclick=()=>pick(tr.sectionRowIndex,false)
    const col={area:1,gasteiger:2,mmff94:3,mmff94s:4,difference:5}[metric()]
    for(const tr of t.querySelectorAll('tr'))tr.cells[col].classList.add('m3dColumn')
    body.append(t,note('Site charges include attached hydrogen atoms and use elementary charge units (e). Δ is Gasteiger minus MMFF94. Area uses heavy atoms only.'))
    const warning=d.charges[metric()]?.warning||d.sasa.warning
    if(warning)body.append(note(warning,true))
  }
  function shape(){
    body.append(el('strong','Properties of the selected conformer'),
      grid(['Property','Value','Units'],result.scalars.map(s=>[s.label,fmt(s.value,4),s.unit])),
      note('The three principal moments describe how mass is distributed around each axis. The normalized ratios describe shape. PBF measures departure from a best-fit plane.'))
    for(const s of result.scalars)if(s.warning)body.append(note(s.warning,true))
  }
  function vectors(){
    const select=el('select');select.id='m3dFamily'
    for(const f of result.families)select.add(new Option(f.id+' · '+f.values.length+' values',f.id))
    select.value=family
    select.onchange=()=>{family=select.value;vectors();$('Family').focus()}
    const f=result.families.find(x=>x.id===family)||result.families[0]
    body.replaceChildren(el('label','Family',select),el('strong',f.label))
    if(f.warning)body.append(note(f.warning,true))
    if(!f.values.length)return
    const max=Math.max(...f.values.map(Math.abs))||1
    const items=f.values.map((v,i)=>{
      const bar=el('div'),fill=el('div')
      bar.className='m3dBar';bar.title=String(v)
      fill.style.width=(50*Math.abs(v)/max)+'%'
      fill.style.left=(v<0?50+50*v/max:50)+'%'
      fill.style.backgroundColor=v<0?'#b94431':'#2067b2'
      bar.append(fill)
      return [String(i+1),fmt(v,5),bar]
    })
    body.append(grid(['Index','Value','Relative to largest |value|'],items),note('Channels follow RDKit order with one-based indices. Compare the same index in the same family and version. Values are descriptive and carry no activity scale.'))
  }
  function render(){
    const m=current()
    $('Run').textContent=busy?'Calculating…':'Calculate'
    $('Run').disabled=busy||!m;$('Record').disabled=!models.length
    $('Metric').disabled=!result;$('Numbers').disabled=!m
    $('JSON').disabled=$('CSV').disabled=!result||!save
    $('Version').textContent=result?'RDKit '+result.rdkit:''
    for(const id of tabs)$(id).setAttribute('aria-pressed',String(tab===id))
    const details=$('Details')
    details.replaceChildren()
    if(m)details.append(el('p',m.name+' · '+(m.source||'3D record')))
    if(result){
      const s=result.sasa
      details.append(el('p',s.method+' · '+s.radii+' · probe '+s.probeRadius+' Å'),
        el('p','The color scale is specific to this molecule and overlay. The report includes source coordinates, per-atom radii and individual charge values.'),
        el('p','Input SHA-256 · '+result.sha256))
      if(m.sourceAtoms)details.append(el('p','Original atom numbers · '+m.sourceAtoms.join(', ')))
      for(const w of result.warnings)details.append(note(w,true))
      for(const x of Object.values(result.charges))if(x.warning&&!result.warnings.includes(x.warning))details.append(note(x.warning,true))
    }
    for(const issue of errors.slice(0,6))details.append(note(issue,true))
    $('Audit').querySelector('summary').textContent='Conformer, methods & warnings'+(errors.length?' · '+errors.length+' skipped':'')
    body.replaceChildren()
    if(result){
      if(tab==='Atoms')atoms()
      if(tab==='Shape')shape()
      if(tab==='Vectors')vectors()
    }else body.append(el('strong',busy?'Measuring one conformer…':'One structure at a time'),
      note('Select Calculate to estimate site charges, exposed surface area and shape descriptors. Choose another conformer to compare how geometry changes these values.'),
      note('The probe radius sets the size of the sphere used to trace the solvent-accessible surface. The default is 1.4 Å.'))
    pick(active,false)
  }
  function reset(){
    epoch++;busy=false;active=0;result=cache.get(key())||null
    render()
    say(result?'Showing a previously calculated result for this conformer and probe.':current()?'Choose Calculate to use the local Scheduler CPU.':errors[0]||'Open a 3D record or use the example.')
  }
  async function calculate(){
    if(busy||!current()||!$('Radius').reportValidity())return
    const token=++epoch,index=$('Record').selectedIndex,r=radius()
    busy=true;result=null;render();say('Computing local 3D properties…')
    try{
      let m=models[index]
      if(m.atoms.length!==m.heavyAtoms){
        const data=await chem('poseHeavy',{mol:m.mol})
        if(!dialog.open||token!==epoch)return
        models[index]=m=heavyCopy(m,data)
        $('Record').options[index].text=(index+1)+' · '+m.name
      }
      const data=await chem('properties3d',{mol:m.mol,probeRadius:r})
      const checked=await verifiedProperties(m,data,r)
      if(!dialog.open||token!==epoch)return
      result=checked
      if(cache.size>=24)cache.delete(cache.keys().next().value)
      cache.set(key(),checked)
      const issues=[...new Set([...result.warnings,...result.families.map(f=>f.warning),...Object.values(result.charges).map(c=>c.warning)].filter(Boolean))]
      say(issues.length?issues[0]+(issues.length>1?' · More in methods.':''):'Checked atom order, totals and coordinates. Gray means no value. Partial charges are model estimates.',issues.length>0)
    }catch(e){if(dialog.open&&token===epoch)say(e.message,true)}
    finally{if(dialog.open&&token===epoch){busy=false;render()}}
  }
  async function demo(){
    const first=exampleId??models.length
    if(exampleId===null){add([examples[4],...examples.slice(0,3)]);exampleId=first}
    $('Record').selectedIndex=first;$('Radius').value=1.4
    reset();await calculate()
  }
  for(const [key,label] of Object.entries(methods))$('Metric').add(new Option(label,key))
  for(const id of tabs)click(id,()=>{tab=id;render()})
  $('Record').onchange=reset;$('Radius').oninput=reset
  $('Numbers').onchange=draw;$('Metric').onchange=render
  click('Reset',()=>view.reset())
  click('File',async()=>{
    const file=await io.open('ligand')
    if(!dialog.open||!file)return
    if(!add([{text:file.text,source:file.name+file.ext}]))return say(errors.at(-1),true)
    reset()
  })
  click('Example',demo);click('Try',demo);click('Run',calculate)
  click('CSV',async()=>{
    if(await save('properties-3d.csv',propertyCSV(current(),result)))say('Saved the scalar, vector and atom tables.')
  })
  click('JSON',async()=>{
    const m=current()
    if(await save('properties-3d.json',JSON.stringify({name:m.name,source:m.source,mol:m.mol,sourceAtoms:m.sourceAtoms,
      sourceHash:m.sourceHash,report:result},null,2)))say('Saved the input and full properties report.')
  })
  click('Close',()=>dialog.close())
  dialog.onclose=()=>{epoch++;view.destroy();dialog.remove()}
  document.body.append(dialog);dialog.showModal()
  add(records);reset()
  return dialog
}
