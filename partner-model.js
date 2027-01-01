import {proteinChains,proteinPDB} from './dock-model.js'
import {csv} from './reports.js'

export const siteID=r=>r.chain+':'+r.number+(r.icode||'')
export function siteList(text) {return text.trim().split(/[\s,]+/).filter(Boolean)}
export function rolesForDocking(doc) {
  const chains=proteinChains(doc.model)
  const role=c=>doc.roles[c]?.role
  const antibody=chains.some(c=>['Heavy','Light'].includes(role(c)))
  const mobile=chains.filter(c=>['Antigen','Peptide'].includes(role(c)))
  if(!mobile.length&&chains.length>1)mobile.push(chains.at(-1))
  return {kind:antibody?'antibody':mobile.some(c=>role(c)==='Peptide')?'peptide':'protein',
    groups:chains.map(c=>({chain:c,role:role(c)||'Protein',group:mobile.includes(c)?'mobile':'fixed'}))}
}

const mobileCount=mode=>({c2:1,c3:2})[mode]
const heavy=a=>!['H','D','T'].includes(a.element)
const residues=(model,id)=>model.residues.filter(r=>r.chain===id&&!r.hetero)

// Keep explicit author positions (including insertion codes) in the task, even for
// CDRs that were first annotated in a different numbering scheme.
export function cdrSites(doc,fixed){
  const sites=[]
  for(const id of fixed){
    const row=doc.roles[id]
    if(!['Heavy','Light'].includes(row?.role))continue
    if(row.numberingStale||!row.cdrs?.length)throw Error('Review CDR boundaries on chain '+(id||'–')+' first.')
    const chain=residues(doc.model,id)
    const labels=chain.map(r=>String(r.number)+(r.icode||''))
    let previous=-1
    for(const {start,end} of row.cdrs){
      const a=labels.indexOf(start),b=labels.indexOf(end)
      if(a<=previous||b<a||a!==labels.lastIndexOf(start)||b!==labels.lastIndexOf(end))throw Error('Check the current CDR assignments.')
      sites.push(...chain.slice(a,b+1).map(siteID))
      previous=b
    }
  }
  if(!sites.length)throw Error('Assign CDRs to a fixed antibody chain or specify the allowed sites manually.')
  return sites
}

export function cyclicCopies(model,id,mode){
  if(!mobileCount(mode))throw Error('Choose a cyclic search.')
  const chosen=residues(model,id)
  if(!chosen.length||model.header.some(l=>/^(LINK  |MODRES)/.test(l)))throw Error('Select an unmodified protein chain first.')
  const xs=chosen.flatMap(r=>r.atoms.map(i=>model.atoms[i].x))
  const spacing=Math.max(...xs)-Math.min(...xs)+12
  const names=['A','B','C'].slice(0,1+mobileCount(mode))
  const pdb=proteinPDB(names.map((name,i)=>({
    model:{...model,atoms:model.atoms.map(a=>({...a,x:a.x+i*spacing}))},
    chains:new Map([[id,name]])})), 'REMARK 900 CYCLIC INPUT COPIES ONLY - SEPARATION IS ARBITRARY')
  return {pdb,groups:[names.slice(0,1),names.slice(1)]}
}

function templateAtoms(model,s){
  if(s.fixed.length!==1||s.mobile.length!==mobileCount(s.mode))throw Error('Choose one fixed chain and '+mobileCount(s.mode)+' moving '+(s.mode==='c2'?'chain.':'chains.'))
  const source=residues(model,s.fixed[0])
  const template=new Map()
  const invalid=()=>{throw Error('Cyclic partners need identical sequences and matching heavy-atom names. Use Create copies for a single chain.')}
  for(const chain of s.mobile){
    const target=residues(model,chain)
    if(!source.length||source.length!==target.length)invalid()
    target.forEach((r,i)=>{
      const ref=source[i]
      if(ref.name!==r.name)invalid()
      const atoms=new Map(ref.atoms.map(k=>[model.atoms[k].name,model.atoms[k]]))
      if(atoms.size!==ref.atoms.length)invalid()
      for(const k of r.atoms){
        const a=model.atoms[k],match=atoms.get(a.name)
        if((!match||match.element!==a.element)&&heavy(a))invalid()
        if(match){template.set(k,match);atoms.delete(a.name)}
      }
      if([...atoms.values()].some(heavy))invalid()
    })
  }
  return template
}
export function checkCyclic(model,s){
  if(mobileCount(s.mode))templateAtoms(model,s)
}

function transform({rotation,translation:t}) {
  if(!Array.isArray(rotation)||rotation.length!==3||![...rotation,t].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))
    throw Error('Missing pose coordinates.')
  const [a,b,c]=rotation
  const determinant=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0])
  if(Math.abs(determinant-1)>1e-5||rotation.some((row,i)=>Math.abs(Math.hypot(...row)-1)>1e-5||
      rotation.slice(0,i).some(v=>Math.abs(v.reduce((s,x,j)=>s+x*row[j],0))>1e-5)))throw Error('Invalid rigid-body rotation.')
  return atom=>rotation.map(([a,b,c],i)=>a*atom.x+b*atom.y+c*atom.z+t[i])
}

