import {AA} from './model.js'
import {csv} from './reports.js'
import {align} from './chain-matching.js'
import {residueReport} from './residue-plots-model.js'
import {representative} from './quality.js'

export const defaultRules=[
  {id:'sequon',name:'N-linked sequon',pattern:'N[^P][ST]',offset:0,enabled:true},
  {id:'ng',name:'Asn–Gly context',pattern:'NG',offset:0,enabled:true},
  {id:'dg',name:'Asp–Gly context',pattern:'DG',offset:0,enabled:true},
  {id:'met',name:'Methionine',pattern:'M',offset:0,enabled:true},
  {id:'cys',name:'Cysteine',pattern:'C',offset:0,enabled:true}
]
const letters=Object.keys(AA).join('')
const norm=x=>typeof x==='string'&&Object.hasOwn(AA,x)
const label=r=>(r.chain||'–')+' · '+r.name+' '+r.number+(r.icode||'')
const dist=(p,q)=>p&&q?Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z):null
const describe=d=>({name:d.name,revision:d.revision,entryId:d.entryId,chain:d.chain})
const major=(m,r)=>representative(m.atoms,r.atoms.filter(i=>!['H','D','T'].includes(m.atoms[i].element)))
const finite=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max

// A bounded motif language. User text is never executed as a regular expression.
export function compileRules(rules){
  if(!Array.isArray(rules)||rules.length>32)throw Error('Keep at most 32 motif rules.')
  const seen=new Set()
  return rules.map(rule=>{
    if(!rule||typeof rule.id!=='string'||!/^[\w-]{1,40}$/.test(rule.id)||seen.has(rule.id)||
      typeof rule.name!=='string'||!rule.name.trim()||rule.name.length>60||
      typeof rule.pattern!=='string'||rule.pattern.length>96||typeof rule.enabled!=='boolean')
      throw Error('Use distinct rule IDs, a short name and a pattern up to 96 characters.')
    seen.add(rule.id)
    const pattern=rule.pattern.toUpperCase().trim(),sets=[]
    for(let n=0;n<pattern.length;){
      let s=pattern[n++]
      if(s==='X')s=letters
      else if(s==='['){
        const end=pattern.indexOf(']',n),negate=pattern[n]==='^'
        const group=pattern.slice(n+Number(negate),end)
        if(end<0||!group||![...group].every(norm))throw Error('Use residue letters in brackets, e.g. [ST] or [^P].')
        n=end+1
        s=negate?[...letters].filter(v=>!group.includes(v)).join(''):group
      }else if(!norm(s))throw Error('Use amino acid letters, X, [ST] or [^P].')
      sets.push(s)
    }
    if(!sets.length||sets.length>16||!Number.isInteger(rule.offset)||rule.offset<0||rule.offset>=sets.length)
      throw Error('Use 1–16 positions and place the marker inside the motif.')
    return {id:rule.id,name:rule.name.trim(),pattern,offset:rule.offset,enabled:rule.enabled,sets}
  })
}
function sequence(model,chain){
  const items=[],keys=new Map()
  model.residues.forEach((r,ri)=>{
    if(r.hetero||r.chain!==chain)return
    const key=r.number+':'+(r.icode||'')
    const item={ri,letter:AA[r.letter]===r.name?r.letter:'X',number:r.number,icode:r.icode,segment:r.segment}
    if(keys.has(key))item.duplicate=keys.get(key).duplicate=true
    items.push(item)
    keys.set(key,item)
  })
  if(!items.length||items.length>2000)throw Error('Select a chain containing 1–2,000 observed residues.')
  return items
}
function siteTable(doc,rules,notes){
  const model=doc.model,items=sequence(model,doc.chain)
  const report=residueReport(model)
  const noB=model.generated||/alphafold|colabfold|predicted|idealized|template-based/i.test((doc.source||'')+' '+model.title)
  if(report.areaNote)notes.push(doc.name+' · '+report.areaNote)
  const atoms=model.atoms
  for(const [k,row] of items.entries()){
    const r=model.residues[row.ri],set=major(model,r)
    const byName=name=>atoms[set.get(name)]
    const prop=report.byIndex.get(row.ri)
    const values=[...set.values()].map(i=>atoms[i].bfactor)
    const prev=items[k-1],cn=dist(prev?.c,byName('N'))
    const linked=prev&&prev.segment===row.segment&&row.ri===prev.ri+1&&cn!=null&&cn>.95&&cn<1.85
    Object.assign(row,{name:r.name,label:label(r),exposed:prop?.exposed??null,nonpolar:prop?.nonpolar??null,
      sideAtoms:(prop?.sideAtoms||[]).map(i=>atoms[i]),sideArea:prop?.sideArea??null,
      bfactor:noB||!values.length||values.some(v=>!Number.isFinite(v)||v<=0)?null:values.reduce((a,b)=>a+b,0)/values.length,
      ca:byName('CA'),c:byName('C'),cb:byName('CB'),sg:byName('SG'),
      linked:!!linked,motifs:[],conserved:0,support:0,reason:prop?.missing||''})
  }
  for(const rule of rules){
    if(!rule.enabled)continue
    for(let k=0;k<=items.length-rule.sets.length;k++){
      if(!rule.sets.every((set,i)=>(!i||items[k+i].linked)&&set.includes(items[k+i].letter)))continue
      const hit=items[k+rule.offset]
      hit.motifs.push({id:rule.id,name:rule.name,pattern:rule.pattern,offset:rule.offset,
        match:items.slice(k,k+rule.sets.length).map(x=>x.letter).join(''),start:items[k].label})
    }
  }
  return items
}

