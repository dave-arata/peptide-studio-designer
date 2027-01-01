import {AA} from './model.js'
import {align,pairChains} from './chain-matching.js'
import {fabDomains} from './fab.js'
import {availableDefinitions,defineRegions} from './antibody-regions.js'
import {residueReport,methods,scope,plotModelId} from './residue-plots-model.js'
import {csv} from './reports.js'

export const reviewMethods=[
  'Chain matching uses reciprocal unique best sequence matches with at least 50% identity over the covered span. Ties remain unresolved. Alignment uses observed order with match +3, mismatch −2 and gap −3.',
  'Coverage counts uniquely aligned, known residues divided by reference length. Identity counts exact matches among those aligned. The consensus uses one vote per entry per reference position and ? for ties. Support below two is provisional.',
  methods.exposed+' '+scope,
  'Sequence screens use observed peptide continuity. N-X-S/T excludes proline. NG, DG, methionine and unpaired cysteine are review contexts. They do not establish glycosylation, chemical instability or reactivity.',
  'A patch links at least three complete residues with ≥25 Å² total exposure and side-chain heavy atoms within 5 Å. Classes use AVILMFWYP, KR or DE. Charge is a sequence proxy. Aggregation, solubility and pH effects are not predicted.',
  'Disulfide review uses SG–SG graph edges or distances ≤2.5 Å. Distances outside 1.8–2.3 Å are flagged. Proximity does not establish an oxidized bond.',
  'CDR locations use exact sequence numbering or explicit project intervals. Continuity requires unique occupied N, Cα and C atoms, peptide links and observed flanks. Heavy/light contacts count unique Cα pairs ≤8 Å and cannot establish biological pairing.'
]
const xyz=a=>a?[a.x,a.y,a.z]:null
const distance=(a,b)=>a&&b?Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]):Infinity
const loc=r=>String(r.number)+(r.icode||'')
const canonical=r=>AA[r.letter]===r.name&&!r.stereo?r.letter:'X'
const compact=row=>({entryId:row.entryId,title:row.title,revision:row.revision,modelId:row.modelId})
const range=(item)=>item&&item.letter!=='X'
function uniqueAtom(model,r,name){
  const atoms=r.atoms.map(i=>model.atoms[i]).filter(a=>a.name===name)
  if(atoms.length!==1||atoms[0].altloc?.trim()||atoms[0].occupancy<=0)return null
  return xyz(atoms[0])
}
function domainInfo(chain,role,domain,scheme){
  const known=domain&&availableDefinitions(domain)
  const assigned=domain?.role||role?.role||'Protein'
  const entry={role:assigned,origin:role?.numberingStale?'Stale numbering':'Project annotations',scheme:'author',cdrs:[],version:''}
  if(!['Light','Heavy'].includes(assigned)||role?.numberingStale)return entry
  let ranges=role?.cdrs||[]
  if(known?.includes(scheme)){
    const d=defineRegions(domain,scheme,scheme)
    entry.scheme=scheme
    entry.origin=domain.source
    entry.version=String(domain.version||'')
    ranges=d.cdrs
    const index=new Map(d.positions.map(p=>[p.ri,p]))
    for(const item of chain.items){
      const p=index.get(item.ri)
      if(p){item.region=p.region;item.numbered=p.displayLabel}
    }
  }
  for(const name of ['CDR1','CDR2','CDR3']){
    const bounds=ranges.find(x=>x.name===name)
    const at=address=>chain.items.findIndex(s=>s.address===String(address)&&!s.duplicate)
    const start=bounds?at(bounds.start):-1,end=bounds?at(bounds.end):-1
    const observed=start>=0&&end>=start?chain.items.slice(start,end+1):[]
    const covered=observed.length>0&&start>0&&end+1<chain.items.length
    const complete=covered&&observed.every(s=>s.connected&&s.backbone&&range(s))&&
      chain.items[start-1].backbone&&chain.items[end+1].backbone&&chain.items[end+1].connected
    if(entry.scheme==='author')for(const s of observed)s.region=name
    entry.cdrs.push({chain:chain.chain,name,sites:observed.map(x=>x.ri),complete:!!complete,
      start:observed[0]?.address||'',end:observed.at(-1)?.address||'',
      reason:complete?'':!observed.length?'No unique observed bounds':!covered?'A flank is absent':'Missing or ambiguous backbone, sequence or peptide link'})
  }
  return entry
}

