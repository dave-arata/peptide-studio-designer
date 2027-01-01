import {identity,parseScaffold,serializeScaffold} from './scaffold-model.js'
import {overlayProjection,referenceRegions} from './ligand-overlay.js'

const check=(ok,message)=>{if(!ok)throw Error(message)}
export function checkMarks(source,values){
  check(Array.isArray(values)&&values.length<=source.atoms.length,'Too many atom entries.')
  const marks=new Map()
  for(const {atom,role,toward} of values){
    check(Number.isInteger(atom)&&source.atoms[atom]&&!marks.has(atom),'Missing or repeated source atom.')
    check(['core','attachment','exit'].includes(role),'Unsupported role.')
    let direction=null
    if(role==='exit'){
      check(Number.isInteger(toward)&&source.atoms[toward]&&source.bonds.some(([a,b])=>a===atom&&b===toward||b===atom&&a===toward),'Choose a bonded atom for the exit direction.')
      const delta=['x','y','z'].map(t=>source.atoms[toward][t]-source.atoms[atom][t])
      const length=Math.hypot(...delta)
      check(Number.isFinite(length)&&length>1e-6,'Missing or coincident source coordinates.')
      direction=delta.map(v=>v/length)
    }
    marks.set(atom,{atom,role,toward:direction?toward:null,direction})
  }
  return marks
}
export function readReference(text,source){
  const record=JSON.parse(text)
  check(record.format==='peptide-studio-ligand-notes/1'&&record.structure===source.digest&&record.site===source.site&&
    record.ligand===source.ligand,'Open the original ligand in its matching coordinate frame.')
  const sketch=record.sketch==null?null:parseScaffold(JSON.stringify(record.sketch),source.digest)
  return {marks:checkMarks(source,record.marks),sketch:sketch&&JSON.parse(serializeScaffold(sketch,source.digest))}
}
export const readNotes=(text,source)=>readReference(text,source).marks

export async function boundContext(doc,input){
  if(!input.source3d)return
  const digest=await identity(doc.model)
  const sketch=doc.sketch?.[digest]
  const ligand=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(input.source3d)))),b=>b.toString(16).padStart(2,'0')).join('')
  return {...input.source3d,digest,ligand,site:input.site,sketch:sketch?JSON.parse(serializeScaffold(sketch,digest)):null}
}

