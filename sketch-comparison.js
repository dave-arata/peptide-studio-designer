import {AA,backboneAngles} from './model.js'
import {identity,parseScaffold,serializeScaffold} from './scaffold-model.js'
import {referenceRegions} from './ligand-overlay.js'

const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const same=(a,b)=>['chain','number','icode','segment'].every(k=>a[k]===b[k])
const readable=a=>!a.altloc&&a.occupancy!==0&&[a.x,a.y,a.z].every(Number.isFinite)
export const angleChange=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?Math.abs(((b-a+540)%360)-180):null

// A draft chain is compared to its own starting peptide. The protein in the
// reference tab supplies the coordinate frame, never a sequence alignment.
function describe(model,sketch){
  if(model.residues.length>512||model.atoms.length>8192)throw Error('This preview supports up to 512 residues and 8,192 atoms.')
  const sites=[],atoms=[]
  model.residues.forEach((r,ri)=>{
    if(r.hetero)return
    const heavy=r.atoms.map(i=>model.atoms[i]).filter(a=>!['H','D','T'].includes(a.element))
    if(heavy.some(a=>!readable(a)))throw Error('Resolve alternate locations, zero occupancy or missing coordinates before comparing drafts.')
    const ca=heavy.filter(a=>a.name==='CA')
    if(ca.length!==1)throw Error('Every peptide position needs one unambiguous Cα atom.')
    atoms.push(...heavy)
    sites.push({ri,address:(r.chain||'–')+' '+r.number+(r.icode||''),name:r.name,ca:ca[0],
      ...backboneAngles(model,ri),contacts:0})
  })
  if(!sites.length)throw Error('No peptide chain is available for this comparison.')
  for(const [i,a] of sites.entries()){
    for(let j=i+1;j<sites.length;j++){
      const b=sites[j]
      const x=model.residues[a.ri],y=model.residues[b.ri]
      if(j===i+1&&x.chain===y.chain&&x.segment===y.segment)continue
      if(dist(a.ca,b.ca)<=8){a.contacts++;b.contacts++}
    }
  }
  const regions=referenceRegions(atoms,sketch).map(({box,label,nearest,hits,distances,i})=>{
    const excluded=box.kind==='avoid'||box.priority==='excluded'
    const indices=[...hits].filter(j=>excluded||!box.amino||model.residues[atoms[j].ri].name===box.amino)
    return {i,label,count:indices.length,allAtoms:hits.size,sites:[...new Set(indices.map(j=>atoms[j].ri))],
      nearest:atoms[nearest].ri,distance:distances[nearest]}
  })
  return {sites,regions}
}

const limitations=[
  'Coordinates are compared directly in the saved sketch frame. Rigid translation or rotation contributes to the reported changes.',
  'Only peptide heavy-atom centers inside the exact region count. Requested amino acids require the specified residue and voxel shape. Exclusions count any residue. Tolerance and directional fit are not scored.',
  'A region can contain multiple atoms and one atom can occupy several regions. Occupancy alone cannot establish a donor interaction, a stable fold or binding.',
  'Packing counts other peptide Cα atoms within 8 Å, excluding immediate sequence neighbors. The cutoff is a descriptive choice. Backbone angles and packing are static clues to possible restraint, never measured mobility.'
]
export async function compareSketch(doc,parent){
  const {model,properties:p,original,cursor}=doc
  const key=p?.['Scaffold reference SHA256'],draftId=p?.['Scaffold peptide SHA256']
  const source=doc.sketch?.[key],draft=original?.model
  if(!key||!source||!draft||doc.preview)throw Error('Open a saved Easy-Scaffold peptide draft without a pending preview.')
  const sketch=parseScaffold(serializeScaffold(source,key),key)
  const sequence=p['Draft sequence']
  if(!sequence||draft.residues.length!==sequence.length||draft.residues.some((r,i)=>AA[sequence[i]]!==r.name))
    throw Error('The saved sequence and original peptide differ. Reopen the matching draft.')
  if(model.atoms.length>8192)throw Error('This preview supports up to 8,192 atoms.')
  const startHash=await identity(draft)
  if(draftId!=null&&draftId!==startHash)throw Error('The original peptide coordinates no longer match the saved draft. Reopen the original project.')
  const endHash=model===draft?startHash:await identity(model)
  const reference=parent?.model
  const linked=!!reference&&!parent.preview&&await identity(reference)===key&&reference===parent.model&&!parent.preview
  if(model!==doc.model||cursor!==doc.cursor||doc.preview||source!==doc.sketch?.[key])throw Error('The draft changed. Reopen the comparison.')
  const a=describe(draft,sketch),b=draft===model?a:describe(model,sketch)
  const matches=a.sites.length===b.sites.length&&a.sites.every((r,i)=>same(draft.residues[r.ri],model.residues[b.sites[i].ri]))
  const sites=matches?b.sites.map((s,i)=>{
    const t=a.sites[i]
    return {ri:s.ri,address:s.address,start:t.name,current:s.name,shift:dist(t.ca,s.ca),startContacts:t.contacts,currentContacts:s.contacts,
      phi:angleChange(t.phi,s.phi),psi:angleChange(t.psi,s.psi),omega:angleChange(t.omega,s.omega)}
  }):[]
  const regions=b.regions.map((r,i)=>({
    label:r.label,amino:sketch.regions[i].amino||null,excluded:sketch.regions[i].kind==='avoid'||sketch.regions[i].priority==='excluded',
    start:a.regions[i],current:r
  }))
  return {format:'peptide-studio-sketch-comparison/1',entryId:doc.entryId,revision:cursor,
    referenceHash:key,referenceMatched:linked,startHash,startVerified:draftId===startHash,currentHash:endHash,
    grid:sketch.grid,regions,sites,matched:matches,
    rms:sites.length?Math.sqrt(sites.reduce((s,r)=>s+r.shift*r.shift,0)/sites.length):null,
    limitations:[...limitations]}
}
