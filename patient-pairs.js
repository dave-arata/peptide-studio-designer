// Paired specimens stay inside the local chart. Only public structure queries
// leave this view, through the existing explicit Peptide Explorer action.
import {geneOK,matchingSites} from './patient-model.js'
import {pairedRecords} from './patient-antibody-model.js'

export function training(){
  const sources=[
    ['Core A','2025-01-12'],['Core B','2025-04-06'],['Core C','2025-07-20']
  ]
  const rows=[
    ['NTRK3','G696A','Q16288','Panel 1','% VAF',[3.2,124,4],[18.1,166,30],[21.5,130,28]],
    ['NTRK3','','Q16288','RNA-seq','TPM',[24.6],[38.1],[40.2]],
    ['EGFR','L858R','P00533','Panel 1','% VAF',[1.7,120,2],null,[null,0,0]],
    ['BRAF','','P15056','RNA-seq','TPM',[18.2],[21.3],[15.3,'','','FPKM']],
    ['UBB','K48R','P62988','Panel 1','% VAF',[7.5,120,9],[4,125,5],[2,150,3]]
  ]
  const sites=[]
  for(const [gene,mutation,accession,assay,unit,...values] of rows){
    values.forEach((v,i)=>{
      if(!v)return
      const [specimen,date]=sources[i]
      sites.push({id:'pair-'+gene+mutation+i,specimen,date,gene,mutation,accession,assay,
        label:'Simulated sample',unit:v[3]||unit,value:v[0],depth:Number.isFinite(v[1])?v[1]:undefined,altDepth:Number.isFinite(v[2])?v[2]:undefined})
    })
  }
  const labs=sources.map(([specimen,date],i)=>({test:'Hemoglobin',value:['13.2','12.9','13.1'][i],unit:'g/dL',date,specimen}))
  return {sites,labs}
}
const code=s=>JSON.stringify([s.specimen||'',s.date||''])
const value=s=>s?.expression??s?.value
const hasValue=s=>s&&value(s)!=null&&value(s)!==''
const assayName=s=>s.assay||(s.test?'Lab':s.mutation?'NGS':'Expression')
const format=n=>String(+n.toPrecision(5))
const measure=s=>!s?'No row':hasValue(s)?[value(s),s.unit||'· unit missing'].join(' '):'No value'
const variant=s=>s?.mutation&&s.mutation!=='—'
const reads=s=>s?.depth==null&&s?.altDepth==null?(variant(s)?'Depth unknown':''):
  (s.altDepth!=null?s.altDepth+' alt / ':'')+(s.depth==null?'depth unknown':s.depth+' reads')
const header=s=>[s.specimen,s.date].filter(Boolean).join(' · ')
const keyFor=s=>JSON.stringify([s.test?'lab':'gene',s.test||s.gene,s.mutation||'',assayName(s),s.accession||''])

export function specimens(chart){
  const data=chart.demo?training():chart
  const groups=new Map()
  for(const rows of [data.sites,data.labs])for(const s of rows){
    if(!s.specimen&&!s.date)continue
    const id=code(s)
    if(!groups.has(id))groups.set(id,{id,title:header(s),specimen:s.specimen,date:s.date,records:new Map()})
    const set=groups.get(id).records,key=keyFor(s)
    if(!set.has(key))set.set(key,[])
    set.get(key).push(s)
  }
  return [...groups.values()].sort((a,b)=>(a.date||'~').localeCompare(b.date||'~',undefined,{numeric:true})||a.title.localeCompare(b.title))
}
export function comparePair(a,b){
  if(!a||!b||a.id===b.id)throw Error('Select two different specimens.')
  const result=[]
  for(const key of new Set([...a.records.keys(),...b.records.keys()])){
    const left=a.records.get(key)||[],right=b.records.get(key)||[]
    const x=left[0],y=right[0],sample=x||y
    let reason='',change=null
    if(!x||!y)reason='No row'
    else if(left.length!==1||right.length!==1)reason='Replicates'
    else if(!hasValue(x)||!hasValue(y))reason='No value'
    else if(!x.unit||!y.unit)reason='Unit missing'
    else if(x.unit!==y.unit)reason='Units differ'
    else if(variant(sample)&&(x.depth===0||y.depth===0))reason='Zero depth'
    else if(![value(x),value(y)].every(v=>Number.isFinite(+v)&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v))||
      !Number.isFinite(+value(y)-value(x)))reason='Non-numeric'
    else change=+value(y)-value(x)
    const heading=sample.test||[sample.gene,sample.mutation].filter(Boolean).join(' ')
    const assay=assayName(sample)
    result.push({key,heading,left,right,sample,assay,reason,change,
      delta:reason||((change>0?'+':'')+format(change)+' '+sample.unit),
      search:[heading,assay,sample.accession,...left.map(s=>s.label),...right.map(s=>s.label)].join(' ').toLowerCase()})
  }
  return result
}

