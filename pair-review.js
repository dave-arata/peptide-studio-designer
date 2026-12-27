import {fabDomains} from './fab.js'
import {interfaceContacts} from './interface.js'
import {csv} from './reports.js'

const ranges=[[1,26],[39,55],[66,104]]
const columns=ranges.flatMap(([a,b])=>Array.from({length:b-a+1},(_,i)=>String(i+a)))
const locusName={IGH:'Heavy',IGK:'Kappa',IGL:'Lambda'}
const canonical=letter=>/^[ACDEFGHIKLMNPQRSTVWY]$/.test(letter)
const region=pos=>{
  const n=parseInt(pos,10)
  if(n<=26)return 'FR1'
  if(n<=38)return 'CDR1'
  if(n<=55)return 'FR2'
  if(n<=65)return 'CDR2'
  if(n<=104)return 'FR3'
  if(n<=117)return 'CDR3'
  return 'FR4'
}
const site=p=>p.letter+' '+p.author
const chainName=d=>d.role+' '+(d.id||'–')
const percent=v=>v==null?'—':(100*v).toFixed(1)+'%'

export function pairContacts(heavy,light,cutoff=4){
  if(!heavy||!light||heavy.role!=='Heavy'||light.role!=='Light'||heavy.model!==light.model||heavy.id===light.id)
    throw Error('Select a heavy and a light domain in one complex.')
  if(!Number.isFinite(cutoff)||cutoff<2||cutoff>8)throw Error('Use a 2–8 Å cutoff.')
  const {model}=heavy
  // Sparse residue indices preserve the original atom references. The contact
  // grid will visit only the two variable domains, even in a larger assembly.
  const residues=new Array(model.residues.length)
  const members=new Map()
  for(const d of [heavy,light])for(const p of d.positions){
    const r=model.residues[p.ri]
    if(!r||r.chain!==d.id||r.letter!==p.letter||members.has(p.ri))throw Error('Repeat domain numbering on this revision.')
    residues[p.ri]=r
    members.set(p.ri,p)
  }
  return interfaceContacts({residues,atoms:model.atoms},cutoff).map(({ri,rj,distance,atomA,atomB})=>{
    if(residues[ri].chain!==heavy.id){
      [ri,rj]=[rj,ri]
      ;[atomA,atomB]=[atomB,atomA]
    }
    return {h:members.get(ri),l:members.get(rj),hAtom:model.atoms[atomA].name,lAtom:model.atoms[atomB].name,distance}
  })
}

export function frameworkMatches(domain,panel){
  if(!['Heavy','Light'].includes(domain?.role)||panel?.version!==1||
    JSON.stringify(panel.ranges)!==JSON.stringify(ranges)||!Array.isArray(panel.sets))
    throw Error('Expected an IMGT-numbered chain and the human framework panel.')
  const positions=new Map()
  for(const p of domain.positions){
    if(!['FR1','FR2','FR3'].includes(region(p.imgt))||!canonical(p.letter))continue
    if(positions.has(p.imgt))throw Error('Repeated IMGT label. Check the numbering first.')
    positions.set(p.imgt,p)
  }
  const matches=[]
  for(const {locus,release,rows} of panel.sets){
    if(domain.role==='Heavy'?locus!=='IGH':!['IGK','IGL'].includes(locus))continue
    for(const {allele,id,framework} of rows){
      if(framework.length!==columns.length||!/^[.ACDEFGHIKLMNPQRSTVWY]+$/.test(framework))
        throw Error('Invalid human framework row.')
      const differences=[]
      let shared=0,reference=0
      for(const [i,label] of columns.entries()){
        if(framework[i]==='.')continue
        reference++
        const p=positions.get(label)
        if(!p)continue
        shared++
        if(p.letter!==framework[i])differences.push({p,reference:framework[i]})
      }
      const same=shared-differences.length
      matches.push({allele,id,locus,release,same,shared,reference,observed:positions.size,
        differences,identity:shared?same/shared:null})
    }
  }
  return matches.sort((a,b)=>(b.identity??-1)-(a.identity??-1)||b.shared-a.shared||a.allele.localeCompare(b.allele))
}