export function coordinates(model,s,p) {
  if(new Set([...s.fixed,...s.mobile]).size!==s.fixed.length+s.mobile.length||!s.mobile.length||!s.fixed.length)
    throw Error('Choose one or more distinct chains on each side.')
  const cyclic=mobileCount(s.mode)
  const move=transform(p)
  const distinct=new Map()
  let template
  if(cyclic&&(p.rank||p.transforms)){
    if(!Array.isArray(p.transforms)||p.transforms.length!==cyclic)throw Error('Missing cyclic transforms.')
    template=templateAtoms(model,s)
    p.transforms.forEach((item,i)=>{
      if(item.chain!==s.mobile[i])throw Error('Unexpected cyclic chain assignment.')
      distinct.set(item.chain,transform(item))
    })
  }
  const atoms=model.atoms.map((atom,i)=>{
    const r=model.residues[atom.ri]
    if(r.hetero||!s.mobile.includes(r.chain))return atom
    const [x,y,z]=(distinct.get(r.chain)||move)(template?.get(i)||atom)
    return {...atom,x,y,z,anisou:undefined}
  })
  return {...model,atoms,edited:true}
}

// Empty lineage is allowed only for pre-0.28 reports.
export function clusters({trials,poses,clustering},samples){
  if(!clustering&&!trials&&poses.every(p=>!p.members))return null
  const fail=()=>{throw Error('Incomplete cluster membership. Refresh the report or rerun this search.')}
  if(!Array.isArray(trials)||samples!==trials.length||clustering?.sampled!==samples||!Array.isArray(clustering.unassigned))fail()
  const all=new Map(trials.map(t=>[t.id,t])),seen=new Set()
  const accept=(id,rank)=>{
    if(!Number.isInteger(id)||id<1||id>samples||seen.has(id)||all.get(id)?.rank!==rank)fail()
    seen.add(id)
    return all.get(id)
  }
  const groups=poses.map((pose,i)=>{
    if(pose.rank!==i+1||!Array.isArray(pose.members)||!pose.members.includes(pose.representative)||pose.population!==pose.members.length)fail()
    return pose.members.map(id=>accept(id,pose.rank))
  })
  if(seen.size!==clustering.assigned)fail()
  const unassigned=clustering.unassigned.map(id=>accept(id,0))
  if(seen.size!==samples)fail()
  return {groups,unassigned}
}

export function partnerPDB(m,s,id,rank) {
  const chains=[...s.fixed,...s.mobile]
  if(new Set(chains).size!==chains.length)throw Error('Assign each protein chain to one group.')
  const remark='REMARK 900 DESIGNER PARTNER DOCKING '+String(id).replace(/[^a-z0-9-]/gi,'').slice(0,38)+' POSE '+Number(rank)
  return proteinPDB([{model:m,chains:new Map(chains.map(c=>[c,c])),moving:s.mobile}],remark)
}

// Create a fresh coordinate model so source tabs retain their identity and annotations.
export function combinePartners(fixed,mobile) {
  const used=new Set(),ids='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const parts=[],groups=[]
  for(const model of [fixed,mobile]){
    if(model.header.some(l=>/^(LINK  |MODRES)/.test(l))||
      model.bonds.some(([a,b])=>model.residues[model.atoms[a].ri].hetero!==model.residues[model.atoms[b].ri].hetero))
      throw Error('Resolve modified residues or linked components before combining these structures.')
    const map=new Map()
    for(const chain of proteinChains(model)) {
      const next=chain&&!used.has(chain)&&ids.includes(chain)?chain:[...ids].find(c=>!used.has(c))
      if(!next)throw Error('The combined model exceeds 62 chain IDs.')
      used.add(next)
      map.set(chain,next)
    }
    if(!map.size)throw Error('Both tabs need at least one protein chain.')
    groups.push([...map.values()])
    parts.push({model,chains:map})
  }
  return {pdb:proteinPDB(parts),groups}
}

export function partnerCSV(job) {
  const s=job.settings
  return csv([['task','method','seed','samples','fixed','mobile','rank','fit_score','contacts_5A','pairs_under_2.2A','restraint_violations','mobile_CA_rmsd_A','input_contacts_retained','rotation_row_major','translation_A','fixed_mask','fixed_sites','excluded_contacts','representative_trial','population','trial_ids','cyclic_transforms','inter_mobile_clashes','restraint_checks'],
    ...[job.result.start,...job.result.poses].map((p,i)=>[job.id,s.mode,s.seed,s.samples,s.fixed.join(','),s.mobile.join(','),i?p.rank:'start',p.score,p.contacts,p.clashes,p.violations,p.rmsd,p.fnat,p.rotation.flat().join(' '),p.translation.join(' '),s.mask||'none',s.fixedSites?.join(' '),p.maskContacts,p.representative,p.population,p.members?.join(' '),JSON.stringify(p.transforms||[]),p.interMobileClashes,JSON.stringify(p.restraints||[])])])
}

export function trialCSV(job){
  const r=job.result
  if(!clusters(r,job.settings.samples))throw Error('This older search has no trial record.')
  return csv([['task','seed','trial','cluster','representative','refined','fit_score','rotation_row_major','translation_A','cyclic_transforms'],
    ...r.trials.map(t=>[job.id,job.settings.seed,t.id,t.rank||'unassigned',r.poses[t.rank-1]?.representative===t.id,t.refined,t.score,t.rotation.flat().join(' '),t.translation.join(' '),JSON.stringify(t.transforms||[])])])
}
