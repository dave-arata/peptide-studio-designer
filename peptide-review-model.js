import {AA,buildPeptide,measure} from './model.js'
import {D_NAMES} from './peptide.js'
import {csv} from './reports.js'
import {preflight,dynamicsPreview,complexPreview} from './preflight.js'

const version='studio-peptide/1'
const edge=(a,b)=>a<b?a+'–'+b:b+'–'+a
const hydrogen=new Set(['H','D','T'])
const caps=new Set(['ACE','NH2','NHE','NME','NMA'])
const plain=(a,b)=>({code:a,parent:b,stereo:a==='GLY'?'Achiral':'L'})
function definitions(){
  const records=[]
  for(const [letter,code] of Object.entries(AA)){
    const model=buildPeptide(letter)
    const atoms=model.atoms.map(a=>a.name).filter(n=>n!=='OXT')
    const bonds=model.bonds.map(([a,b])=>[model.atoms[a].name,model.atoms[b].name]).filter(pair=>!pair.includes('OXT'))
    const common={letter,atoms,bonds,optional:['C','OXT'],connections:['N','C'],source:'Peptide Studio sequence builder · model.js'}
    records.push({...common,...plain(code,code),use:'Sequence builder, graph review and geometry-checked edits. Verify force-field templates during preparation.'})
    if(D_NAMES[letter])records.push({...common,code:D_NAMES[letter],parent:code,stereo:'D',source:'Peptide Studio · peptide.js inversion and D_NAMES identifiers',
      use:'Review of reflected coordinates and explicit bonds. Plain one-letter sequences lose this assignment. Standard preparation can replace these residues.'})
  }
  records.push({code:'ACE',atoms:['C','O','CH3'],bonds:[['C','O'],['C','CH3']],connections:['C']},
    {code:'NH2',atoms:['N'],bonds:[],connections:['N']})
  return records.map(r=>({version,rights:'MIT · Peptide Studio contributors',stereo:'Cap',source:'Peptide Studio terminal edits · peptide.js',
    use:'Builder cap and graph review. Standard preparation can remove this component.',...r}))
}
const library=definitions()
const byCode=new Map(library.map(r=>[r.code,r]))
export const peptideDefinitions=()=>structuredClone(library)
const sub=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z]
const dist=(a,b)=>Math.hypot(...sub(a,b))
function sign(center,p,q,tip){
  if(!center||!p||!q||!tip)return null
  const [a,b,c]=sub(p,center),[d,e,f]=sub(q,center),[g,h,i]=sub(tip,center)
  const x=b*f-c*e,y=c*d-a*f,z=a*e-b*d
  const value=(x*g+y*h+z*i)/Math.hypot(x,y,z)
  return Number.isFinite(value)&&Math.abs(value)>=.3?Math.sign(value):null
}
function describe(m,r,ri,bonds){
  const def=byCode.get(r.name)
  const names=new Map(),issues=[]
  let disordered=false
  for(const index of r.atoms){
    const a=m.atoms[index]
    if(hydrogen.has(a.element))continue
    disordered||=!!a.altloc||a.occupancy<=0||names.has(a.name)||![a.x,a.y,a.z].every(Number.isFinite)
    names.set(a.name,a)
  }
  const cap=caps.has(r.name)
  const polymer=!cap&&(!r.hetero||!!def||['N','CA','C'].every(k=>names.has(k)))
  if(!polymer&&!cap)return null
  let geometry='Unknown'
  if(disordered)issues.push('Resolve duplicate, alternate, invalid or unoccupied atoms')
  if(!def)issues.push('No built-in definition for '+r.name)
  else {
    const missing=def.atoms.filter(k=>!names.has(k))
    const extra=[...names.keys()].filter(k=>!(def.optional&&k==='OXT')&&!def.atoms.includes(k))
    const expected=def.optional&&names.has('OXT')?[...def.bonds,def.optional]:def.bonds
    const absent=expected.filter(([a,b])=>names.has(a)&&names.has(b)&&!bonds?.has(edge(a,b)))
    const unexpected=[...bonds||[]].filter(pair=>!expected.some(([a,b])=>edge(a,b)===pair))
    const wrong=[...names.values()].filter(a=>def.atoms.includes(a.name)&&a.element!==a.name[0])
    if(missing.length)issues.push('Missing '+missing.join(', '))
    if(extra.length)issues.push('Additional atoms '+extra.join(', '))
    if(wrong.length)issues.push('Check elements for '+wrong.map(a=>a.name).join(', '))
    if(absent.length)issues.push('Missing edges '+absent.map(p=>p.join('–')).join(', '))
    if(unexpected.length)issues.push('Unexpected edges '+unexpected.join(', '))
    if(cap)geometry='Cap'
    else if(def.stereo==='Achiral')geometry='Achiral'
    else {
      const atom=k=>names.get(k)
      const alpha=disordered?null:sign(atom('CA'),atom('N'),atom('C'),atom('CB'))
      if(alpha==null)issues.push('Cα geometry unresolved')
      else{
        geometry=alpha===1?'L':'D'
        if(geometry!==def.stereo)issues.push('Cα geometry disagrees with '+def.code)
      }
      if(def.letter==='I'||def.letter==='T'){
        const beta=disordered?null:sign(atom('CB'),atom('CA'),atom(def.letter==='I'?'CG1':'OG1'),atom('CG2'))
        if(beta==null)issues.push('Cβ geometry unresolved')
        else if(beta!==(def.stereo==='L'?1:-1))issues.push('Cβ geometry disagrees with '+def.code)
      }
    }
  }
  if(r.stereo&&r.stereo!==def?.stereo)issues.push('Project stereo label differs from definition')
  return {ri,chain:r.chain,segment:r.segment,number:r.number,icode:r.icode,code:r.name,letter:def?.letter||'',
    site:(r.chain||'–')+' '+r.number+(r.icode||''),cap,polymer,hetero:r.hetero,stereo:def?.stereo||'Unknown',
    geometry,atoms:[...names.keys()],issues}
}
// Repeat the editor's geometric checks for imported links. A measured bond
// may be present in the graph even when the coordinates cannot support it.
function closureChecks(m,left,right,kind,issues){
  const atom=(ri,name)=>{
    const ids=m.residues[ri].atoms.filter(i=>m.atoms[i].name===name&&!m.atoms[i].altloc&&m.atoms[i].occupancy>0)
    if(ids.length!==1)throw Error('Unresolved closure atom')
    return ids[0]
  }
  const value=(...ids)=>Math.abs(measure(m,ids))
  const distance=dist(left,right)
  try{
    if(kind==='Head to tail'){
      const a=atom(left.ri,'CA'),c=atom(left.ri,'C'),o=atom(left.ri,'O')
      const n=atom(right.ri,'N'),b=atom(right.ri,'CA')
      const between=[value(a,c,n),value(c,n,b),value(o,c,n)]
      const omega=value(a,c,n,b),plane=value(a,c,o,n)
      if(!(distance>=1.2&&distance<=1.5))issues.push('Closure distance outside 1.20–1.50 Å')
      if(!between.every(v=>v>=100&&v<=140)||!(Math.min(omega,180-omega)<=25&&plane>=155))
        issues.push('Closure angles or planarity outside editor limits')
      return {angles:between,omega,plane}
    }
    const a=atom(left.ri,'CB'),s=atom(left.ri,'SG'),t=atom(right.ri,'SG'),b=atom(right.ri,'CB')
    const angles=[value(a,s,t),value(s,t,b)],twist=value(a,s,t,b)
    if(!(distance>=1.9&&distance<=2.2))issues.push('S–S distance outside 1.90–2.20 Å')
    if(!angles.every(v=>v>=85&&v<=120)||!(twist>=50&&twist<=130))
      issues.push('Cβ–S–S angles or torsion outside editor limits')
    return {angles,twist}
  }catch{
    issues.push('Closure geometry could not be verified from unique atoms')
    return null
  }
}
function analyzeGraph(m){
  const explicit=new Set((m.conect||[]).map(([a,b])=>edge(a,b)))
  const internal=new Map(),inter=[]
  for(const [i,j] of m.bonds){
    const a=m.atoms[i],b=m.atoms[j]
    if(a.ri!==b.ri){inter.push([a,b]);continue}
    if(hydrogen.has(a.element)||hydrogen.has(b.element))continue
    if(!internal.has(a.ri))internal.set(a.ri,new Set())
    internal.get(a.ri).add(edge(a.name,b.name))
  }
  const bySite=m.residues.map((r,i)=>describe(m,r,i,internal.get(i)))
  const sites=bySite.filter(Boolean)
  const group=new Map(),groupAt=new Map()
  for(const r of sites)if(r.polymer){
    const key=JSON.stringify([r.chain,r.segment])
    if(!group.has(key))group.set(key,{chain:r.chain,segment:r.segment,sites:[],gaps:[],n:[],c:[],closures:0})
    const g=group.get(key)
    groupAt.set(r.ri,g)
    r.position=g.sites.length
    g.sites.push(r.ri)
  }
  const links=[],normal=new Set(),neighbors=new Map()
  for(const [a,b] of inter){
    let left=a,right=b
    if(a.name==='N'&&b.name==='C'){left=b;right=a}
    const x=bySite[left.ri],y=bySite[right.ri]
    if(!x&&!y)continue
    const g=groupAt.get(left.ri),h=groupAt.get(right.ri)
    const within=g&&g===h,peptide=left.name==='C'&&right.name==='N'
    const distance=dist(left,right)
    const label=a=>{
      const r=m.residues[a.ri]
      return (r.chain||'–')+' '+r.name+' '+r.number+(r.icode||'')+' '+a.name
    }
    const issues=[]
    let kind='Other connection'
    if(within&&peptide&&y.position===x.position+1){
      kind='Backbone'
      if(x.atoms.includes('OXT'))issues.push('Terminal oxygen retained inside the chain')
      const previous=normal.has(right.ri)
      normal.add(right.ri)
      if(previous)issues.push('Multiple peptide edges at this site')
    }else if(within&&peptide&&g.sites.length>=3&&left.ri===g.sites.at(-1)&&right.ri===g.sites[0]){
      kind='Head to tail'
      g.closures++
      if(x.atoms.includes('OXT'))issues.push('Terminal oxygen retained on a closed backbone')
    }else if(peptide&&(x?.cap&&h||g&&y?.cap)){
      kind='Terminal cap'
      if(x?.cap&&right.ri!==h.sites[0]||y?.cap&&left.ri!==g.sites.at(-1))issues.push('Cap linked away from the terminus')
      if(y?.cap&&x?.atoms.includes('OXT'))issues.push('Terminal oxygen retained after capping')
    }else if(left.name==='SG'&&right.name==='SG'&&x?.letter==='C'&&y?.letter==='C'){
      kind='Disulfide'
    }
    const geometry=['Disulfide','Head to tail'].includes(kind)?closureChecks(m,left,right,kind,issues):null
    if(peptide&&kind!=='Head to tail'&&!(distance>=1.1&&distance<=1.56))issues.push('C–N distance outside the editor range of 1.10–1.56 Å')
    if(kind==='Other connection')issues.push('Verify bond type, chemical identity and parameters in the source')
    const link={kind,sites:[left.ri,right.ri],from:label(left),to:label(right),distance,geometry,
      evidence:explicit.has(edge(a.serial,b.serial))?'CONECT':'Model edge',issues}
    links.push(link)
    for(const [u,v] of [[left,right],[right,left]]){
      if(!neighbors.has(u.ri))neighbors.set(u.ri,[])
      neighbors.get(u.ri).push(link)
      const parent=groupAt.get(u.ri)
      if(parent){
        if(u.name==='N'&&parent.sites[0]===u.ri)parent.n.push(label(v))
        if(u.name==='C'&&parent.sites.at(-1)===u.ri)parent.c.push(label(v))
      }
    }
  }
  for(const [ri,edges] of neighbors){
    if(!bySite[ri]&&new Set(edges.map(e=>e.sites.find(i=>i!==ri))).size>1){
      for(const e of edges)if(e.kind==='Other connection')e.kind='Possible linker'
    }
  }
  for(const r of sites)if(r.cap&&!neighbors.has(r.ri))r.issues.push('Cap has no recorded external connection')
  const chains=[...group.values()]
  for(const g of chains){
    for(let i=1;i<g.sites.length;i++)if(!normal.has(g.sites[i]))g.gaps.push([g.sites[i-1],g.sites[i]])
    const start=bySite[g.sites[0]],end=bySite[g.sites.at(-1)]
    const terminal=(item,atom,linked)=>!item.atoms.includes(atom)?'Missing '+atom:
      linked.length?'Linked to '+linked.join(', '):'No external link'
    g.nTerminus=terminal(start,'N',g.n)
    g.cTerminus=terminal(end,'C',g.c)
    g.topology=g.gaps.length?'Interrupted':g.closures===1?'Cyclic':g.closures>1?'Ambiguous':'Linear'
    g.residueCount=g.sites.length
    g.encoded=g.sites.map(i=>bySite[i].stereo==='L'||bySite[i].stereo==='Achiral'?bySite[i].letter:'['+bySite[i].code+']').join('')
    g.modifications=g.sites.filter(i=>['D','Unknown'].includes(bySite[i].stereo)).length
    if(g.n.length>1||g.c.length>1)start.issues.push('Check multiple external connections on one terminus')
  }
  return {chains,sites,links}
}
function routeChecks(model,graph){
  const {chains,sites,links}=graph
  const blocks=[]
  if(!chains.length)blocks.push('No peptide chain identified')
  if(chains.length>1)blocks.push('More than one chain or segment is present')
  if(sites.some(r=>r.stereo==='D'))blocks.push('A plain residue letter loses D stereochemistry')
  if(sites.some(r=>r.stereo==='Unknown'))blocks.push('One or more components have no local definition')
  if(sites.some(r=>r.cap))blocks.push('Terminal caps need explicit chemical records')
  if(chains.some(g=>g.gaps.length))blocks.push('Backbone connectivity is incomplete')
  if(links.some(r=>r.kind==='Head to tail'))blocks.push('A linear sequence would lose the ring closure')
  if(links.some(r=>r.kind==='Disulfide'))blocks.push('A linear sequence omits explicit disulfide pairing')
  if(links.some(r=>['Other connection','Possible linker'].includes(r.kind)))blocks.push('Additional links need individual review')
  if(links.some(r=>r.issues.length)||sites.some(r=>r.issues.length))blocks.push('Resolve flagged atoms, links or stereochemistry')
  if(model.warnings?.some(w=>/unresolved|ambiguous|symmetry.related|not mapped/i.test(w)))blocks.push('Resolve structure import warnings first')
  const sequence=blocks.length?null:chains[0].encoded
  const result={blocks,sequence,parameterized:false}
  try{
    const f=preflight(model)
    const d=dynamicsPreview(f)
    result.preparation={single:d.totals,chain:d.segment?.chain??null,complexIssues:complexPreview(f).issues}
  }catch(e){result.preparation={error:e.message}}
  return result
}
export function peptideReview(doc){
  if(!doc?.model||doc.preview)throw Error('Finish the current edit before reviewing chemistry.')
  const graph=analyzeGraph(doc.model)
  const changes=doc.history.slice(0,doc.cursor).flatMap((e,i)=>e.action==='chemistry'?[{revision:i+1,kind:e.kind,summary:e.summary}]:[])
  return {format:'ps-peptide-review/1',library:version,entryId:doc.entryId,revision:doc.cursor,title:doc.name,source:doc.source,
    input:doc.input.kind,changes,generated:doc.input.kind==='sequence',warnings:[...doc.model.warnings||[]],
    ...graph,readiness:routeChecks(doc.model,graph)}
}
export function peptideCSV(r){
  return csv([['entry','revision','source','definition_version','site_index_0','chain','segment_0','number','insertion','code','nominal_stereo','observed_alpha','heavy_atoms','review'],
    ...r.sites.map(s=>[r.entryId,r.revision,r.source,r.library,s.ri,s.chain,s.segment,s.number,s.icode,s.code,s.stereo,s.geometry,s.atoms.join(' '),s.issues.join(' / ')])])
}
