// Each observation entry includes one ranked pose and the protocol for
// its seed. Only the Scheduler can attest to the original search. On import we
// can independently reconstruct coordinates, proximity and clash counts.
import {hashText} from './observation-link.js'
import {seedReviews} from './pose-review.js'
import {checkGrid,flexReceptor,receptorPDB,fixedProtocol} from './dock-model.js'
import {parseSDF} from './ligand.js'
import {preparationFromMol,sanitizePreparation} from './ligand-states.js'
import {change,makeProject} from './project.js'

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const version=x=>typeof x==='string'&&/^\d+(?:\.\d+){1,3}(?:[a-z]+\d+)?$/i.test(x)
const valid=(ok,msg='The archived pose or scoring protocol changed.')=>{if(!ok)throw Error(msg)}
const integer=(v,hi)=>Number.isSafeInteger(v)&&v>0&&v<=hi
const key=s=>[s.chain,s.number,s.icode].join(':')
const unique=(xs,max,fn)=>Array.isArray(xs)&&xs.length<=max&&xs.every(fn)&&xs.length===new Set(xs).size
const heavy=a=>!['H','D','T'].includes(a.element)
const digest=x=>hashText(JSON.stringify(x))
const snap=a=>[a.x,a.y,a.z].map(v=>Math.round(v*10000))

function protocol(settings){
  const {chains,center,size,geometry,exhaustiveness,energy_range,modes,reference,scoring='vina',flex=[]}=settings
  checkGrid({center,size})
  valid(unique(chains,62,x=>typeof x==='string'&&/^[A-Za-z0-9]?$/.test(x))&&chains.length&&
    unique(flex,4,x=>typeof x==='string'&&/^[A-Za-z0-9]:[1-9]\d{0,3}$/.test(x)&&chains.includes(x[0]))&&
    ['keep','generate'].includes(geometry)&&typeof reference==='boolean'&&(!reference||geometry==='keep')&&
    integer(exhaustiveness,64)&&integer(modes,15)&&Number.isFinite(energy_range)&&energy_range>=.1&&energy_range<=50&&
    ['vina','vinardo'].includes(scoring))
  const {rescore}=settings
  valid(rescore===undefined||rescore===fixedProtocol&&!flex.length&&scoring==='vina')
  const preparation=sanitizePreparation(settings.preparation)
  valid(!preparation||!reference,'Generated states cannot be used as an experimental reference.')
  return {chains,center,size,geometry,exhaustiveness,energy_range,modes,reference,scoring,flex,
    ...(rescore?{rescore}:{}),...(preparation?{preparation}:{})}
}

function provenance(raw,p){
  const {vina_sha256,meeko,rdkit,clash_cutoff_A,score_method='vina',geometry,conformer_seed,flex=[]}=raw
  valid(sha(vina_sha256)&&version(meeko)&&version(rdkit)&&clash_cutoff_A===2&&
    score_method===p.scoring&&geometry===p.geometry&&same(flex,p.flex)&&
    (geometry==='keep'?conformer_seed===null:integer(conformer_seed,2147483647)),
    'The scoring function, software or clash check does not match this search. Use a completed current-format docking job.')
  valid(raw.rescore===p.rescore)
  return {vina_sha256,meeko,rdkit,clash_cutoff_A,score_method,geometry,conformer_seed,flex,...(p.rescore?{rescore:p.rescore}:{})}
}

// The docked ligand has a heavy-atom map, in submitted order, after removing
// hydrogens. Aromatic bond encodings can differ after RDKit round-tripping.
function graph(record){
  const map=new Map()
  record.atoms.forEach((a,i)=>{if(heavy(a))map.set(i,map.size)})
  return {elements:record.atoms.filter(heavy).map(a=>a.element),edges:record.bonds
    .filter(([i,j])=>map.has(i)&&map.has(j)).map(([i,j])=>[map.get(i),map.get(j)].sort((a,b)=>a-b))
    .sort(([i,j],[a,b])=>i-a||j-b)}
}

