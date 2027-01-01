import {capturePanelScope} from './workspace-panel.js'

const chainName=chain=>chain?.trim()||'Unassigned'
const residueName=r=>r.name+' '+r.number+(r.icode||'')
const atomName=a=>a.name+(a.altloc?.trim()?' ('+a.altloc.trim()+')':'')

// Store actual model indices, including insertion codes and non-polymer atoms.
// Display labels need not be unique across chains or alternate conformers.
export function measureChains(model,visible){
  const chains=new Map()
  model.residues.forEach((r,ri)=>{
    if(visible?.[ri]===false||!r.atoms.some(id=>!model.hiddenAtoms?.has(id)))return
    if(!chains.has(r.chain))chains.set(r.chain,[])
    chains.get(r.chain).push(ri)
  })
  return chains
}

export function measureLabel(model,id){
  const a=model.atoms[id],r=model.residues[a?.ri]
  return r?[chainName(r.chain),residueName(r),atomName(a)].join(' · '):'Unavailable atom'
}

export function mountMeasurePanel({panel,send,current,visible=()=>null,onClose}){
  const section=document.createElement('section')
  section.id='measurePanel'
  section.setAttribute('aria-label','Atom measurements')
  section.innerHTML=`
    <output id="mpReading" aria-live="polite" aria-atomic="true"></output>
    <ol id="mpPicks" aria-label="Picked atoms"></ol>
    <div class="mpActions">
      <button id="mpUndo" type="button" class="outline">Undo last</button>
      <button id="mpClear" type="button" class="outline">Clear</button>
    </div>
    <p id="mpHint"></p>
    <div class="mpFields">
      <label for="mpChain">Chain</label><select id="mpChain"></select>
      <label for="mpResidue">Residue</label><select id="mpResidue"></select>
      <label for="mpAtom">Atom</label><select id="mpAtom"></select>
    </div>
    <div class="mpActions">
      <button id="mpAdd" type="button" class="primary" aria-describedby="mpHint">Add atom</button>
      <button id="mpDone" type="button" class="outline">Done</button>
    </div>`
  const get=name=>section.querySelector('#mp'+name)
  const chain=get('Chain'),residue=get('Residue'),atom=get('Atom'),add=get('Add')
  let session=null
  function active(){
    return session?.doc.measuring&&session.valid(current())&&panel.isOpen(section)
  }
  function options(field,ids,label,wanted){
    const list=document.createDocumentFragment()
    for(const id of ids)list.append(new Option(label(id),String(id)))
    field.replaceChildren(list)
    field.disabled=!field.length
    if(wanted!=null&&ids.includes(wanted))field.value=String(wanted)
  }
  function check(){
    const ids=session.doc.options.distance
    const duplicate=ids.length<4&&ids.at(-1)===Number(atom.value)
    add.disabled=atom.disabled||duplicate
    get('Hint').textContent=atom.disabled?'Show a chain to pick atoms.':
      ids.length===4?'The next atom starts a new measurement.':
      duplicate?'Choose a different atom here or in 3D.':
      ['Pick in 3D or add atoms below.','Add a second atom for distance.','Add a third atom for an angle.','Add a fourth atom for a dihedral.'][ids.length]
  }
  function atoms(wanted){
    const {model}=session.doc
    const ids=residue.disabled?[]:model.residues[Number(residue.value)].atoms.filter(id=>!model.hiddenAtoms?.has(id))
    options(atom,ids,id=>atomName(model.atoms[id]),ids.includes(wanted)?wanted:ids.find(id=>model.atoms[id].name==='CA'))
    check()
  }
  function residues(ri,id){
    const {model}=session.doc
    options(residue,session.chains.get(chain.value)||[],i=>residueName(model.residues[i]),ri)
    atoms(id)
  }
  chain.onchange=()=>{if(active())residues()}
  residue.onchange=()=>{if(active())atoms()}
  atom.onchange=()=>{if(active())check()}
  add.onclick=()=>{
    if(!active()||add.disabled)return
    const id=Number(atom.value)
    if(session.doc.model.hiddenAtoms?.has(id)||!session.doc.model.residues[Number(residue.value)]?.atoms.includes(id))return
    atom.focus()
    send('measureAtom',id)
  }
  get('Undo').onclick=()=>{
    if(!active())return
    if(session.doc.options.distance.length===1)chain.focus()
    send('measureUndo')
  }
  get('Clear').onclick=()=>{if(active()){chain.focus();send('measure',true)}}
  get('Done').onclick=()=>{if(active())send('measure',false)}

  function update(text){
    const doc=current()
    if(session&&!active())panel.close(section,{focus:session.valid(doc)&&section.contains(document.activeElement)})
    if(!doc?.measuring||doc.preview)return
    if(!session){
      const owner={doc,valid:capturePanelScope(doc)}
      session=owner
      const opened=panel.open(section,{title:'Measure',expandable:false,onClose(){
        if(session!==owner)return
        session=null
        onClose?.(doc)
      }})
      if(!opened){session=null;return}
    }
    if(!active())return
    const {model,options:o}=doc,ids=o.distance
    const mask=visible()
    if(!session.chains||session.mask!==mask){
      const ri=session.chains&&residue.length?Number(residue.value):o.selected
      const id=session.chains&&atom.length?Number(atom.value):o.atom
      session.mask=mask
      session.chains=measureChains(model,mask)
      options(chain,[...session.chains.keys()],chainName,model.residues[ri]?.chain)
      residues(ri,id)
    }
    if(get('Reading').textContent!==text)get('Reading').textContent=text
    const picks=ids.join(',')
    if(session.picks!==picks){
      session.picks=picks
      get('Picks').replaceChildren(...ids.map(id=>{
        const row=document.createElement('li')
        row.textContent=measureLabel(model,id)
        return row
      }))
      get('Undo').disabled=get('Clear').disabled=!ids.length
    }
    check()
  }
  return {update}
}
