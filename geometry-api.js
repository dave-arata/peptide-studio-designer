import site from './geometry-site-check.json' with {type:'json'}
import reference from './geometry-reference.json' with {type:'json'}
import {csv} from './reports.js'

const kind='analysis_geometry_study'
export const methods=['baseline','smooth','ensemble','vina','vinardo','consensus']
const check=x=>{if(!x)throw Error('Incomplete or inconsistent ligand study. Run the complete panel again.')}
const equal=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
const valid=x=>Number.isFinite(x)&&x>=0
const count=x=>Number.isInteger(x)&&x>=0
const preview=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const request=(io,fields)=>io.compute('request',{kind,...fields})

export function verifyGeometry(r){
  check(r?.version===1&&r.panel===reference.panel&&r.rows?.length===5&&/^[0-9a-f]{64}$/.test(r.trialHash))
  check(equal(r.methods,reference.methods)&&equal(r.similarities,reference.similarities))
  r.rows.forEach((c,i)=>{
    const src=reference.rows[i]
    for(const k of ['code','title','chain','group','inputs','aligned','atoms'])check(equal(c[k],src[k]))
    check(equal(c.attempts.map(t=>t.seed),[149,401,613]))
    for(const t of c.attempts){
      check(t.arms&&Object.keys(t.arms).length===methods.length&&valid(t.idealFit))
      const s=t.stats
      if(s){
        check(s.requested===24&&s.embedded<=24&&s.converged<=s.embedded&&s.selected<=s.converged&&s.selected>0&&s.selected<=5)
        check(s.automorphisms>=1&&s.strain?.length===s.selected&&s.strain.every(valid)&&valid(t.ensembleFit))
      }else check(t.ensembleFit===null&&t.arms.ensemble.failure)
      for(const k of methods){
        const x=t.arms[k]
        check(Array.isArray(x?.poses)&&typeof x.failure==='string'&&Array.isArray(x.warnings))
        if(x.failure){check(!x.poses.length);continue}
        check(x.poses.length>0&&x.poses.length<=10)
        if(['baseline','smooth','ensemble'].includes(k)){
          check(count(x.attempted)&&count(x.converged)&&x.attempted<=160&&x.converged<=x.attempted)
          if(k!=='baseline')check(Object.values(x.reasons).reduce((a,b)=>a+b,0)===x.attempted-x.converged)
        }else check(x.converged===null&&x.attempted===null)
        check(x.poses.every((p,j)=>Number.isInteger(p.id)&&p.id>0&&Number.isFinite(p.score)&&valid(p.named)&&valid(p.symmetry)&&p.symmetry<=p.named&&
          (!j||p.score<=x.poses[j-1].score)))
      }
    }
  })
  check(site.panel===r.panel)
  return {...r,rows:r.rows.map(c=>({...c,siteCheck:site.checks[c.code]}))}
}
export async function readGeometry(io,id){
  if(!id)return verifyGeometry(reference)
  if(preview())return verifyGeometry(preview().geometryFixtures?.jobs.find(x=>x.id===id)?.report)
  return verifyGeometry((await request(io,{action:'evaluation',id})).report)
}
export async function queueGeometry(io){
  if(preview())throw Error('Queue disabled for isolated checks.')
  return request(io,{action:'submit',params:{protocol:'Five independent ligand complexes'},target:'local',receipt:true})
}
export async function listGeometry(io){
  if(preview())return preview().geometryFixtures?.jobs??[]
  return (await request(io,{action:'evaluation'})).jobs
}
export function geometryCSV(report){
  report=verifyGeometry(report)
  const rows=[['complex','receptor','ligand','seed','method','rank1_named_A','rank1_symmetry_A','best5_named_A','best5_symmetry_A',
    'rank1_delta_vs_baseline_named_A','rank1_delta_vs_baseline_symmetry_A','poses','source','local_attempted','local_converged','local_unconverged',
    'conformers_requested','embedded','mmff_converged','conformers_selected','graph_mappings','ideal_fit_A','ensemble_fit_A','warnings','failure','control_pairs_below_2.2A','control_closest_A','control_residues','panel_sha256','predictions_sha256']]
  for(const c of report.rows)for(const a of c.attempts)for(const m of methods){
    const x=a.arms[m],s=a.stats,p=x.poses[0],b=a.arms.baseline.poses[0]
    const best=k=>p?Math.min(...x.poses.slice(0,5).map(q=>q[k])):''
    const delta=k=>p&&b?(p[k]-b[k]).toFixed(6):''
    rows.push([c.code,...c.inputs,a.seed,m,p?.named,p?.symmetry,best('named'),best('symmetry'),delta('named'),delta('symmetry'),
      x.poses.length,p?.origin,x.attempted,x.converged,x.attempted==null?'':x.attempted-x.converged,
      s?.requested,s?.embedded,s?.converged,s?.selected,s?.automorphisms,a.idealFit,a.ensembleFit,x.warnings.join(' '),x.failure,c.siteCheck.clashes,c.siteCheck.closest,c.siteCheck.residues.join(' / '),report.panel,report.trialHash])
  }
  return csv(rows)
}