// Match Scheduler's strict < 2 Å check on quantized heavy-atom coordinates.
// The separate Investigator distance can be large, so inspect the entire
// linked residue even if it is outside the search box.
export function measuredPose(pdb,ligand,sites){
  const points=ligand.atoms.filter(heavy).map(snap)
  valid(points.length>=2&&points.length<=256)
  const min=[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))-20000)
  const max=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))+20000)
  let clashPairs=0
  const nearest=new Map(sites.filter(Boolean).map(s=>[key(s),Infinity]))
  for(const line of pdb.split('\n')){
    if(!line.startsWith('ATOM  '))continue
    const id=[line[21].trim(),+line.slice(22,26),line[26].trim()].join(':')
    const a=[30,38,46].map(i=>Math.round(Number(line.slice(i,i+8))*10000))
    const linked=nearest.has(id)
    if(!linked&&a.some((v,i)=>v<min[i]||v>max[i]))continue
    for(const [x,y,z] of points){
      const d=(x-a[0])**2+(y-a[1])**2+(z-a[2])**2
      if(d<20000**2)clashPairs++
      if(linked&&d<nearest.get(id))nearest.set(id,d)
    }
  }
  const distances=[...nearest].map(([site,d])=>{
    valid(Number.isFinite(d),'The linked Investigator site is outside the docked receptor chains. Choose a matching job or omit that link.')
    return {site,minimum_A:+(Math.sqrt(d)/10000).toFixed(4)}
  })
  return {clashPairs,distances}
}

function poseMolecule(raw){
  valid(typeof raw==='string'&&raw.length<64000)
  const records=parseSDF(raw),r=records[0]
  valid(records.length===1&&r.is3D&&!r.approximate&&r.heavyAtoms===r.atoms.length&&r.bonds.length>0&&r.bonds.length<=512)
  const body=r.mol.trimEnd().split('\n').slice(3)
  valid(/^[ 0-9+-]+V2000\s*$/.test(body[0]))
  const n=r.atoms.length,b=r.bonds.length
  valid(body.slice(1,n+1).every(l=>l[30]===' '&&/^[ 0-9+-]*$/.test(l.slice(34)))&&
    body.slice(n+1,n+b+1).every(l=>/^[ 0-9+-]+$/.test(l)))
  return {record:r,mol:['Ligand','Peptide Studio'.padEnd(20)+'3D','',...body,''].join('\n')}
}

export function previewPoseDistance(model,job,selection,site){
  const p=protocol(job.settings)
  const pose=job.poses.find(row=>row.seed===selection.seed&&row.rank===selection.rank)
  valid(pose&&job.id===selection.id)
  const pdb=receptorPDB(flexReceptor(model,p,pose),p.chains)
  const result=measuredPose(pdb,poseMolecule(pose.mol).record,[site])
  valid(result.clashPairs===pose.clashPairs,'The Scheduler clash count differs from the displayed receptor.')
  return result.distances[0]
}

