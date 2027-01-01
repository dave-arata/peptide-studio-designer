// A portable recount uses the frozen register and saved first-attempt measurements.
// No model files, Scheduler paths, raw error strings, credentials or coordinates.
import {hashText} from './observation-link.js'
import {keyFor,recount,restorePlan} from './evaluation-plan.js'

const format='peptide-studio-audit/1'
const ceiling=4000000
const states=new Set(['Held','Queued','Starting','Running','Interrupted','Pausing','Paused','Cancelling','Finishing','Complete','Failed','Cancelled','Canceled'])
const reasons=['Report unavailable or changed','Task predates the frozen plan','Report differs from the frozen inputs or method']
const numeric=x=>Number.isFinite(x)&&x>=0
const count=x=>Number.isSafeInteger(x)&&x>=0
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
function check(ok,text){if(!ok)throw Error(text)}
function same(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))
}
function bounded(text){
  check(typeof text==='string'&&text.length<=ceiling&&new TextEncoder().encode(text).length<=ceiling,
    'Choose a paired results file up to 4 MB.')
  return text
}

function arm(row,k,limit,exporting){
  const v=row[k],fail='Invalid '+k+' result for '+row.code+'.'
  check(v&&typeof v.status==='string'&&typeof v.hit==='boolean',fail)
  if(row.state!=='Complete'){
    const status=row.state==='Unverified'?(reasons.find(s=>v.status===s||exporting&&v.status===s+'.')||reasons[0]):row.state
    check(!v.hit&&v.rmsd==null,fail)
    return {hit:false,status}
  }
  let out
  if(Object.hasOwn(v,'rmsd')){
    const {rmsd,fit,contacts,retained,clashes,transferClashes,model}=v
    check(numeric(rmsd)&&numeric(fit)&&[contacts,retained,clashes,transferClashes].every(count)
      &&contacts>0&&retained<=contacts&&hex(model),fail)
    const hit=rmsd<=limit,status=hit?'Recovered':'Missed'
    check(v.hit===hit&&v.status===status,'Recovery disagrees with the unrounded RMSD for '+row.code+'.')
    out={hit,status,rmsd,fit,contacts,retained,clashes,transferClashes,model}
  }else{
    check(!v.hit&&!['Recovered','Missed'].includes(v.status),fail)
    out={hit:false,status:v.status==='Invalid model or measurement'?v.status:'Missing prediction'}
  }
  for(const key of ['seconds','peakRSSBytes','cudaAllocatedBytes'])if(Object.hasOwn(v,key)){
    check((key==='seconds'?numeric:count)(v[key]),fail)
    out[key]=v[key]
  }
  return out
}

function validated(plan,rows,summary,exporting){
  const held=plan.protocol.rows.filter(r=>r.role==='Held out')
  check(Array.isArray(rows)&&rows.length===held.length,'Results must include each planned held-out case once.')
  const seen=new Set()
  const clean=held.map((target,i)=>{
    const row=rows[i],key=keyFor(plan,target)
    check(row?.code===target.code&&row.training===target.training&&Array.isArray(row.attempts)
      &&seen.size+row.attempts.length<=512,'Results do not follow the frozen register.')
    let last=0
    const attempts=row.attempts.map(j=>{
      check(j&&typeof j.id==='string'&&/^[a-f0-9]{32}$/.test(j.id)&&!seen.has(j.id)&&j.key===key
        &&numeric(j.created)&&j.created>=last&&states.has(j.state),'Invalid attempt order, task or identity for '+row.code+'.')
      seen.add(j.id)
      last=j.created
      return {id:j.id,created:j.created,state:j.state,key}
    })
    const first=attempts[0],expected=first?.state||'Not submitted'
    check(row.id===(first?.id||'')&&(row.state===expected||expected==='Complete'&&row.state==='Unverified'),
      'The counted attempt differs from the first submission for '+row.code+'.')
    const out={code:row.code,training:target.training,state:row.state,attempts,id:row.id,
      plain:arm(row,'plain',plan.protocol.rules.cutoff,exporting),
      potentials:arm(row,'potentials',plan.protocol.rules.cutoff,exporting)}
    if(row.state==='Complete'){
      check(first.created*1000>=plan.protocol.created&&hex(row.report)&&(row.seconds===null||numeric(row.seconds)),
        'The first report cannot be verified for '+row.code+'.')
      out.report=row.report
      out.seconds=row.seconds
    }else if(row.state==='Unverified'){
      check(out.plain.status===out.potentials.status,'Conflicting verification outcomes for '+row.code+'.')
    }
    if(!exporting)check(same(row,out),'Unexpected data or status for '+row.code+'.')
    return out
  })
  const counted=recount(clean)
  check(same(counted,summary),'The saved summary differs from the independently recounted targets.')
  return {plan,rows:clean,summary:counted}
}

export async function saveAudit(plan,report){
  const locked=await restorePlan(JSON.stringify(plan))
  check(locked.sha256===report?.sha256,'Choose the matching evaluation plan and results.')
  const {stats,gained,lost,pending}=report
  const payload=JSON.stringify(validated(locked,report.rows,{stats,gained,lost,pending},true))
  return bounded(JSON.stringify({format,sha256:await hashText(payload),payload}))
}

export async function openAudit(text){
  let file,data
  const source=bounded(text).trim()
  try{file=JSON.parse(source)}catch{throw Error('Select a readable .psaudit file.')}
  check(file?.format===format&&hex(file.sha256)&&typeof file.payload==='string'&&
    same(Object.keys(file).sort(),['format','payload','sha256'])&&JSON.stringify(file)===source
    &&file.sha256===await hashText(file.payload),'The saved results changed or this format is unsupported.')
  try{data=JSON.parse(file.payload)}catch{throw Error('Invalid results payload.')}
  check(data&&same(Object.keys(data).sort(),['plan','rows','summary'])&&JSON.stringify(data)===file.payload,
    'Unexpected data in the paired results.')
  const plan=await restorePlan(JSON.stringify(data.plan))
  const {rows,summary}=validated(plan,data.rows,data.summary,false)
  return {plan,report:{sha256:plan.sha256,...summary,rows},sha256:file.sha256}
}
