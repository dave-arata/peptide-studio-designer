import {split,parseAssays} from './assays.js'
import {csv} from './reports.js'

export const kinds=Object.freeze({
  energy:'Residue energy',aggregation:'Aggregation',stability:'Mutation stability',
  binding:'Binding change',pocket:'Pocket match',scaffold:'Scaffold match',recovery:'Pose recovery'
})
const unitList=new Set(['kcal/mol','kJ/mol','cal/mol','J/mol','kcal mol−1','kJ mol−1','nM','pM','µM','uM','μM','mM','M','%','°C','K','°','Å','nm','Å²','Å³','s','min','h','1/s','s^-1','s⁻¹','kDa','mg/mL','mg/ml','mL','a.u.','AU','unitless','fraction','binary','0/1','match','log10','score','ratio','pKd','pKa','pIC50','pH','z-score','ΔΔG'])
const valid=(ok,msg)=>{if(!ok)throw Error(msg)}
const finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e12
const number=(v,field)=>{
  valid(typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(v)&&finite(+v),field+' needs a finite number.')
  return +v
}
const binary=(k,unit)=>k==='pocket'||k==='scaffold'||k==='recovery'||['binary','0/1','match'].includes(unit)
const quality=v=>['pass','fail','unknown'].includes(v)?v:'unknown'
const vector=(v,bin)=>{
  if(v==null)return []
  const a=Array.isArray(v)?v:[v]
  valid(a.length<=200&&a.every(x=>finite(x)&&(!bin||x===0||x===1)),'Check replicate values. A match must be 0 or 1.')
  return a
}
const text=x=>typeof x==='string'&&!!x.trim()&&x.length<=120&&!/[\x00-\x1f]/.test(x)
const columns='case,family,endpoint,kind,unit,split,predicted,baseline,tolerance,confidence,parameters,convergence,status'
const outcomeColumns='case,endpoint,unit,replicate,observed,status'
export const templates={
  predictions:columns+'\nA1,Family A,Pocket review,pocket,binary,test,1,0,0.5,0.85,unknown,unknown,ok\nB1,Family B,Pocket review,pocket,binary,test,1,0,0.5,0.7,unknown,unknown,ok\nC1,Family C,Pocket review,pocket,binary,test,,0,0.5,,unknown,unknown,failed\n',
  observations:outcomeColumns+'\nA1,Pocket review,binary,1,1,ok\nB1,Pocket review,binary,1,0,ok\nC1,Pocket review,binary,1,1,ok\n'
}
function table(raw,header){
  valid(typeof raw==='string'&&new TextEncoder().encode(raw).length<=2e6,'Use a CSV or TSV up to 2 MB.')
  const lines=raw.replace(/^\uFEFF/,'').trim().split(/\r\n?|\n/)
  const delim=lines[0].includes('\t')?'\t':',',names=split(lines[0],delim)
  valid(names.join(',')===header,'Use the matching template with its original column names and order.')
  valid(lines.length>1&&lines.length<=5001,'Supply 1 to 5,000 rows.')
  return lines.slice(1).map((line,i)=>{
    const values=split(line,delim)
    valid(values.length===names.length&&values.every(x=>x.length<=2000&&!/[\x00-\x1f]/.test(x)),'Check row '+(i+2)+' for extra fields or control characters.')
    return Object.fromEntries(names.map((name,j)=>[name,values[j]]))
  })
}
function planned(raw){
  const cases=[],ids=new Set()
  let panel
  for(const row of table(raw,columns)){
    const {family,endpoint,unit,kind,confidence,status,parameters,convergence}=row
    const id=row.case
    valid([id,family,endpoint,unit].every(text)&&Object.hasOwn(kinds,kind),'Use a case, family, endpoint, unit and supported comparison type on every row.')
    valid(!ids.has(id),'Each prediction case must be unique.')
    ids.add(id)
    const tolerance=number(row.tolerance,'Tolerance')
    valid(tolerance>0&&(!binary(kind,unit)||tolerance===.5),'Choose a positive tolerance. For binary matches use 0.5.')
    panel??={kind,endpoint,unit,tolerance}
    valid(panel.kind===kind&&panel.endpoint===endpoint&&panel.unit===unit&&panel.tolerance===tolerance,'Freeze one endpoint, unit, type and tolerance per comparison.')
    valid(['test','development'].includes(row.split),'Split must be test or development.')
    valid(['ok','failed'].includes(status)&&!!row.predicted===(status==='ok'),'Mark each prediction ok or failed. Leave its value empty for a failure.')
    valid([parameters,convergence].every(x=>['pass','fail','unknown'].includes(x)),'For parameters and convergence enter pass, fail or unknown.')
    valid(!confidence||number(confidence,'Confidence')>=0&&+confidence<=1,'Confidence must be a probability from 0 to 1.')
    const predicted=row.predicted?row.predicted.split('|').map(x=>number(x.trim(),'Prediction')):null
    const baseline=row.baseline?number(row.baseline,'Baseline'):null
    for(const v of [predicted,baseline])vector(v,binary(kind,unit))
    valid(!binary(kind,unit)||!predicted||predicted.length===1,'Use one binary prediction per case.')
    cases.push({id,family,split:row.split,predicted,baseline,confidence:confidence?+confidence:null,parameters,convergence})
  }
  return {...panel,cases}
}
const hash=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('')
export async function freezeComparison(raw){
  const {cases,...panel}=planned(raw)
  return {raw,digest:await hash(raw),count:cases.length,...panel}
}

