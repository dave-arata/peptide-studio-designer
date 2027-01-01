// Small project previews only. Compound files stay out of saved settings.
export const previewLimit=64
export const standardPanel=['MolWt','TPSA','MolLogP','NumHDonors','NumHAcceptors']
export const fingerprintNames=['Morgan','Feature Morgan','RDKit','Pattern','Layered','MACCS','Atom pair','Torsion','EState']
export const metrics=['Tanimoto','Dice','Cosine','Tversky']
export const pickers=['None','MaxMin','Leader','Butina','Hierarchical']
export const modes={all:'Compare all',exact:'Exact match',substructure:'Contains query',superstructure:'Within query',similarity:'Fingerprint similarity'}
export const sample=()=>[
  ['Phenol','Oc1ccccc1'],['Toluene','Cc1ccccc1'],['Benzoic acid','O=C(O)c1ccccc1'],
  ['1-Phenylethanol A','C[C@H](O)c1ccccc1'],['1-Phenylethanol B','C[C@@H](O)c1ccccc1'],
  ['Biphenyl','c1ccc(-c2ccccc2)cc1'],['Cyclohexanol','OC1CCCCC1'],['1-Propanol','CCCO']
].map(([name,text],i)=>({id:'example-'+(i+1),source:'Example collection',name,text}))

// RFC-style quoting for small preview files. Preserve rows or reject the input.
export function csvRows(text,maxRows=previewLimit){
  const rows=[]
  let field='',row=[],quoted=false,closed=false
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(quoted){
      if(c!=='"')field+=c
      else if(text[i+1]==='"'){field+='"';i++}
      else {quoted=false;closed=true}
    }else if(c===','||c==='\n'){
      row.push(field);field='';closed=false
      if(c==='\n'){
        if(row.some(x=>x.trim()))rows.push(row)
        row=[]
      }
    }else if(closed)throw Error('Unexpected text after a quoted CSV column.')
    else if(c==='"'){
      if(field)throw Error('Unexpected quote in CSV input.')
      quoted=true
    }else field+=c
    if(row.length>2048||rows.length>maxRows+1)throw Error('Use Scheduler to open a larger table.')
  }
  if(quoted)throw Error('Unterminated CSV field.')
  if(field||row.length)rows.push([...row,field])
  return rows
}

export function importSeries({text,name='Collection'}){
  if(typeof text!=='string'||!text.trim())throw Error('Choose a nonempty file.')
  if(new TextEncoder().encode(text).length>2*1024*1024)throw Error('Use Scheduler for inputs over 2 MiB.')
  const content=text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n')
  let rows
  if(/^M  END\s*$/m.test(content)||/^\$\$\$\$[ \t]*$/m.test(content)){
    rows=content.split(/^\$\$\$\$[ \t]*\n?/m)
    if(!rows.at(-1)?.trim())rows.pop()
    rows=rows.map((v,i)=>({text:v,name:v.split('\n')[0].trim()||'Record '+(i+1)}))
  }else if(/\.csv$/i.test(name)||/^(?:[^,\n]*,)*"?smiles"?(?=,|$)/im.test(content.split('\n')[0])){
    const [head=[],...data]=csvRows(content)
    const keys=head.map(k=>k.trim().toLowerCase())
    const s=keys.indexOf('smiles'),id=keys.indexOf('id'),n=keys.indexOf('name')
    if(s<0||new Set(keys).size!==keys.length)throw Error('CSV needs distinct headers and a SMILES column.')
    rows=data.map((r,i)=>{
      if(r.length!==head.length)throw Error('Wrong number of columns in data row '+(i+1)+'.')
      return {text:r[s],name:r[n]||r[id]||'Record '+(i+1),sourceId:r[id]||''}
    })
  }else rows=content.split('\n').filter(v=>v.trim()).map((line,i)=>{
    const [,smiles,title]=line.trim().match(/^(\S+)(?:\s+(.+))?$/)
    return {text:smiles,name:title||'Record '+(i+1)}
  })
  if(!rows.length)throw Error('No structure records in this file.')
  if(rows.length>previewLimit)throw Error(rows.length+' records. Open Queue search for collections over '+previewLimit+'.')
  return rows.map((r,i)=>({...r,id:'input-'+(i+1),source:name+' · row '+(i+1)+(r.sourceId?' · '+r.sourceId:'')}))
}

