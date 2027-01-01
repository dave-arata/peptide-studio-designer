import {AA,backboneAngles,toPDB,topology,substitutionSite,annotatedSites} from './model.js'
import {editModel} from './editing.js'
import {analyzeStructure} from './quality.js'
import {change,serialize,restore} from './project.js'

const xyz=a=>[a.x,a.y,a.z]
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const label=r=>(r.chain||'–')+' '+r.name+' '+r.number+(r.icode||'')
const atom=(m,ri,name)=>m.atoms[m.residues[ri].atoms.find(i=>m.atoms[i].name===name)]
const standard=r=>!r.hetero&&AA[r.letter]===r.name
const valid=/^[ACDEFGHIKLMNPQRSTVWY]+$/
const clean=s=>{
  const t=String(s).trim().replace(/^>[^\r\n]*(?:\r?\n|$)/,'').replace(/\s/g,'').toUpperCase()
  if(!valid.test(t)||t.length>1500)throw Error('Use one sequence of 1–1,500 standard amino acids or one FASTA record.')
  return t
}
export function chains(model){
  const rows=new Map()
  model.residues.forEach((r,i)=>{
    if(r.hetero)return
    if(!rows.has(r.chain))rows.set(r.chain,{chain:r.chain,sequence:'',ids:[]})
    const row=rows.get(r.chain)
    row.ids.push(i);row.sequence+=standard(r)?r.letter:'X'
  })
  return [...rows.values()]
}
function rowOf(model,chain){
  const row=chains(model).find(r=>r.chain===chain)
  if(!row)throw Error('Choose a protein chain.')
  return row
}

// Global alignment with affine gaps. Trace bits encode the previous state
// of each of the two gap tracks, plus the best state at this cell.
export function alignment(templateSequence,targetText){
  const template=clean(templateSequence),target=clean(targetText)
  const m=template.length,n=target.length,stride=n+1
  const trace=new Uint8Array((m+1)*stride),h=new Int32Array(stride),vertical=new Int32Array(stride)
  vertical.fill(-100000)
  const gap=5
  for(let j=1;j<=n;j++){h[j]=-gap-j+1;trace[j]=2|8}
  for(let i=1;i<=m;i++){
    let diag=h[0],horizontal=-100000
    h[0]=-gap-i+1;trace[i*stride]=1|4
    for(let j=1;j<=n;j++){
      const up=h[j],left=h[j-1]
      let flag=0
      if(vertical[j]-1>up-gap){vertical[j]--;flag|=4}else vertical[j]=up-gap
      if(horizontal-1>left-gap){horizontal--;flag|=8}else horizontal=left-gap
      const v=diag+(template[i-1]===target[j-1]?3:-2)
      h[j]=Math.max(v,vertical[j],horizontal)
      trace[i*stride+j]=flag|(v===h[j]?0:vertical[j]===h[j]?1:2)
      diag=up
    }
  }
  let i=m,j=n,state=0,top='',bottom='',changes=0,paired=0,gaps=0
  while(i||j){
    const t=trace[i*stride+j]
    state=state||(t&3)
    if(state===1){top=template[--i]+top;bottom='-'+bottom;state=t&4?1:0;gaps++}
    else if(state===2){bottom=target[--j]+bottom;top='-'+top;state=t&8?2:0;gaps++}
    else{top=template[--i]+top;bottom=target[--j]+bottom;paired++;if(template[i]!==target[j])changes++}
  }
  return {template,target,top,bottom,changes,paired,gaps,coverage:paired/n,identity:paired?(paired-changes)/paired:0}
}
function quality(model){
  const {counts,total,issues,complete}=analyzeStructure(model,{maxIssues:24})
  return {errors:counts.error,warnings:counts.warning,total,complete,
    issues:issues.map(i=>(model.residues[i.ri]?label(model.residues[i.ri])+' · ':'')+i.message)}
}
function checkResidue(model,ri){
  const r=model.residues[ri],names=new Set()
  for(const i of r.atoms){
    const a=model.atoms[i]
    if(a.occupancy<=0||a.altloc||names.has(a.name)||['H','D','T'].includes(a.element)||!xyz(a).every(Number.isFinite))
      throw Error('Resolve alternate positions, hydrogens or missing occupancies at '+label(r)+'.')
    names.add(a.name)
  }
  if(!['N','CA','C','O'].every(k=>names.has(k)))throw Error('Incomplete backbone at '+label(r)+'.')
}
function connected(model,a,b){
  return a+1===b&&model.residues[a].segment===model.residues[b].segment&&
    distance(atom(model,a,'C'),atom(model,b,'N'))<1.85
}
export function buildTemplate(model,chain,targetText){
  const row=rowOf(model,chain),aln=alignment(row.sequence,targetText)
  if(aln.paired<3)throw Error('At least three aligned residues are required.')
  const {top,bottom}=aln
  const notes=[],sites=[],residues=[],atoms=[],missing=[],linked=annotatedSites(model)
  let source=-1,target=0,prev=-1,breaks=0,segment=0
  // Number by target position, retaining a real gap and TER at every break.
  for(let col=0;col<top.length;col++){
    if(top[col]!=='-')source++
    if(bottom[col]==='-')continue
    target++
    if(top[col]==='-'){missing.push(target);continue}
    const ri=row.ids[source],r=model.residues[ri],letter=bottom[col],index=residues.length
    checkResidue(model,ri)
    if(linked.has(ri))throw Error('Resolve modified residues and external links at '+label(r)+' first.')
    if(index&&(target!==residues.at(-1).number+1||!connected(model,prev,ri))){
      breaks++;segment++
      if(!sites.includes(index-1))sites.push(index-1)
      sites.push(index)
    }
    const changed=letter!==r.letter
    if(changed&&sites.at(-1)!==index)sites.push(index)
    const positions=changed?substitutionSite(model,ri).build(letter).atoms:r.atoms.map(i=>model.atoms[i])
    const next={number:target,chain:'A',letter,name:AA[letter],ss:changed?'coil':r.ss,segment,icode:'',hetero:false,atoms:[]}
    for(const a of positions){
      if(a.name==='OXT'&&target!==aln.target.length)continue
      next.atoms.push(atoms.length)
      atoms.push({ri:index,name:a.name,element:a.element,x:a.x,y:a.y,z:a.z,altloc:'',serial:atoms.length+1,occupancy:1,bfactor:0})
    }
    residues.push(next);prev=ri
  }
  if(aln.identity<.3)notes.push('Low sequence identity. Check alignment and template choice before interpreting any site.')
  if(missing.length)notes.push('No template coordinates for target '+(missing.length===1?'position ':'positions ')+missing.slice(0,30).join(', ')+(missing.length>30?'…':'')+'. The model omits these coordinates.')
  if(breaks)notes.push(breaks+(breaks===1?' chain break.':' chain breaks.')+' Disconnected flanks are flagged for review.')
  notes.push(aln.changes+(aln.changes===1?' side chain':' side chains')+' rebuilt in one initial orientation. Inspect clashes and run local refinement where appropriate.')
  notes.push('Chain A uses target numbering. This model excludes other chains, ligands and assembly contacts. B factors are unset.')
  const result=topology({title:'Template-based model from chain '+(chain||'-')+' · unrefined',residues,atoms,header:[],conect:[],warnings:[...notes],edited:true})
  toPDB(result)
  return {model:result,sites,notes,alignment:aln,quality:quality(result)}
}