export async function joinComparison(frozen,raw){
  valid(frozen?.digest===await hash(frozen?.raw),'The frozen prediction file has changed.')
  const p=planned(frozen.raw),measurements=new Map()
  const ids=new Map(p.cases.map(c=>[c.id,c]))
  const assay=/\bseries\b/i.test(raw.split(/\r?\n/,1)[0])
  let outcomes
  if(assay){
    const parsed=parseAssays(raw,'')
    valid(parsed.length<=5000&&new Set(parsed.map(row=>row.condition)).size===1&&new Set(parsed.map(row=>row.endpoint)).size===1,
      'Choose one assay condition and endpoint with at most 5,000 rows.')
    p.synthetic=parsed[0].source==='synthetic'
    p.condition=parsed[0].condition
    outcomes=parsed.map(r=>({case:r.series,endpoint:r.endpoint,unit:r.unit,replicate:r.replicate,
      observed:String(r.value),status:r.qualifier||r.limit!=null&&r.value<r.limit?'censored':'ok'}))
  }else outcomes=table(raw,outcomeColumns)
  for(const row of outcomes){
    const {endpoint,unit,replicate,status}=row,id=row.case
    valid([id,endpoint,unit,replicate].every(text)&&['ok','excluded','censored','failed'].includes(status),'Use a case, endpoint, unit, replicate ID and status for every measurement.')
    let m=measurements.get(id)
    if(!m){m={values:[],seen:new Set(),excluded:0};measurements.set(id,m)}
    valid(!m.seen.has(replicate.toLowerCase()),'A measurement replicate ID was repeated in the same case.')
    m.seen.add(replicate.toLowerCase())
    const problem=endpoint!==p.endpoint?'endpoint mismatch':unit!==p.unit?'unit mismatch':status!=='ok'?'measurement '+status:null
    if(problem){
      m.excluded++
      m.issue??=problem
      if(problem==='unit mismatch'&&status==='ok'){
        m.mismatches??=[]
        m.mismatches.push({value:number(row.observed,'Observation'),unit})
      }
      continue
    }
    const x=number(row.observed,'Observation')
    vector(x,binary(p.kind,p.unit))
    m.values.push(x)
  }
  for(const [id,m] of measurements){
    const entry=ids.get(id)??{id,family:'unmatched',unplanned:true}
    Object.assign(entry,{observed:m.values,issue:m.issue,excluded:m.excluded,mismatches:m.mismatches})
    if(entry.unplanned)p.cases.push(entry)
  }
  return {...p,source:(p.condition?'Investigator assay · '+p.condition+' · '+(p.synthetic?'synthetic':'measured')+'. ':'Local outcome table. ')+'Verify assay conditions, independent repeats and measurement provenance.',
    method:'Local predictions and supplied baseline. Unmatched rows remain in the exclusion record.',digest:frozen.digest,local:true}
}

// Two-sided Student t intervals. Conservative lower degrees-of-freedom bin above 30.
const t=[0,12.706,4.303,3.182,2.776,2.571,2.447,2.365,2.306,2.262,2.228,2.201,2.179,2.16,2.145,2.131,2.12,2.11,2.101,2.093,2.086,2.08,2.074,2.069,2.064,2.06,2.056,2.052,2.048,2.045,2.042]
function stats(a,min=-Infinity,max=Infinity){
  const n=a.length,mean=n?a.reduce((s,x)=>s+x,0)/n:null
  if(n<2)return {n,mean,sd:null,ci:null}
  const sd=Math.sqrt(a.reduce((s,x)=>s+(x-mean)**2,0)/(n-1))
  const radius=sd/Math.sqrt(n)*t[Math.min(n-1,30)]
  return {n,mean,sd,ci:[Math.max(min,mean-radius),Math.min(max,mean+radius)]}
}
function mean(values){return stats(values).mean}