// Only map explicit public identifiers and exact residue addresses. A reference
// endpoint match is provisional. It cannot establish isoform equivalence.
export function localCandidates(doc,s,chart){
  if(!doc||doc.preview||!s.accession||!variant(s))return []
  const ticket=chart.foldJobs?.find(t=>t.entryId===doc.entryId&&t.accession===s.accession&&t.gene===s.gene&&t.change===s.mutation)
  const text=doc.input?.text||''
  const refs=text.split(/\r?\n/).filter(l=>l.startsWith('DBREF ')&&l.slice(33,41).trim()===s.accession)
  if(ticket&&doc.cursor===0&&/^[ACDEFGHIKLMNPQRSTVWY]\d+[ACDEFGHIKLMNPQRSTVWY]$/.test(s.mutation)){
    const n=+s.mutation.slice(1,-1)
    return doc.model.residues.flatMap((r,ri)=>r.chain==='A'&&!r.hetero&&!r.icode&&r.number===n&&r.letter===s.mutation.at(-1)
      ?[{ri,label:'A '+r.name+' '+n,origin:'Linked model'}]:[])
  }
  if(!refs.length||doc.cursor!==0)return []
  const match={target:refs.map(l=>({chains:l[12]}))}
  return matchingSites(text,doc,match,s.mutation,s.accession).map(m=>({...m,origin:'PDB reference'}))
}
const node=(tag,text,cls)=>{
  const el=document.createElement(tag)
  if(text!=null)el.textContent=text
  if(cls)el.className=cls
  return el
}
const button=(id,text,fn,cls)=>{
  const b=node('button',text,cls)
  b.type='button';if(id)b.id=id;b.onclick=fn
  return b
}
const cell=(label,text)=>{const n=node('span');n.append(node('b',label),node('small',text));return n}

