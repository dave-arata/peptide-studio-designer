import {readChainNames} from './chain-names.js'
import {parsePDB,buildPeptide,mutate,setTorsion} from './model.js'
import {parseCIF} from './cif.js'
import {packSideChain,setChi1} from './packing.js'
import {applyRelaxation} from './engineering.js'
import {availableDefinitions,defineRegions} from './antibody-regions.js'
import {modifyPeptide} from './peptide.js'
import {interfaceContacts} from './interface.js'
import {readBookmarks,remapSelection} from './bookmarks.js'
import {editState} from './editing.js'
import {readDocking} from './dock-model.js'
import {applyLigand} from './ligand.js'
import {applyLoop,rangeName} from './loop-ensemble.js'
import {surfaceSettings} from './surface.js'
import {normalizeProperties,normalizeEntryId} from './entry-properties.js'
import {readLayers} from './scene-layers.js'
import {readSketches} from './scaffold-model.js'
import {applyPreparation} from './inspection-model.js'

export const samples={
  antibody:{id:'1FDL',name:'D1.3 Fab',description:'Fab D1.3 bound to lysozyme',roles:{L:'Light',H:'Heavy',Y:'Antigen'},site:['H',100]},
  protein:{id:'1UBQ',name:'Ubiquitin',description:'Human ubiquitin',roles:{A:'Protein'},site:['A',48]},
  peptide:{id:'1L2Y',name:'Trp-cage',description:'TC5b miniprotein · NMR model 1',roles:{A:'Peptide'},site:['A',6]}
}
const pairsCache=new WeakMap()
export function pairs(model) {
  if(!pairsCache.has(model)) pairsCache.set(model,interfaceContacts(model))
  return pairsCache.get(model)
}
const label=value=>String(value??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,180)
const validIndex=(items,index)=>Number.isInteger(index)&&index>=0&&index<items.length
const attrib=(role,cdrs=[])=>({role,cdrs})
const rolesFor=roles=>Object.fromEntries(Object.entries(roles).map(([id,role])=>[id,attrib(role)]))
// Source and mapping checks are documented in examples/README.md. These are
// author positions for the packaged 1FDL only, never a general numbering rule.
const exampleLoops={H:[[26,33],[51,57],[96,105]],L:[[27,32],[50,52],[89,97]]}
export function closePairs(model,ri) {
  const selected=model.residues[ri]
  if(!selected) return 0
  const bonded=new Set()
  for(const [i,j] of model.bonds) {
    if(model.atoms[i].ri===ri) bonded.add(i*model.atoms.length+j)
    if(model.atoms[j].ri===ri) bonded.add(j*model.atoms.length+i)
  }
  const heavy=a=>!['H','D','T'].includes(a.element)&&a.occupancy!==0
  let count=0
  for(const i of selected.atoms) {
    const a=model.atoms[i]
    if(!heavy(a)) continue
    for(let j=0;j<model.atoms.length;j++) {
      const b=model.atoms[j]
      if(b.ri===ri||Math.abs(b.x-a.x)>=2||!heavy(b)) continue
      if(a.altloc&&b.altloc&&a.altloc!==b.altloc) continue
      if((a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2<4&&!bonded.has(i*model.atoms.length+j)) count++
    }
  }
  return count
}
export function fromFASTA(text) {
  const lines=text.trim().split(/\r?\n/)
  if(lines[0].startsWith('>')) lines.shift()
  if(lines.some(l=>l.startsWith('>'))) throw Error('Open one FASTA sequence per project.')
  return lines.join('').replace(/\s/g,'').toUpperCase()
}
export function makeProject(input,info={}) {
  const generated=input.kind==='sequence'
  if(!generated && !['pdb','cif'].includes(input.kind)) throw Error('Unsupported source in project.')
  const model=generated?buildPeptide(input.sequence,input.shape):input.kind==='cif'?parseCIF(input.text,{mapChains:true}):parsePDB(input.text)
  if(model.atoms.length>100000) throw Error('Choose a smaller structure for this build (100,000 atoms maximum).')
  const sample=Object.hasOwn(samples,info.example)?samples[info.example]:null
  const name=label(info.name||sample?.name||input.id||'New peptide')
  const description=label(info.description||sample?.description||model.title||'Local structure')
  const source=label(info.source||(generated?'Idealized · unrelaxed':sample?'PDB '+sample.id:input.kind==='cif'?'PDBx/mmCIF file':'PDB file'))
  const roles=sample?rolesFor(sample.roles):generated?rolesFor({A:'Peptide'}):
    Object.fromEntries([...new Set(model.residues.filter(r=>!r.hetero).map(r=>r.chain))].map(id=>[id,attrib('Protein')]))
  if(sample===samples.antibody) {
    for(const [chain,spans] of Object.entries(exampleLoops)) {
      const cdrs=spans.map(([start,end],i)=>({name:'CDR'+(i+1),start:String(start),end:String(end)}))
      roles[chain]=annotate(model,{chain,role:roles[chain].role,cdrs})
    }
  }
  let selected=sample?model.residues.findIndex(r=>r.chain===sample.site[0]&&r.number===sample.site[1]):-1
  if(selected<0) selected=model.residues.findIndex(r=>!r.hetero)
  const options={style:model.residues.length<6?'sticks':'cartoon',color:'chain',mode:'orbit',selected,atom:-1,
    hidden:[],water:false,ligands:true,distance:[],speed:1,highlight:[],radius:5,marked:[]}
  return {input,example:sample?info.example:null,name,description,source,model,roles,options,bookmarks:readBookmarks(),
    entryId:normalizeEntryId(info.entryId),chainNames:readChainNames(info.chainNames),properties:normalizeProperties(info.properties),
    original:{model,roles},reference:null,preview:null,compare:false,measuring:false,interfaceView:false,
    docking:readDocking(),token:null,camera:null,history:[],cursor:0,saved:generated?-1:0,dirty:generated,cache:new Map()}
}
export function annotate(model,{chain,role,cdrs=[]}) {
  if(!['Heavy','Light','Antigen','Protein','Peptide','Other'].includes(role)) throw Error('Invalid chain role.')
  const residues=model.residues.filter(r=>r.chain===chain&&!r.hetero)
  if(!residues.length) throw Error('Select a chain containing residues.')
  const ids=residues.map(r=>String(r.number)+r.icode)
  let last=-1,prior=0
  if(!Array.isArray(cdrs)||cdrs.length>3) throw Error('At most three CDRs per chain.')
  const ranges=cdrs.map(c=>{
    const start=label(c.start),end=label(c.end)
    const a=ids.indexOf(start),b=ids.indexOf(end)
    if(!/^CDR[123]$/.test(c.name)||+c.name[3]<=prior||a<0||b<0||a>b||a<=last||
       ids.lastIndexOf(start)!==a||ids.lastIndexOf(end)!==b)
      throw Error('Use distinct, ordered CDR ranges with unambiguous residue numbers on this chain.')
    last=b
    prior=+c.name[3]
    return {name:c.name,start,end}
  })
  return attrib(role,ranges)
}
function advance({model,roles,reference},edit) {
  if(edit.action==='preparation')return {model:applyPreparation(model,edit),roles,reference:model}
  if(edit.action==='loopPrediction')return {model:applyLoop(model,edit),roles,reference:model}
  if(edit.action==='ligand')return {model:applyLigand(model,edit).model,roles,reference:model}
  if(edit.action==='workbench')return editState(model,roles,edit)
  if(edit.action==='number') {
    const next={...roles}
    if(!Array.isArray(edit.rows)||!edit.rows.length||edit.rows.length>32) throw Error('Invalid chain assignment.')
    for(const row of edit.rows) {
      const assignment=annotate(model,{chain:row.id,role:row.role,cdrs:row.cdrs})
      const chain=model.residues.filter(r=>!r.hetero&&r.chain===row.id)
      let previous=-1
      if(!Array.isArray(row.positions)||!row.positions.length||row.positions.length>chain.length) throw Error('Invalid domain length.')
      for(const p of row.positions){
        const r=chain[p.index]
        if(!r||!Number.isInteger(p.index)||p.index<=previous||p.letter!==r.letter||
           p.author!==String(r.number)+(r.icode||'')||!/^([1-9]\d{0,2})[A-Z]*$/.test(p.imgt))
          throw Error('The numbering table does not match the observed residues.')
        previous=p.index
      }
      if(row.definition!==undefined||row.display!==undefined){
        const mapped=defineRegions(row,row.definition,row.display)
        if(assignment.cdrs.length!==3||mapped.cdrs.some((r,i)=>['name','start','end'].some(k=>r[k]!==assignment.cdrs[i][k]))||
           mapped.positions.some((p,i)=>p.region!==row.positions[i].region||p.displayLabel!==row.positions[i].displayLabel))
          throw Error('The CDR boundaries or numbering columns do not match the selected scheme.')
        next[row.id]={...assignment,definition:mapped.definition,display:mapped.display,positions:mapped.positions,version:row.version}
      } else next[row.id]={...assignment,positions:row.positions,version:row.version}
    }
    return {model,reference,roles:next}
  }
  if(edit.action==='annotate') {
    let assignment=annotate(model,edit)
    const prior=roles[edit.chain]
    if(prior?.role===assignment.role) {
      if(prior.numberingStale)assignment.numberingStale=true
      else if(prior.positions){
        const {cdrs}=assignment
        const unchanged=cdrs.length===prior.cdrs.length&&cdrs.every((c,i)=>
          ['name','start','end'].every(key=>c[key]===prior.cdrs[i][key]))
        const next={...prior,cdrs}
        if(unchanged)assignment=prior
        else if(availableDefinitions(next).includes('manual'))
          assignment=defineRegions(next,'manual',prior.display||'author')
        else {
          // Partial and out-of-domain ranges were legal in earlier projects.
          // Keep the numbering but never reuse the old framework intervals.
          const positions=prior.positions.map(p=>({...p,region:'Unassigned'}))
          assignment={...next,positions,definition:undefined}
        }
      }
    }
    return {model,reference,roles:{...roles,[edit.chain]:assignment}}
  }
  if(!validIndex(model.residues,edit.ri)) throw Error('Choose a residue to edit.')
  if(edit.action==='relax')return {roles,reference:model,model:applyRelaxation(model,edit)}
  if(edit.action==='chemistry'||edit.action==='mutate') {
    const updated=edit.action==='chemistry'?modifyPeptide(model,edit):mutate(model,edit.ri,edit.letter,edit.rotamer)
    const {chain,name}=model.residues[edit.ri]
    const prior=roles[chain]
    // Preserve user-visible loop boundaries while flagging an assignment that
    // was made against a different sequence. Undo restores the original table.
    if(prior?.positions && updated.residues[edit.ri].name!==name)
      roles={...roles,[chain]:{role:prior.role,cdrs:prior.cdrs,numberingStale:true}}
    return {roles,reference:model,model:updated}
  }
  if(edit.action==='torsion') return {roles,reference:model,model:setTorsion(model,edit.ri,edit.kind,edit.degrees)}
  if(edit.action==='pack') {
    const result=packSideChain(model,edit.ri,{minimize:edit.minimize!==false})
    return {roles,reference:model,model:result.model}
  }
  if(edit.action==='chi1') return {roles,reference:model,model:setChi1(model,edit.ri,edit.degrees)}
  throw Error('Unrecognized operation in project.')
}
function remember(doc,index,state) {
  doc.cache.set(index,state)
  const max=Math.max(2,Math.min(30,Math.floor(80000/state.model.atoms.length)))
  while(doc.cache.size>max) doc.cache.delete(doc.cache.keys().next().value)
}
function install(doc,index,state) {
  const prior=doc.model
  const reindexed=prior.residues.length!==state.model.residues.length||prior.residues.some((r,i)=>{
    const next=state.model.residues[i]
    return r.chain!==next.chain||r.number!==next.number||r.icode!==next.icode||r.segment!==next.segment
  })
  if(reindexed) {
    const marked=remapSelection(prior,state.model,doc.options)
    doc.options={...doc.options,marked,selected:marked.at(-1)??-1}
    delete doc.options.pocket
    doc.interfaceView=false
  }
  Object.assign(doc,state,{cursor:index,dirty:doc.saved!==index})
  if(!doc.reference) doc.compare=false
  const marked=doc.options.marked.filter(i=>state.model.residues[i])
  const selected=marked.at(-1)??(state.model.residues[doc.options.selected]?doc.options.selected:-1)
  doc.options={...doc.options,marked:marked.length>1?marked:[],selected,atom:-1,distance:[]}
}
export function change(doc,edit) {
  if(doc.cursor>=5000||(doc.cursor+1)*doc.original.model.atoms.length>4e7)
    throw Error('This revision history has reached the project limit. Save and export a new starting structure.')
  const state=advance(doc,edit)
  const old=doc.model.residues[edit.ri], next=state.model.residues[edit.ri]
  const site=old?((old.chain||'–')+' '+old.name+' '+old.number+old.icode):''
  const summary={
    ligand:edit.remove!=null?'Remove ligand · '+site:((edit.replace!=null?'Replace':'Add')+' ligand · '+(edit.name||'LIG')+(edit.pose?' · '+edit.pose:'')),
    workbench:'Edit · '+edit.mode+' · '+(edit.description||'').slice(0,150),
    number:[...new Set((edit.rows??[]).map(r=>(r.definition||'imgt').toUpperCase()))].join(', ')+' annotation · '+(edit.rows??[]).map(r=>r.id+' '+r.role).join(', '),
    chemistry:site+' · '+edit.kind,
    relax:site+' · OpenMM · '+Number(edit.before).toFixed(2)+' → '+Number(edit.after).toFixed(2)+' kJ/mol',
    mutate:site+' → '+next?.name+' · orientation '+(edit.rotamer+1),
    torsion:site+' · '+edit.kind+' '+edit.degrees+'°',
    annotate:'Assign chain '+(edit.chain||'–')+' · '+edit.role,
    pack:site+' · '+(edit.minimize?'Pack and minimize overlap':'Pack side chain'),
    chi1:site+' · χ1 '+edit.degrees+'°'
  }[edit.action]
  if(edit.action==='loopPrediction'){
    edit={...edit,summary:'Predicted loop · '+rangeName(doc.model,edit.candidate.sites.map(s=>s.ri))+' · model '+edit.rank+' · seed '+edit.seed}
  }
  if(summary) edit={...edit,summary}
  if(doc.saved>doc.cursor) doc.saved=-1
  doc.history.splice(doc.cursor,Infinity,structuredClone(edit))
  for(const i of doc.cache.keys()) if(i>doc.cursor) doc.cache.delete(i)
  remember(doc,doc.cursor+1,state)
  install(doc,doc.cursor+1,state)
}
export function goTo(doc,index) {
  if(!Number.isInteger(index)||index<0||index>doc.history.length) return
  let start=index
  while(start>0&&!doc.cache.has(start)) start--
  let state=doc.cache.get(start)??{...doc.original,reference:null}
  for(let i=start;i<index;i++) {
    state=advance(state,doc.history[i])
    remember(doc,i+1,state)
  }
  install(doc,index,state)
}
export function highlights(doc) {
  const chosen=new Set()
  if(doc.interfaceView) {
    for(const pair of pairs(doc.model)) {chosen.add(pair.ri);chosen.add(pair.rj)}
  } else {
    const active=new Map()
    doc.model.residues.forEach((r,i)=>{
      const spans=doc.roles[r.chain]?.cdrs
      if(r.hetero||!spans?.length) return
      const key=String(r.number)+r.icode,span=spans.find(s=>s.start===key)
      if(span) active.set(r.chain,span.end)
      if(active.has(r.chain)) chosen.add(i)
      if(active.get(r.chain)===key) active.delete(r.chain)
    })
  }
  return [...chosen]
}
// Revision 1 stores the immutable input and ordered edits. Reopening replays the same geometry kernel.
export function serialize(doc,forRecovery=false) {
  const {name,example,input,description,source,options,history,cursor,camera,interfaceView,compare,measuring}=doc
  return {format:'peptide-studio-designer',version:1,name,description,source,example,input,options,
    entryId:doc.entryId,chainNames:doc.chainNames,properties:doc.properties,layers:doc.layers,sketch:doc.sketch,
    ...(doc.observation?{observation:structuredClone(doc.observation)}:{}),
    bookmarks:doc.bookmarks,docking:doc.docking,partnerGroups:doc.partnerGroups,history,cursor,camera,interfaceView,compare,measuring,saved:forRecovery?doc.saved:cursor}
}
export function restore(data,forRecovery=false) {
  if(data?.format!=='peptide-studio-designer'||data.version!==1||!Array.isArray(data.history)||
     !Number.isInteger(data.cursor)||data.cursor<0||data.cursor>data.history.length)
    throw Error('Unsupported or damaged Designer project.')
  const doc=makeProject(data.input,data)
  if(data.layers)doc.layers=readLayers(data.layers)
  if(data.sketch)doc.sketch=readSketches(data.sketch)
  if(data.observation)doc.observation=structuredClone(data.observation)
  doc.bookmarks=readBookmarks(data.bookmarks)
  doc.docking=readDocking(data.docking)
  if(data.partnerGroups!=null) {
    const g=data.partnerGroups
    const present=new Set(doc.model.residues.filter(r=>!r.hetero).map(r=>r.chain))
    if(!Array.isArray(g)||g.length!==2||!g.every(a=>Array.isArray(a)&&a.length&&a.length<=62&&a.every(c=>present.has(c)))||
      new Set(g.flat()).size!==g.flat().length)throw Error('Invalid saved partner groups.')
    doc.partnerGroups=g.map(a=>a.slice())
  }
  if((data.history.length>5000)||(data.history.length*doc.model.atoms.length>4e7)) throw Error('Too many edits to replay safely.')
  doc.history=structuredClone(data.history)
  doc.saved=forRecovery&&Number.isInteger(data.saved)?data.saved:data.cursor
  goTo(doc,data.cursor)
  const o=data.options||{},out=doc.options
  if(['sticks','spheres','cartoon','backbone'].includes(o.style)) out.style=o.style
  if(['chain','residue','element','secondary'].includes(o.color)) out.color=o.color
  if(o.mode==='fly') out.mode='fly'
  if(o.surface) out.surface=surfaceSettings(o.surface)
  if(Number.isFinite(o.speed)) out.speed=Math.min(4,Math.max(.25,o.speed))
  out.radius=Number.isInteger(o.radius)&&o.radius>=2&&o.radius<=15?o.radius:5
  if(o.pocket && validIndex(doc.model.residues,o.pocket.center) &&
     ['sticks','spheres','cartoon','backbone'].includes(o.pocket.style)) {
    out.pocket={center:o.pocket.center,style:o.pocket.style,camera:structuredClone(o.pocket.camera)}
  }
  if(Array.isArray(o.hidden)) out.hidden=o.hidden.filter(id=>typeof id==='string')
  if(Array.isArray(o.distance)) out.distance=o.distance.slice(0,4).filter(i=>validIndex(doc.model.atoms,i))
  out.selected=validIndex(doc.model.residues,o.selected)?o.selected:-1
  if(Array.isArray(o.marked)&&o.marked.at(-1)===out.selected&&out.selected>=0) {
    const marked=[...new Set(o.marked.filter(i=>i!==out.selected&&validIndex(doc.model.residues,i)))]
    if(marked.length)out.marked=[...marked,out.selected]
  }
  out.atom=validIndex(doc.model.atoms,o.atom)&&doc.model.atoms[o.atom].ri===out.selected?o.atom:-1
  out.water=o.water===true
  out.ligands=o.ligands!==false
  doc.interfaceView=!!data.interfaceView
  doc.compare=!!doc.reference&&!!data.compare
  doc.measuring=!!data.measuring
  doc.camera=structuredClone(data.camera)
  return doc
}
