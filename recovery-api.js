import reference from './recovery-reference.json' with {type:'json'}
import {csv} from './reports.js'

const kind='analysis_blind_recovery'
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,data)=>io.compute('request',{kind,...data})
const check=b=>{if(!b)throw Error('The recovery report is incomplete or inconsistent with the frozen panel.')}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const positive=v=>Number.isFinite(v)&&v>=0

export function verifyRecovery(r){
  check(r?.version===1&&r.panelHash==='f698c797618973be15ad8a2fb91a5da1fb6fbf3114cf5367dcb0934c73ba5587'&&/^[0-9a-f]{64}$/.test(r.predictionHash)&&r.threshold===2&&
    eq(r.seeds,[127,331,557])&&r.samples?.antibody===64&&r.samples?.ligand===512&&r.rows?.length===7)
  const groups=new Map()
  for(const [i,c] of r.rows.entries()){
    const spec=reference.rows[i]
    for(const key of ['code','title','group','inputs','track','split'])check(eq(c[key],spec[key]))
    for(const k of [c.code,c.group,...c.inputs]){
      check(!groups.has(k)||groups.get(k)===c.split)
      groups.set(k,c.split)
    }
    check(c.reason?c.transfer==null:positive(c.transfer))
    check(eq(c.attempts.map(a=>a.seed),r.seeds))
    let hits=0,failed=0,best=null
    for(const a of c.attempts){
      if(a.reason){
        check(!a.poses.length&&!a.unassigned.length)
        failed++
        continue
      }
      check(!c.reason&&a.poses.length>=1&&a.poses.length<=5)
      const ids=[...a.unassigned]
      let last=Infinity
      for(const p of a.poses){
        check(positive(p.rmsd)&&Number.isFinite(p.score)&&p.score<=last+1e-7)
        last=p.score
        check(p.members.length===p.population&&p.members.includes(p.representative))
        ids.push(...p.members)
        best=best==null?p.rmsd:Math.min(best,p.rmsd)
      }
      check(ids.length===r.samples[c.track]&&ids.sort((x,y)=>x-y).every((v,k)=>v===k+1))
      if(a.poses[0].rmsd<=r.threshold)hits++
    }
    const s=c.summary,n=c.attempts.length,z=1.959963984540054,f=hits/n
    const mid=(f+z*z/(2*n))/(1+z*z/n),radius=z*Math.sqrt(f*(1-f)/n+z*z/(4*n*n))/(1+z*z/n)
    check(s.failed===failed&&s.planned===n&&s.hits===hits&&s.best===best&&s.interval?.length===2&&
      [mid-radius,mid+radius].every((v,i)=>positive(s.interval[i])&&Math.abs(v-s.interval[i])<1e-6))
  }
  return r
}

export async function listRecovery(io){
  if(proof())return proof().recoveryFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export async function queueRecovery(io){
  if(proof())throw Error('Queue disabled in preview.')
  return request(io,{action:'submit',params:{protocol:'Frozen unbound panel'},target:'local',receipt:true})
}
export async function readRecovery(io,id){
  let report=reference
  if(proof())report=id?proof().recoveryFixtures?.jobs.find(j=>j.id===id)?.report:proof().recoveryFixtures?.report??reference
  else if(id)report=(await request(io,{action:'evaluation',id})).report
  return verifyRecovery(report)
}
export function recoveryCSV(report){
  verifyRecovery(report)
  const rows=[['complex','track','split','group','unbound_inputs','seed','rank','rmsd_A','score','representative',
    'population','members','unassigned','failure','transfer_control_A','fixed_sites','measured_sites',
    'top1_hits','planned','failed','wilson_low','wilson_high','panel_sha256','prediction_sha256']]
  for(const c of report.rows)for(const a of c.attempts){
    const s=c.summary
    for(let i=0;i<Math.max(1,a.poses.length);i++){
      const p=a.poses[i]
      rows.push([c.code,c.track,c.split,c.group,c.inputs.join(' '),a.seed,p?i+1:null,p?.rmsd,p?.score,
        p?.representative,p?.population,p?.members.join(' '),a.unassigned.join(' '),a.reason||c.reason,
        c.transfer,c.fixed,c.mobile,s.hits,s.planned,s.failed,...s.interval,report.panelHash,report.predictionHash])
    }
  }
  return csv(rows)
}
