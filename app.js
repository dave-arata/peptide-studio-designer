import {observationReview} from './observation.js'
import {suiteRoadmap} from './suite-roadmap.js'
import {mountSurface} from './surface-controls.js'
import {createUI} from './ui.js'
import {Viewport,chainColors,measure} from './viewport.js'
import {mountPlayback} from './playback.js'
import {toPDB,backboneAngles,nearestContacts,mutate} from './model.js'
import {renameChains,readChainNames,recordChange,hasNameStep,stepNames,showDepositedNames} from './chain-names.js'
import {readPreferences,openPreferences} from './preferences.js'
import {mountContextualHelp} from './contextual-help.js'
import {samples,makeProject as buildProject,fromFASTA,pairs,change,goTo,serialize,restore,highlights,closePairs} from './project.js'
import {interfaceCSV} from './interface.js'
import {chi1Angle,packSideChain} from './packing.js'
import {qualityCSV,changesCSV} from './reports.js'
import {openTool} from './tools.js'
import {toolAPI} from './tool-api.js'
import {pocketSites} from './neighborhood.js'
import {importRecords} from './dock-model.js'
import {extendSelection,saveBookmark,removeBookmark,recallBookmark} from './bookmarks.js'
import {mountSelection} from './cad.js'
import {mountLayers,readLayers} from './scene-layers.js'
import {packWorkspace,unpackWorkspace} from './workspace.js'
import {chemistryWorkspace,saveRecord} from './workspace-chemistry.js'
import {draftPeptide} from './scaffold-amino.js'
import {openCifReview} from './cif-review.js'
import {openPeptideFormats,openAlertReview} from './peptide-formats.js'
import {createInspection} from './inspection.js'
import {mountMeasurePanel} from './measure-panel.js'

