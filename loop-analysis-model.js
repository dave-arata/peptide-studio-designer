import {frameworkMatches} from './pair-review.js'
import {clusters,siteID} from './partner-model.js'
import {csv} from './reports.js'

export const panels=[
  ['rank-validation','Rank panel · seeds 13–15'],
  ['rank-validation-16','Rank panel · seeds 16–18'],
  ['rank-validation-19','Rank panel · seeds 19–21'],
  ['sampling-validation','Sampling panel · long loop','long'],
  ['sampling-validation','Sampling panel · guided','guided']
]
function nearest(chain,reference){
  const positions=chain.positions.map(p=>({...p,letter:chain.sequence[p.index]}))
  const ranked=frameworkMatches({role:'Heavy',positions},reference).filter(x=>x.shared>=50)
  const first=ranked[0]
  if(!first)return {family:'Low coverage'}
  const groups=new Set(ranked.filter(r=>r.identity===first.identity&&r.shared===first.shared)
    .map(r=>r.allele.match(/^IGHV\d+/)?.[0]||'Other'))
  return {family:groups.size===1?[...groups][0]:'Ambiguous',allele:first.allele,shared:first.shared,identity:first.identity}
}
export function panelRows(index,results,domains,reference){
  const [file,panel,mode]=panels[index],seen=new Set()
  return results.map(r=>{
    const {code,length,context,sha256}=r
    const h=domains[code]?.chains.filter(c=>c.chainType==='H')
    const chain=h?.length===1?h[0]:null,range=chain?.cdrs.find(x=>x.name==='CDR3')
    if(!/^[A-Z0-9]{4}$/.test(code)||seen.has(code)||!range||range.end-range.start+1!==length||
      range.start<0||range.end>=chain.sequence.length)throw Error('Unverified CDR-H3 mapping for '+code)
    seen.add(code)
    const data=mode?r[mode]:r
    const {models,selection:s,failed}=data
    const best=models.length?Math.min(...models.map(m=>m.ca)):null
    const hit=models.filter(m=>m.seed===s?.seed&&m.rank===s?.rank)
    const valid=models.length&&models.every(m=>Number.isFinite(m.ca)&&m.ca>=0)&&hit.length===1&&
      Number.isFinite(s.selected)&&Number.isFinite(s.closest)&&Math.abs(hit[0].ca-s.selected)<1e-5&&Math.abs(best-s.closest)<1e-5
    return {panel,code,length,context,sha256,source:file.split('-')[0]+'-'+code,chain:chain.id,range,sequence:chain.sequence,
      ...nearest(chain,reference),retained:models.length,failed:failed?.length||0,
      best:valid?best:null,chosen:valid?s.selected:null,seed:s?.seed,rank:s?.rank}
  })
}
export function summarize(rows,cutoff){
  if(!Number.isFinite(cutoff)||cutoff<.1||cutoff>20)throw Error('Choose a threshold between 0.1 and 20 Å.')
  const table=rows.map(r=>({...r,cutoff,gap:r.best==null?null:r.chosen-r.best,
    outcome:r.best==null?'Unavailable':r.best>cutoff?'No close model retained':r.chosen>cutoff?'Ranking miss':'Selected close'}))
  const verified=table.filter(r=>r.best!=null)
  return {table,verified:verified.length,found:verified.filter(r=>r.best<=cutoff).length,chosen:verified.filter(r=>r.chosen<=cutoff).length}
}
export function panelCSV(table){
  const keys='panel code sha256 chain length context family allele identity shared retained failed seed rank best chosen gap cutoff outcome'.split(' ')
  return csv([keys.map(k=>['best','chosen','gap','cutoff'].includes(k)?k+' (CA RMSD in angstrom)':k==='family'?'nearest human framework group':k),
    ...table.map(r=>keys.map(k=>r[k]))])
}
export function h3Sites(model,row){
  const chain=model.residues.map((r,i)=>({r,i})).filter(({r})=>!r.hetero&&r.chain===row.chain)
  if(chain.map(({r})=>r.letter).join('')!==row.sequence)throw Error('Chain sequence changed. Cannot select H3.')
  return chain.slice(row.range.start,row.range.end+1).map(({i})=>i)
}
export function interfaceGroups(job,model){
  const {result,settings}=job
  const lineage=clusters(result,settings.samples)
  const lookup=new Map()
  model.residues.forEach((r,i)=>{if(!r.hetero)lookup.set(siteID(r),lookup.has(siteID(r))?null:i)})
  const map=(pairs,k)=>{
    const ids=[...new Set(pairs.map(p=>lookup.get(p[k])))]
    return ids.every(Number.isInteger)?ids:[]
  }
  const poses=result.poses.map(p=>({...p,totalClashes:p.clashes+(p.interMobileClashes||0),
    fixed:map(p.pairs||[],'fixed'),mobile:map(p.pairs||[],'mobile')}))
  return {poses,unassigned:lineage?.unassigned.length??null}
}
