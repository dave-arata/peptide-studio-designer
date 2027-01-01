import {ligandNotes} from './ligand-notes.js'
import {arrow,draftExits,renderFrames} from './ligand-overlay.js'
import {empty,fromResult,remap,edit,boxFor,history,differences,projection} from './chem-editor-model.js'

const html=`
<header><h2 id="ceHeading">Molecule editor</h2><span id="ceTitle"></span>
  <button id="ceUndo" title="Undo draft change (Ctrl+Z)">Undo</button><button id="ceRedo" title="Redo draft change (Ctrl+Y)">Redo</button><button id="ceClose">Close</button></header>
<div class="ceInput">
  <button id="ceOpen" class="outline">Open file…</button>
  <select id="ceFormat" aria-label="Source format">
   <option value="auto">Auto detect</option><option value="smiles">SMILES</option><option value="cxsmiles">CXSMILES</option>
   <option value="mol">MOL</option><option value="sdf">SDF</option><option value="json">Chemical JSON</option><option value="inchi">InChI</option><option value="inchikey">Project InChIKey</option>
  </select>
  <textarea rows="1" spellcheck="false" id="ceText" aria-label="Chemical structure text" placeholder="Paste SMILES, MOL, SDF, InChI or chemical JSON"></textarea>
  <button class="outline" id="ceRead" title="Read a copy of the input (Ctrl+Enter)">Read</button>
  <select id="ceTemplate" aria-label="Start with a template">
    <option value="">Templates…</option><option value="CCO">Ethanol</option><option value="c1ccccc1">Benzene</option>
    <option value="c1ccncc1">Pyridine</option><option value="N[C@@H](C)C(=O)O">L-alanine</option>
    <option value="CC(=O)Oc1ccccc1C(=O)O">Aspirin</option><option value="[*:1]CC(=O)N">Attachment site</option>
  </select><button id="ceClear">Clear</button>
</div>
<section class="ceDesk">
  <div class="ceMain">
    <div class="ceTools">
      <div id="ceModes" role="group" aria-label="Drawing tool"></div>
      <select id="ceElement" aria-label="New atom element"></select><select id="ceOrder" aria-label="New bond type"></select>
      <select id="ceRing" aria-label="Ring size"></select>
    </div>
    <div id="ceBoard">
      <svg xmlns="http://www.w3.org/2000/svg" id="ceGraph" role="group" aria-label="Molecule drawing. Arrow keys select an atom. A adds an atom. Delete erases it. Use Atoms for keyboard controls." tabindex="0"></svg>
      <span id="ceEmpty">Choose an atom and click here to start, or open a molecule above.</span>
      <details id="ce3D" hidden>
        <summary>Original 3D ligand</summary>
        <div id="ceOverlay" hidden>
          <label id="ceSketchSource" hidden>Sketch<select id="ceSketch"><option value="project">Project</option><option value="file">Saved notes</option></select></label>
          <label>Easy-Scaffold<select id="ceRegion" aria-describedby="ceRegionDetail"></select></label>
        </div>
        <svg id="ce3DGraph" xmlns="http://www.w3.org/2000/svg" tabindex="0" viewBox="-105 -105 210 210" role="group" aria-label="Original ligand. Drag or use arrow keys to rotate. Use brackets to select mapped atoms. R resets the view."></svg>
        <div id="ceOverlayInfo"><p id="ceRegionDetail" role="status"></p><button id="ceNearest" hidden title="Select the source atom closest to this region’s center">Select nearest atom</button></div>
        <p id="ce3DInfo"></p><small>Drag or use arrows to rotate. Click an atom or use [ and ] to select.</small>
      </details>
    </div>
    <div class="ceBar"><span id="ceSize"></span><label><input type="checkbox" id="ceLabels">Indices</label>
      <button id="ceFit">Fit</button><button id="ceLayout" class="outline">Clean 2D</button><button id="ceEmbed" class="outline">Build 3D copy</button></div>
    <div class="ceCaption"><span id="ceHint"></span><span id="ceLink"></span></div>
    <label class="ceCanonical">SMILES<input id="ceSmiles" readonly placeholder="Appears after validation"><button id="ceCopy">Copy</button></label>
  </div>
  <aside>
    <div id="ceTabs" role="group" aria-label="Editor section"></div>
    <section id="ceAtomPanel">
      <label>Atom<select id="ceAtoms"></select></label>
      <p id="ceAtomInfo"></p><details id="ceMarks" hidden></details>
      <fieldset id="ceValues" class="ceGrid"><legend>Selected atom</legend>
        <label>Element<input id="ceSymbol" maxlength="2"></label>
        <label>Label<input id="ceAlias" maxlength="32" placeholder="Optional"></label>
        <label>Charge<input id="ceCharge" type="number" min="-15" max="15"></label>
        <label>Isotope<input id="ceIsotope" type="number" min="0" max="999"></label>
        <label>Radicals<input id="ceRadicals" type="number" min="0" max="8"></label>
        <label>Explicit H<input id="ceH" type="number" min="0" max="8"></label>
        <label>Atom map<input id="ceMap" type="number" min="0" max="999"></label>
        <button id="ceApply" class="outline">Apply edit</button>
      </fieldset>
      <div class="ceRow"><button id="ceAppend" class="outline">Add atom</button><button id="ceAddRing">Add ring</button><button id="ceDelete">Delete atom</button></div>
      <p>Use * as an attachment site and give it an atom map. Adding to an unselected drawing starts a separate fragment.</p>
      <label>Second atom<select id="ceOther"></select></label>
      <div class="ceRow"><button id="ceConnect">Set bond</button><button id="ceCut">Cut bond</button><button id="cePath">Find path</button></div>
      <label>Atom table<textarea id="ceTable" readonly rows="3" aria-label="Atom table. Select a line to inspect an atom."></textarea></label>
      <div id="ceBondList"></div>
    </section>
    <section id="cePrepPanel" hidden>
      <h3>Review changes</h3><p>Choose an operation to preview on a copy. Keep it to continue, or discard to return.</p>
      <label>Drawing legend<input id="ceLegend" maxlength="160" placeholder="Optional"></label>
      <label>Aromaticity<select id="ceAromatic"><option value="default">Default</option><option value="mdl">MDL</option><option value="simple">Simple</option><option value="rdkit">RDKit</option></select></label>
      <div class="ceRow"><label><input type="checkbox" id="ceKekule">Kekulé</label><label><input type="checkbox" id="ceCoord">CoordGen</label></div>
      <div id="ceSteps"></div>
      <div class="ceRow"><button id="ceNormalize" class="outline">Preview steps</button><button id="ceSaveSteps">Save preset</button><button id="ceReset">Reset</button></div>
      <p>Canonical tautomer selection does not predict pH-dependent populations.</p>
      <label>Stereo limit<input id="ceLimit" type="number" min="1" max="16" value="4"></label>
      <button id="ceStereo" class="outline">Inspect possible stereoisomers</button>
      <div id="ceIsomers"></div>
      <label>Reference structure<textarea id="ceReference" rows="2" placeholder="SMILES or MOL"></textarea></label>
      <label>Net charge<input id="ceNet" type="number" min="-15" max="15" value="0"></label>
      <div class="ceRow"><button id="ceCompare" class="outline">Compare</button><button id="ceBonds">Propose bonds</button></div>
      <p>For bond inference, supply a reference or use 3D coordinates and a net charge. Inspect metal contacts and uncertain bonds manually.</p>
    </section>
    <section id="ceReviewPanel" hidden>
      <img id="cePreview" alt="RDKit drawing of reviewed molecule" hidden>
      <div id="ceChanges"></div><div id="ceIdentity"></div>
    </section>
    <section id="ceExportPanel" hidden>
      <h3>Export a copy</h3>
      <label>Name<input id="ceName" maxlength="96"></label>
      <label>Format<select id="ceOut"></select></label>
      <p id="ceLoss"></p>
      <label>File preview<textarea id="ceOutput" rows="7" readonly spellcheck="false"></textarea></label>
      <p>Inspect visible labels and metadata before sharing. An InChIKey identifies a record and cannot recreate its structure.</p>
      <button id="ceSave" class="outline">Save file…</button>
    </section>
  </aside>
</section>
<div class="ceFooter">
  <div><p id="ceStatus" role="status"></p><small id="ceWarnings"></small></div>
  <button id="ceDiscard" hidden>Discard preview</button><button id="ceKeep" class="primary" hidden>Keep preview</button>
  <button id="ceFragments">Fragments</button><button id="ceAlerts">Alerts</button><button id="ceSeries">Search compounds</button>
  <button id="ceAdd" class="primary">Add copy to Designer</button>
</div>`