export function ligandNotes(el,source,activeId,refresh,save,load,message,selectSource){
  const pane=el('ceMarks')
  if(!source?.digest)return {color:()=>null,update:()=>{}}
  pane.hidden=false
  pane.innerHTML='<summary>Scaffold notes</summary><p>Labels apply to the original ligand. They do not constrain edits or docking. Save notes separately before closing.</p>'+
    '<div class="ceRow"><button id="ceCore">Fixed core</button><button id="ceAttach">Attachment</button><button id="ceUnmark">Clear atom</button></div>'+
    '<div class="ceRow"><label>Exit toward<select id="ceToward"></select></label><button id="ceExit">Mark exit</button></div>'+
    '<p id="ceMarkSummary"></p><p id="ceMarkSpace"></p>'+
    '<div class="ceRow"><button id="ceReadMarks">Open notes…</button><button id="ceSaveMarks">Save notes…</button></div>'
  let marks=new Map(),sketch=source.sketch,fileSketch=null,rows=[],current=null,project=null
  const overlay=el('ceOverlay'),picker=el('ceRegion')
  function useRegion(){
    const key=picker.value==='all'?'all':picker.value===''?null:Number(picker.value)
    current=rows[key]||null
    project=overlayProjection(source.atoms,rows,key)
    el('ceNearest').hidden=!current
    picker.style.borderLeftColor=current?.color||'var(--line)'
  }
  function showSketch(value){
    sketch=value
    rows=referenceRegions(source.atoms,sketch)
    overlay.hidden=!rows.length
    picker.replaceChildren(new Option('Ligand only',''),new Option('All region bounds','all'),...rows.map(r=>new Option(r.label,r.i)))
    const first=rows.slice().sort((a,b)=>Number(!a.hits.size)-Number(!b.hits.size)||a.distances[a.nearest]-b.distances[b.nearest])[0]
    picker.value=first?String(first.i):''
    useRegion()
  }
  showSketch(sketch)
  picker.onchange=()=>{useRegion();refresh()}
  el('ceNearest').onclick=()=>{if(current)selectSource(current.nearest)}
  el('ceSketch').onchange=e=>{showSketch(e.target.value==='file'?fileSketch:source.sketch);refresh()}
  const colors={core:'#165e84',attachment:'#ad5515',exit:'#88378c'}
  const color=i=>colors[marks.get(i)?.role]||null
  function update(){
    const i=activeId(),atom=source.atoms[i],list=el('ceToward')
    const neighbors=source.bonds.flatMap(([a,b])=>a===i?[b]:b===i?[a]:[])
    list.replaceChildren(...neighbors.map(j=>new Option((j+1)+' · '+source.atoms[j].name,j)))
    const mark=marks.get(i)
    if(mark?.role==='exit')list.value=String(mark.toward)
    for(const key of ['ceCore','ceAttach'])el(key).disabled=!atom
    el('ceUnmark').disabled=!mark
    el('ceExit').disabled=!neighbors.length
    el('ceSaveMarks').disabled=!marks.size&&!rows.length
    el('ceMarkSummary').textContent=(atom?'Source '+(i+1)+' · '+(mark?.role||'unmarked'):'Choose a mapped atom')+' · '+marks.size+' labels'
    let note='No Easy-Scaffold regions on this structure revision.'
    if(rows.length){
      note=rows.length+' region'+(rows.length===1?'':'s')+' in the '+(sketch===fileSketch?'saved notes.':'project sketch.')
      if(current){
        const {box,hits,distances,nearest,margin}=current
        note+=' '+box.size.join(' × ')+' Å · '+(box.direction||'any direction')+' · '+(box.tolerance||0)+' Å tolerance.'
        if(margin)note+=' Dashed lines show the tolerance bounds.'
        note+=' Rings trace original atom centers inside the selected region. This does not test chemical fit.'
        el('ceNearest').textContent='Select nearest · '+(nearest+1)
        el('ceRegionDetail').textContent=hits.size+' source atom'+(hits.size===1?'':'s')+' inside'+
          (atom?' · #'+(i+1)+(hits.has(i)?' inside':' outside')+' · '+distances[i].toFixed(2)+' Å to center':'')
      }else el('ceRegionDetail').textContent=picker.value==='all'?'Bounding boxes only. Choose a region for shape and tolerance.':''
    }
    el('ceMarkSpace').textContent=note
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){message(e.message,true)}}
  for(const [id,role] of [['ceCore','core'],['ceAttach','attachment'],['ceExit','exit'],['ceUnmark',null]]){
    el(id).onclick=guard(()=>{
      const atom=activeId(),next=new Map(marks)
      if(role)next.set(atom,{atom,role,toward:Number(el('ceToward').value)})
      else next.delete(atom)
      marks=checkMarks(source,[...next.values()])
      refresh()
    })
  }
  el('ceReadMarks').onclick=guard(async()=>{
    const file=await load()
    if(file&&pane.isConnected){
      const record=readReference(file.text,source)
      marks=record.marks
      fileSketch=record.sketch
      el('ceSketchSource').hidden=!fileSketch?.regions.length||!source.sketch?.regions.length||JSON.stringify(fileSketch)===JSON.stringify(source.sketch)
      el('ceSketch').value=fileSketch?.regions.length?'file':'project'
      showSketch(fileSketch?.regions.length?fileSketch:source.sketch)
      refresh()
      message('Source atom assignments restored.'+(fileSketch?.regions.length?' Showing the saved sketch without changing the project.':''))
    }
  })
  el('ceSaveMarks').onclick=guard(async()=>{
    const record={format:'peptide-studio-ligand-notes/1',structure:source.digest,ligand:source.ligand,site:source.site,
      indexing:'Source site and atoms are zero-based. Exit directions use the original Cartesian frame.',
      marks:[...marks.values()],sketch}
    if(await save('ligand-notes.json',JSON.stringify(record,null,2)))message('Saved notes and the reference sketch, if present.')
  })
  return {color,update,get marks(){return marks},get current(){return current},get project(){return project}}
}
