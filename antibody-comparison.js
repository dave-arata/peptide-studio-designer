// Paired reference review. All coordinates are those of the two archived models.
// An optional unnumbered pair is a separate, sequence-only observation.
import {compareFab} from './fab.js'
import {defineRegions,availableLabels} from './antibody-regions.js'
import {frameworkMatches} from './pair-review.js'
import {align} from './chain-matching.js'
import {csv} from './reports.js'

const roles={heavy:'Heavy',light:'Light'}
const standard=s=>typeof s==='string'&&/^[ACDEFGHIKLMNPQRSTVWY]$/.test(s)
const unique=a=>Array.from(new Set(a.filter(Boolean)))
const note=(...messages)=>unique(messages).join(' ')
const label=s=>typeof s==='string'&&s.trim().length>0&&s.length<=300
const checkScheme=s=>{
  if(!['imgt','kabat','chothia'].includes(s))throw Error('Choose IMGT, Kabat or Chothia numbering.')
}

function validatePair(pair){
  if(pair==null)return
  const {heavy,light}=pair
  if(![heavy,light].every(s=>typeof s==='string'&&/^[ACDEFGHIKLMNPQRSTVWYX]{20,800}$/.test(s)))
    throw Error('Each paired sequence must contain 20–800 uppercase amino acid letters. X denotes an unknown.')
  return {heavy,light}
}
function positions(domain,role,scheme){
  if(domain?.role!==role||!Array.isArray(domain.positions)||!availableLabels(domain).includes('imgt'))
    throw Error('Missing or outdated '+role.toLowerCase()+' domain. Check the numbered reference.')
  if(domain.positions.some(p=>typeof p.letter!=='string'||p.letter.length!==1))
    throw Error('Missing residue in the numbered reference.')
  return defineRegions(domain,scheme,scheme).positions
}
function queryMapping(domain,observed,query){
  const mapping=new Map(),warnings=[]
  if(query==null){
    for(const p of observed)mapping.set(p.ri,{query:p.letter,queryIndex:p.index+1,uncertain:''})
    return {mapping,warnings,usable:true}
  }
  // Keep matching constant regions in the alignment when a supplied full chain
  // is closer in length to the complete record than to its variable domain.
  // Otherwise a long extension can spuriously split the final framework.
  const letters=Array.from(query,(letter,i)=>({letter,index:i+1}))
  const full=domain.sequence
  const useFull=typeof full==='string'&&full.length<=1000&&observed.every(p=>full[p.index]===p.letter)&&
    Math.abs(query.length-full.length)<Math.abs(query.length-observed.length)
  const index=new Map(observed.map(p=>[p.index,p]))
  const scope=useFull?Array.from(full,(letter,i)=>index.get(i)||{letter}):observed
  const rows=align(scope,letters).rows
  let ambiguous=0,shared=0,same=0
  for(const {x,y,ambiguous:unclear} of rows){
    if(x?.ri==null)continue
    let reason=''
    if(unclear){reason='Ambiguous query alignment.';ambiguous++}
    else if(!y)reason='No paired query residue.'
    else if(!standard(y.letter)||!standard(x.letter))reason='Unknown residue in query or parent.'
    if(reason){
      mapping.set(x.ri,{query:null,queryIndex:null,uncertain:reason})
      continue
    }
    shared++
    if(x.letter===y.letter)same++
    mapping.set(x.ri,{query:y.letter,queryIndex:y.index,
      uncertain:x.letter===y.letter?'':'Query differs from the archived residue.'})
  }
  const other=query.length-shared
  if(same<observed.length)warnings.push('Numbering is projected from the parent. Verify this non-identical alignment before interpreting differences.')
  if(ambiguous)warnings.push(ambiguous+' positions with tied query alignments excluded.')
  if(other)warnings.push(other+' query residues outside the unambiguous domain mapping.')
  // Conservative display safeguards, not validation of the query's domain or locus.
  const usable=shared>=0.7*observed.length&&same>=0.6*shared
  if(!usable)warnings.push('Weak mapping. Human comparisons withheld below 70% unambiguous domain coverage or 60% identity.')
  return {mapping,warnings,usable}
}

