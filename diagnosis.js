import {csv} from './reports.js'
import {parseSDF} from './ligand.js'

const labels={baseline:'Original · 2',effort:'More search · 8',shape:'Bound shape · 2'}
const keys=['arm','receptor','ligand','seed','poses','rank1_A','rank1Angle','rank1Shape','hinge','rank1_score',
  'bestRank','best_A','bestAngle','bestHinge','best_score','firstHit','referenceLocal_A','referenceLocalScore','rank1LocalScore']
const fixed=(v,n=2)=>v.toFixed(n)
export const diagnosticCSV=rows=>csv([keys,...rows.map(row=>keys.map(k=>row[k]??''))])
export function diagnosticCounts(rows) {
  return Object.keys(labels).map(key=>{
    const runs=rows.filter(r=>r.arm===key)
    return {key,n:runs.length,hits:runs.filter(r=>r.firstHit!==null).length,first:runs.filter(r=>r.firstHit===1).length}
  })
}
export function checkDiagnostics(panel,rows) {
  if(!Array.isArray(rows)||rows.length!==24||panel.target!=='CDK2')throw Error('Incomplete CDK2 comparison.')
  for(const c of panel.cases)for(const search of c.searches){
    const group=rows.filter(r=>r.receptor===c.receptor&&r.ligand===c.ligand&&r.seed===search.seed)
    if(group.length!==3||Object.keys(labels).some(arm=>!group.some(r=>r.arm===arm)))
      throw Error('Missing paired control.')
    for(const r of group){
      if(keys.slice(4).some(k=>k!=='firstHit'&&!Number.isFinite(r[k]))||
        !(r.bestRank>=1&&r.bestRank<=r.poses)||!Number.isInteger(r.bestRank)||
        (r.firstHit!==null&&(!Number.isInteger(r.firstHit)||r.firstHit<1||r.firstHit>r.poses))||
        (r.best_A<=2)!==(r.firstHit!==null)||r.best_A>r.rank1_A||r.rank1Angle<0||r.rank1Angle>180||
        ![0,1,2].includes(r.hinge)||![0,1,2].includes(r.bestHinge)||r.bestAngle<0||r.bestAngle>180||typeof r.bestMol!=='string')throw Error('Invalid control measurements.')
      if(r.arm==='baseline'&&(r.rank1_A!==search.rank1_A||r.best_A!==search.best_any_A))
        throw Error('The controls use a different original search.')
    }
  }
  return rows
}

export function diagnosticTable(get,panel,entry,seed,select) {
  const visible=panel.target==='CDK2'
  get('Diagnosis').hidden=!visible
  if(!visible)return
  const rows=panel.diagnostics
  const pair=rows.filter(r=>r.receptor===entry.receptor&&r.ligand===entry.ligand&&r.seed===seed)
  const base=pair.find(r=>r.arm==='baseline')
  const counts=diagnosticCounts(rows)
  get('Summary').textContent='Why did CDK2 miss? Inspect paired controls'
  get('ControlInfo').textContent=''
  get('Reason').textContent='The original top pose points '+fixed(base.rank1Angle,0)+'° away from the crystal orientation. Its in-pocket error is '+fixed(base.rank1_A)+' Å. Fitting the ligand alone reduces this to '+fixed(base.rank1Shape)+' Å. The main error is placement.'
  get('Hinge').textContent='Nearby hinge residues at rank 1 · '+base.hinge+' of 2. The reference has both Glu81 and Leu83 within 3.5 Å of a ligand nitrogen or oxygen.'
  get('Scoring').textContent='After local optimization, the original top pose scored '+fixed(base.rank1LocalScore)+' and the experimental start scored '+fixed(base.referenceLocalScore)+' kcal/mol. The latter stayed within '+fixed(base.referenceLocal_A)+' Å of the reference. Vina favored the reversed pose.'
  get('Overall').textContent='Across all eight searches, increasing effort from 2 to 8 recovered '+counts[1].hits+'/8 at any rank and '+counts[1].first+'/8 at rank 1. Starting from the experimental internal shape at effort 2 recovered '+counts[2].hits+'/8 at any rank. This last control uses information from the answer.'
  const table=get('ControlRows')
  table.replaceChildren()
  for(const r of pair) {
    const row=table.insertRow()
    row.insertCell().textContent=labels[r.arm]
    row.insertCell().textContent=fixed(r.rank1_A)
    row.insertCell().textContent=r.firstHit===null?'Miss':'#'+r.firstHit
    const button=document.createElement('button')
    button.textContent='#'+r.bestRank+' · '+fixed(r.best_A)+' Å'
    button.setAttribute('aria-label','Show closest pose for '+labels[r.arm])
    if(r.best_A<=2)button.className='bmHit'
    button.onclick=()=>select({
      seed:r.seed,rank:r.bestRank,mol:r.bestMol,symmetry_A:r.best_A,vina_kcal_mol:r.best_score,
      recovered:r.best_A<=2,control:labels[r.arm],arm:r.arm,theta:r.bestAngle,hinge:r.bestHinge
    })
    row.insertCell().append(button)
  }
  get('Original').onclick=()=>select(entry.poses.find(p=>p.seed===seed&&p.rank===1))
}
export function verifyPoseSizes(panel,rows){
  for(const r of rows){
    const ref=panel.cases.find(c=>c.receptor===r.receptor&&c.ligand===r.ligand)
    if(parseSDF(r.bestMol)[0].atoms.length!==parseSDF(ref.reference)[0].atoms.length)
      throw Error('Control geometry mismatch.')
  }
}
