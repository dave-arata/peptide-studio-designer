// Browser help is separate from the Designer session. It never gets a workspace or chart.
export const states=[['','Any structure'],['reference','WT-like'],['mutant','With mutations'],['exact','Specific change'],['compound','With ligand'],['inhibitor','With inhibitor¹'],['drug','DrugBank component'],['affinity','Affinity reported'],['apo','No nonpolymers']]
export function describeHit(hit,gene='',change=''){
  const target=(hit.constructs||[]).filter(c=>!gene||c.genes.some(g=>g.toUpperCase()===gene))
  const changes=[...new Set(target.flatMap(c=>c.changes?[c.changes]:[]))].join(', ')
  const reference=target.length&&target.every(c=>c.count===0&&!c.changes)
  const exact=!!change&&changes.toUpperCase().split(/[^A-Z0-9]+/).includes(change)
  const compounds=(hit.compounds||[]).filter(c=>c.weight>=150)
  const evidence=hit.evidence||[]
  const inhibition=evidence.filter(v=>/\b(?:IC50|Ki)\b/i.test(v))
  const title=/inhibit/i.test(hit.title),citation=/inhibit/i.test(hit.citation)
  const reason=inhibition.length?inhibition.join(', '):title?'Title mentions inhibition':citation?'Publication mentions inhibition':''
  const status=reference?'WT-like':exact?'Reported '+change:changes||(
    target.some(c=>c.count>0)?'Variant':'')
  const summary=[status.slice(0,58),compounds.slice(0,4).map(c=>c.id).join(' · '),reason].filter(Boolean).join('  /  ')
  return {status,summary,reference,exact,compounds,reason}
}