// Reference identity is always scored on the panel's own IMGT columns even
// when the viewer shows Kabat or Chothia CDR boundaries.
function frameworkTable(domain,sites,panel,requested,usable){
  const positions=usable?sites.filter(s=>s.ri!=null&&standard(s.query)).map(s=>({imgt:s.imgt,letter:s.query})):[]
  const matches=frameworkMatches({role:domain.role,positions},panel)
  const choices=matches.map(({allele,id,locus,release,same,shared,reference,identity})=>
    ({key:release+'/'+id,allele,locus,release,same,shared,reference,identity}))
  const lookup=new Map(choices.map(c=>[c.key,c]))
  if(!choices.length||lookup.size!==choices.length)throw Error('Missing or duplicate OGRDB references in this release.')
  const keys=requested===undefined?choices.slice(0,3).map(c=>c.key):requested
  if(!Array.isArray(keys)||!keys.length||keys.length>4||new Set(keys).size!==keys.length)
    throw Error('Choose one to four different human references for each chain.')
  const columns=panel.ranges.flatMap(([start,end])=>Array.from({length:end-start+1},(_,i)=>String(i+start)))
  const selected=keys.map(key=>{
    if(!lookup.has(key))throw Error('A selected human reference is unavailable in this release. Restore its original panel.')
    const {release,locus}=lookup.get(key)
    const set=panel.sets.find(s=>s.release===release&&s.locus===locus)
    const entry=set?.rows.find(r=>release+'/'+r.id===key)
    if(!entry)throw Error('Human reference unavailable. Restore the original panel.')
    return entry.framework
  })
  const changes=[]
  if(usable)for(const s of sites){
    const i=columns.indexOf(s.imgt)
    if(i<0||!standard(s.query)||s.ri==null)continue
    const letters=selected.map(row=>row[i]==='.'?null:row[i])
    if(!letters.some(letter=>letter!=null&&letter!==s.query))continue
    changes.push({ri:s.ri,author:s.author,imgt:s.imgt,label:s.label,region:s.region,from:s.query,letters,
      uncertain:note(s.uncertain,letters.includes(null)?'Reference gap.':'',
        s.region.startsWith('CDR')?'IMGT framework column inside the displayed CDR.':'')})
  }
  return {choices,changes,keys:[...keys]}
}

function oneChain(a,b,role,scheme,sequence,panel,requested){
  const observed=positions(a,role,scheme)
  positions(b,role,scheme)
  const result=compareFab(a,b,scheme,scheme)
  const {mapping,warnings,usable}=queryMapping(a,observed,sequence)
  const sites=result.rows.map(row=>{
    const {region,ri,author,label,imgt,from,donorRi,donorAuthor,donorLabel,donorRegion,letter,distance}=row
    const m=mapping.get(ri)
    const uncertain=note(m?.uncertain,ri==null||donorRi==null?'Unpaired IMGT position.':
      region!==donorRegion?'Region assignments differ.':'',ri!=null&&donorRi!=null&&distance==null?'No unique occupied Cα pair.':'',
      !usable&&ri!=null?'Low query alignment support.':'')
    return {region,ri,author,label,imgt,from,donorRi,donorAuthor,donorLabel,donorRegion,letter,distance,
      query:m?.query??null,queryIndex:m?.queryIndex??null,uncertain}
  })
  const regions=result.regions.map(r=>{
    const p=sites.filter(s=>s.region===r.name),d=sites.filter(s=>s.donorRegion===r.name)
    const mapped=p.filter(s=>standard(s.query)&&standard(s.from))
    const queryMatched=mapped.length,queryIdentical=mapped.filter(s=>s.query===s.from).length
    const reason=note(r.reason,r.measured<r.matched?'Incomplete Cα coverage.':'',
      queryMatched<p.length?'Incomplete query mapping.':'',queryIdentical<queryMatched?'Query differs here.':'',
      !usable?'Low query alignment support.':'')
    return {name:r.name,start:p[0]?.label??null,end:p.at(-1)?.label??null,
      donorStart:d[0]?.donorLabel??null,donorEnd:d.at(-1)?.donorLabel??null,
      parent:r.parent,donor:r.donor,matched:r.matched,identical:r.identical,identity:r.identity,gaps:r.gaps,
      measured:r.measured,rmsd:r.rmsd,reason,queryMatched,queryIdentical}
  })
  const {choices,changes,keys}=frameworkTable(a,sites,panel,requested,usable)
  const chain={id:a.id,donorId:b.id,regions,sites,choices,changes,warnings:unique([...warnings,...result.warnings])}
  return {chain,keys}
}

