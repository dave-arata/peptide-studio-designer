import {hashText} from './observation-link.js'
import {csv} from './reports.js'

const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const check=(ok,why)=>{if(!ok)throw Error(why)}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(v)
const arms=['plain','potentials']
export const paired='With and without potentials'
export const rules={
  population:'One standard protein chain and one small molecule per target',
  method:'Direct Boltz-2, single sequence, no MSA or templates',
  arms,samples:1,cutoff:2,alignment:'All receptor Cα',
  endpoint:'Symmetry-aware heavy-atom ligand RMSD ≤ 2 Å after whole-chain Cα alignment',
  count:'Earliest matching Scheduler submission per held-out case. No replacement by retries.',
  missing:'Missing, unfinished, invalid and failed arms count as no recovery. Interim while tasks are outstanding.',
  uncertainty:'Marginal Wilson 95% intervals by target. Paired changes are descriptive.',
  overlap:'Exact sequence, ligand, non-empty Murcko framework, user-assigned family and chemical series. Training exposure is declared, never inferred.'
}
export const exposure=['Unknown','Possible','No overlap identified','Known overlap']
export function checkedCase(info){
  const e=info?.evaluation,r=info?.referenceInputs
  check(e&&digest(e.inputSha256),'Use Check inputs in Predict complex with an updated Scheduler.')
  check(!info.warnings?.length,'Resolve the ligand warnings first or record a preflight exclusion.')
  check(info.scaffoldSha256!=='unavailable','Scaffold identity is unavailable. Review the ligand first.')
  return {input:e.inputSha256,sequence:info.sequenceSha256,ligand:info.smilesSha256,
    scaffold:info.scaffoldSha256,proteinRef:r?.proteinSha256||'',ligandRef:r?.ligandSha256||'',
    release:e.release,weights:e.weights,runner:e.runner,rdkit:info.rdkit}
}

