import {csvRows,standardPanel} from './series-model.js'
import {auditSplit,proposeSplit,normalizeGroup} from './assay-split.js'
import {portableSearch,validateSearch,verifyPatterns,searchHistory} from './assay-series-search.js'

export const preset=Object.freeze({mode:'all',fingerprint:'Morgan',radius:2,bits:2048,chirality:true,counts:false,metric:'Tanimoto',pick:'None',descriptors:standardPanel})
export const exampleCSV=[
  'id,smiles,target,endpoint,value,unit,condition,source,replicate,score,split,family',
  'A,Cc1ccccc1,T1,IC50,10,nM,buffer X,plate 4,1,0.9,test,F1',
  'A,Cc1ccccc1,T1,IC50,0.012,uM,buffer X,plate 4,2,0.9,test,F1',
  'B,Fc1ccccc1,T1,IC50,35,nM,buffer X,plate 4,1,0.6,test,F1',
  'C,Clc1ccccc1,T1,IC50,1200,nM,buffer X,plate 4,1,0.6,test,F1',
  'D,Brc1ccccc1,T1,IC50,>5000,nM,buffer X,plate 4,1,0.1,test,F1',
  'E,Ic1ccccc1,T1,IC50,850,nM,buffer X,plate 4,1,0.3,test,F1',
  'F,C[C@H](O)c1ccccc1,T1,IC50,8,nM,buffer X,plate 4,1,0.8,test,F1',
  'F,C[C@@H](O)c1ccccc1,T1,IC50,1800,nM,buffer X,plate 4,1,0.2,test,F1',
  'F,,T1,IC50,25,nM,buffer X,plate 4,3,0.8,test,F1',
  'G,CCO,T1,Ki,10,nM,buffer Y,plate 1,1,0.4,test,F1',
  'H,C1C,T1,IC50,9,nM,buffer X,plate 4,1,0.3,test,F1'
].join('\n')

// Four unrelated targets and ring systems, all with the same outcome balance.
// Scores are synthetic inputs. The splitter never receives them.
export const splitExampleCSV=[
  'id,smiles,target,endpoint,value,unit,condition,source,replicate,score,split,family',
  ...['c1ccccc1','c1ccncc1','C1CCCCC1','C1CCCC1'].flatMap((core,i)=>
    ['C','F','Cl','Br'].map((part,j)=>['Example-'+(4*i+j+1),part+core,'Target '+(i+1),'IC50',
      [18,340,52,800][j],'nM','Example buffer','Synthetic',1,[0.91,0.55,0.55,0.12][j],'explore','Family '+(i+1)].join(',')))
].join('\n')

const factors={pM:0.001,nM:1,uM:1000,'µM':1000,'μM':1000,mM:1e6,M:1e9}
const columns='id smiles target endpoint value unit qualifier condition source replicate score family split'.split(' ')
const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/
const number=x=>numeric.test(x)&&Number.isFinite(+x)?+x:null
const unique=values=>[...new Set(values)]
const requireValue=(ok,message)=>{if(!ok)throw Error(message)}
const check=(s,length=140)=>typeof s==='string'&&s.length<=length&&!/[\x00-\x1F]/.test(s)

