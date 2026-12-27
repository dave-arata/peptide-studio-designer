import {mapNumbering,sequences} from './engineering.js'
import {availableDefinitions,availableLabels,defineRegions} from './antibody-regions.js'
import {pointTransform} from './comparison.js'
import {AA,substitutionSite} from './model.js'
import {csv} from './reports.js'

const regionNames=['FR1','CDR1','FR2','CDR2','FR3','CDR3','FR4']
const position=r=>String(r.number)+(r.icode||'')
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)

// Only exact observed polymer sequences may reuse a reference assignment.
// Chain IDs and residue numbers are local to each coordinate file.
export function fabDomains({model,roles={}},cache={}) {
  const templates=new Map()
  for(const [source,entry] of Object.entries(cache))for(const chain of entry.chains)
    if(chain.ok)templates.set(chain.sequence,{source,chain,version:entry.version})
  const result=[]
  for(const {id,sequence} of sequences(model)) {
    const assignment=roles[id]
    if(assignment?.numberingStale)continue
    let row=assignment,source='Project'
    if(!row?.positions) {
      const match=templates.get(sequence)
      if(!match||assignment?.role&&![match.chain.role,'Protein'].includes(assignment.role))continue
      source=match.source
      row=mapNumbering(model,{chains:[{...match.chain,id}],version:match.version})[0]
      if(assignment?.cdrs?.length===3)row={...row,cdrs:assignment.cdrs}
    }
    if(!availableLabels(row).includes('imgt')||!availableDefinitions(row).length)continue
    const indices=[]
    model.residues.forEach((r,i)=>{if(!r.hetero&&r.chain===id)indices.push(i)})
    const positions=row.positions.map(p=>({...p,ri:indices[p.index]}))
    if(positions.some(p=>{
      const r=model.residues[p.ri]
      return !r||p.author!==position(r)||p.letter!==r.letter
    }))continue
    result.push({...row,id,positions,model,source,sequence})
  }
  return result
}

// Require a unique, occupied atom for a coordinate measurement. Keep the
// sequence comparison even when a Cα is unavailable.
function observed(domain,definition,display) {
  const {model}=domain
  const mapped=defineRegions(domain,definition,display)
  return mapped.positions.map(p=>{
    const r=model.residues[p.ri]
    if(!r||r.chain!==domain.id||position(r)!==p.author||r.letter!==p.letter)
      throw Error('The observed chain changed. Repeat antibody numbering.')
    const atoms=r.atoms.map(i=>model.atoms[i])
    function atom(name){
      const matches=atoms.filter(a=>a.name===name)
      const [a]=matches
      return matches.length===1&&!a.altloc?.trim()&&a.element===name[0]&&(a.occupancy??1)>0&&
        [a.x,a.y,a.z].every(Number.isFinite)?a:null
    }
    return {...p,segment:r.segment,n:atom('N'),ca:atom('CA'),c:atom('C')}
  })
}

// Merge two observed orders at common IMGT anchors. Never sort insertion
// codes as strings: 112B, 112A, 112 is a legitimate observed order.
function merge(parent,donor) {
  const result=[],lookup=new Map(donor.map((p,i)=>[p.imgt,i]))
  const present=new Set(parent.map(p=>p.imgt))
  let cursor=0
  for(const a of parent) {
    const i=lookup.get(a.imgt)
    if(i===undefined) {
      while(cursor<donor.length&&!present.has(donor[cursor].imgt)&&
            parseInt(donor[cursor].imgt,10)<parseInt(a.imgt,10))result.push([null,donor[cursor++]])
      result.push([a,null])
      continue
    }
    if(i<cursor)throw Error('Conflicting order of IMGT insertion labels. Check the numbering tables.')
    while(cursor<i)result.push([null,donor[cursor++]])
    result.push([a,donor[cursor++]])
  }
  while(cursor<donor.length)result.push([null,donor[cursor++]])
  return result
}

function contiguous(a,b) {
  if(!a?.c||!b?.n||a.segment!==b.segment||a.index+1!==b.index)return false
  const length=distance(a.c,b.n)
  return length>=1&&length<=1.8
}

function intact(chain,name) {
  const first=chain.findIndex(p=>p.region===name)
  const last=chain.findLastIndex(p=>p.region===name)
  if(first<=0||last===chain.length-1)return false
  for(let i=first;i<=last;i++)
    if(!chain[i].ca||!contiguous(chain[i-1],chain[i])||!contiguous(chain[i],chain[i+1]))return false
  return true
}

function trace(chain,transform) {
  const lines=[]
  chain.forEach((p,i)=>{
    const add=(a,b)=>{if(a&&b)lines.push({a:transform(a),b:transform(b),region:p.region})}
    if(contiguous(chain[i-1],p))add(chain[i-1].c,p.n)
    add(p.n,p.ca)
    add(p.ca,p.c)
  })
  return lines
}

function blockedReason(model,a,b) {
  if(!a||!b)return 'Unpaired IMGT position.'
  if(a.region!==b.region)return 'Region assignments differ at this position.'
  if(!Object.hasOwn(AA,a.letter)||!Object.hasOwn(AA,b.letter))return 'Requires standard amino acids.'
  if(!a.ca||!b.ca)return 'Missing or ambiguous Cα coordinates.'
  if(a.letter!==b.letter) {
    try {substitutionSite(model,a.ri).build(b.letter)}
    catch(error){return error.message}
  }
  return ''
}