function sequenceSupport(parent,homologs,notes){
  return homologs.map(d=>{
    const {rows,same,paired}=align(parent,d.items)
    const valid=rows.filter(r=>!r.ambiguous&&r.x&&r.y&&norm(r.x.letter)&&norm(r.y.letter))
    for(const {x,y} of valid){
      x.support++
      if(x.letter===y.letter)x.conserved++
    }
    if(valid.length!==paired)notes.push(d.name+' · '+(paired-valid.length)+' uncertain matches excluded from conservation.')
    return {...describe(d),top:rows.map(r=>r.x?.letter??'-').join(''),bottom:rows.map(r=>r.y?.letter??'-').join(''),
      identity:paired?same/paired:0,coverage:valid.length/parent.length,eligible:valid.length}
  })
}
function stackSite(x,y,compared,ambiguous){
  return {ri:x?.ri??null,ci:y?.ri??null,label:x?.label??null,copyLabel:y?.label??null,
    letter:x?.letter??null,copyLetter:y?.letter??null,
    exposed:x?.exposed??null,copyExposed:y?.exposed??null,nonpolar:x?.nonpolar??null,copyNonpolar:y?.nonpolar??null,
    sideArea:x?.sideArea??null,copySideArea:y?.sideArea??null,bfactor:x?.bfactor??null,copyBfactor:y?.bfactor??null,
    support:x?.support??0,conservation:x?.support?x.conserved/x.support:null,ambiguous:!!ambiguous,
    changed:compared&&!ambiguous&&(x?.letter!==y?.letter),motifs:x?.motifs||[],copyMotifs:y?.motifs||[],
    reason:x?.reason||'',copyReason:y?.reason||'',refinement:'No recorded refinement',patch:null,copyPatch:null}
}
function compareSites(parent,copy,notes){
  if(!copy)return parent.map(x=>stackSite(x,null,false,false))
  const items=[]
  const sameKeys=parent.length===copy.length&&parent.every((r,i)=>!r.duplicate&&!copy[i].duplicate&&r.number===copy[i].number&&r.icode===copy[i].icode)
  const matched=sameKeys?parent.map((x,i)=>({x,y:copy[i]})):align(parent,copy).rows
  for(const {x,y,ambiguous} of matched){
    if(ambiguous){
      if(x)items.push(stackSite(x,null,true,true))
      if(y)items.push(stackSite(null,y,true,true))
    }else items.push(stackSite(x,y,true,false))
  }
  const unresolved=matched.filter(r=>r.ambiguous).length
  if(unresolved)notes.push(unresolved+' ambiguous alignment columns kept separate. Review membership before interpreting changes.')
  return items
}