export function entry({code,family,series,role,training,reason},input){
  check(id(code),'Give the case a short ID using letters, digits, dots, hyphens or underscores.')
  check(['Development','Held out','Excluded'].includes(role),'Choose a split.')
  check(typeof reason==='string'&&reason.length<=180&&!/[\u0000-\u001f]/.test(reason),'Use a one-line note up to 180 characters.')
  if(role==='Excluded'){
    check(reason.trim(),'Record why this case was excluded before scoring.')
    return {code,role,reason}
  }
  check(id(family)&&id(series),'Assign a protein family and a chemical series using short IDs.')
  check(exposure.includes(training),'Record the training-overlap assessment.')
  check(training!=='Known overlap'||role==='Development','Keep known training overlaps in development or exclude them.')
  check(training==='Unknown'||reason.trim(),'Record the source of the training-overlap assessment.')
  check(input&&[input.input,input.sequence,input.ligand,input.runner,input.weights].every(digest)
    &&(digest(input.scaffold)||input.scaffold==='acyclic')&&id(input.release)&&id(input.rdkit),'Check the protein and ligand in Predict complex first.')
  check([input.proteinRef,input.ligandRef].every(digest)||
    (role==='Development'&&input.proteinRef===''&&input.ligandRef===''),'A held-out case needs both checked experimental reference files.')
  const {input:receipt,sequence,ligand,scaffold,proteinRef,ligandRef,release,weights,runner,rdkit}=input
  return {code,role,family,series,training,reason,key:{input:receipt,sequence,ligand,scaffold,proteinRef,ligandRef,release,weights,runner,rdkit}}
}
export function checkCases(rows,freeze=false){
  check(Array.isArray(rows)&&rows.length<=32,'Use at most 32 rows per plan.')
  const cases=rows.map(r=>entry(r,r.key))
  const active=cases.filter(r=>r.key)
  for(const [i,c] of cases.entries()){
    for(const d of cases.slice(0,i)){
      check(d.code.toUpperCase()!==c.code.toUpperCase(),'Duplicate case ID '+c.code+'.')
      if(!c.key||!d.key)continue
      check(['release','runner','weights','rdkit'].every(k=>c.key[k]===d.key[k]),'Plan cases must use the same software and weights.')
      if(c.role==='Development'&&d.role==='Development')continue
      const fields=['family','series'].filter(k=>c[k].toLowerCase()===d[k].toLowerCase())
      for(const k of ['sequence','ligand','scaffold','proteinRef','ligandRef'])
        if(digest(c.key[k])&&c.key[k]===d.key[k])fields.push(k)
      check(!fields.length,c.code+' overlaps '+d.code+' ('+fields.join(', ')+'). Change the split or exclude a case before freezing.')
    }
  }
  if(freeze)check(['Development','Held out'].every(role=>active.some(c=>c.role===role)),
    'Include at least one development record and one separate held-out target.')
  return cases
}
export async function freezePlan({rows,seed,platform,scope},created=Date.now()){
  check(Number.isInteger(seed)&&seed>0&&seed<=2147483647,'Choose a positive seed up to 2147483647.')
  check(['CPU','CUDA'].includes(platform),'Choose local CPU or CUDA.')
  check(typeof scope==='string'&&scope.trim().length>=8&&scope.length<=240&&!/[\u0000-\u001f]/.test(scope),'Record the population, source and inclusion criteria in 8–240 characters.')
  check(Number.isSafeInteger(created)&&created>0&&created<=Date.now()+1000,'Invalid local freeze time.')
  const protocol={format:'peptide-studio-paired-plan/1',created,scope,seed,platform,rules,rows:checkCases(rows,true)}
  return {protocol,sha256:await hashText(JSON.stringify(protocol))}
}
export async function restorePlan(text){
  check(typeof text==='string'&&text.length<=150000,'Select a small Peptide Studio evaluation plan.')
  const old=JSON.parse(text)
  const p=await freezePlan(old.protocol,old.protocol.created)
  check(digest(old.sha256)&&old.sha256===p.sha256&&eq(old,p),'Plan checksum or protocol changed. Reopen the original file.')
  return p
}
export function keyFor(plan,row){
  const i=plan.protocol.rows.indexOf(row)
  check(i>=0&&row.role==='Held out','Choose a held-out case from this plan.')
  return plan.sha256+'.'+String(i+1).padStart(2,'0')+'.'+row.key.input
}
export function taskFor(plan,row,checked,info){
  check(eq(checkedCase(info),row.key)&&checked?.sequence===info.sequence&&checked.smiles===info.smiles&&
    checked.referenceProtein&&checked.referenceLigand,'Check the exact sequence, ligand and both references for this row again.')
  const {platform,seed}=plan.protocol
  return {study:'Predict complex',platform,seed,samples:1,physics:paired,planKey:keyFor(plan,row),
    sequence:checked.sequence,chain:checked.chain||'',smiles:checked.smiles,
    referenceProtein:checked.referenceProtein,referenceLigand:checked.referenceLigand}
}
// Build a replacement only after every active row passes the same Scheduler
// preflight as an individual prediction. No submission or inference here.
export async function preparePanel(panel,preview,plan=null,progress=()=>{}){
  check(panel&&Array.isArray(panel.rows)&&panel.rows.length>0&&panel.rows.length<=32&&digest(panel.sha256),'Invalid reference panel.')
  const rows=[],inputs=new Map()
  const total=panel.rows.filter(r=>r.role!=='Excluded').length
  let index=0
  for(const {checked,...item} of panel.rows){
    if(item.role==='Excluded'){rows.push(entry(item));continue}
    try{
      progress(item.code,++index,total)
      const info=await preview(checked)
      const row=entry(item,checkedCase(info))
      check(info.sequence===checked.sequence.replace(/\s+/g,'').toUpperCase()&&info.smiles&&
        !!checked.referenceProtein===!!row.key.proteinRef&&!!checked.referenceLigand===!!row.key.ligandRef,
        'The checked sequence or reference pair differs from the panel.')
      rows.push(row)
      if(row.role==='Held out')inputs.set(row.code,{checked:{...checked,sequence:info.sequence,smiles:info.smiles},info})
    }catch(e){throw Error(item.code+' · '+e.message)}
  }
  const cases=checkCases(rows,true)
  if(plan){
    const registered=(await restorePlan(JSON.stringify(plan))).protocol.rows
    check(eq(registered,cases),'This panel does not match the frozen register. Check case order, sources, software versions and exclusions.')
    for(const row of plan.protocol.rows)if(row.role==='Held out'){
      const rec=inputs.get(row.code)
      taskFor(plan,row,rec.checked,rec.info)
    }
  }
  return {rows:cases,inputs,scope:panel.scope,name:panel.name,sha256:panel.sha256}
}
const finite=x=>Number.isFinite(x)&&x>=0
const count=x=>finite(x)&&Number.isInteger(x)
const miss=reason=>({status:reason,hit:false})
function measure(model,tag,report){
  if(!model)return miss(report.issues?.[tag]||'Missing prediction')
  const r=model.reference
  if(!digest(model.sha256)||model.tag!==tag||model.sha256!==report.records?.[tag]||model.units!=='angstrom'||
    !r||r.alignment!==rules.alignment||r.cutoff!==rules.cutoff||!finite(r.rmsd)||!finite(r.fit)||
    r.recovered!==(r.rmsd<=rules.cutoff)||![r.contacts,r.retained,r.transferClashes,model.clashes].every(count)||
    !r.contacts||r.retained>r.contacts)return miss('Invalid model or measurement')
  return {hit:r.recovered,rmsd:r.rmsd,status:r.recovered?'Recovered':'Missed',fit:r.fit,contacts:r.contacts,
    retained:r.retained,clashes:model.clashes,transferClashes:r.transferClashes,model:model.sha256}
}
function score(plan,row,job,receipt){
  const p=plan.protocol,k=row.key,r=receipt?.report,d=r?.direct
  check(receipt?.id===job.id&&digest(receipt.sha256)&&r?.planKey===keyFor(plan,row)&&
    r.study==='Predict complex'&&r.engine==='Boltz-2'&&r.platform===p.platform&&r.seed===p.seed&&r.samples===1&&
    eq(r.arms,arms)&&r.physics===paired&&r.alignment==='Single sequence, no MSA or templates'&&
    r.release===k.release&&r.expectedWeightsSha256===k.weights&&r.runnerSha256===k.runner&&
    d?.rdkit===k.rdkit&&d.sequenceSha256===k.sequence&&d.smilesSha256===k.ligand&&d.scaffoldSha256===k.scaffold&&
    [r.referenceInputs,d.referenceInputs].every(v=>v?.proteinSha256===k.proteinRef&&v.ligandSha256===k.ligandRef),
    'Report differs from the frozen inputs or method.')
  const results=Object.fromEntries(arms.map(a=>{
    const v=measure(d.models?.[a],'complex_'+a,r),observed=r.resources?.[a]
    if(finite(observed?.seconds))v.seconds=observed.seconds
    if(count(observed?.peakRSSBytes))v.peakRSSBytes=observed.peakRSSBytes
    if(count(observed?.cudaAllocatedBytes))v.cudaAllocatedBytes=observed.cudaAllocatedBytes
    return [a,v]
  }))
  return {report:receipt.sha256,seconds:finite(r.elapsedSeconds)?r.elapsedSeconds:null,...results}
}
export function interval(hits,total){
  check(count(hits)&&count(total)&&total&&total>=hits,'Invalid recovery denominator.')
  const z=1.959963984540054,p=hits/total,q=z*z/total
  const half=z*Math.sqrt((p*(1-p)+q/4)/total)/(1+q),center=(p+q/2)/(1+q)
  return [Math.max(0,center-half),Math.min(1,center+half)]
}
export async function audit(plan,read){
  const locked=await restorePlan(JSON.stringify(plan))
  const {jobs}=await read({plan:locked.sha256})
  check(Array.isArray(jobs)&&jobs.length<=512&&jobs.every(j=>digest(j?.key?.split('.')[0])&&
    /^[a-f0-9]{32}$/.test(j.id)&&finite(j.created)&&typeof j.state==='string'),'Invalid Scheduler history.')
  const held=locked.protocol.rows.filter(r=>r.role==='Held out')
  const registered=new Set(held.map(r=>keyFor(locked,r)))
  check(new Set(jobs.map(j=>j.id)).size===jobs.length&&jobs.every(j=>registered.has(j.key)),
    'Scheduler history includes a duplicate or a task outside the frozen register. Review the original queue.')
  const rows=[]
  for(const row of held){
    const key=keyFor(locked,row)
    const attempts=jobs.filter(j=>j.key===key).sort((a,b)=>a.created-b.created)
    const job=attempts[0],state=job?.state||'Not submitted'
    const data={code:row.code,training:row.training,state,attempts,id:job?.id||'',plain:miss(state),potentials:miss(state)}
    if(state==='Complete'){
      try{
        check(job.created*1000>=locked.protocol.created,'Task predates the frozen plan.')
        Object.assign(data,score(locked,row,job,await read({id:job.id})))
      }catch(e){
        data.state='Unverified'
        data.plain=miss(e.message)
        data.potentials=miss(e.message)
      }
    }
    rows.push(data)
  }
  return {sha256:locked.sha256,...recount(rows),rows}
}
export function recount(rows){
  const stats={}
  for(const a of arms){
    const hits=rows.filter(r=>r[a].hit).length
    stats[a]={hits,n:rows.length,interval:interval(hits,rows.length)}
  }
  const gained=rows.filter(r=>!r.plain.hit&&r.potentials.hit).length
  const lost=rows.filter(r=>r.plain.hit&&!r.potentials.hit).length
  const pending=rows.filter(r=>!['Complete','Failed','Cancelled','Canceled','Interrupted','Unverified'].includes(r.state)).length
  return {stats,gained,lost,pending}
}
export function auditCSV(plan,result){
  check(result.sha256===plan.sha256,'The plan changed. Refresh the results.')
  const out=[['plan_sha256','case','split','training_overlap','note','setting','job','state','result','recovered','rmsd_A',
    'receptor_fit_A','contacts_retained','contacts','clashes','transfer_clashes','paired_seconds','arm_seconds','peak_process_rss_bytes','peak_torch_cuda_allocated_bytes','report_sha256','model_sha256','later_attempts_excluded']]
  for(const r of plan.protocol.rows){
    const row=result.rows.find(x=>x.code===r.code)
    const base=[plan.sha256,r.code,r.role,r.training,r.reason]
    if(!row){out.push(base.concat(Array(18).fill('')));continue}
    for(const arm of arms){
      const v=row[arm]
      out.push([...base,arm,row.id,row.state,v.status,Number(v.hit),v.rmsd,v.fit,v.retained,v.contacts,v.clashes,v.transferClashes,
        row.seconds,v.seconds,v.peakRSSBytes,v.cudaAllocatedBytes,row.report,v.model,row.attempts.slice(1).map(a=>a.id+' '+a.state).join(' | ')])
    }
  }
  return csv(out)
}
