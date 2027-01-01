import {editModel,chainIndices} from './editing.js'
import {backboneAngles} from './model.js'
import {chiAngles} from './packing.js'
import {analyzeStructure} from './quality.js'
import {resolveBookmark} from './bookmarks.js'
import {Viewport} from './viewport.js'

export function workbench({doc,body,actions,dialog,api,run,apply,action,clearError,docked,workspace,followSelection,onExit}) {
  const model=doc.model
  let selected=doc.options.selected
  const chains=[...new Set(model.residues.filter(r=>!r.hetero).map(r=>r.chain))]
  const display=id=>id||'Blank'
  const field=(el,id)=>el.querySelector('#edit'+id)
  body.innerHTML=`
    <div class="editForm">
      <div class="editRow">
        <label class="toolField">Operation<select id="editMode">
          <option value="sequence">Edit sequence</option><option value="loop">Bridge internal edit</option>
          <option value="rebuild">Rebuild chain</option>
          <option value="split">Split chain</option><option value="join">Join chains</option>
          <option value="move">Move / rotate</option><option value="angle">Edit torsion</option>
          <option value="repair">Repair geometry</option>
        </select></label>
        <label class="toolField">Chain<select id="editChain"></select></label>
      </div>
      <div id="editSeq" class="editSeq"></div>
      <div data-modes="sequence loop split angle" class="editRow">
        <label class="toolField">First position<select id="editStart"></select></label>
        <label data-modes="sequence loop" class="toolField">Remove (residues)<input type="number" id="editCount" min="0" step="1" value="1"></label>
      </div>
      <label data-modes="sequence loop" class="toolField">Insert sequence or FASTA<textarea rows="2" id="editLetters" placeholder="Leave empty to delete"></textarea></label>
      <label data-modes="loop" class="toolField">Rebuild neighbors on each side
        <select id="editFlank">
          <option value="0">0 · fit a gap only</option><option value="1">1 residue</option>
          <option value="2" selected>2 residues</option><option value="3">3 residues</option><option value="4">4 residues</option>
        </select>
      </label>
      <label data-modes="join" class="toolField">Append chain<select id="editJoin"></select></label>
      <label data-modes="split" class="toolField">New chain ID<input maxlength="1" id="editSplit" value="B"></label>
      <label data-modes="sequence join rebuild" class="toolField">Backbone for a rebuild<select id="editShape">
        <option value="helix">Helix</option><option value="strand">Strand</option><option value="extended">Extended</option>
      </select></label>
      <label data-modes="move repair" class="toolField">Scope<select id="editScope"></select></label>
      <div data-modes="move">
        <p>Translate in Å</p><div class="editRow" id="editShift"></div>
        <p>Rotate about the centroid in degrees</p><div class="editRow" id="editRotate"></div>
      </div>
      <div data-modes="angle" class="editRow">
        <label class="toolField">Torsion<select id="editAxis"></select></label>
        <label class="toolField">Target (°)<input type="number" min="-180" max="180" step="any" id="editDegrees"></label>
      </div>
      <div data-modes="repair" id="editChecks">
        <label><input type="checkbox" value="side" checked>Rebuild incomplete side chains</label>
        <label><input type="checkbox" value="oxygen" checked>Restore carbonyl oxygen</label>
        <label><input type="checkbox" value="terminal">Add missing terminal OXT</label>
        <label><input type="checkbox" value="alt">Keep major alternate positions</label>
        <label title="Only 120° ≤ |ω| &lt; 150°. Rotates the downstream segment."><input type="checkbox" value="plane">Set twisted trans bonds to 180°</label>
        <label><input type="checkbox" value="pack">Repack clashing side chains</label>
      </div>
      <label class="toolField">Protect during this edit<select id="editLock"></select></label>
      <p id="editHint" class="toolNote"></p>
    </div>
    <section class="editReview">
      <div id="editCanvas"></div>
      <div class="editRow"><b id="editState">Original</b><button id="editFit">Fit view</button><label><input type="checkbox" id="editGhost" checked>Overlay original</label></div>
      <div id="editScore"></div>
      <div id="editDelta" hidden aria-live="polite"></div>
      <div id="editNotes" tabindex="0"></div>
    </section>`
  actions.innerHTML='<button id="editPreview" class="outline">Preview</button><button id="editApply" class="primary" disabled>Apply revision</button>'
  const get=id=>field(dialog,id)
  const mode=()=>get('Mode').value
  for(const c of chains)get('Chain').add(new Option(display(c),c))
  get('Chain').value=chains.includes(model.residues[selected]?.chain)?model.residues[selected].chain:chains[0]
  if(action==='repair')get('Mode').value='repair'
  get('Split').value=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(id=>!model.residues.some(r=>r.chain===id))||''
  for(const id of ['Shift','Rotate'])for(const axis of ['X','Y','Z']) {
    const label=document.createElement('label')
    label.innerHTML=axis+' <input type="number" value="0" step="any" aria-label="'+id+' '+axis+'">'
    get(id).append(label)
  }
  get('Scope').add(new Option('Selected protein chain','chain'))
  get('Scope').add(new Option('Entire structure','all'))
  get('Lock').add(new Option('No protected sites','none'))
  const choices=[]
  function choice(text,ids) {
    if(!ids.length)return
    const index=String(choices.push(ids)-1)
    for(const id of ['Scope','Lock'])get(id).add(new Option(text,index))
  }
  const selection=()=>doc.options.marked.length?[...doc.options.marked]:doc.options.selected>=0?[doc.options.selected]:[]
  const picked=()=>selection().join(',')
  let priorPick=picked()
  if(docked){
    choices.push(selection())
    for(const id of ['Scope','Lock'])get(id).add(new Option('Current selection','0'))
    // A newly opened entry often has its first residue selected by default.
    // Preserve chain-wide repair unless the user selected a group explicitly.
    if(doc.options.marked.length>1)get('Scope').value='0'
  }else choice('Current selection',selection())
  for(const entry of doc.bookmarks.selections) {
    const {sites,missing}=resolveBookmark(model,entry)
    if(!missing)choice(entry.name,sites)
  }
  const hint={
    sequence:'Set Remove to 0 to insert. Select End to extend. Internal length changes rebuild the entire chain. Choose Bridge internal edit to preserve the surrounding structure.',
    loop:'Fit 1–12 residues including movable neighbors. Leave an anchor on each side. Set Remove to 0 for insertion. A deletion needs movable neighbors. Review the fit and new contacts. Chain annotations reset.',
    rebuild:'Replace this chain with an idealized starting backbone. Original chain geometry and annotations will be replaced.',
    split:'The new chain begins at the selected position. Coordinates stay fixed. Check the new ends and chain annotations.',
    join:'Build a single idealized chain in the specified order. The second chain receives new author numbers. Recheck saved selections.',
    angle:'Choose a backbone or side-chain torsion. Linked sites and rings can prevent rotation.',
    move:'Rotate in X, Y, Z order, then translate. The selection must include every connected atom.',
    repair:'Linked and protected sites are skipped. Trans repair rotates downstream residues for 120° ≤ |ω| < 150°. Review new contacts before accepting.'
  }
  let view,ids=[],preview=null,command=null,original
  const canvas=get('Canvas')
  if(docked){
    canvas.hidden=true
    canvas.setAttribute('aria-label','Unapplied structure preview')
    document.getElementById('scene').append(canvas)
    const discard=document.createElement('button')
    discard.id='editDiscard';discard.textContent='Discard preview';discard.className='outline'
    discard.hidden=true
    discard.onclick=()=>invalidate()
    get('State').parentElement.after(discard)
    onExit(()=>{view?.dispose();view=null;canvas.remove()})
    followSelection(()=>{
      const key=picked()
      if(priorPick===key)return
      priorPick=key
      selected=doc.options.selected
      choices[0]=selection()
      // Never silently broaden a selection or discard a protection mask.
      // Require a fresh scope choice before previewing an empty selection.
      if(chains.includes(model.residues[selected]?.chain))get('Chain').value=model.residues[selected].chain
      invalidate()
      refresh()
    })
  }
  const settings=m=>({style:m.residues.length>90?'backbone':'sticks',ligands:true,water:false,
    ghost:m!==model&&get('Ghost').checked?model:null})
  const scope=()=>get('Scope').value==='chain'?ids:get('Scope').value==='all'?
    model.residues.map((_,i)=>i):choices[+get('Scope').value]
  const count=(n,key)=>n+' '+key+(n===1?'':'s')
  const score=report=>count(report.counts.error,'error')+' · '+count(report.counts.warning,'warning')
  function draw(m,focus) {
    if(docked){
      canvas.hidden=false
      get('Discard').hidden=false
      workspace.view.release()
      view??=new Viewport(canvas)
    }
    view.setModel(m,settings(m))
    if(m.residues.length>30&&focus!=null&&m.residues[focus])view.focus(focus)
  }
  function showSequence(e,m) {
    if(!['sequence','loop','split','join','rebuild'].includes(e.mode))return
    const delta=get('Delta')
    const letters=(structure,id)=>chainIndices(structure,id).map(i=>structure.residues[i].letter).join('')
    const before=letters(model,e.chain),after=letters(m,e.chain)
    const start=e.mode==='join'?before.length:e.start
    const row=(title,seq,at,n)=>{
      const line=document.createElement('div'),label=document.createElement('b')
      label.textContent=title+' · '+seq.length+' aa'
      const mark=document.createElement('mark')
      mark.textContent=n?seq.slice(at,at+n):'·'
      line.append(label,at>16?'…':'',seq.slice(Math.max(0,at-16),at))
      if(e.mode!=='rebuild')line.append(mark)
      line.append(seq.slice(at+n,at+n+16),seq.length>at+n+16?'…':'')
      delta.append(line)
    }
    row('Before '+display(e.chain),before,start,e.mode==='split'?before.length-start:e.count)
    if(e.mode==='join') {
      const second=letters(model,e.other)
      row('Before '+display(e.other),second,0,second.length)
    }
    row('After '+display(e.chain),after,start,e.mode==='join'?after.length-start:e.letters.length)
    if(e.mode==='split') {
      const second=letters(m,e.other)
      row('After '+display(e.other),second,0,second.length)
    }
    delta.hidden=false
  }
  function invalidate() {
    clearError()
    if(docked){
      canvas.hidden=true
      get('Discard').hidden=get('Ghost').parentElement.hidden=true
      for(const id of ['Scope','Lock']){
        const choice=get(id).querySelector('option[value="0"]')
        choice.disabled=!choices[0].length
        choice.textContent=choices[0].length?'Selection · '+choices[0].length+' sites':'Select sites in 3D first'
      }
    }else if(preview&&view)draw(model,ids[+get('Start').value])
    command=preview=null
    get('State').textContent='Original'
    get('Apply').disabled=true
    get('Delta').hidden=true
    get('Delta').replaceChildren()
    get('Notes').replaceChildren()
    if(original)get('Score').textContent=score(original)
  }
  function axes(){
    get('Axis').replaceChildren()
    const ri=ids[+get('Start').value]
    if(ri==null||mode()!=='angle')return
    const angles=backboneAngles(model,ri)
    try {chiAngles(model,ri).forEach((v,i)=>angles['chi'+(i+1)]=v)}catch{}
    for(const [key,v] of Object.entries(angles))if(v!=null) {
      const option=new Option(({phi:'φ',psi:'ψ',omega:'ω'}[key]||key.replace('chi','χ'))+' · '+v.toFixed(1)+'°',key)
      option.dataset.angle=v.toFixed(1)
      get('Axis').add(option)
    }
    get('Degrees').value=get('Axis').selectedOptions[0]?.dataset.angle??''
  }
  function refresh() {
    const chain=get('Chain').value
    ids=chainIndices(model,chain)
    const seq=ids.map(i=>model.residues[i].letter).join('')
    get('Seq').textContent=seq.length+' aa   '+seq
    get('Start').replaceChildren(...ids.map((i,j)=>{
      const r=model.residues[i]
      return new Option((j+1)+' · '+r.name+' '+r.number+r.icode,String(j))
    }))
    if(mode()==='sequence')get('Start').add(new Option('End · append',String(ids.length)))
    get('Start').value=String(Math.max(mode()==='split'?1:0,ids.indexOf(selected)))
    get('Join').replaceChildren(...chains.filter(c=>c!==chain).map(c=>new Option(display(c),c)))
    get('Hint').textContent=hint[mode()]
    for(const node of body.querySelectorAll('[data-modes]'))node.hidden=!node.dataset.modes.split(' ').includes(mode())
    axes()
  }
  function read() {
    const e={mode:mode(),chain:get('Chain').value,locked:get('Lock').value==='none'?[]:choices[+get('Lock').value]}
    if(e.mode==='angle')return {...e,site:ids[+get('Start').value],axis:get('Axis').value,degrees:get('Degrees').valueAsNumber}
    if(e.mode==='move')return {...e,sites:scope(),values:[...body.querySelectorAll('#editShift input,#editRotate input')].map(a=>a.valueAsNumber)}
    if(e.mode==='repair')return {...e,sites:scope(),flags:[...get('Checks').querySelectorAll('input:checked')].map(a=>a.value)}
    const lines=get('Letters').value.trim().split(/\r?\n/)
    if(lines[0].startsWith('>'))lines.shift()
    if(lines.some(l=>l.startsWith('>')))throw Error('Use one sequence per edit.')
    const sequence=e.mode==='sequence'||e.mode==='loop'
    if(e.mode==='loop')e.flank=+get('Flank').value
    return {...e,keepEnds:true,shape:get('Shape').value,start:['rebuild','join'].includes(e.mode)?0:+get('Start').value,
      count:sequence?get('Count').valueAsNumber:0,
      letters:sequence?lines.join('').replace(/\s/g,'').toUpperCase():'',
      other:e.mode==='split'?get('Split').value:get('Join').value}
  }
  get('Ghost').onchange=()=>view.update({ghost:preview&&get('Ghost').checked?model:null})
  get('Fit').onclick=()=>docked&&!preview?workspace.view.fit():view.fit()
  body.querySelector('.editForm').oninput=e=>{
    invalidate()
    if(['editMode','editChain'].includes(e.target.id))refresh()
    if(e.target.id==='editStart'){
      if(+get('Start').value===ids.length)get('Count').value='0'
      axes()
    }
    if(e.target.id==='editAxis')get('Degrees').value=e.target.selectedOptions[0]?.dataset.angle??''
  }
  get('Preview').onclick=()=>{
    invalidate()
    run('Checking proposed geometry…',()=>{
      if(docked&&!choices[0].length&&(get('Lock').value==='0'||(['repair','move'].includes(mode())&&get('Scope').value==='0')))
        throw Error('Choose sites in the model, or adjust the scope and protection fields.')
      const e=read(),out=editModel(model,e)
      return {e,out,report:analyzeStructure(out.model)}
    },({e,out,report})=>{
      preview=out
      command={...e,description:(out.notes.find(n=>!n.includes(' · skip'))||out.notes[0])+' · '+count(out.changed.length,'site')}
      draw(out.model,out.focus)
      showSequence(e,out.model)
      get('State').textContent='Preview · unrelaxed'
      get('Score').textContent=score(original)+'   →   '+score(report)
      const lines=[...out.notes,...report.issues.filter(i=>i.level!=='info').map(i=>'Review · '+i.message)]
      const summary=lines.slice(0,120)
      if(lines.length>120)summary.push((lines.length-120)+' more items. Check the full structure review after applying.')
      get('Notes').replaceChildren(...summary.map(text=>{
        const p=document.createElement('p')
        p.textContent=text
        return p
      }))
      get('Apply').disabled=false
      if(docked){
        get('Ghost').parentElement.hidden=false
        body.querySelector('.editReview').scrollIntoView({block:'start'})
      }
    })
  }
  get('Apply').onclick=()=>apply('Applying revision…',()=>api.editStructure(command,preview.focus))
  if(!docked)dialog.addEventListener('close',()=>view?.dispose(),{once:true})
  return ()=>{
    refresh()
    original=analyzeStructure(model)
    invalidate()
    if(!docked){view=new Viewport(canvas);draw(model,selected)}
  }
}
