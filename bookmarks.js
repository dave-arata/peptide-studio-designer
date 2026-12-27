import {surfaceSettings} from './surface.js'

// Saved sites follow an author position through substitutions. Keep heterogen
// identity and segment/occurrence so a site cannot silently become another cap
// or a second chain with identical author numbering.
const siteIndexes=new WeakMap()
function indexOfSites(model) {
  if(!siteIndexes.has(model)) {
    const counts=new Map(), byKey=new Map()
    const keys=model.residues.map((r,i)=>{
      const base=JSON.stringify([r.chain,r.segment,r.number,r.icode||'',r.hetero?r.name:null])
      const n=counts.get(base)??0
      counts.set(base,n+1)
      const key=base+'#'+n
      byKey.set(key,i)
      return key
    })
    siteIndexes.set(model,{keys,byKey})
  }
  return siteIndexes.get(model)
}

export function selectedSites(options) {
  return options.marked?.length?options.marked:options.selected>=0?[options.selected]:[]
}

export function remapSelection(before,after,options) {
  const {keys}=indexOfSites(before),{byKey}=indexOfSites(after)
  return selectedSites(options).map(i=>byKey.get(keys[i])).filter(i=>i!==undefined)
}

// The active residue stays last. Editing always targets that one residue.
export function extendSelection(doc,ri,range=false) {
  const residues=doc.model.residues, start=doc.options.selected
  const next=residues[ri], prev=residues[start]
  if(!Number.isInteger(ri)||!next)throw Error('Choose a residue from this project.')
  const set=new Set(selectedSites(doc.options))
  if(range&&prev) {
    if(prev.hetero||next.hetero||prev.chain!==next.chain||prev.segment!==next.segment)
      throw Error('Shift selects a range on one polymer segment. Ctrl-click to add individual sites.')
    for(let i=start;i!==ri;i+=Math.sign(ri-start)) {
      const r=residues[i]
      if(r.chain===prev.chain&&r.segment===prev.segment&&!r.hetero)set.add(i)
    }
    set.delete(ri)
    set.add(ri)
  } else if(!set.delete(ri))set.add(ri)
  return [...set]
}

function validName(name) {
  return typeof name==='string'&&name.length<=60&&name.trim().length>0&&!/[\u0000-\u001f]/.test(name)
}
function validCamera(camera) {
  return Array.isArray(camera?.target)&&camera.target.length===3&&
    [...camera.target,camera.yaw,camera.pitch,camera.distance].every(x=>Number.isFinite(x)&&Math.abs(x)<1e8)&&
    Math.abs(camera.pitch)<=1.565&&camera.distance>=.5&&camera.distance<=100000
}
const validStyle=style=>['cartoon','sticks','spheres','backbone'].includes(style)
const validKey=key=>typeof key==='string'&&key.length>0&&key.length<=160
function validView(view) {
  const {camera,style,color,hidden,water,ligands,radius,pocket,mode,interfaceView}=view
  return validCamera(camera)&&validStyle(style)&&['chain','residue','element','secondary'].includes(color)&&
    ['orbit','fly'].includes(mode)&&[water,ligands,interfaceView].every(x=>typeof x==='boolean')&&
    Array.isArray(hidden)&&hidden.length<=1000&&hidden.every(id=>typeof id==='string'&&id.length<=80)&&
    Number.isInteger(radius)&&radius>=2&&radius<=15&&
    (pocket===null||(validKey(pocket?.center)&&validStyle(pocket.style)&&validCamera(pocket.camera)))
}

