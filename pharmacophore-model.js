import {readRecords,short} from './pose-compare-model.js'
import {csv} from './reports.js'

export const types=['Donor','Acceptor','Aromatic','Hydrophobic','Positive','Negative']
export const abbrev={Donor:'D',Acceptor:'A',Aromatic:'Ar',Hydrophobic:'H',Positive:'+',Negative:'−'}
export const siteName=f=>abbrev[f.type]+f.id
export const emptyPattern=()=>({features:[],distances:[],excluded:[]})
const fileKind='ps-pharmacophore/1'
const check=(b,msg)=>{if(!b)throw Error(msg)}
const inRange=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k.split(' ').sort().join(',')
function point(x){
  check(Array.isArray(x)&&x.length===3&&x.every(v=>inRange(v,-999,999)),'Enter three finite coordinates between −999 and 999 Å.')
  return x.slice()
}
export const distance=(a,b)=>Math.hypot(...a.position.map((x,i)=>x-b.position[i]))
export function patternCopy(input){
  check(keys(input,'features distances excluded')&&Object.values(input).every(Array.isArray),'Use a pattern with features, distance limits and exclusions.')
  check(input.features.length<=32&&input.distances.length<=96&&input.excluded.length<=32,'Use up to 32 sites, 96 distances and 32 excluded spheres.')
  const ids=new Set(),edges=new Set()
  const features=input.features.map(f=>{
    check(keys(f,'id type required position tolerance')&&Number.isInteger(f.id)&&inRange(f.id,1,1000000)&&!ids.has(f.id),'Check site IDs. Each must be a unique positive integer.')
    check(types.includes(f.type)&&typeof f.required==='boolean','Choose a feature type and whether it is required.')
    check(inRange(f.tolerance,.01,30),'Use a site tolerance from 0.01 to 30 Å.')
    ids.add(f.id)
    return {...f,position:point(f.position)}
  })
  const distances=input.distances.map(d=>{
    check(keys(d,'a b min max')&&ids.has(d.a)&&ids.has(d.b)&&d.a!==d.b,'Choose two different, existing sites for a distance.')
    const key=[d.a,d.b].sort((a,b)=>a-b).join(':')
    check(!edges.has(key),'Only one distance rule is allowed for each pair.')
    check(inRange(d.min,0,4000)&&inRange(d.max,d.min,4000),'Enter a distance range from 0 to 4,000 Å, with minimum ≤ maximum.')
    edges.add(key)
    return {...d}
  })
  const excluded=input.excluded.map(x=>{
    check(keys(x,'position radius')&&inRange(x.radius,.01,30),'Use an exclusion radius from 0.01 to 30 Å.')
    return {position:point(x.position),radius:x.radius}
  })
  return {features,distances,excluded}
}
export function derivePattern(features,tolerance=1.5){
  check(Array.isArray(features)&&features.length,'No supported centers to add. Use a different ligand or place a site at an atom.')
  return patternCopy({features:features.map(({id,type,position})=>({id,type,position,required:true,tolerance})),distances:[],excluded:[]})
}
export function withoutSite(p,id){
  return patternCopy({...p,features:p.features.filter(f=>f.id!==id),distances:p.distances.filter(d=>d.a!==id&&d.b!==id)})
}
export function withRange(p,d){
  const edges=p.distances.filter(x=>!(x.a===d.a&&x.b===d.b||x.a===d.b&&x.b===d.a))
  return patternCopy({...p,distances:[...edges,d]})
}
export function addSite(p,position,type){
  let id=1
  while(p.features.some(x=>x.id===id))id++
  return patternCopy({...p,features:[...p.features,{type,id,position,required:true,tolerance:1.5}]})
}
export function patternFile(pattern,reference,digest=''){
  const clean=patternCopy(pattern)
  check(clean.features.length||clean.excluded.length,'Add a site or excluded volume first.')
  const text=JSON.stringify({version:fileKind,units:'angstrom',pattern:clean,scaffold:digest||'',
    reference:reference?{name:short(reference.name),mol:reference.mol}:null},null,2)
  readPattern(text)
  return text
}
export function readPattern(text){
  check(typeof text==='string'&&new TextEncoder().encode(text).length<=524288,'Open a pattern up to 512 KiB.')
  let doc
  try{doc=JSON.parse(text)}catch{throw Error('Choose a saved pharmacophore JSON file.')}
  check(keys(doc,'version units pattern scaffold reference')&&doc.version===fileKind&&doc.units==='angstrom',
    'Choose a Peptide Studio pharmacophore pattern. Reports use a different format.')
  check(typeof doc.scaffold==='string'&&(!doc.scaffold||/^[a-f0-9]{64}$/.test(doc.scaffold)),'Invalid sketch identity.')
  const pattern=patternCopy(doc.pattern)
  check(pattern.features.length||pattern.excluded.length,'The saved pattern has no sites or exclusions.')
  let reference=null
  if(doc.reference!==null){
    const r=doc.reference
    check(keys(r,'name mol')&&typeof r.name==='string'&&typeof r.mol==='string'&&r.mol.length<=64000,'Check the included 3D reference.')
    const parsed=readRecords([{text:r.mol,name:r.name}])
    check(parsed.records.length===1&&!parsed.errors.length,'The included reference is not one readable 3D molecule.')
    reference=parsed.records[0]
  }
  return {pattern,reference,digest:doc.scaffold}
}