const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text})
function option(v,label){return Object.assign(node('option',label),{value:v})}
function btn(text,click){
  const b=node('button',text)
  b.onclick=click
  return b
}
function shape(tag,attrs,text){
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v))
  if(text!=null)n.textContent=String(text)
  return n
}
const modeHints={
  Select:'Select or drag atoms. Use the arrow keys to move between atoms.',
  Draw:'Click an empty spot to extend the selection. Click an atom to start there.',
  Bond:'Select two atoms or click an existing bond to set its order.',
  Ring:'Click an atom to attach a ring or a blank spot for a new fragment.',
  Erase:'Click an atom or bond to remove it. Undo restores the last edit.'
}
const orderLabels={1:'Single',2:'Double',3:'Triple','1.5':'Aromatic',dative:'Dative →'}
const stepLabels={normalize:'Normalize',disconnect:'Disconnect metals',largest:'Largest fragment',reionize:'Reionize',uncharge:'Uncharge',tautomer:'Canonical tautomer',removeHs:'Remove H',addHs:'Add H'}
const extensions={smiles:'smi',cxsmiles:'cxsmiles',mol:'mol',v3000:'mol',sdf:'sdf',inchi:'inchi',inchikey:'txt',json:'json',commonchem:'json',svg:'svg',png:'png',sheet:'svg'}
const labels={smiles:'SMILES',cxsmiles:'CXSMILES',mol:'MOL',v3000:'V3000 MOL',sdf:'SDF',inchi:'InChI',inchikey:'InChIKey',json:'RDKit JSON',commonchem:'CommonChem JSON',svg:'SVG drawing',png:'PNG drawing',sheet:'SVG comparison sheet'}
const fields={charge:'ceCharge',isotope:'ceIsotope',radicals:'ceRadicals',h:'ceH',map:'ceMap'}
const blank=()=>({g:empty(),text:'',origin:[],result:null,focus:null})