export function readBookmarks(data) {
  if(data===undefined)return {selections:[],views:[]}
  let total=0
  for(const kind of ['selections','views']) {
    const list=data?.[kind], names=new Set()
    if(!Array.isArray(list)||list.length>64)throw Error('Invalid list of saved '+kind+'.')
    for(const item of list) {
      if(!validName(item?.name)||names.has(item.name.trim().toLowerCase())||
         !Array.isArray(item.keys)||!item.keys.every(validKey)||new Set(item.keys).size!==item.keys.length||
         (kind==='selections'?!item.keys.length:!validView(item)))throw Error('Invalid saved '+kind.slice(0,-1)+'.')
      names.add(item.name.trim().toLowerCase())
      total+=item.keys.length
    }
  }
  if(total>100000)throw Error('Reduce the number of saved sites in this project to 100,000 or fewer.')
  return structuredClone(data)
}

export function saveBookmark(doc,kind,name,camera) {
  const items=doc.bookmarks[kind]
  name=name.trim()
  if(!validName(name))throw Error('Enter a name of up to 60 characters.')
  if(items.some(item=>item.name.toLowerCase()===name.toLowerCase()))throw Error('That name is already in use. Choose a different name.')
  if(items.length>=64)throw Error('A project can have up to 64 saved '+kind+'.')
  const {options:o}=doc, {keys}=indexOfSites(doc.model)
  const entry={name,keys:selectedSites(o).map(i=>keys[i])}
  if(kind==='views') {
    const {style,color,mode,radius,water,ligands,hidden,pocket}=o
    if (o.surface) entry.surface=surfaceSettings(o.surface)
    Object.assign(entry,{camera,style,color,mode,radius,water,ligands,hidden,interfaceView:doc.interfaceView,
      pocket:pocket?{...pocket,center:keys[pocket.center]}:null})
  } else if(!entry.keys.length)throw Error('Select one or more residues first.')
  doc.bookmarks=readBookmarks({...doc.bookmarks,[kind]:[...items,entry]})
  // A bookmark changes the project file without creating a structural revision.
  doc.saved=-1
  doc.dirty=true
}

export function removeBookmark(doc,kind,index) {
  if(!Number.isInteger(index)||!doc.bookmarks[kind][index])throw Error('This bookmark is no longer available.')
  doc.bookmarks={...doc.bookmarks,[kind]:doc.bookmarks[kind].filter((_,i)=>i!==index)}
  doc.saved=-1
  doc.dirty=true
}

export function resolveBookmark(model,entry) {
  const {byKey}=indexOfSites(model)
  const sites=entry.keys.map(k=>byKey.get(k))
  const center=entry.pocket?byKey.get(entry.pocket.center):null
  const missing=sites.filter(i=>i===undefined).length+Number(center===undefined&&!entry.keys.includes(entry.pocket.center))
  return {sites,center,missing}
}

export function recallBookmark(doc,kind,index) {
  const entry=doc.bookmarks[kind][index]
  if(!Number.isInteger(index)||!entry)throw Error('This bookmark is no longer available.')
  const {sites,center,missing}=resolveBookmark(doc.model,entry)
  if(missing)throw Error('Some saved sites are unavailable in this revision.')
  const o=doc.options
  delete o.pocket
  Object.assign(o,{selected:sites.at(-1)??-1,marked:sites.length>1?sites:[],atom:-1,distance:[]})
  doc.measuring=false
  if(kind==='views') {
    const {camera,style,color,mode,radius,water,ligands,hidden,pocket,interfaceView}=entry
    Object.assign(o,{style,color,mode,radius,water,ligands,hidden:[...hidden]})
    if (o.surface || entry.surface) o.surface=surfaceSettings(entry.surface)
    if(pocket)o.pocket={...structuredClone(pocket),center}
    doc.interfaceView=interfaceView
    doc.compare=false
    doc.camera=structuredClone(camera)
  } else {
    const chains=new Set()
    for(const i of sites) {
      const r=doc.model.residues[i]
      chains.add(r.chain)
      if(r.hetero)o[/^(HOH|WAT|DOD|H2O)$/.test(r.name)?'water':'ligands']=true
    }
    o.hidden=o.hidden.filter(id=>!chains.has(id))
  }
  return entry.name
}