// Group solvent-exposed side chains by connected components. Each edge must
// have two solvent-accessible nonpolar side-chain atoms within the cutoff.
function clusters(items,sites,side,minArea,radius){
  const parent=side==='parent',index=parent?'ri':'ci',field=parent?'patch':'copyPatch'
  const byRi=new Map(sites.map(s=>[s[index],s]))
  const subset=items.filter(r=>'AVILMFWYP'.includes(r.letter)&&r.nonpolar!=null&&r.nonpolar>=minArea&&r.sideArea>0)
  const roots=subset.map((_,i)=>i)
  function root(i){
    while(i!==roots[i]){roots[i]=roots[roots[i]];i=roots[i]}
    return i
  }
  const cells=new Map()
  let budget=6_000_000
  for(const [i,r] of subset.entries()){
    for(const a of r.sideAtoms){
      const x=Math.floor(a.x/radius),y=Math.floor(a.y/radius),z=Math.floor(a.z/radius)
      for(let u=x-1;u<=x+1;u++)for(let v=y-1;v<=y+1;v++)for(let w=z-1;w<=z+1;w++){
        const bucket=cells.get(u+','+v+','+w)
        if(!bucket)continue
        if((budget-=bucket.length)<0)throw Error('Too many atoms in a small volume. Check for superimposed models.')
        for(const [j,b] of bucket)if(i!==j&&dist(a,b)<=radius)roots[root(i)]=root(j)
      }
      const id=x+','+y+','+z
      if(!cells.has(id))cells.set(id,[])
      cells.get(id).push([i,a])
    }
  }
  const groups=new Map()
  subset.forEach((s,i)=>{
    const k=root(i)
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(s)
  })
  return [...groups.values()].map(g=>({side,sites:g.map(r=>byRi.get(r.ri)),area:g.reduce((sum,r)=>sum+r.sideArea,0)}))
    .sort((a,b)=>b.area-a.area||a.sites[0][index]-b.sites[0][index]).map((group,i)=>{
      group.id=(parent?'P':'C')+(i+1)
      for(const s of group.sites)s[field]=group.id
      return group
    })
}
function comparePatches(patches,compared){
  const index=new Map(patches.map(p=>[p.id,p]))
  for(const p of patches){
    const other=p.side==='parent'?'copyPatch':'patch'
    p.related=[...new Set(p.sites.map(s=>s[other]).filter(Boolean))]
    const union=new Set(p.related.flatMap(id=>index.get(id).sites)),own=new Set(p.sites)
    const from=p.side==='parent'?own:union,to=p.side==='parent'?union:own
    p.unknown=[...new Set([...from,...to])].filter(s=>s.ambiguous||s.ri!=null&&s.exposed==null||s.ci!=null&&s.copyExposed==null).length
    const certain=s=>!s.ambiguous&&(s.ri==null||s.exposed!=null)&&(s.ci==null||s.copyExposed!=null)
    p.gained=compared?[...to].filter(s=>!from.has(s)&&certain(s)).length:0
    p.lost=compared?[...from].filter(s=>!to.has(s)&&certain(s)).length:0
    p.changed=compared&&!!(p.gained||p.lost||p.related.length>1||p.sites.some(s=>s.changed))
  }
}


