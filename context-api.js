import bundled from './context-reference.json' with {type:'json'}
import {csv} from './reports.js'

const kind='analysis_context_study'
export const methods=['vina','vinardo','consensus']
export const pools=['apo','mixed']
const check=ok=>{if(!ok)throw Error('Incomplete or inconsistent receptor comparison. Run the complete study again.')}
const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
const keys=(x,y)=>x&&same(Object.keys(x).sort(),[...y].sort())
const hash=s=>/^[0-9a-f]{64}$/.test(s)
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,data)=>io.compute('request',{kind,...data})
const ok=x=>Number.isFinite(x)&&x>=0
function rerank(data,method){
  const order=(x,key)=>data.filter(z=>z[key]<x[key]).length
  const rank=x=>order(x,'vina')+order(x,'vinardo')
  return [...data].sort((a,b)=>(method==='consensus'?
    Number(b.valid)-Number(a.valid)||rank(a)-rank(b)||a.vina-b.vina:
    a[method]-b[method])||(a.key<b.key?-1:a.key>b.key?1:0)).map(p=>p.key)
}
export function verifyContext(r){
  check(r?.version===1&&r.panel===bundled.panel&&hash(r.trialHash)&&r.rows?.length===5&&
    same(r.methods,bundled.methods)&&same(r.similarities,bundled.similarities)&&r.versions?.vina?.startsWith('AutoDock Vina v1.2.7'))
  for(const [i,c] of r.rows.entries()){
    const expected=bundled.rows[i],multi=c.code==='3TCT'
    for(const k of ['code','title','chain','inputs','aligned','group','atoms'])check(same(c[k],expected[k]))
    check(same(c.attempts.map(t=>t.seed),[149,401,613]))
    for(const t of c.attempts){
      const all=new Map(),runs=t.searches,ligands=new Set()
      check(keys(runs,multi?['primary','repeat','alternate','single']:['primary','repeat','alternate']))
      for(const [key,s] of Object.entries(runs)){
        check(Array.isArray(s.poses)&&typeof s.failure==='string'&&s.seed===t.seed+(['repeat','alternate'].includes(key)?100003:0))
        if(s.failure){check(!s.poses.length);continue}
        check(s.poses.length>0&&s.poses.length<=10&&hash(s.ligandHash)&&hash(s.receptorHash)&&Array.isArray(s.fallback))
        check(same(s.chains,multi&&key!=='single'?['A','B','C','D']:['A']))
        ligands.add(s.ligandHash)
        for(const [j,p] of s.poses.entries()){
          check(p.id===j+1&&p.key===key+'-'+p.id&&p.origin===key&&p.chains.every(x=>s.chains.includes(x)))
          check(Number.isFinite(p.vina)&&Number.isFinite(p.vinardo)&&[p.named,p.symmetry,p.either,p.distortion].every(ok))
          check(p.either<=p.symmetry&&p.symmetry<=p.named&&(multi||p.either===p.symmetry))
          check([p.clashes,p.internal,p.inversions].every(v=>Number.isSafeInteger(v)&&v>=0))
          check(p.valid===(p.clashes+p.internal+p.inversions===0&&p.distortion<=.1))
          all.set(p.key,p)
        }
      }
      check(ligands.size<=1&&keys(t.pools,pools)&&keys(t.orders,pools))
      if(!runs.primary.failure&&!runs.repeat.failure)check(runs.primary.receptorHash===runs.repeat.receptorHash)
      for(const pool of pools){
        const second=pool==='apo'?'repeat':'alternate',ids=t.pools[pool]
        check(Array.isArray(ids)&&ids.length===new Set(ids).size&&keys(t.orders[pool],methods))
        check(runs.primary.failure||runs[second].failure?!ids.length:ids[0]==='primary-1')
        const data=ids.map(id=>all.get(id))
        check(data.every(p=>p&&(p.origin===second||p.origin==='primary')))
        for(const k of methods)check(same(t.orders[pool][k],rerank(data,k)))
      }
    }
  }
  return r
}
export const canOverlay=r=>!!r&&r.trialHash===bundled.trialHash&&r.panel===bundled.panel
export async function readContext(io,id){
  if(!id)return verifyContext(bundled)
  if(proof())return verifyContext(proof().contextFixtures?.jobs.find(j=>j.id===id)?.report)
  return verifyContext((await request(io,{action:'evaluation',id})).report)
}
export async function listContext(io){
  if(proof())return proof().contextFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export function queueContext(io){
  if(proof())throw Error('Queue disabled for isolated checks.')
  return request(io,{action:'submit',params:{protocol:'Paired receptor structures'},target:'local',receipt:true})
}

// Exact percentile bootstrap over the 5^5 ordered resamples of whole proteins.
// A collapsed interval at zero is not evidence of zero population probability.
function interval(rates){
  const samples=[]
  function draw(n,total){
    if(!n)samples.push(100*total/rates.length)
    else for(const rate of rates)draw(n-1,total+rate)
  }
  draw(rates.length,0)
  samples.sort((a,b)=>a-b)
  return [.025,.975].map(q=>samples[Math.floor(q*(samples.length-1))])
}
const lookup=t=>new Map(Object.values(t.searches).flatMap(s=>s.poses.map(p=>[p.key,p])))
export function summarize(report){
  verifyContext(report)
  const out=[]
  for(const pool of pools)for(const method of methods){
    let n=0,hits=0,top5=0,available=0,valid=0,clashes=0,missing=0,total=0,either=0
    const rates=[]
    for(const c of report.rows){
      let successes=0
      for(const t of c.attempts){
        n++
        const data=lookup(t),ordered=t.orders[pool][method].map(k=>data.get(k))
        const p=ordered[0]
        if(!p){missing++;continue}
        total+=p.symmetry
        if(p.symmetry<=2){hits++;successes++}
        if(p.either<=2)either++
        if(ordered.slice(0,5).some(x=>x.symmetry<=2))top5++
        if(ordered.some(x=>x.symmetry<=2))available++
        if(p.valid)valid++
        if(p.clashes>0)clashes++
      }
      rates.push(successes/c.attempts.length)
    }
    const [low,high]=interval(rates)
    out.push({pool,method,n,hits,top5,available,valid,clashes,missing,either,low,high,mean:n===missing?null:total/(n-missing)})
  }
  return out
}
export function contextCSV(report){
  verifyContext(report)
  const rows=[['reference','apo','ligand','alternative','seed','search','search_seed','pose','contact_chains','vina','vinardo_fixed',
    'apo_vina_rank','apo_vinardo_rank','apo_consensus_rank','mixed_vina_rank','mixed_vinardo_rank','mixed_consensus_rank',
    'named_A','symmetry_A','either_A','passes','receptor_clashes','internal_clashes','inversions','local_deviation_A',
    'approximate_residues','failure','receptor_sha256','ligand_sha256','panel_sha256','predictions_sha256','vina_version']]
  for(const c of report.rows)for(const t of c.attempts)for(const [origin,s] of Object.entries(t.searches)){
    for(const p of s.failure?[{}]:s.poses){
      const ranks=pools.flatMap(k=>methods.map(m=>t.orders[k][m].indexOf(p.key)+1||''))
      rows.push([c.code,...c.inputs,t.seed,origin,s.seed,p.id,p.chains?.join(' '),p.vina,p.vinardo,...ranks,p.named,p.symmetry,p.either,
        p.valid,p.clashes,p.internal,p.inversions,p.distortion,s.fallback?.join(' '),s.failure,s.receptorHash,s.ligandHash,
        report.panel,report.trialHash,report.versions.vina])
    }
  }
  return csv(rows)
}