function developability(model,chains,findings){
  const all=chains.flatMap(c=>c.items)
  const flag=(type,rows,detail)=>findings.push({type,sites:rows.map(s=>s.ri),labels:rows.map(s=>s.label).join(', '),detail,
    area:rows.every(s=>Number.isFinite(s.exposed))?rows.reduce((n,s)=>n+s.exposed,0):null})
  for(const {items} of chains)for(const [i,a] of items.entries()){
    const b=items[i+1],c=items[i+2]
    if(a.letter==='M')flag('Methionine',[a],'Inspect local environment for oxidation susceptibility.')
    if(b?.connected&&b.letter==='G'&&'ND'.includes(a.letter))flag(a.letter+'G context',[a,b],'Review the sequence context and solvent exposure.')
    if(a.letter==='N'&&b?.connected&&c?.connected&&!['P','X'].includes(b.letter)&&['S','T'].includes(c.letter))
      flag('N-linked sequon',[a,b,c],'Potential site only. Modification and occupancy are unknown.')
  }
  const cysteine=all.filter(s=>s.letter==='C'),linked=new Set(),paired=new Set()
  for(const [i,j] of model.bonds){
    const [a,b]=[model.atoms[i],model.atoms[j]]
    if(a.name==='SG'&&b.name==='SG')linked.add([a.ri,b.ri].sort((i,j)=>i-j).join(','))
  }
  if(cysteine.length>600)throw Error('Too many cysteines for interactive comparison. Select a smaller entry.')
  for(const [i,a] of cysteine.entries()){
    for(const b of cysteine.slice(i+1)){
      const d=distance(a.sg,b.sg),bond=linked.has(a.ri+','+b.ri)
      if(!bond&&d>2.5)continue
      const note=!Number.isFinite(d)?'Distance unavailable':d.toFixed(2)+' Å'+(d<1.8||d>2.3?' · Check geometry':'')
      flag(bond?'Disulfide link':'Sulfur proximity',[a,b],note+(bond?' · Working bond graph':' · No graph edge'))
      if(bond){paired.add(a);paired.add(b)}
    }
  }
  for(const s of cysteine)if(!paired.has(s))flag('Cysteine',[s],s.sg?'No disulfide in the working graph.':'No unique occupied Sγ position.')
  let budget=1500000
  for(const [letters,type] of [['AVILMFWYP','Hydrophobic patch'],['KR','Basic patch'],['DE','Acidic patch']]){
    const candidates=all.filter(a=>letters.includes(a.letter)&&a.exposed>=25&&a.complete)
    const groups=new Map(),roots=candidates.map((_,i)=>i),cells=new Map()
    function root(i){while(i!==roots[i]){roots[i]=roots[roots[i]];i=roots[i]}return i}
    for(const [i,s] of candidates.entries()){
      const r=model.residues[s.ri],used=new Set()
      for(const id of r.atoms){
        const a=model.atoms[id]
        if(/^(H|D|T)$/.test(a.element)||/^(CA|N|C|O|OXT)$/.test(a.name)||a.occupancy<=0||a.altloc?.trim()||used.has(a.name))continue
        used.add(a.name)
        const p=xyz(a),[x,y,z]=p.map(n=>Math.floor(n/5))
        for(let ix=x-1;ix<=x+1;ix++)for(let iy=y-1;iy<=y+1;iy++)for(let iz=z-1;iz<=z+1;iz++){
          const group=cells.get([ix,iy,iz].join(','))
          if(!group)continue
          if((budget-=group.length)<0)throw Error('Patch review exceeded the local density limit. Check overlapping copies.')
          for(const [j,q] of group)if(i!==j&&distance(p,q)<=5)roots[root(i)]=root(j)
        }
        const key=[x,y,z].join(',')
        if(!cells.has(key))cells.set(key,[])
        cells.get(key).push([i,p])
      }
    }
    candidates.forEach((s,i)=>{const k=root(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(s)})
    for(const rows of groups.values())if(rows.length>=3)
      flag(type,rows,rows.length+' exposed residues · '+(type==='Hydrophobic patch'?'Review possible self-association.':'Sequence proxy, no assigned pH.'))
  }
}

export function proteinEntry(doc,cache={},scheme='imgt'){
  const {model}=doc
  if(model.atoms.length>55000)throw Error('Use a smaller entry for interactive protein review (55,000 atoms per entry).')
  const report=residueReport(model),groups=new Map(),lookup=new Map(),notes=[],findings=[]
  let domains=[]
  try{domains=fabDomains(doc,cache)}catch{notes.push('A numbering record could not be checked. Review chain assignments.')}
  if(report.areaNote)notes.push(report.areaNote)
  for(const row of report.rows){
    const {ri,quality,exposed,complete,missing}=row
    const r=model.residues[ri],chain=r.chain
    if(!groups.has(chain))groups.set(chain,{chain,items:[]})
    const items=groups.get(chain).items,prior=items.at(-1)
    const ca=uniqueAtom(model,r,'CA'),n=uniqueAtom(model,r,'N'),c=uniqueAtom(model,r,'C'),sg=r.name==='CYS'?uniqueAtom(model,r,'SG'):null
    const d=distance(prior?.c,n)
    const item={ri,address:loc(r),label:(chain||'–')+' '+r.name+' '+loc(r),letter:canonical(r),ca,c,sg,quality,complete,exposed,missing,
      backbone:!!(ca&&n&&c),segment:r.segment,connected:!!prior&&prior.segment===r.segment&&d>.95&&d<1.85}
    const key=JSON.stringify([chain,item.address])
    if(lookup.has(key))item.duplicate=lookup.get(key).duplicate=true
    lookup.set(key,item)
    items.push(item)
  }
  const chains=[...groups.values()]
  if(!chains.length)throw Error('No polymer residues in '+doc.name+'.')
  if(chains.length>64)throw Error('Compare at most 64 polymer chains per entry.')
  for(const group of chains){
    const {chain,items}=group
    group.segment=items[0].segment
    for(const item of items)item.site={ri:item.ri}
    const domain=domains.find(d=>d.id===chain)
    Object.assign(group,domainInfo(group,doc.roles?.[chain],domain,scheme))
    if(group.cdrs.some(x=>!x.complete))notes.push('Chain '+chain+' has unresolved CDR positions.')
    if(doc.roles?.[chain]?.numberingStale)notes.push('Chain '+chain+' needs fresh antibody numbering.')
    group.sequence=items.map(s=>s.letter).join('')
  }
  developability(model,chains,findings)
  return {entryId:doc.entryId,title:doc.name,revision:doc.cursor,modelId:plotModelId(doc),source:doc.source||'Local entry',
    chains,notes,findings,properties:doc.properties||{},edits:(doc.history||[]).slice(0,doc.cursor).map((e,i)=>({revision:i+1,action:e.action,summary:e.summary||e.action})),
    residues:report.rows.length,outliers:report.rows.filter(s=>s.quality==='Outlier').length,
    unclassified:report.rows.filter(s=>s.quality==='Missing').length}
}

export function antibodyPair(entry,choice={}){
  function role(name,id){
    const rows=entry.chains.filter(c=>c.role===name)
    if(id!=null)return rows.find(c=>c.chain===id)
    return rows.length===1?rows[0]:null
  }
  const h=role('Heavy',choice.heavy),l=role('Light',choice.light)
  if(!h||!l||h.chain===l.chain)return {valid:false,complete:false,cdrs:[],reason:'Choose one annotated heavy and one annotated light chain. Multiple alternatives require explicit selection.'}
  const cdrs=[...h.cdrs,...l.cdrs],complete=cdrs.length===6&&cdrs.every(c=>c.complete)
  let contacts=0,observed=0
  const sites=[]
  if(h.items.length*l.items.length<=1200000){
    for(const a of h.items)for(const b of l.items){
      if(!a.ca||!b.ca)continue
      observed++
      if(distance(a.ca,b.ca)<=8){contacts++;sites.push(a.ri,b.ri)}
    }
  }
  const scheme=h.scheme===l.scheme?h.scheme:'mixed'
  const warnings=[!complete?'Incomplete loop coverage.':null,!observed?'Pair geometry unavailable.':!contacts?'No observed Cα contacts at 8 Å.':null,scheme==='mixed'?'Numbering schemes differ.':null]
  return {heavy:h.chain,light:l.chain,valid:true,complete,cdrs,scheme,contacts:observed?contacts:null,sites:[...new Set(sites)],reason:warnings.filter(Boolean).join(' ')}
}

function mapPair(x,y,same=false){
  const rows=same?x.items.map(a=>({x:a,y:a,ambiguous:!!a.duplicate})):align(x.items,y.items).rows
  const columns=rows.map(({x:a,y:b,ambiguous})=>{
    const kind=ambiguous?'Ambiguous':!a?'Insertion':!b?'Deletion':!range(a)||!range(b)?'Unknown':a.letter===b.letter?'Match':'Change'
    return {ref:a?.ri??null,mobile:b?.ri??null,kind}
  })
  const identical=columns.filter(r=>r.kind==='Match').length,changes=columns.filter(r=>r.kind==='Change').length
  return {reference:x.chain,moving:y.chain,columns,identical,changes,
    gaps:columns.filter(s=>s.ref==null||s.mobile==null).length,
    ambiguous:columns.filter(s=>s.kind==='Ambiguous'||s.kind==='Unknown').length,
    paired:identical+changes,coverage:(identical+changes)/x.items.length,
    identity:identical+changes?identical/(identical+changes):null}
}
export function compareEntries(entries,id){
  const reference=entries.find(e=>e.entryId===id)
  if(!reference)throw Error('Choose an open reference entry.')
  const budget={cells:16000000},votes=new Map()
  const rows=entries.map(entry=>{
    const same=entry===reference
    const {pairs,excluded}=same?{pairs:reference.chains.map(x=>({x,y:x})),excluded:[]}:pairChains(reference.chains,entry.chains,budget)
    const mapped=pairs.map(({x,y})=>mapPair(x,y,same))
    const lookup=new Map(entry.chains.flatMap(c=>c.items.map(i=>[i.ri,i])))
    for(const pair of mapped)for(const c of pair.columns){
      if(!['Match','Change'].includes(c.kind))continue
      if(!votes.has(c.ref))votes.set(c.ref,new Map())
      const v=votes.get(c.ref),letter=lookup.get(c.mobile).letter
      v.set(letter,(v.get(letter)||0)+1)
    }
    const sum=key=>mapped.reduce((n,r)=>n+r[key],0),paired=sum('paired')
    return {...compact(entry),mapped,excluded,paired,coverage:paired/reference.residues,
      identity:paired?sum('identical')/paired:null,changes:paired?sum('changes'):null,gaps:mapped.length?sum('gaps'):null,
      uncertain:sum('ambiguous'),outliers:entry.outliers,unclassified:entry.unclassified,flags:entry.findings.length}
  })
  const consensus=[]
  for(const c of reference.chains)for(const s of c.items){
    const sorted=[...(votes.get(s.ri)||[])].sort((a,b)=>b[1]-a[1])
    const n=sorted.reduce((n,[,v])=>n+v,0)
    consensus.push({ri:s.ri,letter:sorted.length&&sorted[0][1]!==sorted[1]?.[1]?sorted[0][0]:'?',support:n,top:sorted[0]?.[1]||0})
  }
  return {referenceId:id,rows,consensus}
}

export function proteinReview(docs,id,cache={},scheme='imgt'){
  if(!docs.length||docs.length>16)throw Error('Review 1–16 entries at a time.')
  if(docs.reduce((n,d)=>n+d.model.atoms.length,0)>105000)throw Error('Review up to 105,000 atoms at a time. Select fewer entries.')
  const entries=docs.map(doc=>proteinEntry(doc,cache,scheme))
  return {format:'ps-protein-panel/1',entries,...compareEntries(entries,id),methods:reviewMethods}
}

export function panelCSV(report){
  const rows=[['entry_id','entry','revision','model','reference_id','chain_ref','chain_match','ref_site','ref_ri_0','site','ri_0','status','letter','region','numbered_position','rama','exposure_A2','consensus','support','coverage','identity','source']]
  const indexes=report.entries.map(e=>new Map(e.chains.flatMap(c=>c.items.map(x=>[x.ri,x]))))
  const ref=indexes[report.entries.findIndex(e=>e.entryId===report.referenceId)]
  const consensus=new Map(report.consensus.map(e=>[e.ri,e]))
  for(const [i,e] of report.entries.entries()){
    const base=[e.entryId,e.title,e.revision,e.modelId,report.referenceId]
    for(const p of report.rows[i].mapped)for(const c of p.columns){
      const x=ref.get(c.ref),y=indexes[i].get(c.mobile),v=consensus.get(c.ref)
      rows.push([...base,p.reference,p.moving,x?.label,c.ref,y?.label,c.mobile,c.kind,y?.letter,y?.region,y?.numbered,y?.quality,y?.exposed,v?.letter,v?.support,p.coverage,p.identity,e.source])
    }
    for(const row of report.rows[i].excluded)rows.push([...base,row.side==='reference'?row.chain:'',row.side==='moving'?row.chain:'','','','','',row.reason,'','','','','','','','','',e.source])
  }
  return csv(rows)
}
