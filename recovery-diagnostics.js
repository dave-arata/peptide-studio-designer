import {verifyRecovery} from './recovery-api.js'
import {csv} from './reports.js'

const limitations=[
  'A hit requires RMSD at or below the frozen cutoff. The transfer control checks a known placement and never contributes a hit.',
  'Only the saved representatives were scored. Top five and any retained coincide because each seed returns at most five representatives. A search miss cannot distinguish an unsampled pose from one discarded during ranking or clustering.',
  'No usable pose includes prediction and measurement failures. Missing predictions exclude cases where the reference alignment failed. Every planned seed stays in the denominator.',
  'Seeds repeat the same complex. Target counts give each complex one vote if at least one seed succeeds. The split is internal to this panel and does not establish external independence.',
  'Ligand-atom and antibody mobile-chain Cα RMSD are separate endpoints. This panel does not test linear or cyclic peptides, kinase states or the effects of changing preparation.'
]

function classify(attempt,row,threshold){
  const {seed,poses}=attempt
  const reason=String(row.reason||attempt.reason||'')
  const count=poses.length
  const rank=poses.findIndex(p=>p.rmsd<=threshold)
  const firstHit=rank<0?null:rank+1
  const best=count?Math.min(...poses.map(p=>p.rmsd)):null
  const status=!count?'noPose':rank<0?'search':rank===0?'hit':'ranking'
  return {seed,count,reason,status,firstHit,best,
    bestRank:count?poses.findIndex(p=>p.rmsd===best)+1:null,
    topRmsd:poses[0]?.rmsd??null,missing:!count&&!row.reason,
    top1:rank===0,top5:rank>=0&&rank<5,any:rank>=0}
}

function counts(attempts){
  const n=predicate=>attempts.filter(predicate).length
  const noPose=n(a=>a.status==='noPose')
  return {planned:attempts.length,usable:attempts.length-noPose,
    top1:n(a=>a.top1),top5:n(a=>a.top5),any:n(a=>a.any),noPose,
    search:n(a=>a.status==='search'),ranking:n(a=>a.status==='ranking'),missing:n(a=>a.missing)}
}

export function diagnostics(report){
  const {threshold,panelHash,predictionHash,rows}=verifyRecovery(report)
  const cases=rows.map(r=>{
    const {code,track,split,title,group,transfer}=r
    const attempts=r.attempts.map(a=>classify(a,r,threshold))
    return {code,track,split,title,group,transfer,attempts,...counts(attempts)}
  })
  const groups=[]
  for(const track of ['antibody','ligand'])for(const split of ['development','test']){
    const subset=cases.filter(c=>c.track===track&&c.split===split)
    if(!subset.length)continue
    const targetsWith=key=>subset.filter(c=>c[key]>0).length
    groups.push({track,split,targets:subset.length,targetsTop1:targetsWith('top1'),
      targetsTop5:targetsWith('top5'),targetsAny:targetsWith('any'),
      ...counts(subset.flatMap(c=>c.attempts))})
  }
  return {threshold,panelHash,predictionHash,groups,cases,limitations:[...limitations]}
}

// Scope separates the attempt counts from target counts. Never sum the rows
// across scopes, evaluation tracks or development/held-out populations.
export function diagnosticsCSV(report){
  const {groups,cases,threshold,panelHash,predictionHash}=diagnostics(report)
  const rows=[['scope','track','split','endpoint','complex','group','title','seed','planned_seeds',
    'usable_seeds','top1_hits','top5_hits','any_retained_hits','no_usable_pose','missing_prediction',
    'no_retained_hit','ranking_miss','distinct_targets','targets_top1','targets_top5','targets_any_retained',
    'status','retained_poses','first_hit_rank','top1_rmsd_A','best_rank','best_rmsd_A','transfer_control_A',
    'reason','threshold_A','panel_sha256','prediction_sha256']]
  function add(scope,c,run){
    const totals=run?counts([run]):c
    const endpoint=c.track==='antibody'?'mobile Cα RMSD':'ligand atom RMSD'
    rows.push([scope,c.track,c.split,endpoint,c.code,c.group,c.title,run?.seed,
      totals.planned,totals.usable,totals.top1,totals.top5,totals.any,totals.noPose,totals.missing,totals.search,
      totals.ranking,c.targets,c.targetsTop1,c.targetsTop5,c.targetsAny,run?.status,run?.count,run?.firstHit,
      run?.topRmsd,run?.bestRank,run?.best,c.transfer,run?.reason,threshold,panelHash,predictionHash])
  }
  for(const g of groups){
    add('group',g)
    for(const c of cases.filter(c=>c.track===g.track&&c.split===g.split)){
      add('complex',c)
      for(const run of c.attempts)add('seed',c,run)
    }
  }
  return csv(rows)
}
