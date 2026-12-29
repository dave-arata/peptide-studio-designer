import {receptorMatch} from './receptor-set.js'
import {csv} from './reports.js'
import {fixedProtocol,rescoreColumns,rescoreValues} from './dock-model.js'

// Receptor comparisons change exactly one input. Do not group ligands by title,
// choose a favorable seed, pool receptors as replicates or fit the ligand.
export function sameSearch(a,b) {
  const ordered=x=>Object.keys(x).filter(k=>k!=='flex'&&(k!=='scoring'||x[k]!=='vina')).sort().map(k=>[k,x[k]])
  return !!a&&!!b&&typeof a.ligand==='string'&&a.ligand===b.ligand&&
    JSON.stringify(ordered(a))===JSON.stringify(ordered(b))&&
    JSON.stringify(a.flex??[])===JSON.stringify(b.flex??[])
}

function sameEngine(a,b) {
  return (a?.score_method??'vina')===(b?.score_method??'vina')&&['vina_sha256','meeko','rdkit','geometry','conformer_seed'].every(k=>
    a?.[k]!==undefined&&a[k]===b?.[k])
}

// Recovery is evaluated within each search. Incomplete symmetry assignments
// before the first hit leave that rank unknown rather than counting a miss.
function firstHit(rows,reference,clear) {
  if(!reference)return 'off'
  for(const p of rows) {
    if(!Number.isFinite(p.symmetryRmsd)||p.symmetryWarning)return 'unknown'
    if(p.symmetryRmsd>2)continue
    if(!clear||p.clashPairs===0)return p.rank
    if(!Number.isInteger(p.clashPairs))return 'unknown'
  }
  return 'none'
}

export function seedReviews(job) {
  const {settings,poses}=job
  const fixed=settings.rescore!==undefined
  if(settings.rescore!==job.engine?.rescore||fixed&&(settings.rescore!==fixedProtocol||settings.flex?.length||
    (settings.scoring??'vina')!=='vina'||job.engine?.score_method!=='vina'))
    throw Error('Invalid fixed-pose scoring protocol.')
  const groups=new Map(settings.seeds.map(seed=>[seed,[]]))
  if(!groups.size||groups.size!==settings.seeds.length)throw Error('Missing or repeated search seeds.')
  for(const pose of poses) {
    const list=groups.get(pose.seed)
    if(!list||!Number.isInteger(pose.rank)||!Number.isFinite(pose.score)||
      (pose.clashPairs!==undefined&&(!Number.isInteger(pose.clashPairs)||pose.clashPairs<0))||
      (pose.symmetryRmsd!==undefined&&(!Number.isFinite(pose.symmetryRmsd)||pose.symmetryRmsd<0)))
      throw Error('Invalid pose summary from Scheduler.')
    list.push(pose)
  }
  return [...groups].map(([seed,list])=>{
    list.sort((a,b)=>a.rank-b.rank)
    if(!list.length||list.length>settings.modes||list.some((p,i)=>p.rank!==i+1))
      throw Error('Incomplete or duplicate poses for seed '+seed+'.')
    if(fixed){
      const ordered=list.slice().sort((a,b)=>a.vinardoScore-b.vinardoScore||a.rank-b.rank)
      if(ordered.some((p,i)=>!Number.isFinite(p.vinardoScore)||p.vinardoRank!==i+1||
        typeof p.pdbqtSha256!=='string'||!/^[a-f0-9]{64}$/.test(p.pdbqtSha256)))
        throw Error('Invalid fixed-pose scores or ranks.')
    }else if(list.some(p=>['vinardoScore','vinardoRank','pdbqtSha256'].some(k=>Object.hasOwn(p,k))))
      throw Error('Unexpected fixed-pose scoring results.')
    return {seed,list,first:firstHit(list,settings.reference,false),clear:firstHit(list,settings.reference,true)}
  })
}

