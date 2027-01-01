import reference from './flex-reference.json' with {type:'json'}
import {csv} from './reports.js'

const kind='analysis_flex_validation'
export const methods=['rigid','reranked','flexible']
const check=x=>{if(!x)throw Error('Incomplete or inconsistent ranking study. Replay the full panel.')}
const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
const valid=x=>Number.isFinite(x)&&x>=0
const preview=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,fields)=>io.compute('request',{kind,...fields})

export function verifyFlex(r){
  check(r?.version===1&&r.panel===reference.panel&&r.rows?.length===6&&/^[a-f0-9]{64}$/.test(r.trialHash))
  check(equal(r.methods,reference.methods)&&equal(r.similarities,reference.similarities))
  r.rows.forEach((c,i)=>{
    const source=reference.rows[i]
    for(const k of ['code','split','seeds','title','group','inputs','aligned','atoms'])check(equal(c[k],source[k]))
    check(valid(c.transfer)&&Math.abs(c.transfer-source.transfer)<.0001&&equal(c.attempts.map(a=>a.seed),source.seeds))
    for(const t of c.attempts){
      if(t.failure){check(typeof t.failure==='string'&&methods.every(m=>!t[m]));continue}
      for(const m of methods){
        const x=t[m],p=x?.picks
        check(x?.sampled===4096&&p?.length>=1&&p.length<=5&&new Set(p.map(k=>k.id)).size===p.length)
        check(x.first===p[0].rmsd&&x.firstId===p[0].id&&x.bestReturned===Math.min(...p.map(v=>v.rmsd)))
        check(x.bestSampled===t.rigid.bestSampled&&x.near===t.rigid.near&&x.bestSampled<=x.bestReturned)
        check(valid(x.bestSampled)&&Number.isInteger(x.bestRank)&&x.bestRank>=1&&x.bestRank<=4096)
        check([x.moved,x.near].every(n=>Number.isInteger(n)&&n>=0&&n<=4096))
        check(p.every((k,j)=>Number.isInteger(k.id)&&k.id>0&&k.id<=4096&&valid(k.rmsd)&&Number.isFinite(k.score)&&(!j||k.score<=p[j-1].score)))
        if(m==='rigid')check(!x.details&&!x.moved)
        else{
          check(Array.isArray(x.details?.moves)&&x.details.moves.length<=3&&[x.details.strain,x.details.minDistance,x.details.clashes].every(valid))
          check(x.details.moves.every(a=>typeof a.residue==='string'&&[15,30,120].includes(Math.abs(a.degrees))&&valid(a.displacement)))
          if(m==='reranked')check(!x.details.moves.length&&!x.moved)
        }
      }
    }
  })
  return r
}
export async function readFlex(io,id){
  if(!id)return verifyFlex(reference)
  if(preview())return verifyFlex(preview().flexFixtures?.jobs.find(x=>x.id===id)?.report)
  return verifyFlex((await request(io,{action:'evaluation',id})).report)
}
export async function queueFlex(io){
  if(preview())throw Error('Queue disabled for isolated checks.')
  return request(io,{action:'submit',params:{protocol:'Four new receptors and two prior controls'},target:'local',receipt:true})
}
export async function listFlex(io){
  if(preview())return preview().flexFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export function flexCSV(report){
  verifyFlex(report)
  const rows=[['complex','split','receptor','ligand','seed','method','rank1_A','closest_retained_A','closest_sample_A','closest_score_rank','near_count','top_id','transfer_A','placements_changed','top_chi1_deg','top_penalty','top_clashes','diagnosis','failure','panel_sha256','predictions_sha256']]
  for(const c of report.rows)for(const a of c.attempts)for(const m of methods){
    const x=a[m],d=x?.details
    rows.push([c.code,c.split,...c.inputs,a.seed,m,x?.first,x?.bestReturned,x?.bestSampled,x?.bestRank,x?.near,x?.firstId,c.transfer,x?.moved,
      d?.moves.map(t=>t.residue+' '+t.degrees).join(' / '),d?.strain,d?.clashes,x?.diagnosis,a.failure,report.panel,report.trialHash])
  }
  return csv(rows)
}
