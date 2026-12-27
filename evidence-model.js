import {parseAssays,summarizeAssays,normalizeAssayValue,split} from './assays.js'
import {csv} from './reports.js'

const check=(ok,reason)=>{if(!ok)throw Error(reason)}
const hash=async str=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))),
  n=>n.toString(16).padStart(2,'0')).join('')
const key=r=>JSON.stringify([r.series,r.condition,r.endpoint])
export const header='series,condition,endpoint,group,kind,value,unit,status,reason,source'
export const tutorial=header+'\n'+[
 'Assay A,Buffer 1,IC50,Family 1,model,0.012,uM,ok,,synthetic',
 'Assay B,Buffer 1,IC50,Family 1,model,18,nM,ok,,synthetic',
 'Assay C,Buffer 1,IC50,Family 2,model,1,nM,ok,,synthetic',
 'Assay D,Buffer 1,Response,Family 3,simulation,77,%,ok,,synthetic',
 'Assay E,Buffer 1,Response,Family 3,simulation,2,%,ok,,synthetic',
 'Assay F,Buffer 1,IC50,Family 4,model,,nM,failed,No fit,synthetic'
].join('\n')
export function predictions(text){
  check(typeof text==='string'&&new TextEncoder().encode(text).length<=2000000,'Choose a CSV or TSV up to 2 MB.')
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r\n?|\n/)
  const delim=lines[0].includes('\t')?'\t':','
  const cols=split(lines[0],delim).map(k=>k.toLowerCase())
  check(cols.join(',')===header,'Use the prediction template. Keep its ten columns in order.')
  check(lines.length>1&&lines.length<=10001,'Use 1 to 10,000 planned predictions.')
  const seen=new Set(),groups=new Map(),sources=new Set()
  return lines.slice(1).map((line,i)=>{
    const cells=split(line,delim),at='Row '+(i+2)+' · '
    check(cells.length===cols.length&&cells.every(v=>v.length<=150&&!/[\x00-\x1f]/.test(v)),at+'Check field count and length.')
    const row=Object.fromEntries(cols.map((k,j)=>[k,cells[j]]))
    check(['series','condition','endpoint','group'].every(k=>row[k]&&!/^[=+@-]/.test(row[k])),at+'Name the series, condition, endpoint and related group.')
    check(['model','simulation'].includes(row.kind),at+'Use model or simulation for kind.')
    sources.add(row.source)
    check(['measured','synthetic'].includes(row.source)&&sources.size===1,at+'Use one reference source, measured or synthetic.')
    check(!seen.has(key(row)),at+'One prediction per series, condition and endpoint is allowed.')
    seen.add(key(row))
    check(!groups.has(row.series)||groups.get(row.series)===row.group,at+'Keep the same series in one related group.')
    groups.set(row.series,row.group)
    check(['ok','failed'].includes(row.status),at+'Use ok or failed.')
    if(row.status==='failed')check(!row.value&&row.reason,at+'Provide a reason and no value for a failed prediction.')
    else check(!row.reason&&/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.value)&&
      Number(row.value)<=1e70&&(Number(row.value)>=1e-70||!/[1-9]/.test(row.value.split(/e/i)[0])),at+'Use an exact, finite, nonnegative prediction.')
    row.value=row.status==='ok'?Number(row.value):null
    row.normalized=normalizeAssayValue(row.value??0,row.unit)
    if(row.value===null)row.normalized=null
    return row
  })
}
export async function freeze(text){
  const rows=predictions(text)
  return {version:1,input:text,panel:await hash(text),rows}
}
export async function evaluate(panel,observations){
  check(panel.panel===await hash(panel.input),'The frozen prediction file changed.')
  const rows=predictions(panel.input)
  // Never silently assume that unlabelled measurements are real.
  const assay=summarizeAssays(parseAssays(observations,''))
  check(assay[0].source===rows[0].source,'Source mismatch. Keep synthetic and measured comparisons separate.')
  const remaining=new Map(assay.map(group=>[key(group),group]))
  const cases=rows.map(row=>{
    const group=remaining.get(key(row))
    remaining.delete(key(row))
    const unit=row.unit==='%'?'%':'nM'
    const reason=row.reason||(!group?'No matching assay':group.reason||
      (group.unit!==unit?'Incompatible units':''))
    return {...row,reference:group||null,unitOut:unit,reason,
      error:reason?null:row.normalized-group.mean}
  })
  const sets=new Map()
  for(const row of cases){
    const name=JSON.stringify([row.kind,row.condition,row.endpoint,row.unitOut])
    if(!sets.has(name))sets.set(name,{kind:row.kind,condition:row.condition,endpoint:row.endpoint,unit:row.unitOut,groups:new Map(),total:0,usable:0})
    const set=sets.get(name)
    set.total++
    if(!Number.isFinite(row.error))continue
    set.usable++
    if(!set.groups.has(row.group))set.groups.set(row.group,[])
    set.groups.get(row.group).push(Math.abs(row.error))
  }
  const mean=a=>a.length?a.reduce((sum,x)=>sum+x,0)/a.length:null
  const summary=[...sets.values()].map(({groups,...rest})=>({...rest,groups:groups.size,mae:mean([...groups.values()].map(mean))}))
  return {cases,summary,unmatched:[...remaining.values()],observations,digest:await hash(observations)}
}
export function saveReview(panel,report){
  return JSON.stringify({version:1,panel:panel.panel,input:panel.input,assay:report?.observations??null,digest:report?.digest??null})
}
export async function restoreReview(text){
  const data=JSON.parse(text)
  check(data?.version===1,'Choose a version 1 evidence review.')
  const panel=await freeze(data.input)
  check(panel.panel===data.panel,'The prediction panel changed.')
  const report=data.assay===null?null:await evaluate(panel,data.assay)
  check((report?.digest??null)===data.digest,'The assay table changed.')
  return {panel,report}
}
export function resultCSV(panel,report){
  return csv([['panel_sha256','assay_sha256','source','series','condition','endpoint','related_group','kind','prediction',
    'prediction_unit','assay_mean','assay_sd','replicates','assay_unit','prediction_minus_mean','state','reason'],
    ...report.cases.map(r=>[panel.panel,report.digest,r.source,r.series,r.condition,r.endpoint,r.group,r.kind,r.normalized,r.unitOut,
      r.reference?.mean,r.reference?.sd,r.reference?.rows.length,r.reference?.unit,r.error,r.status==='failed'?'failed':r.reason?'held':'compared',r.reason]),
    ...report.unmatched.map(g=>[panel.panel,report.digest,g.source,g.series,g.condition,g.endpoint,'','','','',g.mean,g.sd,g.rows.length,g.unit,'','unmatched','Outside the frozen panel'])])
}
export const methods=['guided','long']
export function checkReport(type,data,fixture){
  check(data?.version===1&&fixture?.version===1,'Unsupported validation report.')
  if(type==='timed'){
    const n=data.smoke?2:fixture.results.length
    check(data.panelSha256===fixture.panelSha256&&data.results?.length===n&&data.summary?.total===n,'Incompatible time-matched panel.')
    check(data.plan?.secondsPerSeed===(data.smoke?1:fixture.plan.secondsPerSeed)&&data.plan.threshold===fixture.plan.threshold,'CPU budget or threshold differs.')
    for(const [i,r] of data.results.entries()){
      const expected=fixture.results[i]
      check(['code','length','group','context','sha256'].every(k=>r[k]===expected[k]),'A structure changed group or position.')
      for(const m of methods){
        const s=r[m]
        check(s&&['complete','partial','failed'].includes(s.status)&&Array.isArray(s.failed)&&Array.isArray(s.runs)&&
          (s.status==='failed'?s.selected===null:Number.isFinite(s.selected))&&
          !s.confidenceGroups?.includes(r.group),'Missing case, invalid result or group leakage.')
      }
    }
  }else{
    check(data.panelHash===fixture.panelHash&&data.rows?.length===fixture.rows.length,'Incompatible complex panel.')
    for(const [i,r] of data.rows.entries()){
      const expected=fixture.rows[i]
      check(['id','group','metric','threshold','method','unit'].every(k=>r[k]===expected[k])&&
        (r.status==='failed'?r.observed===null&&!!r.reason:r.status==='ok'&&Number.isFinite(r.observed)&&r.passed===(r.observed<=r.threshold)),
        'The complex panel includes an invalid or missing result.')
    }
  }
  return data
}
export function recoveryCSV(d){
  const entries=new Map(d.summary.map(r=>[r.code,r]))
  return csv([['panel','pdb','group','partition','chain','site','reference_deg','result_deg','absolute_error_deg','within_30','reason'],
    ...d.rows.map(r=>[d.digest,r.code,entries.get(r.code).group,entries.get(r.code).partition,r.chain,r.site,
      r.target,r.observed,r.error,r.passed,r.reason])])
}
export function panelCSV(kind,d){
  if(kind==='timed')return csv([['panel','installation_check','pdb','group','context','method','cpu_s','selected_A','closest_A',
    'seed_agreement_A','probability_within_2A','training_groups','status','failed_seeds','reason'],
    ...d.results.flatMap(r=>methods.map(m=>[d.panelSha256,d.smoke,r.code,r.group,r.context,m,r[m].cpuSeconds,r[m].selected,
      r[m].closest,r[m].agreement,r[m].confidence,r[m].confidenceGroups?.join(' '),r[m].status,r[m].failed.join(' '),r[m].reason]))])
  return csv([['panel','id','group','method','metric','unit','start','final','threshold','passed','status','reason'],
    ...d.rows.map(r=>[d.panelHash,r.id,r.group,r.method,r.metric,r.unit,r.initial,r.observed,r.threshold,r.passed,r.status,r.reason])])
}