async function checked(doc,data,w,observation){
  const {id,settings:s,result:r}=data
  valid(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)&&sha(s.ligandSha256)&&sha(s.mapSha256))
  const p=protocol(s)
  const settings={...p,ligandSha256:s.ligandSha256,mapSha256:s.mapSha256}
  const {seed,rank,score,rmsd,symmetryRmsd}=r
  valid(integer(seed,2147483647)&&integer(rank,p.modes)&&Number.isFinite(score))
  const engine=provenance(r.engine,p)
  const {record,mol}=poseMolecule(r.mol)
  if(p.preparation)valid(p.preparation.charge===record.charge&&p.preparation.atomMap.length===record.heavyAtoms,
    'The prepared state differs from the returned pose charge or heavy atoms.')
  valid(await digest(graph(record))===s.mapSha256,'The pose heavy-atom map does not match the submitted ligand.')
  const flex=r.flex??[]
  valid(Array.isArray(flex)&&flex.length<=128)
  const moving=flex.map(({chain,number,name,x,y,z})=>{
    valid(typeof chain==='string'&&integer(number,9999)&&p.flex.includes(chain+':'+number)&&
      typeof name==='string'&&/^[A-Z0-9]{1,4}$/.test(name)&&[x,y,z].every(Number.isFinite))
    return {chain,number,name,x,y,z}
  })
  const pdb=receptorPDB(flexReceptor(doc.model,p,{flex:moving}),p.chains)
  const measures=measuredPose(pdb,record,[w.site,observation?.site])
  valid(r.clashPairs===measures.clashPairs,'The archived clash count does not match the reconstructed receptor and ligand.')
  const result={engine,seed,rank,score,mol,flex:moving,...measures}
  if(p.rescore){
    valid(Number.isFinite(r.vinardoScore)&&integer(r.vinardoRank,p.modes)&&sha(r.pdbqtSha256))
    Object.assign(result,{vinardoScore:r.vinardoScore,vinardoRank:r.vinardoRank,pdbqtSha256:r.pdbqtSha256})
  }
  if(p.reference){
    valid(Number.isFinite(rmsd)&&rmsd>=0&&(symmetryRmsd==null||Number.isFinite(symmetryRmsd)&&symmetryRmsd>=0))
    result.rmsd=rmsd
    result.symmetryRmsd=symmetryRmsd??null
  }else valid(rmsd===undefined&&symmetryRmsd===undefined)
  const reportSha256=await digest({id,witness:w,link:observation?.checksum??null,settings,result})
  return {id,kind:'docking',revision:w.revision,digest:w.structureHash,reportSha256,settings,result}
}

export async function verifiedPose(doc,job,w,observation){
  const {id,settings,selection}=job
  valid(job.state==='Complete'&&job.revision===w.revision&&selection?.id===id&&job.lineage===w.lineage&&job.digest===w.structureHash,
    'Choose a completed docking job on this exact revision.')
  const run=seedReviews(job).find(r=>r.seed===selection.seed)
  const result=run?.list.find(p=>p.rank===selection.rank)
  valid(result,'The selected seed or pose no longer exists.')
  const ligand=parseSDF(settings.ligand)
  valid(ligand.length===1)
  valid(same(sanitizePreparation(settings.preparation),preparationFromMol(settings.ligand)),
    'The preparation record no longer matches the submitted ligand.')
  return checked(doc,{id,settings:{...settings,ligandSha256:await hashText(settings.ligand),
    mapSha256:await digest(graph(ligand[0]))},result:{...result,engine:job.engine}},w,observation)
}

export async function verifyPoseArchive(doc,archive,w,observation){
  valid(same(archive,await checked(doc,archive,w,observation)))
}

export function openPoseCopy(doc,archive){
  const {settings:p,result:r}=archive
  const text=receptorPDB(flexReceptor(doc.model,p,r),p.chains)
  const name=(p.scoring==='vina'?'Vina':'Vinardo')+' · seed '+r.seed+' · pose '+r.rank
  const copy=makeProject({kind:'pdb',text},{name,source:'Portable docking review · protein heavy atoms'})
  change(copy,{action:'ligand',name:'Ligand',mol:r.mol,pose:name,search:{id:archive.id,scoring:p.scoring,
    ...(p.rescore?{rescore:p.rescore,vinardoScore:r.vinardoScore,vinardoRank:r.vinardoRank,pdbqtSha256:r.pdbqtSha256}:{}),
    seed:r.seed,rank:r.rank,score:r.score,center:p.center,size:p.size,chains:p.chains}})
  copy.options.selected=copy.model.residues.length-1
  copy.options.ligands=true
  copy.saved=-1
  copy.dirty=true
  return copy
}