// Geometry generation and feature matching have separate denominators. RDKit's
// internal retries are not additional requested conformers or pattern misses.
export function generationSummary(report){
  if(!report)return null
  const rows=[]
  for(const r of report.records){
    if(!r.states?.length)rows.push({record:r.index,state:null,kept:0,reason:r.error||'No states'})
    for(const s of r.states||[]){
      const failures=s.failures||{}
      rows.push({record:r.index,state:s.id,attempts:s.attempts,kept:s.rows?.length||0,
        embedding:failures.Embedding||0,pruned:failures.Pruned||0,
        other:Object.entries(failures).filter(([k])=>!['Embedding','Pruned'].includes(k)).reduce((n,[,v])=>n+v,0),
        reason:s.error||'',internal:structuredClone(s.embedFailures||{})})
    }
  }
  const sum=k=>rows.reduce((n,r)=>n+(r[k]||0),0)
  return {plan:report.plan,rows,embedding:sum('embedding'),pruned:sum('pruned'),kept:sum('kept'),other:sum('other')}
}
export function testRows(pattern,result){
  const matches=new Map(result.matches.map(m=>[m.reference,m]))
  const reasons=new Map((result.reasons||[]).map(r=>[r.id,r.reason]))
  return pattern.features.map(f=>{
    const m=matches.get(f.id)
    const atoms=m?result.probeFeatures.find(p=>p.id===m.probe)?.atoms:null
    check(!m||Array.isArray(atoms)&&atoms.length,'Match has no corresponding probe atoms.')
    return {...f,position:f.position.slice(),site:siteName(f),atomIds:atoms?.slice()||[],
      distance:m?.distance,probeId:m?.probe,description:m?'Matched':
        result.status==='inconclusive'?'Unresolved':reasons.get(f.id)||(f.required?'Missing':'Optional, absent')}
  })
}
export function matchCsv(pattern,result,generation){
  const rows=[['section','id','type','required','outcome','atom_numbers','distance_A','tolerance_A','min_A','max_A','count']]
  rows.push(['test','','','',result.status,'','','','','',''])
  for(const f of testRows(pattern,result))rows.push(['feature',f.site,f.type,f.required,f.description,f.atomIds.join(' '),f.distance,f.tolerance,'','',''])
  for(const x of result.checks||[])rows.push(['distance',x.a+' to '+x.b,'','',x.passed==null?'Unassigned':x.passed?'Pass':'Fail','',x.distance,'',x.min,x.max,''])
  for(const [i,x] of pattern.excluded.entries()){
    const hits=result.clashes.filter(c=>c.excluded===i+1)
    if(!hits.length)rows.push(['excluded',i+1,'','','Clear','','',x.radius,'','',0])
    for(const c of hits)rows.push(['excluded',i+1,'','','Occupied',c.atom,c.distance,x.radius,'','',1])
  }
  for(const v of result.violations||[])rows.push(['violation','','','',v,'','','','','',''])
  if(generation)for(const k of ['kept','embedding','pruned','other'])rows.push(['generation','',k,'','Separate from matching','','','','','',generation[k]])
  return csv(rows)
}
