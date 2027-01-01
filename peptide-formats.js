import {editorInput} from './workspace-chemistry.js'
import {peptideReview} from './peptide-review-model.js'

const demos=[
  ['Linear','>Linear example\nACDG'],
  ['Head-to-tail ring','PEPTIDE1{A.C.D.G}$PEPTIDE1,PEPTIDE1,1:R1-4:R2$$$'],
  ['Capped D peptide','PEPTIDE1{[ac].[dA].C.G.C.[am]}$PEPTIDE1,PEPTIDE1,3:R3-5:R3$$$'],
  ['Unknown monomer','PEPTIDE1{A.[unknown].G}$$$$']
]
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
const labels={mol:'MOL',sequence:'Sequence',smiles:'SMILES',helm:'HELM',fasta:'FASTA'}
const ext={mol:'mol',sequence:'txt',smiles:'smi',helm:'helm',fasta:'fasta'}
// The checked graph belongs to the input text, independent of viewport picks.
// Cache data only. A reopened tool must have fresh actions for its own entry.
const drafts=new WeakMap()
export function openPeptideFormats({doc,io,save,act,current,host,notify,panel},input){
  const existing=document.getElementById('peptideFormats')
  const incoming=typeof input?.text==='string'
  if(existing?.open){
    if(!panel?.isOpen(existing))return existing
    if(!incoming&&panel.update()){panel.open(existing);return existing}
    panel.close(existing,{focus:false})
  }
  existing?.remove()
  const dlg=document.createElement('dialog'),{model,cursor}=doc
  const draft=panel&&drafts.get(doc)
  const live=()=>dlg.open&&current()===doc&&doc.model===model&&doc.cursor===cursor&&!doc.preview&&(!panel||panel.isOpen(dlg))
  dlg.id='peptideFormats'
  dlg.setAttribute('aria-labelledby','pfTitle')
  dlg.innerHTML='<header><h2 id="pfTitle">Peptide formats</h2><button id="pfClose">Done</button></header>'+
    '<div class="pfGrid" data-preserve-scroll><section data-preserve-scroll><div class="pfLine"><button class="outline" id="pfLoad">Open file…</button><button class="outline" id="pfActive">Use active chain</button></div>'+
    '<label for="pfText">One peptide · sequence, FASTA or HELM</label><textarea id="pfText" rows="6" spellcheck="false" maxlength="65536"></textarea>'+
    '<div class="pfLine"><select id="pfMode" aria-label="Input format"><option value="auto">Detect format</option><option value="sequence">Sequence</option><option value="fasta">FASTA</option><option value="helm">HELM</option></select>'+
    '<button id="pfRun" class="primary" aria-keyshortcuts="Control+Enter">Check structure</button></div>'+
    '<h3>Examples</h3><div id="pfExamples"></div>'+
    '<p>Up to 64 residues and 512 atoms. Check the graph before export. Only a verified, unmodified linear sequence can open as a 3D draft.</p>'+
    '<button id="pfOriginal">Save original text…</button></section>'+
    '<section id="pfResult" data-preserve-scroll tabindex="0" aria-label="Structure and conversion review"></section></div>'+
    '<footer><span id="pfStatus" role="status"></span><button id="pfEdit">Open 2D copy</button><button id="pfBuild" class="primary">Open linear draft</button></footer>'
  const get=k=>dlg.querySelector('#pf'+k),source=get('Text'),mode=get('Mode'),out=get('Result'),status=get('Status')
  let generation=0,record=null,sourceName=''
  const report=msg=>{status.textContent=msg}
  const guard=fn=>async()=>{
    if(!live())return
    try{await fn()}catch(err){if(live())report(err.message);else notify(err.message)}
  }
  function clear(){
    generation++;record=null
    get('Run').disabled=get('Original').disabled=!source.value.trim()
    get('Build').disabled=get('Edit').disabled=true
    out.replaceChildren(node('h3','Structure preview'),node('p','Paste a peptide or try an example. The preview checks stereochemistry and bonds before enabling each conversion.'))
    report('Local RDKit preview · Ctrl+Enter to check')
  }
  function show(r){
    record=r
    const summary=node('div','')
    summary.className='pfLine'
    summary.append(node('h3',r.title||labels[r.format]||'Peptide'),node('span',r.supported?r.formula+' · '+r.atoms+' atoms · '+r.bonds+' bonds':'Source retained'))
    out.replaceChildren(summary)
    for(const message of r.warnings){
      const warning=node('p',message);warning.className='pfNote';out.append(warning)
    }
    if(r.svg){
      const img=document.createElement('img')
      img.alt='2D graph of the supplied peptide. Residues and links follow below.'
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(r.svg)
      out.append(img)
    }
    const track=node('div','');track.className='pfTrack'
    for(const a of r.residues){
      const unit=node('span',a.index+' · '+a.token)
      unit.title=[a.name,a.stereo].filter(Boolean).join(' · ')
      unit.className=a.stereo==='D'?'pfD':''
      track.append(unit)
    }
    out.append(track)
    if(r.caps.length)out.append(node('p','Caps · '+r.caps.join(' · ')))
    for(const link of r.links)out.append(node('p',link.kind+' · '+link.from+' ↔ '+link.to))
    const t=document.createElement('table')
    t.createCaption().textContent='Conversion checks'
    const h=t.createTHead().insertRow()
    for(const s of ['Format','Result','Export'])h.append(node('th',s))
    const b=t.createTBody()
    for(const c of r.conversions){
      const row=b.insertRow()
      const format=node('th',labels[c.format])
      format.scope='row'
      row.append(format)
      const info=row.insertCell()
      if(c.available){
        const details=node('details','')
        details.dataset.format=c.format
        details.append(node('summary','View checked text'),node('pre',c.text));info.append(details)
      }else info.textContent=c.reason||'Unavailable for this record'
      const action=node('button','Save…')
      action.disabled=!c.available
      action.setAttribute('aria-label','Save '+labels[c.format])
      action.onclick=guard(()=>save('peptide.'+ext[c.format],c.text))
      row.insertCell().append(action)
    }
    out.append(t,node('p','A chemical graph records bonds and stereochemistry. A new linear draft has idealized coordinates. Neither has simulation parameters.'))
    get('Build').disabled=!(r.lossless&&r.sequence)
    get('Edit').disabled=!r.mol
    report((r.supported?'Graph checked':'Review input')+' · RDKit '+r.rdkit)
    out.scrollTop=0
  }
  async function inspect(){
    if(!source.value.trim())return
    clear()
    const id=generation
    get('Run').disabled=true
    report('Checking graph and file conversions…')
    try{
      const r=await io.compute('request',{action:'chemistry',op:'peptideFormats',params:{text:source.value,format:mode.value}})
      if(live()&&id===generation){
        show(r)
        if(dlg.closest('#inspector'))out.scrollIntoView({block:'start',container:'nearest'})
      }
    }catch(e){if(live()&&id===generation)report(e.message)}
    finally{if(live()&&id===generation)get('Run').disabled=false}
  }
  function load(text,name){
    source.value=text;sourceName=name;mode.value='auto';clear()
    return inspect()
  }
  const close=()=>panel?panel.close(dlg):dlg.close()
  function leave(fn){
    if(!live())throw Error('The active structure changed. Reopen this review.')
    close()
    return fn()
  }
  source.oninput=()=>{sourceName='';clear()}
  mode.onchange=clear
  source.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();get('Run').click()}}
  for(const [i,[caption,text]] of demos.entries()){
    const b=node('button',caption);b.id='pfDemo'+i;b.onclick=guard(()=>load(text,caption));get('Examples').append(b)
  }
  get('Run').onclick=guard(inspect)
  get('Load').onclick=guard(async()=>{
    const id=generation,f=await io.open('peptideFormats')
    if(f&&live()&&id===generation)return load(f.text,f.name)
  })
  get('Active').onclick=guard(()=>{
    if(current()!==doc||model!==doc.model)throw Error('Reopen the current entry.')
    const {sequence,blocks}=peptideReview(doc).readiness
    if(!sequence)throw Error(blocks[0]||'Use one complete, unmodified chain.')
    if(sequence.length>64)throw Error('The active chain exceeds 64 residues. Use Peptide chemistry to inspect the full model.')
    return load(sequence,doc.name)
  })
  get('Original').onclick=guard(()=>save('peptide-source.txt',source.value))
  get('Edit').onclick=guard(()=>{if(record?.mol)return leave(()=>act('chemEditor',{text:record.mol,name:'Peptide graph'}))})
  get('Build').onclick=guard(()=>{if(record?.lossless&&record.sequence)return leave(()=>act('new',
    {name:(sourceName||record.title||'Peptide').slice(0,55)+' · draft',sequence:record.sequence,shape:'extended'}))})
  get('Close').onclick=close
  function remember(){
    generation++
    drafts.set(doc,{text:source.value,sourceName,mode:mode.value,record,
      expanded:[...out.querySelectorAll('details[open]')].map(el=>el.dataset.format)})
    dlg.remove()
  }
  document.body.append(dlg)
  clear()
  if(panel){
    if(!panel.open(dlg,{title:'Peptide formats',onClose:remember})){dlg.remove();return}
  }else{
    dlg.onclose=()=>{generation++;dlg.remove();if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})}
    dlg.showModal()
  }
  if(incoming)load(input.text,input.name||'')
  else if(draft){
    source.value=draft.text;sourceName=draft.sourceName;mode.value=draft.mode
    clear()
    if(draft.record){
      show(draft.record)
      for(const el of out.querySelectorAll('details'))el.open=draft.expanded.includes(el.dataset.format)
    }
  }else if(!panel)source.focus()
  return dlg
}

export async function openAlertReview({doc,io,save,act,current,view,notify},payload){
  const {openChemAlerts}=await import('./chem-alerts.js')
  if(current()!==doc||doc.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  const model=doc.model
  let text=payload?.text,name=payload?.name,highlight
  const r=model.residues[doc.options.selected]
  if(!text&&r?.hetero&&!/^(HOH|WAT|DOD|H2O)$/.test(r.name)){
    const captured=editorInput(doc)
    text=captured.text
    name=captured.title+(captured.approximate?' · verify inferred bond orders':'')
    highlight=ids=>{
      if(current()!==doc||model!==doc.model)return
      const atoms=ids.map(i=>captured.indices[i])
      view.compoundMatch=atoms.length&&atoms.every(Number.isInteger)?{model,atoms}:null
      view.drawSelection()
    }
  }
  return openChemAlerts({text,name,io,save,act,notify,highlight})
}