// Context for the retrospective examples in comparison-study.json. Match both
// endpoint and source so imported panels never inherit these interpretations.
const examples={
  stability:['Unfolding ΔΔG (variant minus WT)','PMC10626973/',
    'EmCAST · WT 6W2H','Chemical unfolding at 25 °C. Positive ΔΔG indicates stabilization.',
    'The source reports fitting errors from three titrations. Only aggregate values are available here. The variants share a WT and were selected for favorable effects.'],
  energy:['Helix side-chain coupling (i, i+4)','PMC2373962/',
    'Perla · 303 K','Calibrated coupling from circular dichroism at 278 K and pH 5.',
    'The first Perla setting uses two 5° steps. The paper varies fitted helicity to test sensitivity. These ranges do not measure replicate uncertainty. The 1 kcal/mol tolerance exceeds the spread of the three estimates.'],
  aggregation:['Thermal aggregation class','PMC5397608/',
    'Solubis ≥ 100','Thermal stress in WT antibodies. Class 1 means high aggregation.',
    'The score cutoff is illustrative and was applied retrospectively. The source omits antibodies 1 and 6.'],
  binding:['Change in binding Kd vs wild type','PMC5397608/',
    'SPR vs thermophoresis','Cross-assay agreement in ΔKd for one antibody series.',
    'SPR changes use a WT of 4.22 nM. Thermophoresis changes use a WT of 3.7 nM. Both columns come from experiments. No affinity calculation was performed.'],
  pocket:['Pocket center within 4 Å','/recovery-study',
    'Cavity search','The first cavity is compared with the deposited ligand center.',
    'The 4 Å center cutoff measures site location. It cannot establish the strength of a ligand interaction.'],
  scaffold:['Scaffold shape retrieval','/recovery-study',
    'Shape retrieval','Chemical identity provides the reference for the shape match.',
    'The test compares 19 distance quantiles with a 0.5 Å cutoff. Distinct chemical identities can have similar shapes. This control has no activity endpoint.'],
  recovery:['Top pose within 2 Å','/recovery-study',
    'Recovery forecast','A forecast can correctly predict a missed pose.',
    'The class forecast uses development outcomes. The geometry measurement uses the first pose after receptor alignment. Repeat seeds share a complex. Confidence refers to the forecast, without measuring affinity.']
}
function example(p){
  const entry=examples[p.kind]
  if(!p.local&&p.endpoint===entry?.[0]&&typeof p.reference==='string'&&p.reference.endsWith(entry[1])){
    const [,,method,endpoint,scope]=entry
    return {method,endpoint,scope,crossAssay:p.kind==='binding'}
  }
}