export function observations(text){
  requireValue(text.length<2097152,'Use an assay CSV smaller than 2 MiB.')
  const [raw=[],...rows]=csvRows(text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'),512)
  const names=raw.map(x=>x.trim().toLowerCase())
  requireValue(unique(names).length===names.length&&['id','target','endpoint','value','unit','condition'].every(x=>names.includes(x)),
    'CSV requires distinct columns including id, target, endpoint, value, unit and condition.')
  requireValue(rows.length&&rows.length<=512,'Provide 1–512 measurements per preview.')
  return rows.map((row,i)=>{
    const bad='Check CSV data row '+(i+1)+'.'
    requireValue(row.length===names.length,bad)
    const r=Object.fromEntries(columns.map(key=>[key,row[names.indexOf(key)]?.trim()||'']))
    requireValue(columns.every(key=>check(r[key],key==='smiles'?8192:140))&&r.id&&r.target&&r.endpoint,bad)
    requireValue(!/\s/.test(r.smiles),'Use plain SMILES without a name in row '+(i+1)+'.')
    const [,sign='',value='']=r.value.match(/^(<=|>=|[<>~=≤≥])?\s*(.*)$/)||[]
    requireValue(!sign||!r.qualifier||r.qualifier===sign,'Conflicting qualifiers in row '+(i+1)+'.')
    const qualifier=sign||r.qualifier||'='
    const split=r.split.toLowerCase()||'explore'
    requireValue(['explore','train','test'].includes(split),'Use train, test or explore for split.')
    return {...r,split,qualifier,value:number(value),score:number(r.score),row:i+1}
  })
}

// Chemistry gets only structures and short lookup keys. Lab fields stay in the renderer.
export async function prepareAssay(text,chem,catalog=[]){
  const rows=observations(text)
  const inputs=[],byText=new Map(),refs=[]
  function register(value){
    requireValue(typeof value==='string'&&value.trim(),'A structure is missing.')
    if(value.includes('M  END')){
      const block=value.replace(/\r\n?/g,'\n').split('\n')
      const end=block.findIndex(s=>s.trimEnd()==='M  END')
      requireValue(end>=4,'Check the collection structure format.')
      const dimension=block[1].slice(20,22)
      value=['Assay','  Peptide Studio    '+(['2D','3D'].includes(dimension)?dimension:''),'',...block.slice(3,end+1),''].join('\n')
    }
    if(!byText.has(value)){
      byText.set(value,'m'+(inputs.length+1))
      inputs.push({id:byText.get(value),text:value})
    }
    return byText.get(value)
  }
  const referenced=new Set(rows.map(row=>row.id))
  for(const r of catalog){
    const id=r.sourceId||r.id
    if(referenced.has(id))refs.push({key:register(r.text),id,link:r.id})
  }
  for(const row of rows){
    row.key=row.smiles?register(row.smiles):null
    if(!catalog.length&&row.key&&!refs.some(r=>r.key===row.key&&r.id===row.id))refs.push({key:row.key,id:row.id})
    delete row.smiles
  }
  requireValue(inputs.length>0&&inputs.length<=64,'Use 1–64 distinct inputs. Supply SMILES or link IDs to the active collection.')
  // A non-present bit suppresses the general search preview's automatic first-bit tint.
  const r=await chem({...preset,bit:-1,records:inputs})
  requireValue(!r.limited&&r.total===inputs.length,'Incomplete chemistry preview. Use a smaller collection.')
  const molecules=r.rows.map(({id,smiles,properties,scaffold,svg,sdf,bits},index)=>({id,smiles,properties,scaffold:scaffold||'',index,svg,sdf,bits}))
  return {molecules,rows,refs,matrix:r.matrix,rdkit:r.rdkit,descriptors:r.descriptors,failures:r.issues.map(x=>x.id)}
}

export function joined(data){
  const map=new Map(data.molecules.map(m=>[m.id,m]))
  return data.rows.map(r=>{
    const query=map.get(r.key)
    const matches=data.refs.filter(ref=>ref.id===r.id)
    const options=matches.filter(x=>map.has(x.key)&&(!r.key||map.get(x.key).smiles===query?.smiles))
    const reason=r.key&&!query?'Invalid structure':!matches.length?'Unknown ID':
      !options.length?'No exact structure':options.length>1||(!r.key&&matches.length>1)?'Ambiguous ID':null
    const ref=!reason&&options[0]
    const factor=Object.hasOwn(factors,r.unit)?factors[r.unit]:null
    const nM=r.value*factor
    const excluded=reason||(!r.condition?'Missing conditions':r.value===null?'Missing value':
      r.qualifier!=='='?'Qualified value':!factor?'Unsupported unit':
      !Number.isFinite(nM)||nM<=0?'Invalid concentration':'')
    return {...r,mol:ref?map.get(ref.key):null,link:ref?.link,excluded,nM:excluded?null:nM,
      group:JSON.stringify([r.target,r.endpoint,r.condition])}
  })
}

const median=values=>{
  const v=values.slice().sort((a,b)=>a-b)
  return v[Math.floor(v.length/2)]/2+v[Math.floor((v.length-1)/2)]/2
}
export function summarize(data,group){
  const selected=joined(data).filter(r=>r.group===group)
  const chemotypes=new Map()
  for(const row of selected)if(!row.excluded){
    const key=row.mol.smiles
    if(!chemotypes.has(key))chemotypes.set(key,[])
    chemotypes.get(key).push(row)
  }
  const items=Array.from(chemotypes.values(),rows=>{
    const scores=unique(rows.map(r=>r.score)),splits=unique(rows.map(r=>r.split))
    const id=unique(rows.map(r=>r.id)).join(' / '),mol=rows[0].mol
    return {id,mol,rows,nM:median(rows.map(r=>r.nM)),score:scores.length===1?scores[0]:null,
      split:splits.length===1?splits[0]:'mixed'}
  })
  const labels=items.map(x=>x.id)
  return items.map(x=>labels.indexOf(x.id)===labels.lastIndexOf(x.id)?x:{...x,id:x.id+' · '+x.mol.id})
}

export function cliffs(data,series,similarity=.65,fold=10){
  const pairs=[]
  series.forEach((a,i)=>series.slice(i+1).forEach(b=>{
    const score=data.matrix[a.mol.index][b.mol.index],ratio=Math.max(a.nM,b.nM)/Math.min(a.nM,b.nM)
    if(score>=similarity&&ratio>=fold)pairs.push({a,b,score,ratio})
  }))
  return pairs.sort((a,b)=>b.ratio-a.ratio)
}

// Ties receive the exact expected contribution over permutations of each tied block.
export function ranking(entries,alpha=20,fraction=.1){
  requireValue(Number.isFinite(alpha)&&alpha>=.01&&alpha<=100&&fraction>0&&fraction<=1,'Check alpha and top fraction.')
  requireValue(entries.every(e=>typeof e.active==='boolean'&&Number.isFinite(e.score)),'Expected binary labels and finite scores.')
  const sorted=entries.slice().sort((a,b)=>b.score-a.score)
  const n=sorted.length,p=sorted.filter(x=>x.active).length,k=Math.ceil(fraction*n)
  const roc=[[0,0]],counts={n,p,negative:n-p,k,alpha,fraction}
  if(!p||n===p)return {...counts,reason:'Both active and inactive structures with scores are required.'}
  let auc=0,tp=0,fp=0,top=0,weighted=0,baseline=0,high=0,low=0,ties=0
  for(let i=0;i<n;){
    let j=i,positive=0
    while(j<n&&sorted[j].score===sorted[i].score)positive+=Number(sorted[j++].active)
    const size=j-i,negative=size-positive
    if(size>1)ties+=size
    auc+=negative*(tp+positive/2)
    tp+=positive;fp+=negative
    roc.push([fp/(n-p),tp/p])
    for(let l=i;l<j;l++){
      const w=Math.exp(-alpha*l/n)
      baseline+=w*p/n
      weighted+=w*positive/size
      if(l<p)high+=w
      if(l>=n-p)low+=w
      if(l<k)top+=positive/size
    }
    i=j
  }
  return {...counts,auc:auc/(p*(n-p)),top,ef:top*n/(k*p),rie:weighted/baseline,
    bedroc:(weighted-low)/(high-low),roc,ties}
}

// Join before splitting, then project out the outcomes, scores and assay notes.
// Group keys preserve case-insensitive matches across a pseudonymized export
// without conflating distinct target labels in the measured assay selector.
function splitRows(data){
  return joined(data).map(({row,mol,target,family,split,targetClass,familyClass})=>({
    row,mol:mol?{smiles:mol.smiles,scaffold:mol.scaffold}:null,
    target:targetClass??target,family:familyClass??family,split
  }))
}
export const previewSplit=(data,options)=>proposeSplit(splitRows(data),options)
export const splitAudit=data=>auditSplit(splitRows(data))
function withAssignments(data,labels){
  requireValue(labels.length===data.rows.length&&labels.every(v=>['train','test','explore'].includes(v)),'Incomplete split assignments.')
  return {...data,rows:data.rows.map((row,i)=>({...row,split:labels[i]}))}
}
export function applySplit(data,{fraction=.25,seed=1}={}){
  const proposal=previewSplit(data,{fraction,seed})
  requireValue(proposal.ok,proposal.reason||'Cannot separate these structures into two groups.')
  const mapping=new Map(proposal.assignments.map(a=>[a.row,a.split]))
  const next=withAssignments(data,data.rows.map(r=>mapping.get(r.row)))
  requireValue(splitAudit(next).ok,'Grouped split failed the overlap audit.')
  next.splitPlan={algorithm:'grouped-v1',fraction,seed,original:data.splitPlan?.original.slice()??data.rows.map(r=>r.split)}
  return next
}
export function undoSplit(data){
  if(!data.splitPlan)return data
  const next=withAssignments(data,data.splitPlan.original)
  delete next.splitPlan
  return next
}
export function splitCSV(data){
  const {assignments}=data.splitPlan?previewSplit(data,data.splitPlan):splitAudit(data)
  const byRow=new Map(assignments.map(a=>[a.row,a]))
  return [['row','chemical_key','source_split','split','block','exclusion','test_fraction','seed','method'],
    ...joined(data).map((r,i)=>{
      const a=byRow.get(r.row)
      return [r.row,r.mol?.id,data.splitPlan?.original[i]??r.split,r.split,a?.block,a?.reason,
        data.splitPlan?.fraction,data.splitPlan?.seed,data.splitPlan?.algorithm??'supplied']
    })].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

export function evaluate(data,group,{threshold=100,alpha=20,fraction=.1,lower=false}={}){
  requireValue(Number.isFinite(threshold)&&threshold>0,'Enter a positive activity threshold.')
  const audit=splitAudit(data)
  const overlap=audit.train&&audit.test?unique(audit.issues.map(i=>i.kind)):[]
  const all=summarize(data,group)
  const entries=all.filter(r=>r.score!==null&&r.split===(audit.test||audit.train?'test':'explore'))
  const metrics=ranking(entries.map(r=>({active:r.nM<=threshold,score:lower?-r.score:r.score})),alpha,fraction)
  return {threshold,lower,excluded:all.length-entries.length,entries,overlap,training:audit.train,
    test:audit.test,metrics:overlap.length?{...metricsOnly(metrics),reason:'Split integrity check failed. Correct the input split.'}:metrics}
}
function metricsOnly({p,n,negative,k,alpha,fraction}){return {p,n,negative,k,alpha,fraction}}


export const defaults={threshold:100,alpha:20,fraction:.1,lower:false,similarity:.65,fold:10,property:'MolWt'}
const aliaser=prefix=>{
  const keys=new Map()
  return value=>{
    if(!value)return ''
    if(!keys.has(value))keys.set(value,prefix+(keys.size+1))
    return keys.get(value)
  }
}
const aliases='id target endpoint condition source family replicate'.split(' ')
const keep=(fields,r)=>Object.fromEntries(fields.map(k=>[k,r[k]]))
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify(value)))),n=>n.toString(16).padStart(2,'0')).join('')
const settingsKeys=Object.keys(defaults)
const legacyFormat='Peptide Studio assay series v1'
const packageFormat='Peptide Studio assay series v2'
function verifyOptions(o){
  const bounded=(key,min,max)=>Number.isFinite(o[key])&&o[key]>=min&&o[key]<=max
  requireValue(bounded('threshold',1e-12,1e12)&&bounded('alpha',.01,100)&&bounded('fraction',.001,1)&&
    bounded('fold',1,1e9)&&bounded('similarity',0,1)&&typeof o.lower==='boolean'&&standardPanel.includes(o.property),
    'Check the thresholds and descriptor.')
}
const knownEndpoints=['IC50','EC50','Ki','Kd','Kᵢ','Kᴅ','KD','KI']
const qualifierList=['=','>','<','~','>=','<=','≤','≥']
export async function packageAssay(data,group,options=defaults,drawings=true,includePatterns=false,coordinates=false){
  verifyOptions(options)
  const maps=Object.fromEntries(aliases.map(k=>[k,aliaser(k+'-')]))
  const targets=aliaser('t-'),families=aliaser('f-')
  const rows=data.rows.map(row=>{
    const item=keep(['value','score','row','key','split'],row)
    for(const field of aliases)item[field]=maps[field](row[field])
    item.targetClass=targets(normalizeGroup(row.targetClass??row.target))
    item.familyClass=families(normalizeGroup(row.familyClass??row.family))
    if(knownEndpoints.includes(row.endpoint))item.endpoint=row.endpoint
    item.unit=Object.hasOwn(factors,row.unit)?row.unit:'?'
    item.qualifier=qualifierList.includes(row.qualifier)?row.qualifier:'?'
    return item
  })
  const selected=joined(data).findIndex(r=>r.group===group)
  requireValue(selected>=0,'Select an assay before saving.')
  const [search,...additionalSearches]=searchHistory(data).map(record=>portableSearch(record,includePatterns))
  const payload={
    format:packageFormat,synthetic:!!data.synthetic,rdkit:data.rdkit,
    descriptors:data.descriptors.map(d=>keep(['name','version','unit'],d)),settings:preset,
    methods:'Exact isomeric SMILES. Median uncensored positive nM per graph, target, endpoint and condition. Ordered score blocks with uniform tie weights. Train/test identity, exact ring scaffold, target and family checks. Grouped splits use distinct compounds and never use outcomes or scores.',
    options:keep(settingsKeys,options),selected,rows,
    ...(data.splitPlan?{splitPlan:keep(['algorithm','seed','fraction','original'],data.splitPlan)}:{}),
    refs:data.refs.map(r=>({id:maps.id(r.id),key:r.key})),matrix:data.matrix,failures:data.failures,
    search,...(additionalSearches.length?{additionalSearches}:{}),
    molecules:data.molecules.map(m=>({...keep(['id','smiles','scaffold','index','bits',...(drawings?['svg']:[])],m),
      properties:keep(standardPanel,m.properties),
      ...(coordinates?{sdf:cleanMol(m)}:{})}))
  }
  for(const record of searchHistory(payload)){
    validateSearch(record,payload.molecules)
    await verifyPatterns(record)
  }
  verifyFingerprints(payload.molecules,payload.matrix)
  verifyAssignment(payload)
  const chosen=joined(payload)[selected].group
  payload.review=reviewRecord(payload,chosen,payload.options)
  const text=JSON.stringify({sha256:await digest(payload),payload})
  requireValue(new TextEncoder().encode(text).length<=12582912,'Package exceeds 12 MiB. Omit drawings.')
  return text
}