export function sortedRows(rows,{find='',column='score',desc=true,chosen=null}={}){
  const words=find.trim().toLowerCase().split(/\s+/)
  const list=rows.filter(r=>(!chosen||chosen.has(r.id))&&words.every(w=>[r.id,r.name,r.source,r.smiles,r.scaffold,r.generic,r.cluster].join(' ').toLowerCase().includes(w)))
  const value=r=>Object.hasOwn(r.properties||{},column)?r.properties[column]:r[column]
  return list.sort((a,b)=>{
    const x=value(a),y=value(b)
    if(x==null||y==null)return Number(x==null)-Number(y==null)
    return (desc?-1:1)*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),undefined,{numeric:true}))
  })
}
export function matrixRows(result,visible){
  const positions=new Map(result.rows.map((r,i)=>[r.id,i]))
  return visible.map(r=>visible.map(t=>result.matrix?.[positions.get(r.id)]?.[positions.get(t.id)]??null))
}
export function groupRows(rows,by){
  const grouped=new Map()
  for(const r of rows){
    const key=r[by]||'No ring scaffold'
    if(!grouped.has(key))grouped.set(key,[])
    grouped.get(key).push(r)
  }
  return [...grouped].sort((a,b)=>b[1].length-a[1].length)
}
export function sourceRows(records,rows,selected){
  const sources=new Map(records.map(r=>[r.id,r]))
  return rows.filter(r=>selected.has(r.id)).map(r=>{
    const original=sources.get(r.id)
    if(!original)throw Error('The source collection changed. Search again.')
    return {...original,smiles:r.smiles,sdf:r.sdf,properties:r.properties}
  })
}
const csv=v=>{
  const str=v==null?'':String(v)
  return '"'+(typeof v==='string'&&/^\s*[-+=@\t\r]/.test(str)?"'":'')+str.replaceAll('"','""')+'"'
}
const csvTable=rows=>rows.map(row=>row.map(csv).join(',')).join('\r\n')+'\r\n'
export function contributionRequest(settings,record,query){
  if(!['Morgan','Feature Morgan'].includes(settings.fingerprint))throw Error('Choose Morgan or Feature Morgan for atom contributions.')
  if(!record?.text||!query?.trim())throw Error('Choose a reference molecule and a hit.')
  const {fingerprint,radius,bits,counts,chirality,metric,alpha,beta}=settings
  return {op:'contributions',records:[record],query,fingerprint,radius,bits,counts,chirality,metric,alpha,beta}
}
export function mappingPairs(mapping){
  const {left,right}=mapping||{}
  if(!Array.isArray(left)||!Array.isArray(right)||!left.length||left.length!==right.length||
    [left,right].some(side=>new Set(side).size!==side.length||side.some(n=>!Number.isSafeInteger(n)||n<0)))throw Error('Incomplete common atom mapping.')
  return left.map((n,i)=>[n+1,right[i]+1])
}
export function exportMapping(result,settings){
  const [a,b]=result.rows
  const {mapping,fmcs}=result.common
  return csvTable([['left_id','left_name','left_input_atom_1based','right_id','right_name','right_input_atom_1based',
    'fmcs_smarts','fmcs_incomplete','ring_only','whole_rings','bond_order','stereo','rdkit'],
    ...mappingPairs(mapping).map(([l,r])=>[a.id,a.name,l,b.id,b.name,r,fmcs.smarts,!!fmcs.limited,
      settings.ringOnly,settings.completeRings,settings.bondOrder,settings.chirality,result.rdkit])])
}
export function exportSeries(rows,selected,settings,rdkit){
  const fields=settings.descriptors
  const header=['id','name','source','smiles','score','scaffold','cluster','selected','picked_by_method','method','cutoff','seed','fingerprint','metric','rdkit','representative','distance_to_representative','min_symmetric_distance','isolated_at_cutoff','repeated_fingerprint','max_representatives',...fields]
  return csvTable([header,...rows.map(r=>[r.id,r.name,r.source,r.smiles,r.score,r.scaffold,r.cluster,selected.has(r.id),!!r.selected,
    settings.pick,settings.cutoff,settings.seed,settings.fingerprint,settings.metric,rdkit,r.representative,r.distance,r.neighborDistance,r.outlier,r.sameVector,settings.size,...fields.map(f=>r.properties?.[f])])])
}
export function queueSettings(settings){
  const keys=['mode','query','exclude','threshold','fingerprint','radius','bits','metric','counts','chirality','tautomer','alpha','beta','pick','cutoff','size','seed','generic','core','indexed']
  return {...Object.fromEntries(keys.filter(k=>Object.hasOwn(settings,k)).map(k=>[k,settings[k]])),
    filters:JSON.stringify(settings.filters||[]),descriptors:settings.descriptors.join(',')}
}
export function saveRecipe(store,kind,name,settings){
  const label=name.trim()
  if(!label||label.length>60)throw Error('Enter a name with 1–60 characters.')
  const data=kind==='panel'?{descriptors:settings.descriptors}:settings
  const items=[{label,data},...loadRecipes(store,kind).filter(x=>x.label!==label)]
  if(items.length>25)throw Error('Delete an older saved item first. Up to 25 per type.')
  if(JSON.stringify(data).length>100000)throw Error('The query is too large for a local preset.')
  store.setItem('series.v1.'+kind,JSON.stringify(items))
}
export function loadRecipes(store,kind){
  let items
  try{items=JSON.parse(store.getItem('series.v1.'+kind))}catch{return []}
  return Array.isArray(items)?items.filter(i=>typeof i?.label==='string'&&i.data&&Array.isArray(i.data.descriptors)).slice(0,25):[]
}
