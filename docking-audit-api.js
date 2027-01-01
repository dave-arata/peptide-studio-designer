import reference from './docking-audit-reference.json' with {type:'json'}
import original from './recovery-reference.json' with {type:'json'}
import {csv} from './reports.js'

const kind='analysis_docking_audit'
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,data)=>io.compute('request',{kind,...data})
const check=ok=>{if(!ok)throw Error('Incomplete or inconsistent audit. Replay the frozen seven-complex panel.')}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const distance=x=>Number.isFinite(x)&&x>=0
const count=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi
export function verifyAudit(r){
  check(r?.version===1&&r.panelHash===original.panelHash&&r.method===reference.method&&
    /^[0-9a-f]{64}$/.test(r.trialHash)&&r.threshold===2&&eq(r.seeds,original.seeds)&&r.rows?.length===7)
  r.rows.forEach((c,i)=>{
    const prev=original.rows[i]
    for(const field of ['code','title','track','inputs','split','group','transfer'])check(eq(c[field],prev[field]))
    check(eq(c.attempts.map(a=>a.seed),r.seeds))
    const ligand=c.track==='ligand'
    if(ligand){
      const p=c.pocket
      check(count(p.proposals,0,5)&&p.distances.length===p.proposals&&p.distances.every(distance)&&
        p.distance===(p.distances[0]??null)&&p.best===(p.proposals?Math.min(...p.distances):null)&&
        p.hits===p.distances.filter(v=>v<=4).length&&distance(p.boxOffset))
      const probe=p.control
      check(distance(probe?.minDistance)&&distance(probe.anchorShift)&&Number.isFinite(probe.referenceScore)&&
        Number.isInteger(probe.clashes)&&probe.clashes>=0&&probe.ranks.length===3&&probe.ranks.every(n=>n===null||count(n,1,513)))
    }else check(c.pocket===null)
    c.attempts.forEach((a,j)=>{
      for(const name of ['original','revised']){
        const t=a[name],old=name==='original'
        if(t.reason){check(typeof t.reason==='string'&&!t.picks);continue}
        const n=original.samples[c.track]*(old?1:8)
        check(t.sampled===n&&count(t.near,0,n)&&count(t.bestRank,1,n)&&count(t.bestId,1,n)&&count(t.initialNear,0,n))
        check([t.bestSampled,t.initialBest,t.bestReturned,t.first].every(distance)&&
          t.bestSampled<=t.bestReturned&&t.bestReturned<=t.first&&(t.near>0)===(t.bestSampled<=2))
        check(t.picks.length>0&&t.picks.length<=5&&new Set(t.picks.map(x=>x.id)).size===t.picks.length)
        check(t.first===t.picks[0].rmsd&&t.firstId===t.picks[0].id&&t.bestReturned===Math.min(...t.picks.map(x=>x.rmsd)))
        t.picks.forEach((p,k)=>check(count(p.id,1,n)&&distance(p.rmsd)&&Number.isFinite(p.score)&&(!k||p.score<=t.picks[k-1].score+1e-7)))
        if(old)check(eq(t.picks.map(x=>[x.id,x.rmsd]),prev.attempts[j].poses.map(x=>[x.representative,x.rmsd])))
      }
    })
  })
  return r
}
export async function listAudits(io){
  if(proof())return proof().auditFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export async function queueAudit(io){
  if(proof())throw Error('Queue disabled in isolated preview.')
  return request(io,{action:'submit',params:{protocol:'Replay all seven complexes'},target:'local',receipt:true})
}
export async function readAudit(io,id){
  let r=reference
  if(proof())r=id?proof().auditFixtures?.jobs.find(j=>j.id===id)?.report:proof().auditFixtures?.report??reference
  else if(id)r=(await request(io,{action:'evaluation',id})).report
  return verifyAudit(r)
}
export function auditCSV(report){
  verifyAudit(report)
  const rows=[['complex','track','split','seed','method','sampled','starts_within_2A','endpoints_within_2A',
    'top_A','best_returned_A','best_sample_A','best_sample_id','best_score_rank','initial_best_A','result','failure',
    'retained_ids','retained_rmsd_A','pocket_errors_A','max_site_offset_A','probe_clashes','probe_min_A','probe_reference_score','probe_rank_vs_original','anchor_shift_A','warnings','panel_sha256','trials_sha256']]
  for(const r of report.rows)for(const a of r.attempts)for(const method of ['original','revised']){
    const t=a[method]
    rows.push([r.code,r.track,r.split,a.seed,method,t.sampled,t.initialNear,t.near,t.first,t.bestReturned,t.bestSampled,
      t.bestId,t.bestRank,t.initialBest,t.diagnosis,t.reason,t.picks?.map(x=>x.id).join(' '),t.picks?.map(x=>x.rmsd).join(' '),
      r.pocket?.distances.join(' '),r.pocket?.boxOffset,r.pocket?.control.clashes,r.pocket?.control.minDistance,
      r.pocket?.control.referenceScore,r.pocket?.control.ranks[report.seeds.indexOf(a.seed)],r.pocket?.control.anchorShift,t.warnings?.join(' '),report.panelHash,report.trialHash])
  }
  return csv(rows)
}
