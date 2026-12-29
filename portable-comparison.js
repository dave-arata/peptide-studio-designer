// A comparison is a set of independently sealed poses on one exact revision.
// No patient chart, queue dump, or score subtraction is needed to review it.
import {flexReceptor,receptorPDB} from './dock-model.js'
import {parseSDF} from './ligand.js'
import {csv} from './reports.js'

const check=(ok,message)=>{if(!ok)throw Error(message)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export const sameReview=(a,b)=>same(a.witness,b.witness)&&same(a.observation,b.observation)
export const poseId=a=>[a.id,a.result.seed,a.result.rank].join('/')
export const checkedPoses=data=>[data.archive,...(data.comparison??[])]
export const maxPoses=4
export function checkGroup(poses,w,link){
  check(w.site||link,'Select an Investigator site or observation before comparing poses.')
  check(poses.length>=2&&poses.length<=maxPoses,'Compare two to four poses.')
  const seen=new Set(),jobs=new Map()
  for(const a of poses){
    check(a?.kind==='docking'&&a.revision===w.revision&&a.digest===w.structureHash,'The receptor revision does not match.')
    const id=poseId(a),prev=jobs.get(a.id)
    check(!seen.has(id),'This task, seed and rank are already in the comparison.')
    check(!prev||same(a.settings,prev.settings)&&same(a.result.engine,prev.result.engine),'Conflicting preparation records for one task.')
    seen.add(id)
    jobs.set(a.id,a)
  }
}

const address=site=>[site.chain,site.number,site.icode].join(':')
const snap=x=>Math.round(x*10000)
const limit=40000
const minText=d=>d==null?'Omitted':((d>4&&d<4.0005)?'>4.000':d.toFixed(3))
const label=s=>[s.chain||'–',s.name,s.number+s.icode].join(' ')

// The same rounded PDB heavy atoms and mobile side-chain positions as the
// single-pose verifier. Only residues in the union of contacts need a full
// distance for every pose. Omitted chains are unknown, never lost contacts.
function measures(model,a){
  const {result,settings}=a
  const raw=receptorPDB(flexReceptor(model,settings,result),settings.chains)
  const ligand=parseSDF(result.mol)[0]
  const coords=ligand.atoms.map(p=>[p.x,p.y,p.z].map(snap))
  const low=[0,1,2].map(i=>Math.min(...coords.map(pt=>pt[i]))-limit)
  const high=[0,1,2].map(i=>Math.max(...coords.map(pt=>pt[i]))+limit)
  const contacts=new Set(),points=new Map()
  for(const l of raw.split('\n')){
    if(!l.startsWith('ATOM  '))continue
    const site=[l[21].trim(),+l.slice(22,26),l[26].trim()].join(':')
    const xyz=[30,38,46].map(k=>snap(+l.slice(k,k+8)))
    if(!points.has(site))points.set(site,[])
    points.get(site).push(xyz)
    if(contacts.has(site)||xyz.some((v,j)=>v<low[j]||v>high[j]))continue
    const [x,y,z]=xyz
    if(coords.some(([i,j,k])=>(i-x)**2+(j-y)**2+(k-z)**2<=limit**2))contacts.add(site)
  }
  function distance(site){
    if(!points.has(site))return null
    let d=Infinity
    for(const [x,y,z] of points.get(site)){
      for(const [i,j,k] of coords)d=Math.min(d,(i-x)**2+(j-y)**2+(k-z)**2)
    }
    return Math.sqrt(d)/10000
  }
  return {contacts,distance,ligand}
}

function classify(base,d){
  if(base==null||d==null)return 'Omitted'
  if(d<=4)return base<=4?'Shared':'Gained'
  return base<=4?'Lost':'Outside'
}
function descriptors(a,m){
  const {result:r,settings:s}=a
  const {ligand:l}=m,p=s.preparation
  return {
    'Task':a.id,
    'Pose record':a.reportSha256,
    'Receptor digest':a.digest,
    'Seed · rank':r.seed+' · '+r.rank,
    'Input ligand':s.ligandSha256,
    'Atom map':s.mapSha256,
    'Formal charge':l.charge>0?'+'+l.charge:String(l.charge),
    'Heavy atoms':String(l.heavyAtoms),
    'Input state':p?p.kind+' · '+p.state:'Unspecified',
    'State conformer':p?p.conformer+' · seed '+p.seed:'Unspecified',
    'State energy':p?p.delta.toFixed(3)+' kcal/mol above minimum':'Unspecified',
    'Ring RMSD':p?p.ringRms.toFixed(3)+' Å':'Unspecified',
    'State source':p?.sourceSha256??'Unspecified',
    'Input atom order':p?.atomMap.join(' ')??'Unspecified',
    'Preparation RDKit':p?.rdkit??'Unspecified',
    'Geometry':s.geometry==='keep'?'Supplied':(s.preparation?'Re-embedded · ':'Generated · ')+r.engine.conformer_seed,
    'Receptor':s.chains.map(x=>x||'blank').join(', '),
    'Mobile sites':s.flex.join(', ')||'Rigid',
    'Box center (Å)':s.center.join(', '),
    'Box sides (Å)':s.size.join(' × '),
    'Scoring':s.scoring==='vina'?'Vina':'Vinardo',
    'Rescoring':s.rescore?'Vinardo · fixed':'None',
    'Reference RMSD':s.reference?'Requested':'Off',
    'Exhaustiveness':String(s.exhaustiveness),
    'Modes · range':s.modes+' · '+s.energy_range+' kcal/mol',
    'Meeko · RDKit':r.engine.meeko+' · '+r.engine.rdkit,
    'Vina binary':r.engine.vina_sha256
  }
}

export function comparePoses(doc,data){
  const poses=checkedPoses(data)
  checkGroup(poses,data.witness,data.observation)
  const measured=poses.map(a=>measures(doc.model,a))
  const focus=data.observation?.site??data.witness.site
  const sites=new Set(measured.flatMap(m=>[...m.contacts]))
  sites.add(address(focus))
  const rows=doc.model.residues.filter(r=>!r.hetero&&sites.has(address(r))).map(site=>{
    const distances=measured.map(m=>m.distance(address(site)))
    const changes=distances.map((d,i)=>i?classify(distances[0],d):d==null?'Omitted':d<=4?'Contact':'Outside')
    return {site:label(site),focus:address(site)===address(focus),distances,changes}
  })
  check(rows.length===sites.size&&rows.filter(r=>r.focus).length===1,'Cannot match contact sites on this receptor.')
  rows.sort((a,b)=>Number(b.focus)-Number(a.focus)||Number(b.changes.some(x=>x==='Lost'||x==='Gained'))-
    Number(a.changes.some(x=>x==='Lost'||x==='Gained')))
  const columns=poses.map((a,i)=>({
    letter:'ABCD'[i],count:measured[i].contacts.size,score:a.result.score,clashes:a.result.clashPairs,
    rescore:a.result.vinardoScore,secondaryRank:a.result.vinardoRank,
    gained:rows.filter(r=>r.changes[i]==='Gained').length,lost:rows.filter(r=>r.changes[i]==='Lost').length,
    omitted:rows.filter(r=>r.changes[i]==='Omitted').length,fields:descriptors(a,measured[i])
  }))
  const fields=Object.keys(columns[0].fields).map(name=>{
    const values=columns.map(c=>c.fields[name])
    return {name,values,different:new Set(values).size>1}
  })
  return {rows,columns,fields,revision:data.witness.revision}
}

export function comparisonCSV(review){
  const {rows,columns,fields,revision}=review
  const table=[['Revision','Section','Measurement',...columns.map(c=>c.letter)]]
  const add=(group,name,values)=>table.push([revision,group,name,...values])
  for(const f of fields)add('Protocol',f.name,f.values)
  add('Reported','Docking score (kcal/mol)',columns.map(c=>c.score))
  add('Reported','Fixed Vinardo score (kcal/mol)',columns.map(c=>c.rescore))
  add('Reported','Fixed Vinardo rank',columns.map(c=>c.secondaryRank))
  add('Reconstructed','Overlap pairs <2 Å',columns.map(c=>c.clashes))
  add('Reconstructed','Contact count at 4 Å',columns.map(c=>c.count))
  for(const row of rows){
    add('Closest heavy atoms (Å)',row.site+(row.focus?' (linked)':''),row.distances.map(v=>v==null?'Omitted':+v.toFixed(6)))
    add('Contact within 4 Å vs A',row.site,row.changes)
  }
  return csv(table)
}

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text})
export function renderComparison(root,review,actions){
  const {columns,rows,fields}=review
  root.replaceChildren()
  const wrapper=node('section')
  wrapper.className='pcPoseStudy'
  const heading=node('h3','Pose comparison · '+rows.find(row=>row.focus).site)
  const text=node('p','A is the comparison baseline. Contacts are heavy atoms within 4 Å. Omitted chains are unmeasured. Scores from different functions are on different scales.')
  const table=node('table')
  table.setAttribute('aria-label','Contacts and preparation by pose')
  const head=table.createTHead().insertRow()
  const header=node('th','Verified · r'+review.revision)
  header.scope='col'
  head.append(header)
  for(const [i,c] of columns.entries()){
    const h=node('th')
    h.scope='col'
    h.append(node('b',c.letter+' · Seed '+c.fields['Seed · rank'].replace(' · ',' · rank ')))
    for(const [title,action] of [['3D',actions.view],['Remove',actions.remove]]){
      const b=node('button',title)
      b.type='button'
      b.setAttribute('aria-label',title+' · pose '+c.letter)
      b.onclick=()=>action(i)
      h.append(b)
    }
    head.append(h)
  }
  const body=table.createTBody()
  function row(name,values,style=''){
    const tr=body.insertRow()
    tr.className=style
    const th=node('th',name)
    th.scope='row'
    tr.append(th)
    for(const value of values){
      const td=tr.insertCell()
      if(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)){
        const details=node('details')
        details.append(node('summary',value.slice(0,10)+'…'),node('code',value))
        td.append(details)
      }else td.append(value)
    }
  }
  function divider(title){
    const cell=node('th',title)
    cell.colSpan=1+columns.length
    cell.className='pcPoseGroup'
    body.insertRow().append(cell)
  }
  row('Linked site (Å)',rows.find(r=>r.focus).distances.map(minText),'pcFocus')
  row('Contacts',columns.map(c=>String(c.count)))
  row('Change vs A',columns.map((c,i)=>i?c.gained+' gained · '+c.lost+' lost':'Reference'))
  row('Clashes <2 Å',columns.map(c=>node(c.clashes?'strong':'span',String(c.clashes))))
  row('Scoring',columns.map(c=>c.fields.Scoring))
  row('Score (kcal/mol)',columns.map(c=>c.score.toFixed(3)))
  if(columns.some(c=>c.rescore!=null))row('Vinardo rescore',columns.map(c=>c.rescore!=null?c.rescore.toFixed(3)+' · rank '+c.secondaryRank:'Off'))
  divider('Contacts · distance (Å) and change vs A')
  for(const r of rows){
    const values=r.distances.map((d,i)=>{
      const label=node('span',d==null?'Omitted':minText(d)+' · '+r.changes[i])
      label.className='pc'+r.changes[i]
      return label
    })
    row(r.site,values,r.focus?'pcFocus':'')
  }
  const extra=fields.filter(x=>!['Seed · rank','Scoring','Task'].includes(x.name))
  const shown=extra.filter(f=>f.different)
  divider(shown.length?'Preparation and search differences':'No recorded preparation differences')
  for(const f of shown)row(f.name,f.values,'pcDifference')
  divider('Task and shared protocol')
  row('Task',columns.map(c=>c.fields.Task))
  for(const f of extra.filter(f=>!f.different))row(f.name,f.values)
  const note=node('p','Scores come from the original job. Compare ranks only within one search. Proximity cannot establish a chemical bond or drug efficacy.')
  wrapper.append(heading,text,table,note)
  root.append(wrapper)
  root.parentElement.scrollTop=0
}