export function pairCSV(doc,heavy,light,cutoff,contacts,comparisons){
  const header=['project','revision','heavy_chain','light_chain','cutoff_A','record',
    'heavy_author','heavy_IMGT','heavy_residue','heavy_atom','light_author','light_IMGT','light_residue','light_atom',
    'distance_A','compared_chain','locus','release','allele','OGRDB_id','identical','paired','query_sites','reference_sites',
    'identity_fraction','differences_IMGT_query_reference']
  const common=[doc.name,doc.cursor,heavy?.id,light?.id,cutoff]
  const rows=[header]
  for(const {h,l,hAtom,lAtom,distance} of contacts)
    rows.push([...common,'contact',h.author,h.imgt,h.letter,hAtom,l.author,l.imgt,l.letter,lAtom,distance.toFixed(4),
      ...Array(11).fill('')])
  for(const {domain,matches} of comparisons)for(const m of matches){
    rows.push([...common,'framework',...Array(9).fill(''),domain.id,m.locus,m.release,m.allele,m.id,m.same,m.shared,
      m.observed,m.reference,m.identity,m.differences.map(d=>[d.p.imgt,d.p.letter,d.reference].join('/')).join(' ')])
  }
  return csv(rows)
}

function button(text,click,title){
  const b=document.createElement('button')
  b.type='button'
  b.textContent=text
  b.title=title
  b.onclick=click
  return b
}
function cell(tr,value){
  const td=tr.insertCell()
  td.textContent=value
  return td
}
function options(select,entries){
  select.replaceChildren(...entries.map(([label,id])=>new Option(label,id)))
}

