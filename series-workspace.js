import {ligandAt,toSDF} from './ligand.js'
import {saveRecord} from './workspace-chemistry.js'

const solvent=new Set(['HOH','WAT','DOD','H2O','SOL','TIP'])
const descriptor=s=>String(s??'').replace(/[\x00-\x1f]/g,' ').slice(0,100)
export function seriesSources(docs,active){
  const records=[],targets=new Map()
  let query='',omitted=0
  function register(doc,tab,site,library){
    const bound=site!=null
    const id='T'+(tab+1)+(bound?'-R'+(site+1):'-L'+(library+1))
    if(records.length>=64){omitted++;return}
    try{
      const r=bound?doc.model.residues[site]:null
      const record=bound?ligandAt(doc.model,site):doc.docking.library[library]
      if(bound&&record.atoms.length>512)throw Error('Large component')
      const text=toSDF(record)
      const name=bound?r.name+' '+r.chain+':'+r.number+r.icode:descriptor(record.mol.split('\n')[0])||id
      const source=descriptor(doc.name)+' · r'+doc.cursor+(bound?(r.ligand?' · bound':' · verify bond orders'):' · project library')
      if(bound&&doc===active&&site===doc.options.selected)query=text
      records.push({id,name,source,text})
      targets.set(id,{doc,model:doc.model,cursor:doc.cursor,site,library,record})
    }catch{omitted++}
  }
  for(const doc of [active,...docs.filter(d=>d!==active)]){
    const tab=docs.indexOf(doc)
    if(doc.preview||tab<0)continue
    const chosen=doc.options.selected
    const wanted=r=>r.hetero&&!solvent.has(r.name)&&(r.atoms.length>1||r.ligand)
    if(doc.model.residues[chosen]&&wanted(doc.model.residues[chosen]))register(doc,tab,chosen)
    doc.docking.library.forEach((_,i)=>register(doc,tab,null,i))
    doc.model.residues.forEach((r,i)=>{if(i!==chosen&&wanted(r))register(doc,tab,i)})
  }
  return {records,targets,query,omitted}
}
export function originalTarget(targets,id,docs){
  const ref=targets.get(id)
  if(!ref)return null
  const {doc,site,library,record}=ref
  if(!docs.includes(doc)||doc.preview||doc.model!==ref.model||doc.cursor!==ref.cursor||
    (site==null&&doc.docking.library[library]!==record))throw Error('Source changed. Reopen the compound search on the current entry.')
  return ref
}

export async function seriesWorkspace({docs,current,act,io,render,clinic,notify,initial,host,view}){
  const d=current()
  const {openSeries}=await import('./series.js')
  if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish the current preview before opening a search.')
  const {records,targets,query,omitted}=seriesSources(docs,d)
  const chem=(op,params)=>io.compute('request',{action:'chemistry',op,params})
  const original={selected:d.options.selected,atom:d.options.atom,marked:d.options.marked,ligands:d.options.ligands,highlight:d.options.highlight}
  const start=d.model
  let preview=false
  function reset(){
    if(preview)view.compoundMatch=null
    if(preview&&current()===d&&d.model===start){
      Object.assign(d.options,original)
      render()
    }
    preview=false
  }
  function highlight(id,indices){
    reset()
    const ref=targets.get(id)
    if(!ref||ref.doc!==d||ref.site==null||current()!==d||start!==d.model||!indices?.length)return
    const atoms=indices.map(i=>d.model.residues[ref.site]?.atoms[i])
    if(!atoms.every(Number.isInteger))return
    const atom=atoms[0]
    view.compoundMatch={model:start,atoms}
    Object.assign(d.options,{selected:ref.site,atom,ligands:true,marked:[]})
    preview=true
    render()
  }
  async function visit(id,index=null){
    reset()
    const ref=originalTarget(targets,id,docs)
    if(!ref)throw Error('This record came from a file or example. Use the drawing editor to inspect it.')
    await act('tab',docs.indexOf(ref.doc))
    if(current()!==ref.doc||originalTarget(targets,id,docs)!==ref)throw Error('Return to the source compound before locating an atom.')
    if(ref.site==null){
      ref.doc.ligandIndex=ref.library
      return act('docking')
    }
    await act('options',{ligands:true})
    await act('select',ref.site)
    if(index!==null){
      const atom=ref.doc.model.residues[ref.site].atoms[index]
      if(!Number.isInteger(atom)||current()!==ref.doc||originalTarget(targets,id,docs)!==ref)throw Error('The original atom mapping is unavailable.')
      await act('options',{atom})
    }
    await act('focus')
  }
  async function campaign(rows,settings){
    if(!clinic)throw Error('Open in the main window to add a campaign stage.')
    const input=rows.map(r=>({id:r.id,source:r.source,text:r.text||r.sdf||r.smiles}))
    const result=await chem('seriesSubset',{records:input,settings})
    reset()
    return clinic.campaigns({subset:result})
  }
  async function queue(settings){
    reset()
    const {openTask}=await import('./task-editor.js')
    const ticket=await openTask(io,{presetKind:'library_search',initial:{kind:'library_search',
      name:'Compound search',target:'local',params:{...settings,file:''}}})
    if(ticket?.id)await io.pane('show',{id:ticket.id})
    return ticket
  }
  view.release()
  async function assays(items,project,parent){
    const {openAssaySeries}=await import('./assay-series.js')
    if(current()!==d||d.model!==start||d.preview||(parent&&!parent.open))return
    reset()
    const leave=()=>{parent?.close();reset()}
    const panel=openAssaySeries({
      records:items,project,load:()=>io.open('assaySeries'),offlineExample:io.assayExample,notify,
      request:params=>chem('series',params),groups:params=>chem('rgroups',params),
      save:(file,data)=>saveRecord(io,file,data),
      hasSite:id=>targets.get(id)?.site!=null,
      visit:async (id,index)=>{leave();await visit(id,index)},
      draw:text=>{leave();return act('chemEditor',{name:'Assay structure',text})},
      conformers:records=>{leave();return act('conformers',{records})}
    })
    panel.addEventListener('close',()=>{
      view.release()
      if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
    },{once:true})
    return panel
  }
  if(initial?.assays===true)return assays(records,true,null)
  const dialog=openSeries({
    records,assays,query:initial?.query??query,request:params=>chem('series',params),
    save:(filename,text)=>saveRecord(io,filename,text),load:async()=>{const f=await io.open('series');return f&&{...f,name:f.name+f.ext}},
    visit,highlight,campaign,queue,notify,conformers:records=>{reset();return act('conformers',{records})},
    fragments:async(rows,mode,draw)=>{
      const {openFragmentReview}=await import('./fragment-review.js')
      if(!dialog.open)return
      return openFragmentReview({io,records:rows,mode,draw,save:(file,data)=>saveRecord(io,file,data),notify})
    },
    alerts:async(text,name)=>{
      const {openChemAlerts}=await import('./chem-alerts.js')
      return openChemAlerts({text,name,io,save:(file,data)=>saveRecord(io,file,data),notify})
    },
    draw:text=>{reset();return act('chemEditor',{name:'Search query',text})}
  })
  const windowEl=document.getElementById('seriesBrowser')
  if(windowEl){
    if(omitted){
      const info=document.createElement('small')
      info.textContent=omitted+' unavailable or beyond the 64-record preview. Use a Scheduler file search for larger collections.'
      const status=document.getElementById('seriesStatus')
      if(status)status.after(info)
      else notify(info.textContent)
    }
    windowEl.addEventListener('close',()=>{
      reset();view.release()
      if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
    },{once:true})
  }
  return dialog
}