function range(model,{chain,start,count},max){
  const row=rowOf(model,chain)
  if(!Number.isInteger(start)||!Number.isInteger(count)||start<0||count<1||count>max||start+count>row.ids.length)
    throw Error('Choose 1–'+max+' observed residues from the selected chain.')
  const ids=row.ids.slice(start,start+count)
  for(const [k,ri] of ids.entries()){
    checkResidue(model,ri)
    if(k&&!connected(model,ids[k-1],ri))throw Error('The region crosses a chain break.')
  }
  return ids
}
export function defineFragment(model,opt){
  const ids=range(model,opt,12)
  const name=String(opt.name||'').trim(),code=String(opt.code||'').trim().toUpperCase()
  if(!name||name.length>72||/[\x00-\x1f]/.test(name))throw Error('Name the definition using 1–72 printable characters.')
  if(code&&(ids.length!==1||!/^[A-Z0-9]{3}$/.test(code)||[...Object.values(AA),'UNK','HOH','DOD','WAT'].includes(code)))
    throw Error('Choose a unique three-character code for one custom residue.')
  if(ids.some(i=>!standard(model.residues[i]))&&!code)throw Error('Use a custom code to capture a nonstandard residue.')
  const sequence=ids.map(i=>model.residues[i].letter).join('')
  const angles=ids.map(i=>{const {phi,psi}=backboneAngles(model,i);return {phi,psi}})
  const atoms=ids.length===1?model.residues[ids[0]].atoms.map(i=>{
    const {x,y,z,name,element}=model.atoms[i]
    return {x,y,z,name,element}
  }):[]
  if(ids.length>1&&angles.some(a=>a.phi==null||a.psi==null))throw Error('Choose an internal donor loop with a connected residue on each side.')
  return {name,code,sequence,angles,atoms,source:ids.map(i=>label(model.residues[i])).join(', ')}
}