export function pairReview({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel}){
  body.innerHTML=[
    '<div id="prSetup" hidden><b>Start with a numbered variable domain</b>',
    '<p>Number antibody chains in Compute Scheduler, apply the results and reopen this review. Use both chains in one complex to inspect their interface.</p>',
    '<button id="prExample" class="primary">Open 1FDL example</button> <button id="prNumber">Number antibody chains…</button></div>',
    '<div id="prReady" hidden>',
    '<div class="prControls"><label>Heavy chain<select id="prHeavy"></select></label>',
    '<label>Light chain<select id="prLight"></select></label>',
    '<label>Contact cutoff<select id="prCutoff"><option value="3.5">3.5 Å</option><option value="4" selected>4 Å</option><option value="5">5 Å</option><option value="6">6 Å</option></select></label>',
    '<span id="prCount" role="status"></span></div>',
    '<div class="prColumns"><section><h3>Variable-domain contacts</h3>',
    '<p>Click a pair to focus both residues in the structure.</p>',
    '<div id="prContacts" class="prScroll"><table aria-label="Heavy and light contacts"><thead><tr><th>Heavy / light</th><th>Atoms</th><th>Regions</th><th>Å</th></tr></thead><tbody></tbody></table></div>',
    '<p>Each row reports the closest occupied heavy atoms for one residue pair. A short distance alone cannot establish pairing stability.</p></section>',
    '<section><h3>Human germline frameworks</h3>',
    '<div class="prControls"><select aria-label="Framework chain" id="prChain"></select><input type="search" aria-label="Filter allele names" id="prFilter" placeholder="Find allele, e.g. IGHV3"></div>',
    '<div id="prPanel" class="prScroll"><table aria-label="Human germline framework matches"><thead><tr><th>V allele</th><th>Identical / paired</th><th>Identity</th></tr></thead><tbody></tbody></table></div>',
    '<div id="prDetail" aria-live="polite"></div><div id="prSites" aria-label="Differing framework positions"></div></section></div>',
    '<details><summary>How to read these comparisons</summary><p>IMGT regions are used throughout. Compare positions 1–26, 39–55 and 66–104 (FR1–3) only. Identity is the fraction of paired standard residues that match. Missing residues, gaps and unpaired insertions are excluded. Check the paired count before interpreting a high percentage.</p>',
    '<p>OGRDB human V alleles (CC0) · IGH v10, IGK v5, IGL v4. Light chains are compared with both kappa and lambda. Equal protein sequences may have different allele names. These comparisons cannot establish genetic ancestry, humanness or immunogenicity. CSV includes all references for both selected chains.</p></details></div>'
  ].join('')
  actions.innerHTML='<button id="prCSV" disabled>Export review CSV</button><button id="prShow" class="primary" disabled>Show interface</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#pr'+id)
  const io=window.studio
  let domains,panel,heavy,light,contacts,comparisons,cutoff
  const inspect=indices=>apply('Selecting interface sites…',()=>api.highlightSites(indices))
  const safe=work=>()=>{clearError();try{work()}catch(e){fail(e.message)}}
  function explain(match){
    const box=get('Detail'),sites=get('Sites')
    sites.replaceChildren()
    if(!match){box.textContent='No matching alleles.';return}
    box.textContent=match.allele+' · '+match.shared+' paired of '+match.observed+' observed and '+match.reference+' reference sites. '
    if(!match.shared){box.textContent+='No comparable sites.';return}
    if(!match.differences.length){box.textContent+='All paired sites match.';return}
    const involved=new Set(contacts.flatMap(c=>[c.h.ri,c.l.ri]))
    box.textContent+='Differences by IMGT position (observed / reference). Blue marks interface sites.'
    for(const {p,reference} of match.differences){
      const b=button(p.imgt+' '+p.letter+'/'+reference,()=>inspect([p.ri]),'Focus author position '+site(p))
      if(involved.has(p.ri)){b.className='prInterface';b.title+=' · interface'}
      sites.append(b)
    }
  }
  function filter(){
    const {matches}=comparisons[+get('Chain').value]
    const term=get('Filter').value.trim().toUpperCase()
    const table=get('Panel').querySelector('tbody')
    table.replaceChildren()
    let active,first
    for(const m of matches){
      if(!m.allele.toUpperCase().includes(term))continue
      const tr=table.insertRow()
      const select=()=>{
        active?.classList.remove('prSelected')
        active=tr
        tr.classList.add('prSelected')
        explain(m)
      }
      tr.insertCell().append(button(m.allele,select,m.id+' · '+locusName[m.locus]+' · '+m.release))
      cell(tr,m.same+' / '+m.shared)
      cell(tr,percent(m.identity))
      first??=select
    }
    get('Panel').scrollTop=0
    if(first)first()
    else explain(null)
  }
  function update(){
    heavy=domains[get('Heavy').value]
    light=domains[get('Light').value]
    cutoff=Number(get('Cutoff').value)
    const pair=!!heavy&&!!light
    contacts=pair?pairContacts(heavy,light,cutoff):[]
    get('Show').disabled=!contacts.length
    get('Count').textContent=pair?contacts.length+' contacting pairs':'Single domain'
    const table=get('Contacts').querySelector('tbody')
    table.replaceChildren()
    for(const {h,l,hAtom,lAtom,distance} of contacts){
      const tr=table.insertRow()
      tr.insertCell().append(button(site(h)+' / '+site(l),()=>inspect([h.ri,l.ri]),
        'Focus IMGT '+h.imgt+' / '+l.imgt))
      cell(tr,hAtom+' / '+lAtom)
      cell(tr,region(h.imgt)+' / '+region(l.imgt))
      cell(tr,distance.toFixed(2))
    }
    if(!contacts.length)cell(table.insertRow(),pair?'No contacts within this cutoff.':'A heavy and a light domain are required.').colSpan=4
    get('Contacts').scrollTop=0
    const before=get('Chain').value
    comparisons=[heavy,light].filter(Boolean).map(domain=>({domain,matches:frameworkMatches(domain,panel)}))
    options(get('Chain'),comparisons.map(({domain},i)=>[chainName(domain),i]))
    if(before)get('Chain').value=before
    filter()
    get('CSV').disabled=false
  }
  get('Example').onclick=()=>apply('Opening example…',()=>api.showTool('example','antibody'))
  get('Number').onclick=()=>apply('Opening Scheduler…',()=>setTimeout(()=>api.showTool('numbering'),0))
  for(const id of ['Heavy','Light','Cutoff'])get(id).onchange=safe(update)
  get('Filter').oninput=safe(filter)
  get('Chain').onchange=safe(()=>{get('Filter').value='';filter()})
  get('Show').onclick=()=>inspect(contacts.flatMap(c=>[c.h.ri,c.l.ri]))
  get('CSV').onclick=()=>run('Saving review…',()=>io.write('csv',doc.name+' pairing r'+doc.cursor,
    pairCSV(doc,heavy,light,cutoff,contacts,comparisons),null),()=>{})
  return ()=>run('Reading numbered domains and references…',async()=>{
    const [maps,extra,second,panelMaps,rankMaps,data]=await Promise.all(['fab-domains','1JHL-domains','1BVK-domains','h3-domains','rank-domains','germline-panel'].map(key=>io.example(key)))
    domains=fabDomains(doc,{...JSON.parse(maps),...JSON.parse(extra),...JSON.parse(second),...JSON.parse(panelMaps),...JSON.parse(rankMaps)})
    panel=JSON.parse(data)
  },()=>{
    if(!domains.length){get('Setup').hidden=false;return}
    get('Ready').hidden=false
    for(const role of ['Heavy','Light']){
      const choices=domains.flatMap((d,i)=>d.role===role?[[d.id||'–',i]]:[])
      options(get(role),choices.length?choices:[['None','']])
      get(role).disabled=choices.length<=1
    }
    update()
  })
}