export function compareAntibodies(input,parentDomains,donorDomains,panel){
  const {version,parent,donor,scheme}=input
  if(![version,parent,donor].every(label))throw Error('Select a library version, parent and donor.')
  checkScheme(scheme)
  const pair=validatePair(input.pair)
  const chains={},references={},warnings=[]
  if(input.references!=null&&(!Object.hasOwn(input.references,'heavy')||!Object.hasOwn(input.references,'light')))
    throw Error('Restore both heavy and light reference selections.')
  if(pair)warnings.push('Coordinates and RMSD describe the parent and donor only. Query numbering is inferred by alignment.')
  for(const domains of [parentDomains,donorDomains]){
    if(!domains?.heavy||!domains.light||domains.heavy.id===domains.light.id)
      throw Error('The model needs distinct heavy and light chains.')
  }
  for(const [key,role] of Object.entries(roles)){
    const {chain,keys}=oneChain(parentDomains[key],donorDomains[key],role,scheme,pair?.[key],panel,input.references?.[key])
    chains[key]=chain
    references[key]=keys
  }
  return {version,parent,donor,scheme,...(pair?{pair}:{}),references,chains,warnings}
}

// Complete-link sequence groups. Check every member so a run of intermediate
// sequences cannot merge dissimilar endpoints. These are not structural classes.
function similar(a,b){
  let same=0
  for(let i=0;i<a.length;i++)if(a[i]===b[i]&&standard(a[i]))same++
  return same>=0.8*a.length
}
export function clusterLoops(records,scheme){
  checkScheme(scheme)
  const groups=[],ids=new Set()
  const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
  for(const record of [...records].sort(order)){
    if(!label(record.id)||ids.has(record.id))throw Error('Use distinct library record IDs.')
    ids.add(record.id)
    for(const [key,role] of Object.entries(roles)){
      const sites=positions(record[key],role,scheme)
      for(const region of ['CDR1','CDR2','CDR3']){
        const span=sites.filter(p=>p.region===region),sequence=span.map(p=>p.letter).join('')
        const length=span.length
        const candidates=groups.filter(g=>g.role===role&&g.region===region&&g.length===length)
        let group=candidates.find(g=>g.members.every(m=>similar(m.sequence,sequence)))
        if(!group){
          const id=role[0]+region.at(-1)+'-'+length+'-'+(candidates.length+1)
          groups.push(group={id,role,region,length,members:[]})
        }
        group.members.push({id:record.id,name:record.name,chain:record[key].id,sequence,
          start:span[0].displayLabel,end:span.at(-1).displayLabel})
      }
    }
  }
  return groups
}

export function comparisonCSV(report){
  const rows=[],{version,parent,donor,scheme}=report
  for(const [key,role] of Object.entries(roles)){
    const chain=report.chains[key]
    const base={version,parent,donor,scheme,role,chain:chain.id,donor_chain:chain.donorId}
    const add=(record,data)=>rows.push({record,...base,...data})
    for(const {rmsd,...r} of chain.regions)add('region',{...r,rmsd_A:rmsd})
    for(const {distance,...s} of chain.sites)add('site',{...s,CA_distance_A:distance})
    for(const [i,k] of report.references[key].entries()){
      const c=chain.choices.find(row=>row.key===k)
      if(!c)throw Error('A selected human reference is unavailable.')
      add('reference',{...c,position:i+1})
      for(const {letters,...d} of chain.changes)add('difference',{...d,key:k,position:i+1,reference_letter:letters[i]})
    }
    for(const message of [...report.warnings,...chain.warnings])add('warning',{message})
  }
  const fields=unique(rows.flatMap(Object.keys))
  return csv([fields,...rows.map(row=>fields.map(field=>row[field]))])
}