// Identity uses paired IMGT positions in the specified region on both sides.
// RMSD uses the measurable subset of these pairs, under the single framework
// transform. There is no second, loop-specific fit.
function summarize(name,rows,parentSites,donorSites) {
  const contains=region=>name==='Framework'?region?.startsWith('FR'):region===name
  const parent=parentSites.filter(p=>contains(p.region)).length
  const donor=donorSites.filter(p=>contains(p.region)).length
  const pairs=rows.filter(p=>contains(p.region)&&contains(p.donorRegion))
  const matched=pairs.length,identical=pairs.filter(p=>!p.changed&&Object.hasOwn(AA,p.from)).length
  const distances=pairs.map(p=>p.distance).filter(Number.isFinite)
  const gaps=parent+donor-2*matched
  const measured=distances.length
  const rmsd=measured?Math.sqrt(distances.reduce((sum,d)=>sum+d*d,0)/measured):null
  let reason=''
  if(parent!==donor)reason='Different observed lengths ('+parent+' vs '+donor+').'
  else if(gaps)reason='Gaps or region boundaries prevent a complete transfer.'
  else if(!matched)reason='This interval has no matching positions.'
  else if(name.startsWith('CDR')&&(!intact(parentSites,name)||!intact(donorSites,name)))
    reason='Missing backbone coordinates or a chain break at this loop.'
  else reason=pairs.find(p=>p.blocked)?.blocked||''
  return {name,parent,donor,matched,identical,identity:matched?identical/matched:null,gaps,measured,
    rmsd,reason,canGraft:!reason}
}

export function compareFab(parent,donor,definition='imgt',display='author') {
  if(!parent||!donor||parent.role!==donor.role)
    throw Error('Compare two heavy chains or two light chains.')
  const first=observed(parent,definition,display),second=observed(donor,definition,display)
  const pairs=merge(first,second)
  const anchors=pairs.filter(([a,b])=>a?.ca&&b?.ca&&a.region.startsWith('FR')&&b.region.startsWith('FR'))
    .map(([reference,current])=>({reference,current}))
  if(anchors.length<20)throw Error('A framework fit requires at least 20 matched, unambiguous framework Cα pairs.')
  const transform=pointTransform(anchors)
  const rows=pairs.map(([a,b])=>({
    imgt:a?.imgt??b.imgt,region:a?.region??null,donorRegion:b?.region??null,
    ri:a?.ri??null,donorRi:b?.ri??null,author:a?.author??null,donorAuthor:b?.author??null,
    label:a?.displayLabel??null,donorLabel:b?.displayLabel??null,from:a?.letter??null,letter:b?.letter??null,
    distance:a?.ca&&b?.ca?distance(a.ca,transform(b.ca)):null,changed:!!a&&!!b&&a.letter!==b.letter,
    blocked:blockedReason(parent.model,a,b)
  }))
  const summarizeRegion=name=>summarize(name,rows,first,second)
  const framework=summarizeRegion('Framework')
  const regions=regionNames.map(summarizeRegion)
  const warnings=[]
  if(rows.some(p=>!p.from||!p.letter))warnings.push('Unpaired positions are excluded from identity, RMSD and edits.')
  if(rows.some(p=>p.from&&p.letter&&p.region!==p.donorRegion))
    warnings.push('Some IMGT pairs cross the selected region boundaries and are excluded from transfers.')
  if(rows.some(p=>p.from&&p.letter&&p.distance===null))
    warnings.push('RMSD omits unavailable or ambiguous Cα coordinates.')
  if(framework.gaps)warnings.push('Framework edits can cover aligned sites only.')
  return {framework,regions,rows,lines:trace(second,transform),warnings,definition,display,
    parent:parent.id,donor:donor.id,role:parent.role,parentSource:parent.source,donorSource:donor.source}
}

export function fabCSV(result,plan) {
  const {rows,definition,display,parent,donor,parentSource,donorSource,role,framework}=result
  const decision=r=>{
    if(!r.changed||r.blocked||!plan.considered.has(r.ri))return 'Unreviewed'
    return plan.selected.has(r.ri)?'Take donor':'Retain parent'
  }
  return csv([['parent_numbering_source','parent_chain','donor_numbering_source','donor_chain','role',
    'cdr_definition','display_scheme','IMGT','parent_region','donor_region','parent_author','donor_author',
    'parent_label','donor_label','parent_aa','donor_aa','CA_distance_A','framework_CA_pairs',
    'framework_RMSD_A','changed','site_exclusion','whole_region_exclusion',
    ...plan?['parent_name','donor_name','review_decision']:[]],
    ...rows.map(r=>[parentSource,parent,donorSource,donor,role,definition,display,r.imgt,r.region,r.donorRegion,
      r.author,r.donorAuthor,r.label,r.donorLabel,r.from,r.letter,r.distance,framework.measured,framework.rmsd,
      r.changed,r.blocked,result.regions.find(s=>s.name===(r.region||r.donorRegion))?.reason,
      ...plan?[plan.parentName,plan.donorName,decision(r)]:[]])])
}