export async function restoreAssay(text){
  requireValue(typeof text==='string'&&text.length<=12582912,'Package exceeds 12 MiB.')
  const {payload:p,sha256}=JSON.parse(text)
  requireValue([packageFormat,legacyFormat].includes(p?.format)&&await digest(p)===sha256,'File format or checksum mismatch. Request a fresh export.')
  const valid=ok=>requireValue(ok,'Incomplete or invalid assay series.')
  const {rows,molecules,refs,matrix,failures,options,descriptors}=p
  if(p.format===packageFormat)valid(p.review?.format==='assay-evidence-1'&&Array.isArray(rows)&&
    rows.every(r=>typeof r.targetClass==='string'&&typeof r.familyClass==='string'))
  else valid(!p.splitPlan&&!p.review&&p.additionalSearches===undefined)
  valid(JSON.stringify(p.settings)===JSON.stringify(preset))
  verifyOptions(options)
  valid(typeof p.synthetic==='boolean'&&check(p.rdkit)&&Array.isArray(rows)&&rows.length>=1&&rows.length<=512&&
    Number.isInteger(p.selected)&&rows[p.selected]&&Array.isArray(molecules)&&molecules.length<=64&&
    Array.isArray(refs)&&refs.length<=512&&Array.isArray(matrix)&&matrix.length===molecules.length&&
    Array.isArray(failures)&&Array.isArray(descriptors)&&descriptors.length===standardPanel.length&&
    descriptors.every((d,i)=>d.name===standardPanel[i]&&check(d.unit)&&check(d.version)))
  const keys=[...molecules.map(m=>m.id),...failures]
  valid(keys.length<=64&&unique(keys).length===keys.length&&keys.every(k=>/^m[1-9]\d?$/.test(k)))
  valid(matrix.every(a=>Array.isArray(a)&&a.length===molecules.length&&a.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))
  const id=s=>typeof s==='string'&&/^id-\d+$/.test(s)
  valid(refs.every(r=>id(r.id)&&keys.includes(r.key)&&!Object.hasOwn(r,'link')))
  for(const [i,m] of molecules.entries()){
    valid(m.index===i&&check(m.smiles,65536)&&m.smiles&&!/\s/.test(m.smiles)&&check(m.scaffold,65536)&&
      (m.sdf===undefined||cleanMol(m)===m.sdf)&&
      standardPanel.every(k=>Number.isFinite(m.properties[k])||m.properties[k]===null)&&
      (m.svg===undefined||typeof m.svg==='string'&&m.svg.length<=1500000&&!/(?:<script|foreignObject|href\s*=|url\(|<!ENTITY|<!DOCTYPE|on\w+\s*=)/i.test(m.svg)))
    valid(matrix[i][i]===1&&matrix[i].every((v,j)=>matrix[j][i]===v))
  }
  valid(rows.every((r,i)=>id(r.id)&&aliases.every(k=>check(r[k]))&&r.row===i+1&&r.target&&r.endpoint&&
    (r.key===null||keys.includes(r.key))&&['explore','train','test'].includes(r.split)&&
    [r.value,r.score].every(x=>Number.isFinite(x)||x===null)&&check(r.unit)&&check(r.qualifier)))
  for(const record of searchHistory(p)){
    validateSearch(record,molecules)
    await verifyPatterns(record)
  }
  verifyAssignment(p)
  verifyFingerprints(molecules,matrix)
  const group=joined(p)[p.selected].group
  const review=reviewRecord(p,group,options)
  if(p.review!==undefined)requireValue(sameEvidence(review,p.review),
    'The saved analysis disagrees with the included observations, settings or assignments.')
  return {data:{rows,molecules,refs,matrix,failures,rdkit:p.rdkit,synthetic:p.synthetic,descriptors,offline:true,search:p.search,
    ...(p.additionalSearches?{additionalSearches:p.additionalSearches}:{}),
    ...(p.splitPlan?{splitPlan:p.splitPlan}:{}),...(p.review?{review}:{})},
    options:keep(settingsKeys,options),group,sha256}
}

const quote=value=>{
  const s=String(value??'')
  return '"'+(typeof value==='string'&&/^\s*[-+=@\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
}
export function assayCSV(data){
  return [[...columns,'row','measured_nM','join_or_exclusion','calculated_scaffold',...standardPanel,'rdkit'],
    ...joined(data).map(r=>[...columns.map(k=>k==='smiles'?r.mol?.smiles:r[k]),r.row,r.nM,r.excluded||'Exact',
      r.mol?.scaffold,...standardPanel.map(k=>r.mol?.properties[k]),data.rdkit])]
    .map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

function cleanMol(mol){
  requireValue(typeof mol.sdf==='string','Coordinates and original atom order were omitted from this review.')
  const block=mol.sdf.replace(/\r\n?/g,'\n').split('\n')
  const end=block.findIndex(s=>s.trimEnd()==='M  END')
  requireValue(end>=4&&/^[ \d]+V2000\s*$/.test(block[3])&&block.slice(4,end).every(line=>
    /^[ \d+.-]+(?:[A-Za-z*]{1,3}[ \d+-]*)?$/.test(line)||/^M  (CHG|ISO|RAD)[ \d+-]+$/.test(line)),
    'Only plain V2000 structures with standard atom and bond properties can be shared here.')
  const dimension=block[1].slice(20,22)
  return [mol.id,'  Peptide Studio    '+(['2D','3D'].includes(dimension)?dimension:''),'',...block.slice(3,end+1),''].join('\n')
}

export function assaySDF(data,group){
  const structures=summarize(data,group)
  requireValue(structures.length&&!data.offline,'Load a local collection with eligible measurements.')
  return structures.map(({mol,nM})=>[cleanMol(mol).trimEnd(),'>  <MEDIAN_NM>',String(nM),'','$$$$',''].join('\n')).join('')
}

export async function compareChemistry(data,request){
  requireValue(data.molecules.length,'No valid structures to recheck.')
  const records=data.molecules.map(m=>({id:m.id,text:m.sdf||m.smiles}))
  const result=await request({...preset,bit:-1,records})
  requireValue(!result.limited&&result.rows.length===records.length,'Local chemistry could not reproduce all compounds.')
  const changed=[]
  const close=(x,y,tolerance)=>x===y||Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=tolerance
  for(const [i,r] of result.rows.entries()){
    const m=data.molecules[i]
    if(m.bits&&JSON.stringify(m.bits)!==JSON.stringify(r.bits))changed.push(m.id+' fingerprint')
    if(r.id!==m.id||r.smiles!==m.smiles||(r.scaffold||'')!==m.scaffold)changed.push(m.id+' structure')
    for(const key of standardPanel)if(!close(r.properties[key],m.properties[key],1e-6))changed.push(m.id+' '+key)
    if(!data.matrix[i].every((v,j)=>close(v,result.matrix[i][j],1e-12)))changed.push(m.id+' similarity')
  }
  return {changed,rdkit:result.rdkit,versionsMatch:result.rdkit===data.rdkit&&
    data.descriptors.every((descriptor,i)=>['name','unit','version'].every(k=>descriptor[k]===result.descriptors[i]?.[k]))}

}

export function resultsOnlyCSV(data,group,options=defaults){
  verifyOptions(options)
  const {metrics,entries,training,test}=evaluate(data,group,options)
  const endpoint=JSON.parse(group)[1]
  const columns=['row','chemical_key','observed_nM','exclusion','median_nM','split','score','scored','active','endpoint','illustrative',
    'threshold_nM','lower_score_better','alpha','top_fraction','scored_structures','actives','ROC_AUC','RIE','BEDROC','enrichment',
    'interpretation']
  const series=summarize(data,group)
  const records=joined(data).filter(r=>r.group===group).map(r=>{
    const item=series.find(s=>s.rows.some(obs=>obs.row===r.row))
    const scored=!!item&&entries.some(e=>e.mol===item.mol)&&!metrics.reason
    return [r.row,r.mol?.id,r.nM,r.excluded,item?.nM,r.split,r.score,scored,
      scored?item.nM<=options.threshold:null,knownEndpoints.includes(endpoint)?endpoint:'other',!!data.synthetic,
      options.threshold,options.lower,options.alpha,options.fraction,metrics.n,metrics.p,metrics.auc,metrics.rie,metrics.bedroc,metrics.ef,
      metrics.reason||(training&&test?(data.splitPlan?'Grouped split':'Provided split'):'Exploratory')]
  })
  return [columns,...records].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}

// Only the last few digits of calculated, nonintegral quantities may
// vary between platforms. Counts, labels and membership must match exactly.
function sameEvidence(expected,actual){
  if(expected===actual)return true
  if(typeof expected==='number'&&typeof actual==='number'&&!Number.isInteger(expected))
    return Number.isFinite(actual)&&Math.abs(expected-actual)<=1e-12*Math.max(1,Math.abs(expected))
  if(!expected||!actual||typeof expected!=='object'||typeof actual!=='object'||
     Array.isArray(expected)!==Array.isArray(actual))return false
  const keys=Object.keys(expected)
  return keys.length===Object.keys(actual).length&&keys.every(key=>Object.hasOwn(actual,key)&&sameEvidence(expected[key],actual[key]))
}
function verifyAssignment(data){
  // Existing reviews lack the equivalence-class columns and use their
  // original labels. New ones require a consistent mapping throughout.
  for(const [field,prefix] of [['target','t'],['family','f']]){
    const key=field+'Class',seen=new Map()
    if(!data.rows.some(r=>Object.hasOwn(r,key)))continue
    const format=new RegExp('^'+prefix+'-[1-9][0-9]{0,2}$')
    for(const row of data.rows){
      const value=row[key]
      requireValue(typeof value==='string'&&(!value||format.test(value))&&(!value||row[field])&&
        (!seen.has(row[field])||seen.get(row[field])===value),'Invalid split group mapping.')
      seen.set(row[field],value)
    }
  }
  if(data.splitPlan===undefined)return
  const plan=data.splitPlan
  requireValue(plan?.algorithm==='grouped-v1'&&Array.isArray(plan.original),'Unknown split method or missing source assignments.')
  const replay=applySplit(undoSplit(data),plan)
  requireValue(replay.rows.every((r,i)=>r.split===data.rows[i].split),'Grouped split does not match the saved seed and assignments.')
}

function verifyFingerprints(molecules,matrix){
  if(!molecules.some(m=>m.bits!==undefined))return
  const keys=molecules.map(({bits})=>{
    requireValue(Array.isArray(bits)&&bits.length<=preset.bits&&bits.every((v,i)=>Number.isInteger(v)&&v>=0&&v<preset.bits&&
      (i===0||bits[i-1]<v)),'Invalid or incomplete fingerprint data.')
    return new Set(bits)
  })
  for(const [i,a] of keys.entries())for(let j=0;j<i;j++){
    const b=keys[j]
    let common=0
    for(const bit of a)if(b.has(bit))common++
    const similarity=common/(a.size+b.size-common||1)
    requireValue(Math.abs(matrix[i][j]-similarity)<=1e-12,'Similarity matrix disagrees with the saved fingerprints.')
  }
}

// Derive evidence from the redacted payload. No notes, database IDs, file names,
// arbitrary worker output, DOM content or chart objects enter the record.
function reviewRecord(data,group,options){
  const {entries,metrics,training,test}=evaluate(data,group,options)
  const measured=summarize(data,group)
  const rows=joined(data)
  const selected=rows.filter(r=>r.group===group)
  const series=new Map(measured.map(m=>[m.mol.smiles,m]))
  const scores=new Set(entries.map(m=>m.mol.smiles))
  const assignment=data.splitPlan?previewSplit(data,data.splitPlan):splitAudit(data)
  const {property}=options
  const keys=measured.map(m=>m.mol.id)
  const searches=searchHistory(data)
  const history=searches.map(search=>({
    task:'Compound search and comparison',schema:'series-1',rdkit:search.rdkit,
    input:search.inputHash,summary:search.summaryHash,results:search.resultsHash,
    mode:search.settings.mode,total:search.total,failed:search.invalid,returned:search.returned,
    limited:search.limited,matched:search.matches.length
  }))
  const availability=[]
  function available(operation,ok,yes,no){
    availability.push({operation,status:ok?'Included':'Unavailable',detail:ok?yes:no})
  }
  available('Ranking',!metrics.reason,'Recomputed using the stored score direction, labels and ties.',metrics.reason)
  available('Fingerprint check',data.molecules.length&&data.molecules.every(m=>m.bits),
    'Tanimoto scores can be checked against the stored Morgan bits.','Only the saved matrix is available. Recalculate with a matching worker.')
  available('Source atom numbering',data.molecules.length&&data.molecules.every(m=>m.sdf),
    'Saved V2000 records retain their own atom order. Search matches refer to the worker input.',
    'Coordinates omitted. Reconstructing a graph from SMILES can change atom order.')
  available('Structure drawings',data.molecules.length&&data.molecules.every(m=>m.svg),'2D depictions are embedded.','Drawings were omitted or not available.')
  available('Scheduler history',searches.length,searches.length>1?
    searches.length+' linked searches in attachment order. Each includes settings, checksums, ranks and mapped atoms.':
    'Linked search parameters, checksums, ranks and mapped atoms.','No linked compound search.')
  for(const [i,search] of searches.entries()){
    const prefix=searches.length>1?'Search '+(i+1)+' · ':'Search '
    available(prefix+'patterns',['query','core','exclude'].every(k=>search.settings[k]!==undefined),
      'Saved patterns match their recorded checksums.','Patterns omitted. Only their checksums are available.')
    available(prefix+'rules',search.settings.filters&&search.settings.descriptors,
      'Property filters and descriptor names are recorded.','The original search did not supply all rule settings.')
  }
  availability.push({operation:'Chemistry recalculation',status:'Local worker required',
    detail:'Recalculate graphs, descriptors and atom contributions with RDKit. The original project links stay on the source computer.'})
  return {
    format:'assay-evidence-1',scope:selected.length+' measurements in the selected assay · '+measured.length+' exact structures · '+rows.length+' rows in the table',
    assignment:{method:data.splitPlan?.algorithm??'supplied',...assignment},
    rows:rows.map(r=>{
      const current=r.group===group
      const item=current?series.get(r.mol?.smiles):null
      const included=current&&!r.excluded
      const exclusion=!current?'Different assay':r.excluded
      const ranking=exclusion||(!scores.has(r.mol.smiles)?
        (item.split==='mixed'?'Conflicting assignments':item.score===null?'Missing or conflicting score':'Outside scoring set'):
        metrics.reason||'')
      return {row:r.row,key:r.mol?.id??null,split:r.split,included,exclusion,
        median:included?item.nM:null,ranked:!ranking,ranking}
    }),
    figures:[
      {title:'Measured activity by property',x:property,y:'log10(nM)',points:measured.filter(m=>Number.isFinite(m.mol.properties[property]))
        .map(m=>[m.mol.id,m.mol.properties[property],Math.log10(m.nM)])},
      {title:'Similarity matrix',keys,indices:measured.map(m=>m.mol.index),matrix:'payload.matrix'},
      {title:'Activity cliffs',pairs:cliffs(data,measured,options.similarity,options.fold).map(c=>[c.a.mol.id,c.b.mol.id,c.score,Number.isFinite(c.ratio)?c.ratio:null])},
      {title:'ROC curve',points:metrics.roc??[],ties:metrics.ties??null}
    ],
    interpretation:metrics.reason||(!training||!test?'Exploratory comparison':
      'Within-table separation only. The fitted model and external training data have not been checked.'),
    metrics,history,availability
  }
}