export function compare(p){
  valid(Object.hasOwn(kinds,p.kind)&&[p.unit,p.endpoint].every(text)&&Array.isArray(p.cases)&&p.cases.length&&p.cases.length<=10000,'Missing comparison type, units or observations.')
  const bin=binary(p.kind,p.unit),tolerance=bin ? .5 : p.tolerance
  valid(finite(tolerance)&&tolerance>0,'Choose a positive success tolerance.')
  const ids=new Set(),dev=new Set(p.cases.filter(c=>c.split==='development').map(c=>c.family))
  const families=new Map(),context=example(p)
  const rows=p.cases.map((c,i)=>{
    valid(text(c.id)&&!ids.has(c.id)&&text(c.family)&&[undefined,'development','test'].includes(c.split),'Case IDs must be unique, with a named family and valid split.')
    ids.add(c.id)
    const measure=v=>bin?stats(vector(v,true),0,1):stats(vector(v,false))
    const pred=measure(c.predicted),observed=measure(c.observed),base=measure(c.baseline).mean
    valid(c.confidence==null||finite(c.confidence)&&c.confidence>=0&&c.confidence<=1,'Invalid prediction confidence.')
    const development=c.split==='development'
    const missing=context?.crossAssay&&!pred.n?(
      c.reason==='Non-binder by thermophoresis'&&!observed.n?'Non-binder':
      c.reason==='SPR unavailable'?'SPR unavailable':'Assay unavailable'):''
    const code=c.unplanned?'unplanned case':development?'development':dev.has(c.family)?'family overlap':
      c.issue||missing||(!pred.n?'prediction failed':!observed.n?'measurement absent':base==null?'baseline absent':
        bin&&(![0,1].includes(pred.mean)||![0,1].includes(observed.mean))?'disputed reference':'')
    const error=!code?pred.mean-observed.mean:null,baseError=!code?base-observed.mean:null
    const hit=error==null?null:Math.abs(error)<=tolerance
    const binaryOutcome=['aggregation','recovery'].includes(p.kind)?(error>0?'False positive':error<0?'False negative':observed.mean?'True positive':'True negative'):
      (error>0?'False match':error<0?'Missed match':observed.mean?'Match':'Correct negative')
    const result=code||(bin?binaryOutcome:hit?'Within tolerance':'Outside tolerance')
    const row={id:c.id,family:c.family,confidence:c.confidence??null,index:i+1,base,observed,pred,baseError,error,hit,result,code,
      development,unplanned:c.unplanned,excluded:c.excluded||0,mismatches:c.mismatches,parameters:quality(c.parameters),convergence:quality(c.convergence),reason:c.reason}
    if(!code){
      if(!families.has(c.family))families.set(c.family,[])
      families.get(c.family).push(row)
    }
    return row
  })
  const grouped=[...families].map(([family,members])=>{
    const model=mean(members.map(r=>Math.abs(r.error))),baseline=mean(members.map(r=>Math.abs(r.baseError)))
    return {family,n:members.length,model,baseline,gain:baseline-model}
  })
  const tested=rows.filter(r=>!r.code)
  const planned=rows.filter(r=>!r.unplanned&&!r.development)
  const failures=planned.filter(r=>!r.pred.n&&!context?.crossAssay)
  const issues=planned.length-tested.length
  const limit=bin?1:Infinity
  const model=stats(grouped.map(g=>g.model),0,limit),baseline=stats(grouped.map(g=>g.baseline),0,limit),gain=stats(grouped.map(g=>g.gain),-limit,limit)
  const calibrated=tested.filter(r=>r.confidence!=null)
  const bins=[0,.25,.5,.75].map(low=>{
    const group=calibrated.filter(r=>r.confidence>=low&&(low===.75||r.confidence<low+.25))
    return {low,n:group.length,predicted:mean(group.map(r=>r.confidence)),actual:mean(group.map(r=>+r.hit))}
  })
  const brier=mean(calibrated.map(r=>(r.confidence-Number(r.hit))**2))
  const holds=[]
  if(!planned.length||!tested.length)holds.push('No comparable held-out cases.')
  if(!unitList.has(p.unit))holds.push('Unit is outside the supported export list.')
  if(grouped.length<5)holds.push('Fewer than five measured families.')
  if(issues||rows.some(r=>r.unplanned))holds.push('Failed, unmatched or excluded cases remain.')
  if(!gain.ci||gain.ci[0]<=0)holds.push('The 95% interval does not establish improvement over baseline.')
  if(!bin&&tested.some(r=>r.observed.n<2))holds.push('Some outcomes lack independent repeats.')
  if(bin&&![0,1].every(x=>tested.some(r=>r.observed.mean===x)))holds.push('Both positive and negative controls are required.')
  if(p.kind==='recovery'&&!p.local)holds.push('Previously examined complexes cannot establish accuracy on new structures.')
  if(context?.crossAssay){
    holds.push('Cross-assay agreement cannot validate a simulated affinity.')
  }else if(['energy','stability','binding'].includes(p.kind)){
    if(tested.some(r=>r.parameters!=='pass'))holds.push('Parameter checks are incomplete or failed.')
    if(tested.some(r=>r.convergence!=='pass'||r.pred.n<2))holds.push('Convergence or model repeats are unverified.')
  }
  if(calibrated.length!==tested.length||!calibrated.length||!calibrated.some(r=>r.hit)||!calibrated.some(r=>!r.hit))
    holds.push('Calibration needs confidence on successes and misses.')
  if(brier!=null&&brier>=.25)holds.push('Confidence did not beat a constant 50% forecast.')
  if(p.synthetic||!p.local)holds.push(p.synthetic?'Synthetic demonstration only.':'Reference data are for evaluation only.')
  return {panel:p,context,bin,tolerance,rows,grouped,planned:planned.length,usable:tested.length,failures:failures.length,
    model,baseline,gain,brier,bins,calibrated:calibrated.length,holds,eligible:!holds.length,
    falseMatches:tested.filter(r=>r.error>0).length,missed:tested.filter(r=>r.error<0).length,hits:tested.filter(r=>r.hit).length}
}