export function openChemEditor({text='',title='',request,load,save,highlight,add,source3d=null,search,alerts,fragments}={}){
  if(document.getElementById('chemEditor'))return document.getElementById('chemEditor')
  const dialog=document.createElement('dialog')
  dialog.id='chemEditor'
  dialog.setAttribute('aria-labelledby','ceHeading')
  dialog.innerHTML=html
  document.body.append(dialog)
  const el=id=>dialog.querySelector('#'+id),on=(id,f)=>el(id).onclick=f
  const svg=el('ceGraph'),draft=history(blank()),active=()=>preview||draft.value
  let mode='Draw',preview=null,token=0,timer=null,busy=false,typed=false,drag=null,box=null,dirty=false
  const report=(message,bad=false)=>{
    el('ceStatus').textContent=message
    el('ceStatus').classList.toggle('ceError',bad)
  }
  const problem=e=>report(e?.message||String(e),true)
  const validNumber=id=>{
    const f=el(id)
    if(f.value===''||!f.checkValidity()||!Number.isInteger(f.valueAsNumber))throw Error('Use a whole number between '+f.min+' and '+f.max+' for '+f.parentElement.innerText+'.')
    return f.valueAsNumber
  }
  const attempt=f=>{try{return f()}catch(e){problem(e)}}
  const order=()=>el('ceOrder').value==='dative'?'dative':Number(el('ceOrder').value)
  const name=()=>el('ceName').value.trim()||'Molecule'
  const setMode=v=>{
    mode=v
    el('ceHint').textContent=modeHints[v]
    for(const b of el('ceModes').children)b.setAttribute('aria-pressed',String(b.textContent===v))
  }
  const tab=v=>{
    for(const b of el('ceTabs').children){
      b.setAttribute('aria-pressed',String(b.dataset.tab===v))
      el('ce'+b.dataset.tab+'Panel').hidden=b.dataset.tab!==v
    }
  }
  for(const [v,label] of Object.entries({Atom:'Atoms',Prep:'Prepare',Review:'Review',Export:'Export'})){
    const b=btn(label,()=>tab(v))
    b.dataset.tab=v
    b.id='ceTab'+v
    b.setAttribute('aria-controls','ce'+v+'Panel')
    el('ceTabs').append(b)
  }
  for(const key of Object.keys(modeHints))el('ceModes').append(btn(key,()=>setMode(key)))
  for(const s of ['C','N','O','F','P','S','Cl','Br','I','B','Si','H','Na','K','Ca','Mg','Fe','Zn','*'])el('ceElement').append(option(s,s==='*'?'* Site':s))
  for(const v of [1,2,3,1.5,'dative'])el('ceOrder').append(option(v,orderLabels[v]))
  for(const v of [6,5,4,3,7,8,'phenyl'])el('ceRing').append(option(v,v==='phenyl'?'Phenyl':v+' ring'))
  for(const [k,v] of Object.entries(stepLabels)){
    const label=node('label',''),c=document.createElement('input')
    c.type='checkbox';c.value=k
    label.append(c,v)
    el('ceSteps').append(label)
  }
  const steps=()=>Array.from(el('ceSteps').querySelectorAll(':checked'),f=>f.value)
  const preset='ps-chem-steps-v1'
  const checkSteps=values=>el('ceSteps').querySelectorAll('input').forEach(c=>{c.checked=values.includes(c.value)})
  try{checkSteps(JSON.parse(localStorage.getItem(preset)||'["normalize"]'))}catch{checkSteps(['normalize'])}
  on('ceSaveSteps',()=>attempt(()=>{localStorage.setItem(preset,JSON.stringify(steps()));report('Preparation steps saved on this device.')}))
  on('ceReset',()=>{checkSteps(['normalize']);el('ceAromatic').value='default';el('ceCoord').checked=el('ceKekule').checked=false})

  const project=projection(source3d?.atoms),inset=el('ce3D'),scene=el('ce3DGraph')
  let yaw=.45,pitch=.35,originDrag=null,frame=0
  const sourceId=()=>active().origin[active().g.atoms[active().focus]?.sourceIndex]??null
  function selectSource(id){
    const s=active(),i=s.g.atoms.findIndex(a=>s.origin[a.sourceIndex]===id)
    if(i<0)report('Source atom '+(id+1)+' has no match in this draft.',true)
    else select(i)
  }
  const notes=ligandNotes(el,source3d,sourceId,()=>{draw();inspect()},save,load,report,selectSource)
  function drawSource(){
    if(!project||!inset.open)return
    const overlay=notes.project?.(yaw,pitch),coords=overlay?.coords||project(yaw,pitch),id=sourceId()
    const svgParts=[],colors={C:'#486975',O:'#bb3540',N:'#225aa9',H:'#cedae1',S:'#b8751a',Cl:'#06735c'}
    for(const [i,j] of source3d.bonds||[]){
      const a=coords[i],b=coords[j]
      if(!a||!b)continue
      const depth=(a.depth+b.depth)/2
      svgParts.push({depth,node:shape('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#79929c','stroke-width':3+depth/100,'stroke-linecap':'round'})})
    }
    for(const p of coords){
      const a=source3d.atoms[p.i],selected=id===p.i
      const elName=String(a.element||'C')
      const c=shape('circle',{cx:p.x,cy:p.y,r:(elName==='H'?4:6)+p.depth/48,fill:notes.color(p.i)||colors[elName]||'#6d538b',
        'data-source':p.i,stroke:selected?'#e79300':'#fff','stroke-width':selected?3:1})
      c.append(shape('title',{},(p.i+1)+' · '+(a.name||elName)))
      svgParts.push({depth:p.depth+.1,node:c})
    }
    scene.replaceChildren()
    if(overlay)renderFrames(shape,scene,overlay.frames)
    scene.append(...svgParts.sort((a,b)=>a.depth-b.depth).map(item=>item.node))
    if(notes.current)for(const i of notes.current.hits){
      const p=coords[i]
      scene.append(shape('circle',{cx:p.x,cy:p.y,r:9,fill:'none',stroke:notes.current.color,'stroke-width':1.45,'pointer-events':'none','data-in-region':i}))
    }
    if(notes.marks)for(const {atom,toward,role} of notes.marks.values()){
      if(role!=='exit')continue
      const exit=arrow(shape,coords[atom],coords[toward],notes.color(atom),2.5)
      if(exit)scene.append(exit)
    }
    if(coords[id]){
      const p=coords[id]
      scene.append(shape('circle',{cx:p.x,cy:p.y,r:12,fill:'none',stroke:'#b76602','stroke-width':2,'pointer-events':'none'}))
    }
    const a=source3d.atoms[id]
    el('ce3DInfo').textContent=a?'Source '+(id+1)+' · '+(a.name||a.element)+' · '+[a.x,a.y,a.z].map(v=>v.toFixed(2)).join(', ')+' Å':'Source coordinates · '+coords.length+' atoms'
  }
  if(project){
    inset.hidden=false
    inset.open=true
    inset.ontoggle=drawSource
    scene.onpointerdown=e=>{
      if(e.button!==0)return
      scene.focus()
      scene.setPointerCapture(e.pointerId)
      originDrag={id:e.pointerId,i:e.target.dataset.source,x:e.clientX,y:e.clientY,yaw,pitch}
    }
    scene.onpointermove=e=>{
      const p=originDrag
      if(p?.id!==e.pointerId)return
      yaw=p.yaw+(e.clientX-p.x)*.014
      pitch=p.pitch-(e.clientY-p.y)*.014
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;drawSource()})
    }
    scene.onpointercancel=()=>{originDrag=null}
    scene.onpointerup=e=>{
      const p=originDrag
      if(p?.id!==e.pointerId)return
      originDrag=null
      if(p.i==null||Math.hypot(e.clientX-p.x,e.clientY-p.y)>4)return
      selectSource(Number(p.i))
    }
    scene.onkeydown=e=>{
      if(e.key==='ArrowLeft')yaw-=.2
      else if(e.key==='ArrowRight')yaw+=.2
      else if(e.key==='ArrowUp')pitch+=.2
      else if(e.key==='ArrowDown')pitch-=.2
      else if(e.key.toLowerCase()==='r'){yaw=.45;pitch=.35}
      else if(e.key==='['||e.key===']'){
        const s=active(),ids=s.g.atoms.flatMap((a,i)=>s.origin[a.sourceIndex]!=null?[i]:[])
        if(ids.length){
          const k=ids.indexOf(s.focus)
          select(ids[k<0?0:(k+ids.length+(e.key==='['?-1:1))%ids.length])
        }
      }else return
      e.preventDefault()
      drawSource()
    }
  }
  function draw(){
    const {g,focus,result}=active()
    svg.replaceChildren()
    box??=boxFor(g)
    svg.setAttribute('viewBox',box.join(' '))
    el('ceEmpty').hidden=!!g.atoms.length
    for(const [id,b] of g.bonds.entries()){
      const a=g.atoms[b.begin],z=g.atoms[b.end],dx=z.x-a.x,dy=a.y-z.y,d=Math.hypot(dx,dy)||1
      const group=shape('g',{'data-bond':id})
      const segment=(v,width,color,dashed=false)=>shape('line',{x1:a.x-v*dy/d,y1:-a.y+v*dx/d,x2:z.x-v*dy/d,y2:-z.y+v*dx/d,
        stroke:color,'stroke-width':width,'stroke-dasharray':dashed?'.12 .06':'none'})
      const offsets=b.order===3?[-.1,0,.1]:[2,1.5].includes(b.order)?[-.06,.06]:[0]
      offsets.forEach((v,k)=>group.append(segment(v,.044,'#345263',b.order===1.5&&k===1||b.order==='dative')))
      if(b.order==='dative')group.append(shape('path',{d:'M -.10 -.10 L .05 0 L -.10 .10',fill:'none',stroke:'#345263','stroke-width':.045,
        transform:'translate('+(a.x+dx*.58)+' '+(-a.y+dy*.58)+') rotate('+Math.atan2(dy,dx)*180/Math.PI+')'}))
      group.append(segment(0,.34,'transparent'))
      svg.append(group)
    }
    const palette={N:'#1251bc',O:'#b92e38',S:'#925309',Cl:'#08715c',F:'#08715c',Br:'#893216',P:'#924613'}
    g.atoms.forEach((a,i)=>{
      const group=shape('g',{'data-atom':i,transform:'translate('+a.x+' '+(-a.y)+')'})
      const c=a.charge,prefix=a.isotope||'',suffix=(c?(Math.abs(c)>1?Math.abs(c):'')+(c>0?'+':'−'):'')+(a.radicals?'•'.repeat(Math.min(8,a.radicals)):'')
      group.append(shape('circle',{r:.265,fill:focus===i?'#ccefe8':result?.highlight?.includes(i)?'#ffe397':'#fff',stroke:focus===i?'#077067':'none','stroke-width':.04}),
        shape('text',{'font-size':.35,fill:palette[a.symbol]||'#173743'},a.label||a.symbol))
      const mapped=active().origin[a.sourceIndex],mark=notes.color(mapped)
      if(notes.current?.hits.has(mapped))group.append(shape('circle',{r:.465,fill:'none',stroke:notes.current.color,'stroke-width':.045,'stroke-dasharray':'.10 .05','data-in-region':mapped}))
      if(mark)group.append(shape('circle',{r:.36,fill:'none',stroke:mark,'stroke-width':.065}))
      if(prefix)group.append(shape('text',{x:-.25,y:-.21,'font-size':.2},prefix))
      if(suffix)group.append(shape('text',{x:.26,y:-.21,'font-size':.2},suffix))
      if(el('ceLabels').checked||a.map)group.append(shape('text',{x:.19,y:.34,'font-size':.22,fill:'#086c65'},a.map?'m'+a.map:i+1))
      svg.append(group)
    })
    if(notes.marks)for(const {i,j} of draftExits(notes.marks,active())){
      const a=g.atoms[i],b=g.atoms[j]
      const exit=arrow(shape,{x:a.x,y:-a.y},{x:b.x,y:-b.y},notes.color(active().origin[a.sourceIndex]),.075)
      if(exit)svg.append(exit)
    }
  }
  function inspect(){
    notes.update()
    const {g,focus:i,result:r,origin}=active(),a=g.atoms[i],k=r?.atoms[i]
    el('ceAtoms').replaceChildren(option('','None'),...g.atoms.map((v,n)=>option(n,(n+1)+' · '+v.symbol+(v.label?' · '+v.label:''))))
    el('ceAtoms').value=i??''
    const other=el('ceOther'),prev=other.value
    other.replaceChildren(...g.atoms.flatMap((v,n)=>i===n?[]:[option(n,(n+1)+' · '+v.symbol)]))
    if(prev&&Number(prev)!==i&&g.atoms[prev])other.value=prev
    el('ceAtomInfo').textContent=k?['Valence '+(k.valence??'—'),k.hybridization,k.ring?'Ring':'Acyclic',k.aromatic?'Aromatic':'',
      k.cip?'CIP '+k.cip:'',k.hydrogens!=null?k.hydrogens+' H':'',k.atomicNumber?'Z '+k.atomicNumber:'',k.mass?k.mass+' Da':'',
      k.vdw?'vdW radius '+k.vdw+' Å':''].filter(Boolean).join(' · '):a?'Awaiting validation':'Choose an atom to inspect or edit.'
    el('ceValues').disabled=!a||!!preview||typed
    for(const [key,id] of Object.entries(fields))el(id).value=a?.[key]??0
    el('ceSymbol').value=a?.symbol||''
    el('ceAlias').value=a?.label||''
    el('ceBondList').replaceChildren()
    for(const b of r?.bonds||g.bonds){
      if(b.begin!==i&&b.end!==i)continue
      const j=b.begin===i?b.end:b.begin
      const detail=[(j+1)+' '+g.atoms[j].symbol,orderLabels[b.order]||b.order,b.conjugated?'conjugated':'',
        b.stereo&&b.stereo!=='STEREONONE'?b.stereo:''].filter(Boolean).join(' · ')
      el('ceBondList').append(btn(detail,()=>select(j)))
    }
    const source=a?origin[a.sourceIndex]??null:null
    el('ceLink').textContent=!a?'':source==null?(project?'No source mapping':'Draft atom '+(i+1)):'Source atom '+(source+1)
    drawSource()
    if(highlight)Promise.resolve(highlight(source)).catch(problem)
    el('ceDelete').disabled=!a||!!preview||typed
    el('ceConnect').disabled=el('ceCut').disabled=!a||!other.value||!!preview||typed
    el('cePath').disabled=el('ceCut').disabled||busy||!r
    const table=el('ceTable')
    if(a&&document.activeElement!==table){
      const lines=table.value.split('\n'),start=lines.slice(0,i).reduce((n,v)=>n+v.length+1,0)
      table.setSelectionRange(start,start+(lines[i]?.length||0))
      table.scrollTop=Math.max(0,i-1)*parseFloat(getComputedStyle(table).lineHeight)
    }
  }
  function select(i){
    active().focus=i
    draw()
    inspect()
  }
  function output(){
    const r=active().result,format=el('ceOut').value,data=r?.formats[format]
    const notes=r?.losses?.[format]||[]
    el('ceLoss').textContent=Array.isArray(notes)?notes.join(' '):String(notes)
    el('ceOutput').value=format==='png'?'PNG image · see Review for the drawing.':(data||'').slice(0,100000)
    if(format!=='png'&&data?.length>100000)el('ceLoss').textContent+=' Preview limited to the first 100,000 characters. The export includes the entire record.'
    el('ceSave').disabled=!data||busy||typed||!!preview
  }
  function buttons(){
    const s=active(),ok=!!s.result&&!busy&&!typed
    el('ceUndo').disabled=(!draft.canUndo&&!typed)||!!preview
    el('ceRedo').disabled=!draft.canRedo||!!preview
    el('ceKeep').hidden=el('ceDiscard').hidden=!preview
    el('ceAdd').hidden=!!preview
    el('ceAdd').disabled=!ok||!add
    el('ceFragments').hidden=!!preview||!fragments
    el('ceFragments').disabled=!ok
    el('ceAlerts').hidden=!!preview||!alerts
    el('ceAlerts').disabled=!ok
    el('ceSeries').hidden=!!preview||!search
    el('ceSeries').disabled=!ok
    el('cePath').disabled=!ok||!!preview||s.focus==null||s.g.atoms.length<2
    for(const id of ['ceLayout','ceEmbed','ceNormalize','ceStereo','ceBonds','ceCompare'])el(id).disabled=!ok||!!preview
    for(const id of ['ceOpen','ceText','ceTemplate','ceClear','ceFormat'])el(id).disabled=!!preview
    el('ceRead').disabled=busy||!!preview||!el('ceText').value.trim()
    el('ceAppend').disabled=el('ceAddRing').disabled=!!preview||typed
    el('ceCopy').disabled=!s.result||typed
    output()
  }
  function review(){
    const r=active().result,previous=el('ceOut').value
    el('ceSmiles').value=r?.smiles||''
    el('ceWarnings').textContent=(r?.warnings||[]).join(' ')
    el('ceOut').replaceChildren(...Object.entries(labels).filter(([k])=>r?.formats?.[k]).map(([k,v])=>option(k,v)))
    if(r?.formats?.[previous])el('ceOut').value=previous
    const img=el('cePreview')
    img.hidden=!r?.svg
    if(r?.svg)img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(r.formats.sheet||r.svg)
    el('ceChanges').replaceChildren(...(r?.changes||[]).map(v=>node('p',typeof v==='string'?v:JSON.stringify(v))))
    el('ceIsomers').replaceChildren(...(r?.isomers||[]).map(v=>btn(v,()=>read(v,'smiles'))))
    el('ceIdentity').replaceChildren()
    if(!r)return
    const numbering=rows=>rows?.map(row=>row.map(i=>i+1))
    if(preview){
      const changed=differences(draft.value.g,r)
      if(changed.length){
        const details=node('details','')
        details.append(node('summary','Atom and bond changes ('+changed.length+')'),node('pre',changed.join('\n')))
        details.open=changed.length<7
        el('ceChanges').append(details)
      }
      if(r.reviewRequired)el('ceChanges').prepend(node('p','Check each proposed bond before keeping this copy.'))
    }
    if(r.alignment){
      const matches=r.matches?.length?r.matches.join(', '):'None'
      el('ceChanges').append(node('p',r.alignment.length+' aligned atoms · Differences outside the shared core are highlighted.'),
        node('p','Matching identifiers and properties · '+matches))
    }
    if(r.path)el('ceChanges').append(node('p',r.path.length?'Shortest path · '+r.path.map(i=>i+1).join(' → '):'No path between these atoms.'))
    for(const [key,item] of Object.entries({Identity:r.identity,'Reference identity':r.referenceIdentity,'Aligned atom pairs':numbering(r.alignment),'Stereo elements':r.stereo?.map(v=>({...v,index:v.index+1})),
      'Stereo groups':r.stereoGroups?.map(v=>({...v,atoms:v.atoms.map(i=>i+1),bonds:v.bonds.map(i=>i+1)})),
      Rings:numbering(r.rings),Fragments:numbering(r.fragments),Properties:r.properties,Details:{...r.details,atomMap:r.details?.atomMap?.map(i=>i==null?null:i+1)},Isomers:r.isomers})){
      if(!item||!Object.keys(item).length)continue
      const details=node('details','')
      details.append(node('summary',key),node('pre',JSON.stringify(item,null,2)))
      details.open=key==='Identity'||key==='Isomers'
      el('ceIdentity').append(details)
    }
  }
  function render(reset=false){
    const {g,result:r}=active()
    if(reset)box=null
    el('ceSize').textContent=g.atoms.length+' atoms · '+g.bonds.length+' bonds'+(r?.is3D?' · 3D conformer':r?' · 2D graph':g.atoms.length?' · Draft':'')
    el('ceTable').value=g.atoms.map((a,i)=>[i+1,a.symbol,'charge '+a.charge,r?.atoms[i]?.cip||'',a.label].filter(Boolean).join('   ')).join('\n')
    draw();inspect();review();buttons()
  }
  function stop(){
    ++token
    clearTimeout(timer)
    busy=false
  }
  async function run(req,kind='preview',original=false,unlinked=false){
    stop()
    const id=token,s=draft.value
    busy=true
    buttons()
    report('Checking the draft with local RDKit…')
    try{
      const r=await request(req)
      if(token!==id||!dialog.open)return
      if(!r?.atoms?.length||!r.molblock)throw Error('No editable molecule returned.')
      const origin=original?r.atoms.map((_,i)=>i):kind==='read'||unlinked?r.atoms.map(()=>null):remap(r.atoms,s.origin)
      const focused=s.g.atoms[s.focus]?.sourceIndex
      const mapped=focused==null||unlinked?-1:r.atoms.findIndex(a=>a.sourceIndex===focused)
      const next={g:fromResult(r),origin,result:r,text:r.formats?.sdf||r.molblock,focus:kind==='read'?0:kind==='preview'?(mapped<0?null:mapped):s.focus}
      if(kind==='preview'){
        preview=next
        tab('Review')
      }else if(kind==='read'){
        typed=false
        if(original)Object.assign(s,next)
        else {draft.push(next);dirty=true}
        setMode('Select')
        tab('Atom')
      }else{
        Object.assign(s,next)
        el('ceText').value=s.text
        el('ceFormat').value='auto'
      }
      render(kind!=='validate')
      report(preview?'Review the proposed copy before keeping any changes.':
        (r.is3D?'3D coordinates available. Simulation parameters still required.':'2D drawing. Build a 3D copy before modeling.')+' Original entry unchanged.')
    }catch(e){
      if(id===token){
        if(kind==='read')typed=true
        problem(e)
      }
    }finally{
      if(id===token){busy=false;buttons()}
    }
  }
  function read(value,format='auto',original=false){
    if(preview)return
    el('ceText').value=value
    el('ceFormat').value=format
    return run({op:'inspect',text:value,format},'read',original)
  }
  function action(op){
    const args={op,text:active().text,format:'auto',indices:el('ceLabels').checked,coordgen:el('ceCoord').checked,legend:el('ceLegend').value,
      aromaticity:el('ceAromatic').value,kekule:el('ceKekule').checked}
    if(op==='standardize'){
      args.steps=steps()
      if(!args.steps.length)throw Error('Select at least one preparation step.')
    }
    if(op==='stereo')args.limit=validNumber('ceLimit')
    if(op==='inspect')args.path=[active().focus,Number(el('ceOther').value)]
    if(['compare','bonds'].includes(op))args.reference=el('ceReference').value
    if(op==='bonds')args.charge=validNumber('ceNet')
    run(args)
  }
  function change(){
    stop()
    const s=draft.value
    if(s.g.atoms.length&&!s.result){
      timer=setTimeout(()=>run({op:'graph',text:s.text,graph:s.g},'validate'),520)
      report('Draft changed. Checking the new graph…')
    }else report(s.result?'Draft restored.':'Draw a molecule or open a file.')
    render()
  }
  function modify(cmd){
    if(preview||typed)return report('Review the preview or read the input before editing.',true)
    attempt(()=>{
      const s=draft.value,{g,focus}=edit(s.g,cmd)
      draft.push({...s,g,focus,result:null})
      dirty=true
      const a=g.atoms[focus]
      if(a&&box&&(a.x<box[0]+.4||a.x>box[0]+box[2]-.4||-a.y<box[1]+.4||-a.y>box[1]+box[3]-.4))box=null
      if(cmd.type==='ring')box=null
      change()
    })
  }

  function append(i=active().focus,p=null){
    const g=active().g,a=g.atoms[i]
    let x=a?a.x+1.5:g.atoms.length?Math.max(...g.atoms.map(v=>v.x))+2:0,y=a?a.y:0
    if(a&&!p){
      for(let k=0;k<12;k++){
        const theta=k*Math.PI/6
        x=a.x+1.5*Math.cos(theta);y=a.y+1.5*Math.sin(theta)
        if(g.atoms.every(v=>Math.hypot(v.x-x,v.y-y)>.7))break
      }
    }
    modify({type:'atom',i,symbol:el('ceElement').value,order:order(),x:p?.x??x,y:p?.y??y})
  }
  const ring=(i,p={x:0,y:0})=>{
    const v=el('ceRing').value
    modify({type:'ring',i,size:v==='phenyl'?6:Number(v),alternating:v==='phenyl',x:p.x,y:p.y})
  }
  function point(e){
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    return {x:p.x,y:-p.y}
  }
  svg.onpointerdown=e=>{
    if(e.button!==0)return
    svg.focus()
    const target=e.target.closest('[data-atom],[data-bond]'),k=target?.dataset.atom,i=k==null?null:+k
    const s=active(),j=s.focus
    if(preview||typed){select(i);return}
    if(target?.dataset.bond!=null){
      const b=s.g.bonds[+target.dataset.bond]
      if(mode==='Erase'||mode==='Bond')modify({type:mode==='Erase'?'cut':'bond',i:b.begin,j:b.end,order:order()})
      else select(b.begin)
      return
    }
    if(mode==='Select'&&i!=null){
      svg.setPointerCapture(e.pointerId)
      drag={i,id:e.pointerId,p:point(e)}
      select(i)
    }else if(mode==='Erase'&&i!=null)modify({type:'remove',i})
    else if(mode==='Ring')ring(i,point(e))
    else if(mode==='Draw'&&i==null)append(e.shiftKey?null:j,point(e))
    else if(mode==='Bond'&&i!=null&&j!=null&&i!==j)modify({type:'bond',i:j,j:i,order:order()})
    else select(i)
  }
  svg.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    const p=point(e)
    svg.querySelector('[data-atom="'+drag.i+'"]')?.setAttribute('transform','translate('+p.x+' '+(-p.y)+')')
  }
  svg.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    const {i,p}=drag,to=point(e)
    drag=null
    if(Math.hypot(p.x-to.x,p.y-to.y)>.08)modify({type:'set',i,values:to})
    else draw()
  }
  svg.onpointercancel=()=>{drag=null;draw()}
  on('ceApply',()=>attempt(()=>{
    const symbol=el('ceSymbol').value.trim()
    if(!/^(?:[A-Z][a-z]?|\*)$/.test(symbol))throw Error('Use an element symbol such as C, Cl or *.')
    const values={symbol,label:el('ceAlias').value.trim()}
    for(const [key,id] of Object.entries(fields))values[key]=validNumber(id)
    modify({type:'set',i:active().focus,values})
  }))
  on('ceAppend',()=>append())
  on('ceAddRing',()=>ring(active().focus))
  on('ceDelete',()=>modify({type:'remove',i:active().focus}))
  on('ceConnect',()=>modify({type:'bond',i:active().focus,j:+el('ceOther').value,order:order()}))
  on('ceCut',()=>modify({type:'cut',i:active().focus,j:+el('ceOther').value}))
  on('cePath',()=>attempt(()=>action('inspect')))
  el('ceAtoms').onchange=e=>select(e.target.value===''?null:Number(e.target.value))
  el('ceTable').onclick=el('ceTable').onkeyup=e=>{
    const i=e.target.value.slice(0,e.target.selectionStart).split('\n').length-1
    if(active().g.atoms[i])select(i)
  }
  el('ceLabels').onchange=draw
  el('ceOut').onchange=output
  on('ceFit',()=>{box=null;draw()})
  on('ceCopy',async()=>{
    const f=el('ceSmiles')
    f.focus();f.select()
    try{await navigator.clipboard.writeText(f.value);report('Copied canonical SMILES.')}
    catch{report('Press Ctrl+C to copy the selected SMILES.')}
  })
  on('ceSave',async()=>{
    const r=active().result,key=el('ceOut').value,filename=name().replace(/[^\w. -]/g,'_')+'.'+extensions[key]
    let value=r?.formats?.[key]
    if(!value)return
    if(key==='png'&&!value.startsWith('data:'))value='data:image/png;base64,'+value
    try{if(await save(filename,value)!==false)report('Saved a copy of the reviewed molecule.')}
    catch(e){problem(e)}
  })
  on('ceOpen',async()=>{
    try{const f=await load();if(f&&dialog.open)await read(f.text)}
    catch(e){problem(e)}
  })
  const typedInput=()=>{
    stop()
    typed=true
    buttons()
    inspect()
    report('Read the edited input to replace this draft. Undo returns to the previous drawing.')
    el('ceUndo').disabled=false
  }
  el('ceText').oninput=typedInput
  el('ceFormat').onchange=typedInput
  el('ceTemplate').onchange=e=>{
    if(e.target.value)read(e.target.value,'smiles')
    e.target.value=''
  }
  on('ceRead',()=>read(el('ceText').value,el('ceFormat').value))
  on('ceClear',()=>{
    draft.push(blank());dirty=true;typed=false;box=null
    el('ceText').value=''
    el('ceFormat').value='auto'
    setMode('Draw');tab('Atom');change()
  })
  for(const [id,op] of Object.entries({ceLayout:'layout',ceNormalize:'standardize',ceEmbed:'embed',ceStereo:'stereo',ceCompare:'compare',ceBonds:'bonds'}))on(id,()=>attempt(()=>action(op)))
  function restore(){
    el('ceText').value=draft.value.text
    el('ceFormat').value='auto'
    typed=false
    box=null
    change()
  }
  on('ceUndo',()=>{if(!typed)draft.undo();restore()})
  on('ceRedo',()=>{draft.redo();restore()})
  on('ceKeep',()=>{
    draft.push(preview)
    dirty=true
    preview=null
    restore()
    report('Preview kept in the draft. Undo to restore the previous molecule.')
  })
  on('ceDiscard',()=>{
    preview=null
    render(true)
    report('Preview discarded. The previous molecule is unchanged.')
  })
  on('ceFragments',async()=>{
    const r=draft.value.result
    if(!r||typed||preview||!fragments||busy)return
    try{
      await fragments(r.molblock,text=>{
        if(!dialog.open||r!==draft.value.result||typed||preview||busy)return
        // A new graph need not have the same atom order as the original ligand.
        return run({op:'inspect',text,format:'auto'},'preview',false,true)
      })
    }catch(e){problem(e)}
  })
  on('ceAlerts',()=>{
    const r=draft.value.result
    if(!r||typed||preview||!alerts)return
    if(dirty&&!confirm('Open this molecule for alert review? Closing this draft clears undo history.'))return
    dialog.addEventListener('close',()=>alerts(r.smiles),{once:true})
    dialog.close()
  })
  on('ceSeries',()=>{
    const r=draft.value.result
    if(!r||typed||preview||!search)return
    if(dirty&&!confirm('Use the current molecule as the query and close the draft? Undo history will be cleared.'))return
    dialog.addEventListener('close',()=>search(r.smiles),{once:true})
    dialog.close()
  })
  on('ceAdd',async()=>{
    const r=draft.value.result
    if(!r||typed||preview)return
    const id=++token
    busy=true
    buttons()
    try{
      const accepted=await add(r.formats?.sdf||r.molblock,name())
      if(accepted&&token===id){dirty=false;report('Copy added to Designer. The original was left unchanged.')}
    }catch(e){if(id===token)problem(e)}
    finally{if(id===token){busy=false;buttons()}}
  })
  function close(){
    if(preview)return el('ceDiscard').click()
    if((dirty||typed)&&!confirm('Close this draft? Changes that have not been exported or added to Designer will be lost.'))return
    dialog.close()
  }
  on('ceClose',close)
  dialog.oncancel=e=>{e.preventDefault();close()}
  dialog.onclose=()=>{
    stop()
    cancelAnimationFrame(frame)
    if(highlight)Promise.resolve(highlight(null)).catch(()=>{})
    dialog.remove()
  }
  dialog.onkeydown=e=>{
    if(e.defaultPrevented)return
    if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();el('ceRead').click();return}
    if(e.target.matches('input,textarea,select'))return
    const key=e.key.toLowerCase()
    if(e.ctrlKey&&['z','y'].includes(key)){
      e.preventDefault()
      el(key==='y'||e.shiftKey?'ceRedo':'ceUndo').click()
    }
    if(e.target!==svg||e.ctrlKey||e.altKey||e.metaKey)return
    const n=active().g.atoms.length,i=active().focus
    if(n&&key.startsWith('arrow')){
      e.preventDefault()
      const delta=['arrowright','arrowdown'].includes(key)?1:-1
      select(i==null?0:(i+delta+n)%n)
    }else if(key==='delete'&&i!=null){e.preventDefault();el('ceDelete').click()}
    else if(key==='a'){e.preventDefault();el('ceAppend').click()}
    else if(['1','2','3'].includes(key)){el('ceOrder').value=key;setMode('Bond')}
  }
  el('ceTitle').textContent=(title||'New molecule')+' · Draft copy'
  el('ceName').value=String(title||'Molecule').split(' · ')[0].slice(0,96)
  setMode(text?'Select':'Draw')
  tab('Atom')
  dialog.showModal()
  render()
  if(text)read(text,'auto',true)
  else report('Draft only. Changes stay here until you add or export a copy.')
  svg.focus()
  return dialog
}