export function recoveryLabel(run) {
  if(run.first==='off')return 'No reference comparison requested.'
  const rank=value=>typeof value==='number'?'#'+value:value
  return 'First pose within 2 Å · '+rank(run.first)+'   /   without clashes · '+rank(run.clear)
}

export const rankingHold='Compound ranking held. Pose recovery alone cannot establish that scores predict potency.'

// Requests use the ordinary Scheduler revision-checked result API. Read one
// tab at a time to keep the bridge responsive and bound peak memory.
export async function comparisonRows(primary,targets,{current=()=>true,progress=()=>{}}={}) {
  const {job,model}=primary,p=job.settings
  const rows=[{...primary,runs:seedReviews(job)}],excluded=[],ids=new Set([job.id])
  for(const [i,target] of targets.entries()) {
    if(!current())return null
    progress(i+1,targets.length)
    try {
      const fit=receptorMatch(model,target.model,p.chains,p,p.flex)
      const {jobs}=await target.list()
      if(!current())return null
      const hits=jobs.filter(j=>sameSearch(p,j.settings))
      if(!hits.length)throw Error('No identical ligand and protocol in the latest 100 jobs on this revision.')
      const match=hits.find(j=>j.state==='Complete')
      if(!match)throw Error('Matching search · '+hits[0].state+'.')
      if(ids.has(match.id))throw Error('Same Scheduler task as another tab.')
      const result=await target.result(match.id)
      if(!current())return null
      if(result.id!==match.id||result.state!=='Complete'||!sameSearch(p,result.settings))
        throw Error('Scheduler job or settings changed.')
      if(!sameEngine(job.engine,result.engine))throw Error('Different or missing Vina, Meeko, RDKit or conformer settings.')
      const runs=seedReviews(result)
      ids.add(match.id)
      rows.push({...target,runs,job:result,fit})
    }catch(e){
      excluded.push({label:target.label,reason:e.message})
    }
  }
  if(!current())return null
  for(const row of rows)row.assertCurrent?.()
  return {rows,excluded}
}

export function comparisonCSV({rows,excluded}) {
  const scoring=rows[0]?.job.settings.scoring??'vina'
  if(rows.some(r=>(r.job.settings.scoring??'vina')!==scoring))throw Error('Compare one scoring function at a time.')
  const fixed=rows[0]?.job.settings.rescore
  if(rows.some(r=>r.job.settings.rescore!==fixed))throw Error('Compare one rescoring protocol at a time.')
  const headers=['receptor_revision','excluded_reason','task','ligand','chains','ca_sites','ca_displacement_A',
    'seed','rank',scoring+'_score_kcal_mol','ordered_rmsd_A','symmetry_rmsd_A','symmetry_note','clash_pairs_lt_2_A',
    'first_rank_symmetry_le_2_A','first_rank_symmetry_le_2_A_no_clashes','moving_sites','center_A','box_size_A',
    'exhaustiveness','modes','energy_range_kcal_mol','geometry','vina_sha256','meeko','rdkit','compound_ranking']
  if(fixed)headers.push(...rescoreColumns)
  const output=[headers]
  for(const {job,runs,fit,label} of rows) {
    const p=job.settings
    for(const run of runs)for(const pose of run.list) {
      output.push([label,'',job.id,p.name,p.chains.join(','),fit?.count,fit?.rmsd??0,
        run.seed,pose.rank,pose.score,pose.rmsd,pose.symmetryRmsd,pose.symmetryWarning,pose.clashPairs,
        run.first,run.clear,p.flex?.join(','),p.center.join(' '),p.size.join(' '),p.exhaustiveness,p.modes,
        p.energy_range,p.geometry,job.engine.vina_sha256,job.engine.meeko,job.engine.rdkit,'held',
        ...(fixed?rescoreValues(p,pose):[])])
    }
  }
  for(const entry of excluded)output.push([entry.label,entry.reason,...Array(headers.length-2).fill('')])
  return csv(output)
}