const io=window.studio, host=document.getElementById('viewport')
let prefs=readPreferences()
showDepositedNames(prefs.showDeposited)
function applyDisplay(doc){
  const {style,color,ligands,water,radius,mode,speed}=prefs
  if(doc.options.pocket)exitPocket(doc.options)
  Object.assign(doc.options,{style:style==='auto'?(doc.model.residues.length<6?'sticks':'cartoon'):style,color,ligands,water,radius,mode,speed})
}
function makeProject(input,info){
  const doc=buildProject(input,info)
  applyDisplay(doc)
  return doc
}
function applyWorkspace(){
  showDepositedNames(prefs.showDeposited)
  if(document.getElementById('inspectorGrid').hidden===prefs.gridOpen)document.getElementById('toolGridFold').click()
}
const ui=createUI(send), docs=[]
const playback=mountPlayback(io,()=>docs,payload=>act('motionStudio',payload).catch(report),payload=>act('featureTrack',payload).catch(report))
let active=-1,view,rendered=null,timer,starting=true,closingTab=false
let cad,hitman,layers,clinic,plots,inspection,suiteShell
const current=()=>docs[active]
const measurePanel=mountMeasurePanel({panel:ui.panel,send,current,visible:()=>view.visible,onClose:doc=>{
  if(!doc.measuring)return
  doc.measuring=false
  doc.options.distance=[]
  // A switch of workspace tools can happen in the middle of render().
  // Refresh only the originating entry, after the new panel has mounted.
  queueMicrotask(()=>{if(current()===doc&&!doc.measuring)render()})
}})
function report(error) {
  console.error(error.stack||error)
  ui.toast(error.message||String(error),true)
}
const describe=r=>r?((r.chain||'–')+' · '+r.name+' '+r.number+r.icode):''
function hover(index,x,y) {
  const model=rendered,a=model?.atoms[index],rect=host.getBoundingClientRect()
  ui.hover(a?describe(model.residues[a.ri])+' · '+a.name+(a.altloc?' ('+a.altloc+')':''):'',x-rect.x,y-rect.y)
}
function camera() {
  if(current()&&view) current().camera=cad?.camera()??view.getCamera()
}
function snapshot() {
  camera()
  return JSON.stringify({version:1,active,docs:docs.map(doc=>serialize(doc,true))})
}
async function flush() {
  clearTimeout(timer)
  if(!starting) await io.recover(snapshot())
}
function schedule() {
  clearTimeout(timer)
  if(!starting) timer=setTimeout(()=>flush().catch(report),800)
}
function state(status='') {
  const doc=current(),{model,options:o}=doc, r=model.residues[o.selected]
  const ids=o.distance
  const kind=['','','Distance','Angle','Dihedral'][ids.length]
  const measurement=ids.length>=2?kind+'  '+measure(model,ids):ids.length?'Pick another atom':'Pick 2 to 4 atoms'
  const contacts=r?nearestContacts(model,o.selected).filter(({ri})=>{
    const n=model.residues[ri]
    if(o.pocket&&!neighborhood(doc,model).includes(ri))return false
    if(o.hidden.includes(n.chain)) return false
    if(n.hetero) return ['HOH','WAT','DOD'].includes(n.name)?o.water:o.ligands
    return true
  }):[]
  return {tabs:docs.map(({name,dirty})=>({name,dirty})),active,doc,chainColors:chainColors(model),
    undo:doc.cursor>0||hasNameStep(doc,'undo'),redo:doc.cursor<doc.history.length||hasNameStep(doc,'redo'),canCompare:!!doc.reference&&!doc.preview,
    clashCount:doc.preview?.clashes??0,
    chi1:r?chi1Angle(model,o.selected):null,
    angles:r?backboneAngles(model,o.selected):{phi:null,psi:null,omega:null},contacts,
    interfaceCount:pairs(model).length,measurement:doc.measuring?measurement:'',
    sequenceLength:model.residues.filter(r=>!r.hetero).length,
    selectionText:describe(r)+(model.atoms[o.atom]?' · '+model.atoms[o.atom].name:''),
    status:doc.preview?'Preview · apply mutation to keep it':status||(o.pocket?'Within '+o.radius+' Å of '+describe(model.residues[o.pocket.center]):doc.interfaceView?pairs(model).length+' interchain pairs within 4 Å':
       doc.compare?'Overlay · previous geometry':doc.cursor?'Revision '+doc.cursor+' · edited model':'Ready')}
}
const around=new WeakMap()
function neighborhood(doc,model) {
  const {pocket,radius}=doc.options
  if(!pocket)return null
  const cached=around.get(model)
  if(cached?.center===pocket.center && cached.radius===radius)return cached.sites
  const sites=pocketSites(model,pocket.center,radius)
  around.set(model,{center:pocket.center,radius,sites})
  return sites
}
function exitPocket(o) {
  if(!o.pocket)return
  const {style,camera:prior}=o.pocket
  o.style=style
  delete o.pocket
  o.distance=[]
  view.setCamera(prior)
}
function render(status='',switching=false) {
  const d=current()
  if(d.options.pocket&&!d.model.residues[d.options.pocket.center])exitPocket(d.options)
  d.options.highlight=highlights(d)
  const model=d.preview?.model??d.model
  const options=d.preview?{...d.options,ghost:d.model,atom:-1,distance:[]}:{...d.options,ghost:d.compare?d.reference:null}
  options.isolate=neighborhood(d,model)
  options.layers=layers?.options(d,model)
  const snapshot=state(status)
  ui.render(snapshot)
  const badge=document.getElementById('obsBadge')
  badge.hidden=!d.observation
  if(d.observation){
    const revision=d.observation.revision
    badge.textContent='Investigator link'+(Number.isInteger(revision)?' · r'+revision:'')
    badge.title='Review the linked observation (Ctrl+Shift+O)'
    badge.disabled=!!d.preview
  }
  if(switching||rendered!==model) {
    const prior=switching?d.camera:view.getCamera()
    view.setModel(model,options)
    rendered=model
    if(prior) view.setCamera(prior)
  } else view.update(options)
  measurePanel.update(snapshot.measurement)
  layers?.refresh()
  cad?.update()
  suiteShell?.update()
  plots?.update()
  inspection?.update()
  hitman?.update()
  schedule()
}
// Compare to the exact submitted document. A user edit, including a different
// branch at the same cursor, must not be overwritten by a late result.
function mergeAgent(source,before,result){
  const after=result.data
  camera()
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const different=k=>!same(before[k],after[k])
  const revisions=['cursor','history'],meta=['sketch','layers','bookmarks','docking','properties','chainNames']
  const geometry=revisions.some(different)
  const metadata=meta.filter(different)
  const fields=['selected','atom','marked','distance','hidden','ligands','water','pocket','radius','style','color','mode','surface']
  const changed=fields.filter(k=>!same(before.options[k],after.options[k]))
  const selection=changed.some(k=>['selected','atom','marked'].includes(k))
  const followCamera=result.viewChanged&&same(source.camera,before.camera)&&different('camera')
  const looking=changed.length||different('interfaceView')||different('compare')||different('measuring')||followCamera
  const changes=geometry||metadata.length||looking
  const unsafe=!docs.includes(source)||source.preview||source.entryId!==before.entryId||
    revisions.some(k=>!same(before[k],source[k]))||metadata.some(k=>!same(before[k],source[k]))||
    current()===source&&(cad?.camera()||document.querySelector('dialog[open]:not([data-workspace-docked])'))
  const moved=fields.some(k=>!same(before.options[k],source.options[k]))
  const openCopy=data=>{
    const copy=restore(data,true)
    copy.entryId=crypto.randomUUID()
    copy.name=(copy.name+' · Agent').slice(0,90)
    copy.saved=-1
    copy.dirty=true
    docs.push(copy)
    return copy
  }
  let copy,edit
  if(changes){
    if(unsafe||moved&&(geometry||looking)){
      copy=openCopy(after)
    }else{
      if(geometry){
        const updated=restore(after,true)
        for(const k of ['model','original','reference','cache','cursor','history','roles','dirty','saved','options'])source[k]=updated[k]
        if(source.cursor>before.cursor)edit={from:before.cursor,to:source.cursor,last:source.history[source.cursor-1]}
      }else for(const k of changed){
        if(after.options[k]===undefined)delete source.options[k]
        else source.options[k]=after.options[k]
      }
      for(const k of metadata){
        if(k==='chainNames')recordChange(source,source.chainNames,readChainNames(after.chainNames))
        else source[k]=after[k]
      }
      if(followCamera)source.camera=after.camera
      if(metadata.length){source.saved=-1;source.dirty=true}
      for(const k of ['interfaceView','compare','measuring'])if(different(k))source[k]=after[k]
    }
  }
  if(result.extra)copy=openCopy(result.extra)
  if(copy||changes){
    const text=copy?'Agent result opened in a separate tab':selection?'Agent highlighted '+(source.options.marked.length||(source.options.selected>=0?1:0))+' sites':'Agent updated '+source.name
    if(source===current()&&!copy){
      render(text)
      if(followCamera)view.setCamera(source.camera)
    }
    else if(!document.querySelector('dialog[open]:not([data-workspace-docked])')&&!cad?.camera())ui.render(state(text))
    else ui.toast(text)
    schedule()
  }
  return {edit,copy:copy?.entryId,names:!copy&&metadata.includes('chainNames')?source.chainNames:undefined}
}
function show(index) {
  if(!docs[index]||active===index) return
  camera()
  if(current()) current().preview=null
  active=index
  ui.hover('',0,0)
  render('',true)
}
function add(doc) {
  if(docs.some(d=>d.entryId===doc.entryId))doc.entryId=crypto.randomUUID()
  docs.push(doc)
  show(docs.length-1)
}
async function example(kind) {
  const text=await io.example(kind)
  return makeProject({kind:'pdb',text},{example:kind})
}
async function opened(file) {
  if(!file) return
  const {name,ext,text,token}=file
  if(['.rxn','.rdf','.rd','.rsmi','.smarts'].includes(ext)||(['.smi','.smiles'].includes(ext)&&/^[^\s>]*>[^\s>]*>[^\s>]+/m.test(text)))return act('reactionReview',{text,name,ext})
  if(['.pdb','.ent'].includes(ext)&&text.startsWith('REMARK 950 PSK1 ')){
    const {reopenInspection}=await import('./scaffold-campaign.js')
    add(await reopenInspection(text,name))
    return true
  }
  if(ext==='.psaudit')return act('pairedReview',{text,name})
  if(ext==='.helm')return act('peptideFormats',{text,name})
  if(ext==='.psworkspace'){
    const loaded=unpackWorkspace(JSON.parse(text),docs)
    const offset=docs.length
    docs.push(...loaded.docs)
    show(offset+loaded.active)
    ui.toast('Opened '+loaded.docs.length+' entries alongside your existing tabs')
    return true
  }
  if(['.smi','.smiles','.cxsmiles','.inchi'].includes(ext)||(['.mol','.sdf'].includes(ext)&&/V3000\s*$/m.test(text))){
    return act('chemEditor',{text,name})
  }
  if(['.mol','.sdf'].includes(ext)) {
    const d=current()
    if(d.preview)throw Error('Apply or cancel the mutation preview first.')
    const {data,first,added}=importRecords(d.docking,text)
    if(added){d.docking=data;d.saved=-1;d.dirty=true;render('Imported '+added+' ligand records')}
    d.ligandIndex=first
    return act('docking')
  }
  if(ext==='.pslink')return act('observation',{link:JSON.parse(text)})
  if(ext==='.psdesign') {
    const doc=restore(JSON.parse(text))
    doc.token=token
    add(doc)
  } else if(['.fa','.faa','.fasta'].includes(ext)) {
    add(makeProject({kind:'sequence',sequence:fromFASTA(text),shape:'extended'},{name}))
  } else add(makeProject({kind:['.cif','.mmcif'].includes(ext)?'cif':'pdb',text},{name,source:file.source}))
}
async function save(doc,as=false) {
  camera()
  const data=serialize(doc)
  const result=await io.write('psdesign',doc.name,JSON.stringify(data),as?null:doc.token)
  if(!result) return false
  doc.saved=['bookmarks','docking','properties','layers','sketch','chainNames'].every(k=>doc[k]===data[k])?data.cursor:-1
  doc.dirty=doc.cursor!==doc.saved
  doc.token=result.token
  render('Saved '+result.name)
  return !doc.dirty
}
async function closeTab(i) {
  const doc=docs[i]
  if(!doc||closingTab) return
  closingTab=true
  try {
    if(doc.dirty) {
      const response=await io.confirmClose(doc.name)
      if(response==='cancel'||(response==='save'&&!await save(doc))) return
    }
    camera()
    const old=current()
    docs.splice(i,1)
    if(!docs.length) docs.push(await example('peptide'))
    const index=old===doc?Math.min(i,docs.length-1):docs.indexOf(old)
    active=-1
    show(index)
  } finally {closingTab=false}
}
function select(ri,atom=-1) {
  const d=current(),opts=d.options
  d.preview=null
  const r=d.model.residues[ri]
  if(r&&opts.pocket&&!neighborhood(d,d.model).includes(ri))exitPocket(opts)
  if(r) opts.hidden=opts.hidden.filter(chain=>chain!==r.chain)
  opts.selected=r?ri:-1
  opts.marked=[]
  opts.atom=atom
}
function pick(index,event={}) {
  if(cad?.camera())cad.cancel({keepPanel:true})
  const d=current(),o=d.options,a=rendered?.atoms[index]
  if(!a) return
  if(d.preview) {
    if(o.selected!==a.ri) {select(a.ri); render()}
    return
  }
  if(!d.measuring&&(event.ctrlKey||event.metaKey||event.shiftKey))
    return send('extend',{ri:a.ri,range:event.shiftKey,atom:index})
  select(a.ri,index)
  if(d.measuring) {
    if(o.distance.length>=4) o.distance=[]
    if(o.distance.at(-1)!==index) o.distance=[...o.distance,index]
  }
  render()
}