export function previewSwap(model,{chain,start,count,fragment:f}){
  const ids=range(model,{chain,start,count},24),ri=ids[0]
  if(!f||typeof f.name!=='string'||typeof f.sequence!=='string'||!f.sequence.length||f.sequence.length>12||
    !(valid.test(f.sequence)||f.sequence==='X'&&f.code))throw Error('Invalid donor definition.')
  const single=ids.length===1&&f.sequence.length===1
  if(!single&&f.code)throw Error('Use a custom side chain at a single site.')
  const edit={action:'workbench',ri,chain,start,count,description:f.name+' · '+(f.code||f.sequence),
    ...(single?{mode:'fragment',fragment:f}:{mode:'loop',letters:f.sequence,flank:0,donorAngles:f.angles})}
  if(!single&&!Array.isArray(f.angles))throw Error('Missing donor geometry.')
  const out=editModel(model,edit)
  const sites=Array.from(f.sequence,(_,i)=>ri+i)
  const notes=[...out.notes,'Donor '+String(f.source||f.name).slice(0,260)+'. '+count+' → '+sites.length+(sites.length===1?' residue.':' residues.')]
  if(!single){
    const delta=(a,b)=>Math.abs(((a-b+540)%360)-180)
    const d=sites.flatMap((i,k)=>{
      const a=backboneAngles(out.model,i)
      return ['phi','psi'].map(t=>delta(a[t],f.angles[k][t]))
    })
    notes.push('Mean absolute donor φ/ψ difference '+(d.reduce((a,b)=>a+b,0)/d.length).toFixed(1)+'°. The rebuilt loop is uncertain. Review both junctions.')
  }
  return {model:out.model,edit,sites,notes,quality:quality(out.model)}
}

export function editedCopy(doc,edit){
  if(doc.preview)throw Error('Finish the current preview before editing a copy.')
  const saved=structuredClone(serialize(doc))
  delete saved.observation
  const result=restore({...saved,history:saved.history.slice(0,doc.cursor),entryId:crypto.randomUUID(),compare:false,name:doc.name.slice(0,56)+' · edited'})
  change(result,edit)
  result.options.marked=edit.sites??Array.from({length:edit.mode==='loop'?edit.letters.length:1},(_,i)=>edit.ri+i)
  result.options.selected=result.options.marked[0]
  result.token=null;result.dirty=true;result.saved=-1
  return result
}
const digest=async pdb=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pdb))),n=>n.toString(16).padStart(2,'0')).join('')
export async function queueReview(io,doc,sites,backbone=false){
  if(doc.preview)throw Error('Finish the current preview first.')
  const m=doc.model,ids=[...new Set(sites)].sort((a,b)=>a-b)
  if(!ids.length||ids.length>(backbone?12:32)||ids.some(i=>!Number.isInteger(i)||!m.residues[i]))throw Error('Select up to '+(backbone?12:32)+' sites.')
  if(chains(m).length!==1||m.residues.length>600||m.residues.some(r=>!standard(r))||m.conect.length||annotatedSites(m).size)
    throw Error('Use one complete standard protein chain up to 600 residues without modified sites, ligands or explicit bonds.')
  for(let i=0;i<m.residues.length;i++){
    checkResidue(m,i)
    if(i&&!connected(m,i-1,i))throw Error('Resolve chain breaks before refinement.')
  }
  if(!atom(m,m.residues.length-1,'OXT'))throw Error('Add the terminal OXT in Repair geometry before refinement.')
  if(backbone&&(ids[0]===0||ids.at(-1)===m.residues.length-1||ids.some((i,j)=>i!==ids[0]+j)))
    throw Error('Choose one internal stretch with an anchor on each side.')
  return io.compute('request',{action:'siteRefine',pdb:toPDB(m),sites:ids,backbone,entryId:doc.entryId,revision:doc.cursor})
}
export async function reviewResult(io,doc,id){
  const result=await io.compute('request',{action:'siteResult',id})
  if(result.id!==id||result.entryId!==doc.entryId||result.revision!==doc.cursor||result.digest!==await digest(toPDB(doc.model)))
    throw Error('Open the original entry and revision to review this calculation.')
  if(result.state!=='Complete')return result
  const {sites,backbone,coordinates,before,after}=result
  const edit={action:'workbench',mode:'refined',ri:sites[0],description:'OpenMM '+(backbone?'loop':'side chains')+' · '+id.slice(0,8),sites,backbone,coordinates}
  const out=editModel(doc.model,edit)
  const shifts=coordinates.map(p=>distance(doc.model.atoms[p.i],p))
  return {...result,edit,quality:quality(out.model),notes:[...out.notes,
    'Maximum heavy atom movement '+Math.max(...shifts).toFixed(3)+' Å.',
    'Local model energy '+before.toFixed(2)+' → '+after.toFixed(2)+' kJ/mol. These values do not measure binding affinity.']}
}