// Counts below describe supplied values, never inferred independent repeats.
// Keep successful forecasts distinct from successful pose recoveries.
export function evidenceInventory(panels){
  return panels.map((p,index)=>{
    const r=compare(p)
    const tested=r.rows.filter(x=>!x.code)
    const hasEnergy=['energy','stability','binding'].includes(p.kind)&&!r.context?.crossAssay
    const supplied=key=>hasEnergy?{
      pass:tested.filter(x=>x[key]==='pass').length,
      fail:tested.filter(x=>x[key]==='fail').length,
      unknown:tested.filter(x=>x[key]==='unknown').length
    }:null
    return {
      index,kind:p.kind,unit:p.unit,local:!!p.local,synthetic:!!p.synthetic,context:r.context,
      source:p.synthetic?'Synthetic':p.local?'Local':'Reference',
      planned:r.planned,usable:r.usable,families:r.grouped.length,development:r.rows.filter(x=>x.development).length,
      unplanned:r.rows.filter(x=>x.unplanned).length,failures:r.failures,
      nonbinders:r.rows.filter(x=>x.code==='Non-binder').length,missingSPR:r.rows.filter(x=>x.code==='SPR unavailable').length,
      metric:r.bin?'Mismatch rate':'Mean absolute error',model:r.model.mean,baseline:r.baseline.mean,
      hits:r.hits,recovered:p.kind==='recovery'&&r.bin?tested.filter(x=>x.observed.mean===1).length:null,
      forecasts:r.calibrated,brier:r.brier,parameters:supplied('parameters'),convergence:supplied('convergence'),
      repeatedPredictions:tested.filter(x=>x.pred.n>=2).length,repeatedOutcomes:tested.filter(x=>x.observed.n>=2).length,
      holds:r.holds
    }
  })
}

export function inventoryCSV(panels){
  const fields=['panel_alias','comparison','source','unit','planned','compared','families','development','unplanned',
    'predictions_failed','non_binders','spr_unavailable','metric','comparison_error','baseline_error','within_tolerance_or_correct',
    'poses_recovered','confidence_count','brier','repeated_prediction_cases','repeated_observation_cases',
    'parameter_flags_pass','parameter_flags_fail','parameter_flags_unknown','convergence_flags_pass','convergence_flags_fail',
    'convergence_flags_unknown','review_gate','holds']
  const flags=s=>[s?.pass,s?.fail,s?.unknown]
  return csv([fields,...evidenceInventory(panels).map(x=>[
    'P'+(x.index+1),kinds[x.kind],x.source,unitList.has(x.unit)?x.unit:'unit withheld',x.planned,x.usable,x.families,
    x.development,x.unplanned,x.failures,x.nonbinders,x.missingSPR,x.metric,x.model,x.baseline,x.hits,x.recovered,x.forecasts,x.brier,
    x.repeatedPredictions,x.repeatedOutcomes,...flags(x.parameters),...flags(x.convergence),
    x.holds.length?'blocked':'review required',x.holds.join(' ')
  ])])
}

// Export built-in terms and numbers only. No case IDs, hashes, free text, filenames or chart fields.
export function comparisonCSV(report,reviewed=false){
  const {panel:p,rows,gain,model,baseline,brier,holds}=report
  const families=new Map()
  const unit=unitList.has(p.unit)?p.unit:'unit withheld'
  const state=holds.length?'blocked':reviewed?'reviewed':'review required'
  const columns=['case_alias','family_alias','comparison','unit','split','observation_mean','observation_n','observation_sd',
    'observation_ci95_lower','observation_ci95_upper','prediction','prediction_n','prediction_sd','prediction_ci95_lower',
    'prediction_ci95_upper','baseline','signed_error','baseline_error','outcome','excluded_replicates',
    'confidence','tolerance','parameters','convergence','family_count','family_mae','baseline_mae','baseline_minus_model_mae',
    'gain_ci95_lower','gain_ci95_upper','model_mae_ci95_lower','model_mae_ci95_upper','baseline_mae_ci95_lower','baseline_mae_ci95_upper',
    'brier','planned','comparable','predictions_failed','review','holds']
  const interval=a=>a.ci||[null,null]
  const data=rows.map(r=>{
    if(!families.has(r.family))families.set(r.family,'F'+(families.size+1))
    return ['C'+r.index,r.unplanned?'':families.get(r.family),kinds[p.kind],unit,r.unplanned?'unplanned':r.development?'development':p.cases[r.index-1].split==='test'?'test':'reference',
      r.observed.mean,r.observed.n,r.observed.sd,...interval(r.observed),r.pred.mean,r.pred.n,r.pred.sd,...interval(r.pred),r.base,r.error,
      r.baseError,r.result,r.excluded,r.confidence,report.tolerance,r.parameters,r.convergence,model.n,
      model.mean,baseline.mean,gain.mean,...interval(gain),...interval(model),...interval(baseline),brier,report.planned,report.usable,report.failures,state,holds.join(' ')]
  })
  return csv([columns,...data])
}