export function interpret(text){
  const q=text.trim(),out={}
  if(/\binhibi/i.test(q))out.state='inhibitor'
  else if(/\bdrugbank\b/i.test(q))out.state='drug'
  else if(/\bapo\b|no ligands?|unbound/i.test(q))out.state='apo'
  else if(/\bligand|bound/i.test(q))out.state='compound'
  else if(/\bwt\b|wild[- ]?type/i.test(q))out.state='reference'
  else if(/affinity/i.test(q))out.state='affinity'
  else if(/mutant|mutation/i.test(q))out.state='mutant'
  if(/\bx[- ]?ray|crystal/i.test(q))out.method='xray'
  if(/\bnmr\b/i.test(q))out.method='nmr'
  if(/\bem\b|electron microscopy/i.test(q))out.method='em'
  if(/\bhuman\b/i.test(q))out.limit='human'
  if(/\bnewest|recent/i.test(q))out.sort='newest'
  if(/\bhighest|resolution|best resolved/i.test(q))out.sort='resolution'
  const limit=q.match(/\b(1\.5|2\.5|2|3|4)(?:\.0)?\s*(?:Å|angstrom|A\b)/i)
  if(limit)out.resolution=limit[1]
  const gene=q.match(/\bgene\s+([a-z][a-z0-9-]{1,20})\b/i)?.[1]||
    q.match(/\b[A-Z][A-Z0-9-]{2,12}\b/g)?.find(s=>!/^(WT|NMR|EM|PDB|DNA|RNA|X-RAY|IC50|ID|IDs|ATP|ADP|HUMAN|AND|WITH|OR|NO|FOR|OF|BEST|Å|[A-Z]\d+[A-Z])$/.test(s))
  const id=q.match(/\bPDB\s+(?:ID\s*)?[:#]?\s*([1-9][0-9A-Z]{3})\b/i)?.[1]||
    q.match(/^([1-9][0-9A-Z]{3})$/i)?.[1]
  if(id){out.field='id';out.query=id.toUpperCase()}
  else if(gene){out.field='gene';out.query=gene.toUpperCase()}
  const change=q.match(/\b[ACDEFGHIKLMNPQRSTVWY][1-9]\d{0,4}[ACDEFGHIKLMNPQRSTVWY]\b/)?.[0]
  if(change){out.change=change;out.state='exact'}
  return out
}
export function localPick(hits,question){
  const intent=interpret(question)
  const candidates=hits.filter(h=>h.protein&&!(h.atoms>100000)).map(h=>{
    const d=describeHit(h,intent.field==='gene'?intent.query:'',intent.change)
    const tags=[d.exact&&'reported change',d.reference&&'zero reported changes',d.reason,d.compounds.length&&'ligand present',
      h.resolution&&h.resolution+' Å'].filter(Boolean)
    let score=0
    if(intent.field==='id'&&h.code===intent.query)score+=100
    if(intent.field==='gene'&&h.genes?.includes(intent.query))score+=20
    if(intent.method&&h.detail?.toLowerCase().includes({xray:'x-ray',nmr:'nmr',em:'electron'}[intent.method]))score+=6
    if(d.exact)score+=30
    if(intent.state==='inhibitor'&&d.reason)score+=15
    if(intent.state==='compound'&&d.compounds.length)score+=10
    if(intent.state==='reference'&&d.reference)score+=12
    if(intent.state==='apo'&&!(h.ligands||[]).length)score+=10
    if(intent.state==='affinity'&&h.evidence?.length)score+=10
    if(intent.state==='drug'&&d.compounds.some(c=>c.drugbank))score+=10
    if(intent.state==='mutant'&&d.status&&!d.reference)score+=10
    return {code:h.code,score:score+(h.resolution?5/h.resolution:0),tags}
  }).sort((a,b)=>b.score-a.score)
  const best=candidates[0]
  return best?{code:best.code,text:'Inspect '+best.code+' first on this page. '+(best.tags.join(' · ')||'Review chain and sequence details.')+' Check construct coverage and contacts.'}:{text:'Search for structures first.'}
}

export function explorerGuide({dialog,header,filters,ask,getHits,apply,pick}){
  const pane=document.createElement('div')
  pane.className='teGuide'
  pane.hidden=true
  pane.innerHTML='<div class="teInline"><input type="search" aria-label="Molecule search goal" placeholder="Try human EGFR with inhibitor, best resolution"><button class="outline">Set filters</button><button class="outline">Compare page</button><button class="outline">Ask agent</button></div><p role="status"></p>'
  const input=pane.querySelector('input'),[set,compare,consult]=pane.querySelectorAll('button'),info=pane.querySelector('p')
  const toggle=document.createElement('button')
  toggle.id='taskGuide'
  toggle.textContent='Agent'
  toggle.title='Cancer Hitman · search and compare'
  toggle.setAttribute('aria-expanded','false')
  header.append(toggle)
  filters.after(pane)
  const hint='Set filters and Compare page work locally. Ask agent shares your question and public result metadata with your configured provider. Leave patient details out.'
  info.textContent=hint
  toggle.onclick=()=>{
    pane.hidden=!pane.hidden
    toggle.setAttribute('aria-expanded',String(!pane.hidden))
    if(!pane.hidden)input.focus()
  }
  set.onclick=()=>{
    const patch=interpret(input.value)
    if(!Object.keys(patch).length){info.textContent='Try a gene symbol in capitals, WT, ligand, inhibitor, method or resolution.';return}
    apply(patch)
    info.textContent='Filters ready. Check them and click Search. '+hint
  }
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();set.click()}}
  compare.onclick=()=>{
    const result=localPick(getHits(),input.value)
    if(result.code)pick(result.code)
    info.textContent='Local comparison · '+result.text
  }
  consult.onclick=async()=>{
    const hits=getHits(),text=input.value.trim()
    if(!text||!hits.length){info.textContent='Enter a question and load a results page first.';return}
    if(!ask){compare.click();return}
    consult.disabled=true
    info.textContent='Comparing public entries…'
    try{
      const result=await ask({question:text,entries:hits.map(h=>[h.code,h.detail,h.title,h.genes?.join(','),h.components,describeHit(h).summary].join(' · ').slice(0,670))})
      if(!dialog.open||getHits()!==hits)return
      if(result.offline){compare.click();return}
      info.textContent=result.text
      const code=result.text.match(/\b(?:\d[A-Z0-9]{3}|PDB_\w{8})\b/i)?.[0]?.toUpperCase()
      if(code&&hits.some(h=>h.code===code))pick(code)
    }catch(e){info.textContent=e.message+' Compare page works offline.'}
    finally{consult.disabled=false}
  }
  return {clear(){info.textContent=hint}}
}

