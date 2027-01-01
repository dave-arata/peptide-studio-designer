import bundled from './state-reference.json' with {type:'json'}
import {csv} from './reports.js'
const kind='analysis_state_study'
const check=ok=>{if(!ok)throw Error('Incomplete or inconsistent ligand-state study. Run the complete study again.')}
const hash=s=>/^[0-9a-f]{64}$/.test(s)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const finite=x=>Number.isFinite(x)
const pos=x=>finite(x)&&x>=0
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,data)=>io.compute('request',{kind,...data})
export const pools=['baseline','diverse','prepared']
export const canOverlay=r=>r?.panel===bundled.panel&&r?.trialHash===bundled.trialHash
const lookup=t=>new Map(Object.values(t.searches).flatMap(s=>s.poses.map(p=>[p.key,p])))
const rank=(a,b,prep)=>(prep&&Number(b.pass)-Number(a.pass))||a.vina-b.vina||(a.key<b.key?-1:a.key>b.key?1:0)

export function verifyState(r){
  check(r?.version===1&&r.panel===bundled.panel&&hash(r.trialHash)&&r.rows?.length===4&&
    same(r.methods,bundled.methods)&&same(r.similarities,bundled.similarities)&&r.versions?.vina?.startsWith('AutoDock Vina v1.2.7'))
  for(const [i,c] of r.rows.entries()){
    for(const k of ['code','title','inputs','group','waters','gaps','ions','atoms','aligned','localAligned'])check(same(c[k],bundled.rows[i][k]))
    check(pos(c.fit)&&pos(c.localFit)&&same(c.attempts.map(t=>t.seed),[149,401,613]))
    for(const t of c.attempts){
      const runs=t.searches
      check(same(Object.keys(runs).sort(),['primary','repeat','variant'])&&t.generated>0&&t.generated<=12)
      check(t.requested===({149:'protonation',401:'tautomer',613:'conformation'})[t.seed]&&
        ['protonation','tautomer','conformation','unchanged'].includes(t.choice))
      const receptors=new Set()
      for(const [key,s] of Object.entries(runs)){
        check(Array.isArray(s.poses)&&typeof s.failure==='string'&&s.seed===t.seed+(key==='primary'?0:100003))
        if(s.failure){check(!s.poses.length);continue}
        const m=s.state
        check(s.poses.length>=1&&s.poses.length<=10&&hash(s.receptorHash)&&hash(s.ligandHash))
        check(same(m.atomMap,Array.from({length:c.atoms},(_,i)=>i+1))&&Number.isSafeInteger(m.charge)&&
          [m.delta,m.ringRms,m.shapeRms].every(pos)&&m.delta<=8&&finite(m.energy))
        const v=key==='variant'
        check(m.kind===(v&&['protonation','tautomer'].includes(t.choice)?t.choice:'input'))
        check((v&&t.choice==='conformation')===(m.conformer>1))
        receptors.add(s.receptorHash)
        for(const [j,p] of s.poses.entries()){
          check(p.key===key+'-'+(j+1)&&p.origin===key&&p.id===j+1&&finite(p.vina))
          check([p.symmetry,p.local,p.named,p.distortion].every(pos)&&p.symmetry<=p.named&&(p.strain===null||finite(p.strain)))
          check([p.internal,p.clashes,p.inversions].every(v=>Number.isSafeInteger(v)&&v>=0))
          check(p.valid===(p.clashes+p.internal+p.inversions===0&&p.distortion<=.1))
          check(same(p.sites.map(v=>v.kind),[...c.waters.map(()=>'water'),...c.ions.map(()=>'zinc')]))
          check(p.sites.every(v=>pos(v.distance)&&(p.strain==null?v.interaction===null:finite(v.interaction))))
          check(p.pass===(p.valid&&p.strain!==null&&p.strain<=10&&p.sites.every(v=>v.distance>=(v.kind==='water'?2.35:1.75))))
        }
      }
      check(receptors.size<=1&&same(t.pools.diverse,t.pools.prepared))
      if(!runs.primary.failure&&!runs.repeat.failure)check(runs.primary.ligandHash===runs.repeat.ligandHash&&same(runs.primary.state,runs.repeat.state))
      const all=lookup(t)
      for(const pool of pools){
        const other=pool==='baseline'?'repeat':'variant'
        const ids=t.pools[pool]
        check(Array.isArray(ids)&&ids.length===new Set(ids).size)
        check(runs.primary.failure||runs[other].failure?!ids.length:ids[0]==='primary-1')
        const data=ids.map(k=>all.get(k))
        check(data.every(p=>p&&(p.origin==='primary'||p.origin===other)))
        check(same(t.orders[pool],data.sort((a,b)=>rank(a,b,pool==='prepared')).map(p=>p.key)))
      }
    }
  }
  return r
}
export async function readState(io,id){
  if(!id)return verifyState(bundled)
  if(proof())return verifyState(proof().stateFixtures?.jobs.find(j=>j.id===id)?.report)
  return verifyState((await request(io,{action:'evaluation',id})).report)
}
export async function listState(io){
  if(proof())return proof().stateFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export function queueState(io){
  if(proof())throw Error('Queue disabled for isolated checks.')
  return request(io,{action:'submit',params:{protocol:'Frozen ligand states'},target:'local',receipt:true})
}
// Exact percentile bootstrap over the 4^4 ordered resamples of whole proteins.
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

export function summarize(report,metric='symmetry'){
  verifyState(report)
  check(['symmetry','local'].includes(metric))
  return pools.map(pool=>{
    let n=0,hits=0,top5=0,available=0,clashes=0,missing=0,valid=0,pass=0,total=0,energy=0,count=0
    const rates=[]
    for(const row of report.rows){
      let hit=0
      for(const t of row.attempts){
        n++
        const poses=lookup(t),d=t.orders[pool].map(k=>poses.get(k)),p=d[0]
        if(!p){missing++;continue}
        if(p[metric]<=2){hits++;hit++}
        if(d.slice(0,5).some(a=>a[metric]<=2))top5++
        if(d.some(a=>a[metric]<=2))available++
        if(p.clashes)clashes++
        if(p.valid)valid++
        if(p.pass)pass++
        if(p.strain!==null){energy+=p.strain;count++}
        total+=p[metric]
      }
      rates.push(hit/row.attempts.length)
    }
    const [low,high]=interval(rates)
    return {pool,n,hits,top5,available,clashes,missing,valid,pass,low,high,mean:n>missing?total/(n-missing):null,strain:count?energy/count:null}
  })
}
export function stateCSV(report){
  verifyState(report)
  const rows=[['reference','receptor','ligand','water_source','seed','search','search_seed','pose','requested','chosen','state','charge','reason',
    'smiles','atom_map','ring_shift_A','shape_shift_A','vina','baseline_rank','diverse_rank','prepared_rank','named_A',
    'symmetry_A','local_A','protein_fit_A','local_fit_A','clash_pairs','basic_geometry','strain_kcal_mol','passes_screen',
    'site_distances_A','isolated_site_interaction_kcal_mol','receptor_gaps','failure','ligand_sha256','receptor_sha256','panel','trial']]
  for(const c of report.rows)for(const t of c.attempts)for(const [key,s] of Object.entries(t.searches)){
    const m=s.state
    for(const p of s.failure?[{}]:s.poses)rows.push([c.code,...c.inputs,t.seed,key,s.seed,p.id,t.requested,t.choice,m?.kind,m?.charge,m?.reason,
      m?.smiles,m?.atomMap.join(' '),m?.ringRms,m?.shapeRms,p.vina,...pools.map(k=>t.orders[k].indexOf(p.key)+1||''),
      p.named,p.symmetry,p.local,c.fit,c.localFit,p.clashes,p.valid,p.strain,p.pass,
      p.sites?.map(v=>v.kind+' '+v.distance).join(' / '),p.sites?.map(v=>v.kind+' '+(v.interaction??'n/a')).join(' / '),
      c.gaps.map(g=>g.left+'..'+g.right).join(' / '),s.failure,s.ligandHash,s.receptorHash,report.panel,report.trialHash])
  }
  return csv(rows)
}