export function createPairPanel({panel,chart,state,onClose,onImport,onModels,onSave,onLocate,onAntibodies,onTime,safe}){
  const set=specimens(chart)
  if(!set.some(s=>s.id===state.a))state.a=set[0]?.id
  if(!set.some(s=>s.id===state.b)||state.b===state.a)state.b=set.findLast(s=>s.id!==state.a)?.id
  panel.replaceChildren()
  const bar=node('div',null,'ppBar')
  const back=button('pcAllFindings','‹ All findings',onClose,'outline')
  const heading=node('h3',chart.demo?'Synthetic specimens':chart.code+' · Specimens')
  heading.title=heading.textContent
  bar.append(back,heading)
  panel.append(bar)
  if(set.length<2){
    const note=node('div',null,'ppHelp')
    note.append(node('h3','Compare two specimens'),node('p','Add molecular or lab rows with specimen and date columns. Use a unique specimen code for each collection.'),
      node('code','specimen,date,assay,gene,mutation,value,unit,depth,alt_depth,accession'),
      node('code','A,2025-01-12,Panel 1,UBB,K48R,7.5,% VAF,120,9,P62988'),
      node('code','B,2025-04-06,Panel 1,UBB,K48R,4,% VAF,125,5,P62988'),
      node('p','A missing measurement stays missing. Use the same unit and assay label to calculate a difference. Choose SIM-01 for a training example.'))
    if(!chart.demo&&!chart.id.startsWith('public-'))note.append(button('pcImportPair','Import results…',onImport,'primary'))
    panel.append(note)
    return
  }
  const controls=node('div',null,'ppSelection')
  const selector=(label,id)=>{
    const field=node('label',label),select=node('select')
    for(const s of set)select.append(new Option(s.title,s.id))
    select.id='pcPair'+id.toUpperCase()
    select.value=state[id]
    select.onchange=()=>{
      const other=id==='a'?'b':'a'
      if(select.value===state[other])state[other]=state[id]
      state[id]=select.value
      createPairPanel({panel,chart,state,onClose,onImport,onModels,onSave,onLocate,onAntibodies,safe})
      document.getElementById(select.id)?.focus()
    }
    field.append(select);controls.append(field)
  }
  selector('A','a');selector('B','b')
  const a=set.find(s=>s.id===state.a),b=set.find(s=>s.id===state.b)
  const rows=comparePair(a,b)
  const search=node('input')
  search.placeholder='Gene, assay, change…'
  search.type='search'
  search.id='pcPairSearch'
  search.setAttribute('aria-label','Filter specimen rows')
  search.value=state.search||''
  const remember=button('pcPairSave','Save pair',safe(async()=>onSave({a:a.id,b:b.id,key:state.key})),'outline')
  controls.append(search,remember)
  bar.append(controls)
  const body=node('div',null,'ppBody'),table=node('div',null,'ppTable pcScroll'),details=node('section',null,'ppDetail pcScroll')
  details.id='pcPairDetail'
  details.setAttribute('aria-label','Selected measurement')
  const head=node('div',null,'ppRow ppHead')
  head.append(node('span','Finding'),node('span','A'),node('span','B'),node('span','B − A'))
  const lines=node('div')
  lines.id='pcPairRows'
  table.append(head,lines);body.append(table,details)
  const foot=node('div',null,'ppFoot')
  const count=node('small')
  count.setAttribute('role','status')
  const prev=button(null,'Previous',()=>render(page-1)),next=button(null,'Next',()=>render(page+1))
  foot.append(count,prev,next)
  panel.append(body,foot)
  function detail(row){
    state.key=row.key
    const saved=chart.paired
    remember.disabled=saved?.a===a.id&&saved?.b===b.id&&saved.key===row.key
    remember.textContent=remember.disabled?'Pair saved':'Save pair'
    for(const n of lines.children)n.setAttribute('aria-pressed',n.dataset.key===row.key)
    details.replaceChildren(node('h4','Selected finding'),node('h3',row.heading))
    const s=row.sample
    details.append(node('small',[row.assay,s.accession].filter(Boolean).join(' · ')))
    for(const [source,group,prefix] of [[a,row.left,'A'],[b,row.right,'B']]){
      const block=node('div',null,'ppSource')
      block.append(node('b',prefix+' · '+source.title))
      if(!group.length)block.append(node('span','No row in this specimen'))
      for(const item of group){
        block.append(node('span',[measure(item),reads(item)].filter(Boolean).join(' · ')))
        if(item.label&&item.label!=='Assay')block.append(node('small',item.label))
      }
      const pairs=pairedRecords(chart,source)
      if(pairs.length&&onAntibodies)block.append(button('pcPairAb'+prefix,'Antibody pairs · '+pairs.length,
        safe(()=>onAntibodies(pairs.at(-1).id)),'outline'))
      details.append(block)
    }
    details.append(node('p',row.reason?'Difference unavailable · '+row.reason:'B − A = '+row.delta))
    if(variant(s))details.append(node('small','A missing result does not establish absence of a variant.'))
    if(onTime)details.append(button('pcPairTime','Observation timeline…',safe(()=>onTime({item:s})),'outline'))
    if(!s.test&&geneOK(s.gene)){
      const actions=node('div',null,'pcRow')
      if(variant(s)&&s.accession)actions.append(button('pcPairLocate','Locate residue…',safe(()=>onLocate(s)),'primary'))
      actions.append(button('pcPairPDB','Browse PDB…',safe(()=>onModels(s)),'outline'))
      details.append(actions)
      if(variant(s)&&!s.accession)details.append(node('small','Supply accession for local matching by UniProt ID.'))
    }
    details.scrollTop=0
  }
  let page=0
  const render=(requested=-1)=>{
    const query=search.value.trim().toLowerCase()
    state.search=search.value
    const shown=rows.filter(r=>r.search.includes(query)),size=60
    const index=shown.findIndex(r=>r.key===state.key)
    page=requested<0?Math.max(0,Math.floor(index/size)):requested
    const visible=shown.slice(page*size,(page+1)*size)
    lines.replaceChildren()
    for(const row of visible){
      const item=button(null,null,()=>detail(row),'ppRow')
      item.dataset.key=row.key
      item.append(cell(row.heading,row.assay))
      for(const group of [row.left,row.right]){
        const s=group[0]
        item.append(group.length>1?cell(group.length+' rows','Inspect all'):cell(measure(s),reads(s)))
      }
      const delta=node('span',row.delta,row.reason?'ppUnknown':row.change>0?'ppRise':row.change<0?'ppFall':'')
      item.append(delta)
      lines.append(item)
    }
    if(!visible.length){
      lines.append(node('p','No results for this search.'))
      details.replaceChildren()
      remember.disabled=true
    }else detail(visible.find(r=>r.key===state.key)||visible[0])
    count.textContent=shown.length+' of '+rows.length+' findings · No row = unreported · Depth in reads'
    prev.hidden=next.hidden=shown.length<=size
    prev.disabled=!page;next.disabled=(page+1)*size>=shown.length
    table.scrollTop=0
    const selected=lines.querySelector('[aria-pressed=true]')
    if(selected)table.scrollTop=Math.max(0,selected.offsetTop-lines.offsetTop-table.clientHeight/2)
  }
  search.oninput=()=>render()
  render()
}