// A conversation lives only until the browser dialog closes. Isolate the
// draft, pending response and public entry for each selected accession.
export function entryConversation({dialog,title,ask}){
  const bar=document.createElement('div')
  bar.className='teEntryBar'
  title.before(bar)
  const toggle=document.createElement('button')
  toggle.type='button';toggle.id='teEntryToggle';toggle.className='outline'
  toggle.setAttribute('aria-controls','teEntryChat')
  toggle.setAttribute('aria-expanded','false')
  bar.append(title,toggle)
  const chat=document.createElement('section')
  chat.id='teEntryChat';chat.className='teEntryChat';chat.hidden=true
  chat.innerHTML='<div class="teChatTitle"><strong></strong><button type="button" id="teEntryClear">Clear chat</button></div>'+
    '<div id="teEntryLog" tabindex="0" role="log" aria-live="polite" aria-relevant="additions"></div>'+
    '<small id="teEntryNotice">Only public PDB details, your question and up to 10 prior messages go to the configured agent. Leave patient information out.</small>'+
    '<div class="teChatComposer"><textarea id="teEntryQuestion" rows="2" maxlength="1000" aria-describedby="teEntryNotice" placeholder="Ask about this structure…"></textarea>'+
    '<button type="button" class="primary" id="teEntrySend">Send</button></div>'+
    '<small id="teEntryStatus" role="status"></small>'
  bar.after(chat)
  const log=chat.querySelector('#teEntryLog'),status=chat.querySelector('#teEntryStatus')
  const input=chat.querySelector('textarea'),submit=chat.querySelector('#teEntrySend')
  const clear=chat.querySelector('#teEntryClear'),label=chat.querySelector('strong')
  const sessions=new Map()
  let hit,active,open=false
  function compose(){
    submit.disabled=!active||!!active.pending||!input.value.trim()
    clear.disabled=!active||!!active.pending||(!active.messages.length&&!input.value)
    status.textContent=active?.pending?'Asking about '+hit.code+'…':active?.error||''
    status.classList.toggle('teError',!!active?.error)
  }
  function append({role,text,local}){
    const line=document.createElement('div')
    const who=document.createElement('strong'),body=document.createElement('div')
    line.className=role==='user'?'teChatUser':'teChatAgent'
    who.textContent=role==='user'?'You':'Agent · '+hit.code+(local?' · Offline':'')
    body.textContent=text
    line.append(who,body)
    log.append(line)
    log.scrollTop=log.scrollHeight
  }
  function render(){
    chat.hidden=!open||!active
    toggle.setAttribute('aria-expanded',String(!chat.hidden))
    if(!hit)return
    toggle.textContent=open?'Hide chat':'Chat with agent'
    toggle.title='Ask Cancer Hitman about '+hit.code
    label.textContent='Cancer Hitman · '+hit.code
    chat.setAttribute('aria-label',label.textContent)
    log.setAttribute('aria-label','Messages for '+hit.code)
    input.setAttribute('aria-label','Ask about '+hit.code)
    input.placeholder='Ask about '+hit.code+'…'
    input.value=active.draft
    log.replaceChildren()
    for(const msg of active.messages)append(msg)
    if(active.pending)append({role:'user',text:active.pending})
    compose()
  }
  toggle.onclick=()=>{
    open=!open
    render()
    if(open)input.focus()
  }
  input.oninput=()=>{
    if(active){active.draft=input.value;compose()}
  }
  input.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit.click()}
  }
  clear.onclick=()=>{
    if(!active||active.pending)return
    active.messages=[];active.draft='';active.error=''
    render();input.focus()
  }
  submit.onclick=async()=>{
    const question=input.value.trim(),session=active,entry=hit
    if(!session||session.pending||!question||!entry)return
    const history=session.messages.slice(-10).map(({role,text})=>({role,text}))
    session.pending=question;session.error='';session.draft=input.value=''
    compose()
    append({role:'user',text:question})
    input.focus()
    try{
      session.requestId=crypto.randomUUID()
      const result=await ask?.({code:entry.code,entry,question,history,requestId:session.requestId})
      if(!dialog.open)return
      if(!result?.text?.trim())throw Error('No response available. Check Agent settings and try again.')
      if(result.code&&result.code!==entry.code)throw Error('The response refers to another PDB entry. Try again.')
      const reply={role:'assistant',text:result.text,local:!!result.local}
      session.messages.push({role:'user',text:question},reply)
      session.pending=''
      if(session===active){append(reply);compose()}
    }catch(e){
      session.pending=''
      session.error=e.message||'Unable to obtain a response. Try again.'
      session.draft=[question,session.draft].filter(Boolean).join('\n').slice(0,1000)
      if(session===active&&dialog.open)render()
    }finally{session.requestId=null}
  }
  dialog.addEventListener('close',()=>{
    for(const s of sessions.values())if(s.requestId)Promise.resolve(ask?.({cancelEntry:s.requestId})).catch(()=>{})
    sessions.clear();hit=active=null
  },{once:true})
  return {
    select(entry){
      hit=entry
      if(hit&&!sessions.has(hit.code))sessions.set(hit.code,{draft:'',messages:[]})
      active=hit?sessions.get(hit.code):null
      render()
    }
  }
}