function disulfides(model,table,selection){
  const links=new Set(),linkedSites=new Set(),out=[]
  for(const [i,j] of model.bonds){
    const a=model.atoms[i],b=model.atoms[j]
    if(a.name==='SG'&&b.name==='SG'){
      links.add([a.ri,b.ri].sort((a,b)=>a-b).join('/'))
      linkedSites.add(a.ri);linkedSites.add(b.ri)
    }
  }
  const add=(a,b,ca,cb,sg,kind,note)=>out.push({a:a.ri,b:b.ri,left:a.label,right:b.label,ca,cb,sg,kind,note,state:note})
  for(let i=0;i<table.length;i++)for(let j=i+1;j<table.length;j++){
    const a=table[i],b=table[j]
    const ca=dist(a.ca,b.ca),cb=dist(a.cb,b.cb),sg=dist(a.sg,b.sg)
    const bonded=links.has(a.ri+'/'+b.ri)
    const picked=selection.length===2&&selection.includes(a.ri)&&selection.includes(b.ri)
    if(bonded)add(a,b,ca,cb,sg,'Removal','Linked sulfur pair in the parent. Inspect the annotation and both sites before editing.')
    else if(sg!==null&&sg<2.5)add(a,b,ca,cb,sg,'Review','Nearby sulfur atoms. A covalent link is not confirmed.')
    else if(j>i+1&&ca!=null&&ca>=3.5&&ca<=6.6&&cb!=null&&cb>=3&&cb<=4.6&&
       ![a,b].some(r=>['P','X'].includes(r.letter))&&
       !linkedSites.has(a.ri)&&!linkedSites.has(b.ri))
      add(a,b,ca,cb,sg,'Addition','Distance screen only. Rotamers, strain and oxidation have not been evaluated.')
    else if(picked)add(a,b,ca,cb,sg,'Review',ca==null||cb==null?'Missing Cα or Cβ coordinates.':'Outside the distance or residue filters.')
    if(out.length>10000)throw Error('Too many candidate pairs. Check overlapping atom coordinates.')
  }
  return out.sort((l,r)=>Number(selection.includes(r.a)&&selection.includes(r.b))-Number(selection.includes(l.a)&&selection.includes(l.b))||
    Number(l.kind==='Addition')-Number(r.kind==='Addition')||l.a-r.a||l.b-r.b)
}
function refinement(d){
  const edit=d?.edit
  if(!edit)return new Set()
  if(edit.action==='relax')return new Set([edit.ri])
  if(edit.mode==='refined')return new Set(edit.sites)
  return new Set()
}
export function analyzeVariants({parent,copy,homologs,options,variants}){
  const {minArea,radius,selection=[],rules}=options,notes=[]
  if(!finite(minArea,0,500)||!finite(radius,3,12))throw Error('Use 0–500 Å² and a 3–12 Å distance.')
  const checked=compileRules(rules)
  const p=siteTable(parent,checked,notes),c=copy&&siteTable(copy,checked,notes)
  const alignments=sequenceSupport(p,homologs,notes)
  const sites=compareSites(p,c,notes)
  const pr=refinement(parent),cr=refinement(copy)
  const byRi=new Map()
  for(const s of sites){
    if(s.ri!=null)byRi.set(s.ri,s)
    if(pr.has(s.ri)||cr.has(s.ci))s.refinement=[pr.has(s.ri)&&'Parent',cr.has(s.ci)&&'Copy'].filter(Boolean).join(' + ')+' · local refinement'
  }
  const patches=clusters(p,sites,'parent',minArea,radius)
  if(c)patches.push(...clusters(c,sites,'copy',minArea,radius))
  comparePatches(patches,!!c)
  const pairs=disulfides(parent.model,p,selection)
  const results=variants.filter(v=>byRi.has(v.ri))
  if(variants.length&&!results.length)notes.push('The chosen batch contains no substitutions on this chain.')
  if(!variants.length&&copy){
    for(const s of sites)if(s.changed&&s.ri!==null&&s.ci!==null)
      results.push({ri:s.ri,from:parent.model.residues[s.ri].name,to:copy.model.residues[s.ci].name,state:'Open copy',
        clashes:null,before:null,gained:null,lost:null,refinement:s.refinement,message:'Coordinate comparison only.'})
  }
  notes.push('Area uses a 1.4 Å probe and 192 points per heavy atom in each full entry. B values are means of occupied heavy atoms. Missing or zero fields and identified prediction confidence are excluded.',
    'Patches join AVILMFWYP sites with exposed nonpolar area ≥ '+minArea+' Å² at side-chain distances ≤ '+radius+' Å. Sums include exposed nonpolar side-chain atoms only. Singletons are retained. No aggregation probability is estimated.',
    'Related patches share aligned sites. Gained and lost counts use the union of related groups. Uncertain or missing measurements are excluded.',
    'Paired-site distances use parent-chain coordinates. Candidate additions require nonadjacent sites, Cα 3.5–6.6 Å and Cβ 3.0–4.6 Å. No bond is created.',
    'Conservation is the fraction of identical residues among unambiguous aligned observations in the selected chains. Motifs are sequence flags only.')
  return {parent:describe(parent),copy:copy?describe(copy):null,sites,variants:results,patches,pairs,alignments,notes,
    settings:{minArea,radius,rules:checked.map(({sets,...r})=>r)}}
}
const summary=(doc,chain)=>({name:doc.name,entryId:doc.entryId,chain,revision:doc.cursor,source:doc.source})
function frame(doc,chain){
  const edit=doc.history?.slice(0,doc.cursor).findLast(e=>!['annotate','number'].includes(e.action))
  return {...summary(doc,chain),model:doc.model,
    edit:edit&&{action:edit.action,mode:edit.mode,sites:edit.mode==='refined'?edit.sites:undefined,ri:edit.ri}}
}
async function scanRows(job,doc){
  if(!job)return []
  if(job.revision!==doc.cursor||job.kind!=='variants'||!Array.isArray(job.settings?.variants))throw Error('Reopen the original batch and revision.')
  const state=job.state
  const rows=state==='Complete'?(await import('./variant-batch.js')).checkedVariants(job,doc.model):job.settings.variants
  return rows.map(v=>{
    const site=doc.model.residues[v.ri]
    if(!site)throw Error('Batch site not present in the selected entry.')
    return {ri:v.ri,from:site.name,to:v.to,state,message:job.message||'',jobId:job.id,
      clashes:v.clashes??null,before:v.beforeClashes??null,gained:v.gained??null,lost:v.lost??null,
      refinement:state==='Complete'?'Fixed backbone · unrefined':'No result'}
  })
}
export async function reviewVariants(parentDoc,copyDoc=null,opts={}){
  const {chain,copyChain,homologs=[],rules=defaultRules,minArea=20,radius=6,signal,job}=opts
  if(homologs.length>8)throw Error('Use up to eight comparison chains.')
  const sources=[parentDoc,copyDoc,...homologs.map(h=>h.doc)].filter(Boolean)
  const saved=sources.map(d=>[d.model,d.cursor])
  if(sources.some(s=>s.preview))throw Error('Finish all selected previews before comparing entries.')
  signal?.throwIfAborted()
  const parent=frame(parentDoc,chain??parentDoc.model.residues.find(r=>!r.hetero)?.chain)
  const copy=copyDoc&&frame(copyDoc,copyChain??parent.chain)
  const refs=homologs.map(({doc,chain})=>({...summary(doc,chain),items:sequence(doc.model,chain)}))
  const identities=new Set(refs.map(d=>JSON.stringify([d.entryId,d.chain])))
  if(refs.length!==identities.size||identities.has(JSON.stringify([parent.entryId,parent.chain])))
    throw Error('Use independent homolog chains. Exclude the parent chain and duplicate selections.')
  const n=sequence(parent.model,parent.chain).length
  if(n*(refs.reduce((a,d)=>a+d.items.length,0)+(copy?sequence(copy.model,copy.chain).length:0))>12000000)
    throw Error('Select fewer homolog chains for this interactive review.')
  const options={minArea,radius,rules,selection:parentDoc.options?.marked||[]}
  const input={parent,copy,homologs:refs,options,variants:await scanRows(job,parentDoc)}
  signal?.throwIfAborted()
  const report=typeof Worker==='undefined'?analyzeVariants(input):await new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./variant-review-worker.js',import.meta.url),{type:'module'})
    const done=()=>{worker.terminate();signal?.removeEventListener('abort',cancel)}
    const cancel=()=>{done();reject(new DOMException('Review cancelled','AbortError'))}
    signal?.addEventListener('abort',cancel,{once:true})
    worker.onmessage=({data})=>{done();if(data.error)reject(Error(data.error));else resolve(data.report)}
    worker.onerror=e=>{done();reject(Error(e.message||'Variant review could not start.'))}
    try{worker.postMessage(input)}catch(e){done();reject(e)}
  })
  if(sources.some((s,i)=>s.model!==saved[i][0]||s.cursor!==saved[i][1]||s.preview))
    throw Error('An entry changed during review. Update the comparison.')
  return report
}