async function act(action,payload) {
  cad?.cancel({keepPanel:['select','clearSelection','extend','selectAll','chain'].includes(action)})
  if(action==='hitman')return hitman.open()
  if(action==='loopReview'){
    if(current()?.preview)throw Error('Apply or cancel the preview before switching projects.')
    const start=current()
    for(const tab of [start,...docs.filter(d=>d!==start)]){
      if(!tab||tab.preview||tab.cursor!==payload.revision)continue
      const jobs=await toolAPI(tab,io,()=>tab,render).history()
      if(!jobs.some(j=>j.kind==='loops'&&j.id===payload.id))continue
      if(current()!==start||current()?.preview||!docs.includes(tab)||document.querySelector('dialog[open]:not([data-workspace-docked])'))
        throw Error('The active project changed. Reopen the loop review from Scheduler.')
      show(docs.indexOf(tab))
      return act('loops',{jobId:payload.id})
    }
    throw Error('Open the parent project at revision '+payload.revision+' to review these loop models.')
  }
  if(action==='campaigns'){
    playback.pause()
    if(!clinic)throw Error('Open Campaigns in the main Peptide Studio window.')
    return clinic.campaigns({monitor:payload?.monitor===true})
  }
  if(action==='motionFrame')return playback.open(payload.id,null,payload)
  if(action==='boltzReview'){
    playback.pause()
    const open=(text,title,engine='Boltz-2')=>{
      const project=makeProject({kind:'cif',text},{name:'Predicted · '+title,source:'Predicted · '+engine+' · '+title})
      add(project)
      schedule()
    }
    const project=current()
    if(project?.preview&&!payload?.jobId)throw Error('Finish the edit preview before selecting a prediction input.')
    const addToCampaign=async prediction=>{
      if(!clinic)throw Error('Campaigns requires the integrated Peptide Studio window.')
      return clinic.campaigns({prediction})
    }
    return (await import('./boltz-review.js')).boltzReview({io,open,project,jobId:payload?.jobId,
      addToCampaign,showQueue:id=>io.pane('show',id?{id}:{})})
  }
  if(action==='contextReview'||action==='stateReview'){
    playback.pause()
    const openOverlay=async(...args)=>{
      const {overlayProjects}=action==='stateReview'?await import('./state-overlay.js'):await import('./context-overlay.js')
      const {project,reference}=overlayProjects(...args)
      docs.push(reference)
      add(project)
      view.focus(project.options.selected)
      ui.toast('Orange prediction · Blue experimental ligand. Use Layers to hide either position.')
      schedule()
    }
    if(action==='stateReview')return (await import('./state-review.js')).stateReview({io,act,openOverlay},payload??{})
    return (await import('./context-review.js')).contextReview({io,act,openOverlay},payload??{})
  }
  if(action==='geometryReview'){
    playback.pause()
    return (await import('./geometry-review.js')).geometryReview({io,act},payload??{})
  }
  if(action==='flexReview'){
    playback.pause()
    return (await import('./flex-review.js')).flexReview({io,act},payload??{})
  }
  if(action==='dockingAudit'){
    playback.pause()
    return (await import('./docking-audit.js')).dockingAudit({io,act},payload??{})
  }
  if(action==='portableCheck'){
    playback.pause()
    return (await import('./portable-check.js')).openPortable({io,current,add,act,poseSelection:payload?.poseSelection})
  }
  if(action==='comparisonStudio'){
    playback.pause()
    return (await import('./comparison-studio.js')).openComparison({io},payload??{})
  }
  if(action==='recoveryReview'){
    playback.pause()
    return (await import('./recovery-review.js')).recoveryReview({io,act},payload??{})
  }
  if(action==='pairedReview'){
    playback.pause()
    return (await import('./evaluation-review.js')).openPairedReview({io},payload??{})
  }
  if(action==='featureTrack'){
    playback.pause()
    return (await import('./feature-track.js')).openFeatureTrack({io,playback,act},payload??{})
  }
  if(action==='motionStudio'){
    playback.pause()
    return (await import('./motion-studio.js')).openMotionStudio({io,current,docs,act,notify:ui.toast,playback},payload??{})
  }
  if(action==='playback') return playback.open(payload.id)
  playback.close()
  const d=current(),o=d?.options
  if(!d) return
  if(d.preview&&['save','saveAs','export','image','interface','duplicate','pack','chi1','numbering','peptideTools','scheduler','relax','differences','qualityCSV','changesCSV','saveSelection','saveView','recallSelection','recallView'].includes(action))
    throw Error('Apply or cancel the mutation preview first.')
  if(['undo','redo','hide','measure','interfaceView','compare','revision'].includes(action)) d.preview=null
  switch(action) {
    case 'properties3d':case 'pharmacophore':case 'poseCompare':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const show=action==='properties3d'?(await import('./properties3d.js')).openProperties3D:
        action==='pharmacophore'?(await import('./pharmacophore.js')).openPharmacophore:(await import('./pose-compare.js')).openPoseCompare
      const {seriesSources}=await import('./series-workspace.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      const {records}=seriesSources(docs,d)
      view.release()
      const dialog=show({io,records,save:(name,text)=>saveRecord(io,name,text)})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'conformers':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const {openConformerLab}=await import('./conformer-lab.js')
      const {seriesSources}=await import('./series-workspace.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      const {records,query}=seriesSources(docs,d)
      view.release()
      const dialog=openConformerLab({io,records,initial:payload?.records??(query?[records.find(r=>r.text===query)].filter(Boolean):[]),
        job:payload?.job,save:(file,data)=>saveRecord(io,file,data),open:(text,name)=>send('chemEditor',{text,name}),notify:ui.toast})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'variations':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const {openVariationReview}=await import('./variation-review.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      const queue=async request=>{
        const {openTask}=await import('./task-editor.js')
        const record=await io.compute('request',{action:'chemistry',op:'variationStage',params:request})
        if(!record?.file||record.sha256!==request.sha256)throw Error('The reviewed sample could not be pinned.')
        const params={file:record.file,variation_sha:record.sha256,mode:'Reviewed variations',
          invalid:'Quarantine',unique:true,batch_size:25}
        const ticket=await openTask(io,{presetKind:'library_build',initial:{kind:'library_build',
          name:'Library · '+request.mode,target:'local',params}})
        if(ticket?.id)await io.pane('show',{id:ticket.id})
      }
      const dialog=openVariationReview({io,initial:payload?.text?payload:null,queue,load:()=>io.open('variations'),
        draw:text=>send('chemEditor',{text,name:'Sample variation'}),notify:ui.toast})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'combinations':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const {openCombinationReview}=await import('./combination-review.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      const queue=async({file,core,limit,sha256})=>{
        const {openTask}=await import('./task-editor.js')
        const params={file,core,combination_limit:limit,combination_sha:sha256,mode:'Multi-site combinations',
          invalid:'Quarantine',unique:true,batch_size:50}
        const ticket=await openTask(io,{presetKind:'library_build',initial:{kind:'library_build',
          name:'Multi-site library',target:'local',params}})
        if(ticket?.id)await io.pane('show',{id:ticket.id})
      }
      const dialog=openCombinationReview({io,variations:()=>send('variations'),initial:{core:payload?.core},queue,
        save:()=>io.compute('combinationExample'),draw:text=>send('chemEditor',{text,name:'Sample combination'}),notify:ui.toast})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'reactionReview':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const {openReactionReview}=await import('./reaction-review.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      const dialog=openReactionReview({io,initial:payload?.text?payload:null,save:(file,data)=>saveRecord(io,file,data),
        draw:text=>send('chemEditor',{text,name:'Reaction component'}),load:()=>io.open('reactionReview'),notify:ui.toast})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'fragments':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      const {openFragmentReview}=await import('./fragment-review.js')
      const {seriesSources}=await import('./series-workspace.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      const {records,omitted}=seriesSources(docs,d)
      const dialog=openFragmentReview({io,records,omitted,save:(file,data)=>saveRecord(io,file,data),
        draw:text=>send('chemEditor',{text,name:'Reviewed molecule'}),combine:core=>send('combinations',{core}),notify:ui.toast})
      dialog.addEventListener('close',()=>{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      },{once:true})
      return dialog
    }
    case 'assaySeries':return act('series',{assays:true})
    case 'series':{
      if(d.preview)throw Error('Finish the current preview first.')
      const {seriesWorkspace}=await import('./series-workspace.js')
      return seriesWorkspace({docs,current,act,io,render,clinic,initial:payload,host,view,notify:ui.toast})
    }
    case 'peptideFormats':case 'chemAlerts':{
      if(d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish this preview first.')
      view.release()
      const opts={doc:d,io,act,current,render,view,host,notify:ui.toast,save:(file,text)=>saveRecord(io,file,text)}
      if(action==='chemAlerts')return openAlertReview(opts,payload)
      return openPeptideFormats({...opts,panel:ui.panel},payload)
    }
    case 'peptideReview':case 'proteinPanel':case 'loopAnalysis':{
      if(d.preview)throw Error('Finish the current preview first.')
      const visit=async(doc,sites=[])=>{
        if(!docs.includes(doc)||doc.preview)throw Error('Reopen the target entry.')
        show(docs.indexOf(doc))
        if(sites.length){
          await act('highlightSites',{sites})
          view.focus(undefined,sites)
        }
      }
      const review=async(doc,pair)=>{
        await visit(doc)
        return act('loopAnalysis',{pair})
      }
      const save=(file,text)=>saveRecord(io,file,text)
      const pin=report=>{
        if(!clinic)throw Error('Open Investigator in the main window to link a review.')
        return clinic.pinEngineering(report)
      }
      view.release()
      if(action==='peptideReview'){
        const {openPeptideReview}=await import('./peptide-review.js')
        if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
        const campaign=clinic?async()=>{
          const {inspectionInput}=await import('./scaffold-campaign.js')
          const model=d.model
          const data=await inspectionInput(d)
          const fresh=()=>d===current()&&model===d.model&&!d.preview&&data.revision===d.cursor
          if(!fresh())throw Error('Draft changed. Reopen the review.')
          const record=await io.compute('scaffoldInput',{pdb:data.pdb})
          if(!fresh())throw Error('Draft changed before it could be added.')
          const ok=await clinic.campaigns({sketch:{...record,positions:data.positions,fresh}})
          if(!ok)throw Error('Inspection was not added. Check the Campaigns tab and Scheduler connection.')
          return true
        }:null
        return openPeptideReview({doc:d,docs,current,act,save,visit,campaign,io,notify:ui.toast})
      }
      if(action==='proteinPanel'){
        const {openProteinPanel}=await import('./protein-panel.js')
        if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
        return openProteinPanel({docs,current,act,save,visit,review,pin})
      }
      const {loopAnalysis}=await import('./loop-analysis.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      const api=toolAPI(d,io,current,render,docs)
      return loopAnalysis({doc:d,io,api,act,current,save,visit,pair:payload?.pair,
        openExample:(text,name)=>{
          const example=makeProject({kind:'pdb',text},{name,source:'Bundled CDR-H3 validation · '+name})
          add(example)
          return example
        }})
    }
    case 'newMolecule':case 'chemEditor':{
      if(d.preview)throw Error('Finish the edit preview first.')
      return chemistryWorkspace({doc:d,current,render,io,view,host,search:query=>send('series',{query}),alerts:text=>send('chemAlerts',{text}),option:action==='newMolecule'?{blank:true}:payload})
    }
    case 'cifReview':{
      if(d.preview)throw Error('Finish the edit preview first.')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      return openCifReview({panel:ui.panel,doc:d,current,model:d.model,text:d.input.kind==='cif'?d.input.text:'',name:d.name,selected:o.selected,
        save:(filename,text)=>saveRecord(io,filename,text),
        add:async(text,name)=>{
          const draft=makeProject({kind:'cif',text},{name,source:'Assembly from '+d.name+' · r'+d.cursor})
          draft.dirty=true
          draft.saved=-1
          add(draft)
          return true
        }})
    }
    case 'project-table': {
      if(d.preview)throw Error('Apply or cancel the mutation preview first.')
      const {projectTable}=await import('./project-table.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      return projectTable({docs,current,act,io})
    }
    case 'saveWorkspace': {
      camera()
      const text=JSON.stringify(packWorkspace(docs,active))
      const result=await io.write('psworkspace',d.name+' workspace',text,null)
      if(result)ui.toast('Saved '+result.name)
      return !!result
    }
    case 'openWorkspace':return opened(await io.open('workspace'))
    case 'refreshWorkspace':render('Workspace updated');return true
    case 'layers':return layers.open()
    case 'conformation':return cad.openConformation()
    case 'scaffold': {
      if(d.preview)throw Error('Apply or cancel the mutation preview first.')
      const {openScaffold}=await import('./scaffold.js')
      if(current()!==d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
      view.release()
      try{
        return await openScaffold({doc:d,io,report,changed:()=>render('Sketch updated'),
          addPeptide:async(sequence,layout)=>{
            const {rms,shape,text}=draftPeptide(sequence,layout)
            const draft=makeProject({kind:'pdb',text},{name:'Scaffold · '+sequence.slice(0,26),
              source:'Easy-Scaffold · idealized '+shape,
              description:'Unrelaxed draft · Cα distance to layout targets (RMS) '+rms.toFixed(2)+' Å. Inspect clashes before further use.'})
            draft.layers=readLayers({version:1,sets:[],entries:[{entryId:d.entryId,name:d.name.slice(0,60),color:'#9aafbf',style:'cartoon'}]})
            draft.options.style='sticks'
            draft.options.mode=d.options.mode
            draft.sketch=layout.sourceSketch||{}
            const {identity}=await import('./scaffold-model.js')
            draft.properties={...layout.review,'Scaffold peptide SHA256':await identity(draft.model),'Draft sequence':sequence,'Layout RMS (Å)':+rms.toFixed(3)}
            draft.dirty=true
            draft.saved=-1
            add(draft)
          }})
      }finally{
        view.release()
        if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
      }
    }
    case 'evidence': {
      const {evidence}=await import('./evidence.js')
      return evidence(io)
    }
    case 'molecules':case 'fetch': {
      if(d.preview)throw Error('Finish the mutation preview before opening another project.')
      const {browseProject}=await import('./task-editor.js')
      const file=await browseProject(io,d,{archive:action==='fetch'||!!payload,query:typeof payload==='string'?payload:''})
      if(file)await opened(file)
      return
    }
    case 'observation':return observationReview({io,docs,current,add,render,act,focus:ri=>{
      select(ri)
      render('Investigator · mapped residue')
      view.focus(ri)
      schedule()
    }},payload)
    case 'preferences':
      view.release()
      return openPreferences({
        onSave(next,applyCurrent){
          prefs=next
          applyWorkspace()
          if(applyCurrent&&current()===d)applyDisplay(d)
          render('Preferences saved')
        },
        agentSettings:()=>hitman.settings().catch(report),
        computeSettings:()=>import('./compute-settings.js').then(({openSettings})=>openSettings(io)).catch(report)
      })
    case 'renameChains':{
      const changed=renameChains(d,payload?.changes)
      render(changed?'Chain names updated':'Chain names unchanged')
      return true
    }
    case 'roadmap':return suiteRoadmap(io)
    case 'investigator':return clinic?.toggle()
    case 'antibodyLibrary':{
      if(!io.antibodyVault)throw Error('Open the local antibody library from the Designer window.')
      if(d.preview)throw Error('Finish the preview before reviewing antibody templates.')
      const mark=async(doc,indices)=>{
        const i=docs.indexOf(doc)
        if(i<0||doc.preview)throw Error('Reopen the model before locating these sites.')
        if(current()!==doc)show(i)
        if(indices.length){
          await act('highlightSites',{sites:indices})
          view.focus(indices.at(-1))
          render('Antibody reference')
          schedule()
        }
      }
      const {referenceProject}=await import('./antibody-vault.js')
      const openRecord=async(record,indices=[],scheme)=>{
        const copy=referenceProject(record,scheme)
        add(copy)
        await mark(copy,indices)
      }
      const ctx={current,docs,act,view,io,openRecord,mark,notify:ui.toast}
      return (await import('./antibody-library.js')).openAntibodyLibrary(ctx,payload??{})
    }
    case 'variantReview':{
      if(d.preview)throw Error('Finish the active preview before reviewing variants.')
      const api=toolAPI(d,io,current,render)
      const scans=async()=>await api.location()?(await api.history()).filter(j=>j.kind==='variants'):[]
      const scan=job=>api.job('variants','status',job.settings,job.id)
      const mark=async({doc,sites,label})=>{
        const index=docs.indexOf(doc)
        if(index<0||doc.preview)throw Error('Reopen the source revision to show these residues.')
        if(!sites.length)throw Error('This entry has no corresponding residues.')
        show(index)
        await act('highlightSites',{sites})
        view.focus(sites.at(-1))
        render(label||'Variant review')
        schedule()
      }
      return (await import('./variant-review.js')).openVariantReview({current,docs,act,view,io,scans,scan,mark},payload??{})
    }
    case 'templates':{
      if(d.preview)throw Error('Finish the preview before comparing templates.')
      return (await import('./template-studio.js')).openTemplateStudio({current,docs,act,io,view,add,makeProject,opened},payload??{})
    }
    case 'correspondence':case 'gridReview':{
      if(d.preview)throw Error('Finish the mutation preview before comparing entries.')
      const ctx={docs,current,act,view,io,clinic}
      if(action==='correspondence')return (await import('./correspondence.js')).openCorrespondence(ctx)
      return (await import('./grid-review.js')).openGridReview(ctx)
    }
    case 'residuePlots':{
      if(d.preview)throw Error('Apply or cancel the mutation preview to inspect a saved revision.')
      const {createResiduePlots}=await import('./residue-plots.js')
      plots??=createResiduePlots({current,act,view,io,entries:()=>docs,pin:p=>clinic?.pin(p)})
      return plots.open(payload)
    }
    case 'hydrogenBonds':case 'crystalContacts':case 'inspectStructure':case 'prepareCopy':{
      if(d.preview)throw Error('Apply or cancel the current preview first.')
      inspection??=createInspection({current,act,view,io,add,makeProject,panel:ui.panel,
        selectAtom:(ri,atom)=>{select(ri,atom);render()}})
      return inspection.open(action)
    }
    case 'neighbors':case 'interfaces':
    case 'loops':case 'pairReview':case 'fab':case 'variantBatch':case 'surfaceArea':case 'workbench':case 'repair':case 'docking':case 'benchmark':case 'partner':case 'pockets':case 'prepare':
    case 'numbering':case 'peptideTools':case 'scheduler':case 'relax':case 'differences':
      if(d.preview)throw Error('Apply or cancel the mutation preview first.')
      return openTool(action,d,toolAPI(d,io,current,render,docs,index=>{
        select(index)
        render()
        view.focus(index)
        schedule()
      },{add,send,structureScope:['differences','surfaceArea','pockets','neighbors','interfaces','repair'].includes(action)}),payload,ui.panel,{view,send,io})
    case 'new': {
      const {name,sequence,shape}=payload
      add(makeProject({kind:'sequence',sequence:fromFASTA(sequence),shape},{name}))
      return
    }
    case 'open':return opened(await io.open())
    case 'example':return add(await example(payload))
    case 'save':case 'saveAs':return save(d,action==='saveAs')
    case 'qualityCSV':case 'changesCSV': {
      const check=action==='qualityCSV'
      const result=await io.write('csv',d.name+(check?' structure checks':' changes'),check?qualityCSV(d.model):changesCSV(d))
      if(result) ui.toast('Exported '+result.name)
      return
    }
    case 'export':case 'image':case 'interface': {
      const type={export:'pdb',image:'png',interface:'csv'}[action]
      if(action==='export'&&d.input.kind==='cif'){
        const {cifLosses}=await import('./cif-io.js')
        const lost=cifLosses(d.model,d.input.text).pdb
        if(lost.length&&!confirm('PDB export of '+d.name+' · r'+d.cursor+'\n\n'+lost.join('\n')+'\n\nContinue with PDB? Choose mmCIF in Export for more detail.'))return
      }
      const data=action==='export'?toPDB(d.model):action==='image'?view.snapshot():interfaceCSV(d.model,d.roles,pairs(d.model))
      const result=await io.write(type,d.name+(type==='csv'?' contacts':''),data,null)
      if(result) ui.toast('Exported '+result.name)
      return
    }
    case 'tab':return show(payload)
    case 'close':return closeTab(payload??active)
    case 'move': {
      const {from,to}=payload
      if(!docs[from]||!docs[to]) return
      docs.splice(to,0,docs.splice(from,1)[0])
      active=docs.indexOf(d)
      break
    }
    case 'duplicate': {
      camera()
      const copy=restore(serialize(d))
      copy.name=copy.name+' copy'
      copy.saved=-1
      copy.dirty=true
      add(copy)
      return
    }
    case 'revision':goTo(d,payload);break
    case 'undo':case 'redo':
      if(stepNames(d,action)){render(action==='undo'?'Chain name change undone':'Chain name change redone');return true}
      goTo(d,d.cursor+(action==='undo'?-1:1));break
    case 'isolate': {
      const entering=!o.pocket
      if(entering) {
        if(!d.model.residues[o.selected])throw Error('Select a residue or ligand first.')
        o.pocket={center:o.selected,style:o.style,camera:view.getCamera()}
        o.style='sticks'
        o.radius??=5
        o.distance=[]
      } else exitPocket(o)
      render()
      if(entering)view.fit()
      schedule()
      return
    }
    case 'radius': {
      if(!Number.isInteger(payload)||payload<2||payload>15)throw Error('Select a radius from 2 to 15 Å.')
      o.radius=payload
      if(o.pocket){
        if(!neighborhood(d,d.model).includes(o.selected))select(o.pocket.center)
        o.distance=[]
      }
      render()
      if(o.pocket)view.fit()
      schedule()
      return
    }
    case 'fit':view.fit();schedule();return
    case 'focus':view.focus();schedule();return
    case 'select':select(payload);break
    case 'highlightSites':{
      const sites=[...new Set(payload.sites)]
      if(!sites.length||sites.some(i=>!Number.isInteger(i)||!d.model.residues[i]))throw Error('Choose valid sites in this revision.')
      if(payload.atom!=null&&(!Number.isInteger(payload.atom)||d.model.atoms[payload.atom]?.ri!==sites.at(-1)))
        throw Error('Plot atom does not belong to the selected residue.')
      if(o.pocket)exitPocket(o)
      select(sites.at(-1),payload.atom??-1)
      o.distance=[]
      if(sites.length>1)o.marked=sites
      const chains=new Set(sites.map(i=>d.model.residues[i].chain))
      if(payload.revealComponents)for(const i of sites){
        const r=d.model.residues[i]
        if(r.hetero)o[/^(HOH|DOD|WAT|H2O)$/i.test(r.name)?'water':'ligands']=true
      }
      if(payload.ligand!=null){o.ligands=true;chains.add(d.model.residues[payload.ligand].chain)}
      o.hidden=o.hidden.filter(id=>!chains.has(id))
      render('Selected '+sites.length+' sites')
      return true
    }
    case 'clearSelection':
      select(-1)
      o.distance=[]
      break
    case 'selectAll': {
      // Keep the edit target last, and include hidden sites without changing the view.
      d.preview=null
      const sites=Array.from(d.model.residues.keys())
      const target=sites[o.selected]??sites[view.visible.indexOf(true)]??sites[0]??-1
      if(target>=0){
        sites.splice(target,1)
        sites.push(target)
      }
      o.selected=target
      o.marked=sites.length>1?sites:[]
      o.atom=-1
      o.distance=[]
      render('All selected · '+sites.length.toLocaleString()+' sites · '+d.model.atoms.length.toLocaleString()+' atoms')
      return
    }
    case 'selectPocket': {
      if(!o.pocket||d.preview)throw Error('Isolate a site first.')
      const center=o.pocket.center
      const sites=neighborhood(d,d.model).filter(i=>i!==center&&view.visible[i])
      select(center)
      if(sites.length)o.marked=[...sites,center]
      render('Selected visible sites within '+o.radius+' Å')
      return true
    }
    case 'extend': {
      const {ri,range,atom=-1}=payload
      const sites=extendSelection(d,ri,range)
      select(sites.at(-1)??-1,sites.at(-1)===ri?atom:-1)
      if(sites.length>1) {
        o.marked=sites
        const chains=new Set(sites.map(i=>d.model.residues[i].chain))
        o.hidden=o.hidden.filter(id=>!chains.has(id))
      }
      break
    }
    case 'saveSelection': case 'saveView': {
      const kind=action==='saveView'?'views':'selections'
      saveBookmark(d,kind,payload,view.getCamera())
      render('Added '+payload.trim()+' to this project')
      return true
    }
    case 'deleteSelection': case 'deleteView':
      removeBookmark(d,action==='deleteView'?'views':'selections',payload)
      render('Removed from project')
      return true
    case 'recallSelection': case 'recallView': {
      const cameraView=action==='recallView', isolated=o.pocket
      const name=recallBookmark(d,cameraView?'views':'selections',payload)
      if(!cameraView&&isolated)o.style=isolated.style
      render(name)
      if(cameraView)view.setCamera(d.camera)
      else view.focus()
      schedule()
      return true
    }
    case 'chain':select(d.model.residues.findIndex(r=>r.chain===payload&&!r.hetero));break
    case 'hide': {
      const hidden=o.hidden.includes(payload)
      if(!hidden&&o.pocket&&d.model.residues[o.pocket.center]?.chain===payload)exitPocket(o)
      if(!hidden&&o.marked.length) {
        const remain=o.marked.filter(i=>d.model.residues[i].chain!==payload)
        if(remain.length!==o.marked.length) {
          select(remain.at(-1)??-1)
          if(remain.length>1)o.marked=remain
        }
      } else if(!hidden&&d.model.residues[o.selected]?.chain===payload) select(-1)
      o.hidden=hidden?o.hidden.filter(c=>c!==payload):[...o.hidden,payload]
      o.distance=[]
      break
    }
    case 'options': {
      const center=o.pocket&&d.model.residues[o.pocket.center]
      if(center?.hetero&&(/^(HOH|DOD|WAT|H2O)$/.test(center.name)?payload.water===false:payload.ligands===false))
        exitPocket(o)
      Object.assign(o,payload)
      break
    }
    case 'measure':
      if(payload&&d.preview)throw Error('Apply or cancel the preview before measuring.')
      d.measuring=!!payload
      o.distance=[]
      break
    case 'measureAtom': {
      const atom=d.model.atoms[payload]
      if(!d.measuring||d.preview||!Number.isInteger(payload)||!atom||
        !view.visible[atom.ri]||d.model.hiddenAtoms?.has(payload))
        throw Error('Choose a visible atom in the current model.')
      return pick(payload)
    }
    case 'measureUndo':
      if(d.measuring&&o.distance.length){
        o.distance=o.distance.slice(0,-1)
        const last=o.distance.at(-1)
        if(last!=null)select(d.model.atoms[last].ri,last)
      }
      break
    case 'interfaceView':d.interfaceView=payload;break
    case 'compare':d.compare=!!d.reference&&payload;break
    case 'preview': {
      d.preview=null
      if(payload) {
        d.measuring=false
        d.compare=false
        o.distance=[]
        try {
          const model=mutate(d.model,o.selected,payload.letter,payload.rotamer)
          d.preview={...payload,model,clashes:closePairs(model,o.selected)}
        } catch(err) {render();throw err}
      }
      break
    }
    case 'pack': {
      const result=packSideChain(d.model,o.selected,payload)
      if(!result.changed) {ui.toast('Current orientation retained · no lower overlap found');return}
      change(d,{action,ri:o.selected,minimize:payload.minimize})
      render('Local overlap · '+result.before.toFixed(3)+' → '+result.after.toFixed(3)+' Å²')
      return
    }
    case 'mutate':case 'torsion':case 'annotate':case 'chi1': {
      change(d,{...payload,ri:o.selected,action})
      d.preview=null
      if(action==='annotate') d.interfaceView=false
      render(action==='annotate'?'Chain annotation saved':'Geometry edited · unrelaxed')
      return
    }
    default:throw Error('Unsupported action '+action)
  }
  render()
  if(action==='options'&&payload.mode) host.focus({preventScroll:true})
}
function send(action,payload) {
  return act(action,payload).catch(report)
}
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]:not([data-workspace-docked])')||!current()) return
  if(e.target.isContentEditable||e.target.closest('#patientDesk,#queuePane,#agentDock,#hmPane,#hmPanel,#campaignEditor,#workspacePanel,[data-workspace-docked]'))return
  if(e.key==='Escape'&&e.target.closest('input,textarea,select'))return
  if(e.key==='Escape'&&current().preview){e.preventDefault();return send('preview',null)}
  if(e.key==='Escape'&&current().measuring){e.preventDefault();return send('measure',false)}
  if(!(e.ctrlKey||e.metaKey)||e.altKey) return
  const key=e.key.toLowerCase()
  if(e.target.closest('input,textarea,select')&&['z','y','a','l'].includes(key)) return
  if(key==='a'&&!e.shiftKey){
    e.preventDefault()
    if(!e.repeat)send('selectAll')
    return
  }
  const action={k:e.shiftKey?'scaffold':null,e:e.shiftKey?'evidence':null,l:e.shiftKey?'loops':null,o:e.shiftKey?'observation':'open',b:e.shiftKey?'molecules':null,g:e.shiftKey?'campaigns':null,s:e.shiftKey?'saveAs':'save',z:e.shiftKey?'redo':'undo',y:'redo',w:'close',tab:'tab'}[key]
  if(!action) return
  e.preventDefault()
  send(action,key==='tab'?(active+(e.shiftKey?-1:1)+docs.length)%docs.length:undefined)
})
for(const event of ['pointerup','wheel','keyup']) host.addEventListener(event,schedule)
io.onExit(flush)
let receiving=false,again=false
async function receiveDrafts() {
  if(receiving){again=true;return}
  receiving=true
  try{
    for(;;){
      const pickId=await io.takePick?.()
      if(pickId){
        let code=null
        try{
          while(document.querySelector('dialog[open]:not([data-workspace-docked])'))await new Promise(done=>setTimeout(done,300))
          const {browseProject}=await import('./task-editor.js')
          code=await browseProject(io,current(),{pickCode:true})
        }finally{await io.finishPick(pickId,code)}
        continue
      }
      if(await io.takeScheduler?.()){await io.pane('dock');continue}
      if(await io.takeChart?.()){await clinic?.open();continue}
      if(await io.takeHitman?.()){
        while(current()?.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))await new Promise(done=>setTimeout(done,400))
        await act('hitman')
        continue
      }
      if(await io.takeCampaigns()){
        while(current()?.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))await new Promise(done=>setTimeout(done,400))
        await act('campaigns')
        continue
      }
      const reference=await io.takeReference()
      if(reference){
        while(current()?.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))await new Promise(done=>setTimeout(done,400))
        await act('observation',{reference})
        continue
      }
      const sequence=await io.takeDraft()
      if(!sequence)break
      while(current()?.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))await new Promise(done=>setTimeout(done,400))
      playback.close()
      add(makeProject({kind:'sequence',sequence,shape:'extended'},
        {name:'Investigator draft',source:'Investigator · idealized, unrelaxed',description:'Synthetic peptide draft · '+sequence.length+' residues'}))
    }
  }catch(error){report(error)}
  finally{receiving=false;if(again){again=false;receiveDrafts()}}
}
async function start() {
  const task=io.agentCopy?await io.agentCopy():null
  if(io.agentCopy&&!task)throw Error('Stopped by user.')
  view=new Viewport(host,{pick,hover,empty:()=>send('clearSelection')})
  const surface=mountSurface(view,send,ui.panel)
  layers=mountLayers({docs,current,view,render,panel:ui.panel})
  let recovered=null
  try {
    const session=task?task.workspace:JSON.parse((await io.restore())||'null')
    if(session?.version===1&&session.docs?.length) {
      const prior=session.docs.map(data=>restore(data,true))
      docs.push(...prior)
      recovered=docs[session.active]?session.active:0
    }
  } catch(err) {if(task)throw err;report(err)}
  if(!docs.length) docs.push(...await Promise.all(Object.keys(samples).map(example)))
  applyWorkspace()
  show(recovered??0)
  cad=mountSelection({io,current,act,view,host,report,panel:ui.panel,
    restore:camera=>{rendered=null;view.setCamera(camera);render()},
    ask:()=>hitman.open('Which tools would you recommend for this selection?'),
    plugins:()=>hitman?.commands()||[],runPlugin:id=>hitman.runCommand(id),closeChat:()=>hitman?.close()})
  ui.commands({current,context:cad.context,execute:cad.execute,report})
  {
    const {mountSuiteShell}=await import('./suite-shell.js')
    suiteShell=mountSuiteShell({current,cad,act,report,menus:ui.menus,panel:ui.panel})
  }
  ui.linkTools({surface:surface.open,sites:suiteShell?.openSites,cancelAngle:()=>cad.cancel()})
  const {mountHitman}=await import('./hitman.js')
  const {commandBridge,agentContext}=await import('./agent-bridge.js')
  hitman=mountHitman({io,current,revision:index=>act('revision',index),context:()=>agentContext(cad.context(),current(),docs),
    workspace:()=>JSON.parse(snapshot()),merge:(source,before,result)=>mergeAgent(source,before,result),
    visit:id=>{const i=docs.findIndex(d=>d.entryId===id);if(i<0)throw Error('This tab is closed.');return act('tab',i)},
    execute:commandBridge({docs,current,act,cad,close:()=>hitman.close(false)})})
  hitman.update()
  mountContextualHelp(document)
  if(task){
    const doc=current()
    io.onStop(hitman.stop)
    const messages=await hitman.runCopy(task)
    camera()
    const result={messages,data:serialize(doc,true),viewChanged:messages.some(m=>m.receipts?.some(r=>r.camera&&r.status==='Done'))}
    if(!task.workspace.docs.some(d=>d.entryId===current().entryId))result.extra=serialize(current(),true)
    await io.agentReply('done',result)
    return
  }
  if(io.patientCharts){
    const {createClinic}=await import('./patient.js')
    clinic=createClinic({io,docs,current,act,opened,view,report,add,notify:ui.toast})
    if(location.search!=='?proof=1'&&localStorage.getItem('chartOpen')!=='no')await clinic.open().catch(report)
  }
  starting=false
  io.onDraft(receiveDrafts)
  await receiveDrafts()
  if(location.search==='?review=boltz'&&!document.querySelector('dialog[open]:not([data-workspace-docked])'))await act('boltzReview').catch(report)
  if(location.search==='?proof=1') window.proof={docs,current,view,state,send:act,flush,pick,restore,serialize,opened,playback,cad,hitman,clinic}
}
start().catch(err=>{
  if(io.agentCopy){io.agentReply('failed',err.message);return}
  const loading=document.getElementById('loading')
  loading.hidden=false
  loading.textContent='Could not open Designer. '+err.message
  report(err)
})
