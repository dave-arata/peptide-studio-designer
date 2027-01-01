import {parseCIF} from './cif.js'
import {assemblyCatalog,cifLosses,toCIF,materializeCif} from './cif-io.js'

const drafts=new WeakMap()
const residueKey=r=>r&&JSON.stringify([r.cif?.author??r.chain,r.cif?.label,r.number,r.icode,r.name])

export function openCifReview({model,text='',name='Structure',selected=0,save,add,doc,current,panel}){
  const existing=document.getElementById('cifReview')
  if(existing?.open){
    if(!panel?.isOpen(existing))return existing
    if(panel.update()){panel.open(existing);return existing}
  }
  existing?.remove()
  const cursor=doc?.cursor,previous=panel&&drafts.get(doc)
  const draft=previous?.model===model&&previous.cursor===cursor?previous:null
  const dialog=document.createElement('dialog')
  const live=()=>dialog.open&&(!panel||panel.isOpen(dialog))&&
    (!doc||current()===doc&&doc.model===model&&doc.cursor===cursor&&!doc.preview)
  const close=()=>panel?panel.close(dialog):dialog.close()
  dialog.id='cifReview'
  dialog.setAttribute('aria-labelledby','cifHeading')
  dialog.innerHTML=`
    <style>
    #cifReview{width:min(650px,95vw);max-height:92vh}
    #cifReview .crBody{padding:14px 18px;display:grid;gap:10px;line-height:1.45;overflow-wrap:anywhere}
    #cifReview .crLine{display:flex;gap:10px;align-items:end;flex-wrap:wrap}
    #cifReview label{display:grid;gap:4px;flex:1;min-width:130px}
    #cifReview input,#cifReview select{width:100%;min-width:0}
    #cifReview ul{padding-left:18px;margin:4px 0}
    #cifReview [hidden]{display:none}
    #cifReview .crNote{background:var(--shade);padding:10px;border-left:3px solid #177668}
    #cifReview summary{cursor:pointer}
    #cifReview :focus-visible{outline:2px solid #167783;outline-offset:2px}
    #wpContent #cifReview > header{display:none}
    #wpExpanded[open]:has(#cifReview){width:min(650px,94vw)}
    #wpContent #cifReview{display:flex;flex-direction:column}
    #wpContent #cifReview .crBody{flex:1 1 auto;min-height:128px;overflow:auto;grid-template-columns:minmax(0,1fr);align-content:start;user-select:text}
    #wpContent #cifReview .dialogButtons{flex:none}
    #wpContent #cifReview label{grid-template-columns:minmax(0,1fr)}
    #wpContent #cifReview summary{font-weight:600;color:var(--green)}
    #inspector:has(#cifReview) #wpTitle{font-size:13px;white-space:normal}
    #inspector #cifReview{font-size:12px}
    #inspector #cifReview .crBody{padding:10px 11px;gap:9px}
    #inspector #cifReview .crNote{padding:7px 8px;border-color:var(--teal)}
    #inspector #cifReview .crLine{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;margin-top:7px}
    #inspector #cifReview h3{font-size:12px}
    #inspector #cifReview .dialogButtons{padding:8px 10px}
    #inspector #cifReview button{width:100%;white-space:normal;line-height:1.3;padding:4px 6px}
    #inspector #cifReview label{min-width:0;font-weight:600}
    #inspector #cifReview select{font-weight:400;padding-inline:3px}
    #inspector #cifReview #cifStatus:empty{display:none}
    </style>
    <header><h2 id="cifHeading">Models, assemblies &amp; mmCIF</h2><button class="outline" id="cifClose">Close</button></header>
    <div class="crBody" data-preserve-scroll>
      <b id="cifSummary"></b>
      <div class="crNote" id="cifLoss"></div>
      <details id="cifMore"><summary>Working chain IDs and PDB export limits</summary><div id="cifPdb"></div></details>
      <section id="cifSource">
        <h3>Open a copy from the deposited file</h3>
        <div class="crLine">
          <label style="flex:1">Source model<select id="cifModel"></select></label>
          <label style="flex:2">Coordinates<select id="cifAssembly"></select></label>
        </div>
        <div id="cifCrystal" class="crLine" hidden>
          <label style="flex:2">Contact residue<select id="cifSite"></select></label>
          <label>Radius (Å)<input type="number" id="cifRadius" required min="2" max="12" step="0.5" value="5"></label>
        </div>
        <div id="cifInfo" style="margin:8px 0"></div>
        <div id="cifCopyNote"></div>
        <button class="outline" id="cifOpen" style="margin-top:8px">Open as new entry</button>
      </section>
      <div role="status" id="cifStatus"></div>
    </div>
    <div class="dialogButtons"><button id="cifSave" class="primary">Save current entry as mmCIF</button></div>`
  const q=id=>dialog.querySelector('#cif'+id)
  const losses=cifLosses(model,text)
  q('Summary').textContent=(panel?'':name+' · ')+model.residues.length+' residues · '+model.atoms.length+' atoms'
  q('More').open=!!draft?.more
  function list(host,items){
    const ul=document.createElement('ul')
    for(const s of items){const li=document.createElement('li');li.textContent=s;ul.append(li)}
    host.append(ul)
  }
  q('Loss').textContent=losses.exact?'Original mmCIF, including all models, annotations and source metadata. Review the source for sensitive information before sharing.':'Current coordinates only'
  list(q('Loss'),[...losses.cif,'Project history, task links and observations stay in the Studio project.'])
  list(q('Pdb'),losses.pdb.length?losses.pdb:['No additional format limitations detected.'])
  const show=(msg,error=false)=>{
    q('Status').textContent=msg
    q('Status').style.color=error?'#942e21':'inherit'
    if(panel&&dialog.open)q('Status').scrollIntoView({block:'nearest',container:'nearest'})
  }
  q('Close').onclick=close
  function perform(action){
    return async()=>{
      if(!live())return
      q('Open').disabled=q('Save').disabled=true
      try{await action()}catch(e){if(live())show(e.message,true)}
      finally{if(live())q('Open').disabled=q('Save').disabled=false}
    }
  }
  q('Save').onclick=perform(async()=>{
    const safe=name.replace(/[^a-zA-Z0-9._ -]/g,'_').slice(0,95).replace(/\.(pdb|cif|mmcif)$/i,'')||'Structure'
    const done=await save(safe+'.cif',toCIF(model,text))
    if(live()&&done!==false&&done!==null)show('mmCIF exported. The active entry is unchanged.')
  })
  q('Source').hidden=!text
  let pick=selected,sites
  function selectSite(){
    if(!sites||pick<0)return
    // Source models can omit or reorder residues. Never use the same array
    // offset as a proxy when the picked site is absent from this model.
    q('Site').value=sites.get(residueKey(model.residues[pick]))??''
  }
  function onUpdate(entry){
    const next=entry.options.selected
    if(next!==pick){pick=next;selectSite()}
  }
  const scope=entry=>entry.name+' · r'+entry.cursor+' · Whole entry'
  if(text){
    const models=model.cif?.models||parseCIF(text,{mapChains:true}).cif.models
    for(const id of models)q('Model').add(new Option('Model '+id,id))
    let groups=[]
    try{groups=assemblyCatalog(text)}catch(e){show(e.message,true)}
    const select=q('Assembly')
    select.add(new Option('Asymmetric unit','asu'))
    for(const g of groups)select.add(new Option('Biological assembly '+g.id,g.id))
    select.add(new Option('Nearby crystal residues','crystal'))
    if(draft){
      q('Model').value=draft.modelId
      select.value=draft.assembly
      q('Radius').value=draft.radius
    }
    function update(){
      const crystal=select.value==='crystal'
      sites=null
      q('Crystal').hidden=!crystal
      const g=groups.find(o=>o.id===select.value)
      q('Info').textContent=crystal?'Includes the full asymmetric unit and complete residues within the heavy-atom cutoff. Truncated neighbors may require repair before simulation.':g?
        [g.details,...g.rows.map(r=>'Chains '+r.asym_id_list+' · operators '+r.oper_expression)].join(' · '):
        'One coordinate model without additional copies. The source file contains '+groups.length+' assembly definitions.'
      q('CopyNote').textContent='Copies use the deposited coordinates before your edits. Each transformed copy receives its own chain IDs. Only links inside the same copy are mapped. Save the project separately to retain history.'
      if(crystal){
        q('Site').replaceChildren()
        try{
          const m=parseCIF(text,{mapChains:true,modelId:q('Model').value})
          sites=new Map()
          for(const [i,r] of m.residues.entries()){
            q('Site').add(new Option(r.cif.author+' · '+r.name+' '+r.number+r.icode,String(i)))
            sites.set(residueKey(r),String(i))
          }
          selectSite()
        }catch(e){show(e.message,true)}
      }
    }
    q('Model').onchange=select.onchange=update
    update()
    if(draft&&draft.pick===pick&&draft.site!=='')q('Site').value=draft.site
    q('Open').onclick=perform(async()=>{
      if(select.value==='crystal'){
        if(!q('Radius').reportValidity())return
        if(q('Site').value==='')throw Error('Choose a contact residue from the source model.')
      }
      const modelId=q('Model').value
      const data=materializeCif({model,text,modelId,assembly:select.value,site:Number(q('Site').value),radius:Number(q('Radius').value)})
      const result=await add(data,name+' · '+modelId+' · '+select.selectedOptions[0].text)
      if(live()&&result!==false)close()
    })
  }
  function remember(){
    if(doc)drafts.set(doc,{model,cursor,pick,more:q('More').open,modelId:q('Model').value,
      assembly:q('Assembly').value,site:q('Site').value,radius:q('Radius').value})
    dialog.remove()
  }
  document.body.append(dialog)
  if(panel){
    if(!panel.open(dialog,{title:'mmCIF & assemblies',scope,onUpdate,onClose:remember})){dialog.remove();return}
  }else{
    dialog.addEventListener('close',()=>dialog.remove(),{once:true})
    dialog.showModal()
  }
  return dialog
}