export function reviewCSV(report){
  const {parent:p,copy:c}=report
  const rows=[]
  const common={parent_id:p.entryId,parent_revision:p.revision,parent_chain:p.chain,copy_id:c?.entryId,
    copy_revision:c?.revision,copy_chain:c?.chain}
  const sites=new Map(report.sites.filter(s=>s.ri!=null).map(s=>[s.ri,s]))
  const site=s=>({parent_index:s.ri,parent_site:s.label,copy_index:s.ci,copy_site:s.copyLabel,
    parent_area_A2:s.exposed,copy_area_A2:s.copyExposed,parent_nonpolar_A2:s.nonpolar,copy_nonpolar_A2:s.copyNonpolar,
    parent_side_area_A2:s.sideArea,copy_side_area_A2:s.copySideArea,parent_B_A2:s.bfactor,copy_B_A2:s.copyBfactor,
    parent_patch:s.patch,copy_patch:s.copyPatch,changed:s.changed,ambiguous:s.ambiguous,
    identical_fraction:s.conservation,homolog_count:s.support,refinement:s.refinement,
    parent_missing:s.reason,copy_missing:s.copyReason})
  for(const s of report.sites){
    rows.push({record:'site',...site(s)})
    for(const side of ['parent','copy'])for(const m of (side==='parent'?s.motifs:s.copyMotifs))
      rows.push({record:'motif',...site(s),side,rule:m.id,annotation:m.name,pattern:m.pattern,offset:m.offset,
        matched:m.match,motif_start:m.start})
  }
  for(const patch of report.patches)for(const s of patch.sites)
    rows.push({record:'patch_member',...site(s),side:patch.side,patch:patch.id,patch_changed:patch.changed,
      related:patch.related.join(' '),group_area_A2:patch.area,gained:patch.gained,lost:patch.lost,unknown:patch.unknown})
  for(const v of report.variants)rows.push({record:'variant',...site(sites.get(v.ri)),to:v.to,job:v.jobId,state:v.state,
    message:v.message,refinement:v.refinement,clashes:v.clashes,parent_clashes:v.before,gained:v.gained,lost:v.lost})
  for(const pair of report.pairs)rows.push({record:'pair',...site(sites.get(pair.a)),candidate:pair.kind,partner_index:pair.b,
    partner:pair.right,CA_A:pair.ca,CB_A:pair.cb,SG_A:pair.sg,message:pair.note})
  for(const a of report.alignments)rows.push({record:'alignment',homolog:a.name,homolog_id:a.entryId,
    homolog_chain:a.chain,homolog_revision:a.revision,identity:a.identity,coverage:a.coverage,
    aligned_parent:a.top,aligned_homolog:a.bottom})
  for(const r of report.settings.rules)rows.push({record:'rule',rule:r.id,annotation:r.name,pattern:r.pattern,offset:r.offset,enabled:r.enabled})
  for(const message of report.notes)rows.push({record:'method',message})
  const columns=[...new Set(['record',...Object.keys(common),...rows.flatMap(Object.keys)])]
  return csv([columns,...rows.map(row=>columns.map(k=>Object.hasOwn(common,k)?common[k]:row[k]))])
}
