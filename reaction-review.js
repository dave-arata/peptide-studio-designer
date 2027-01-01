import {examples,formats,suffixes,fields,scope,fileFormat,requestFor,compose,roleText,reviewReport,reviewCSV} from './reaction-review-model.js'

const make=(tag,...items)=>{const node=document.createElement(tag);node.append(...items);return node}
const line=(...items)=>{const row=make('div',...items);row.className='rrRow';return row}
const formatOptions='<option value="auto">Detect format</option>'+Object.entries(formats)
  .map(([key,value])=>'<option value="'+key+'">'+value+'</option>').join('')
const sourceBox=second=>{
  const prefix=second?'rrCompare':'rr',title=second?'Reference':'Reaction'
  return '<label for="'+(second?prefix:'rrText')+'">'+title+' record</label>'+
    '<textarea id="'+(second?prefix:'rrText')+'" rows="'+(second?3:5)+'" spellcheck="false" placeholder="Reactants&gt;agents&gt;products"></textarea>'+
    '<div class="rrRow"><select id="'+prefix+'Format" aria-label="'+title+' format">'+formatOptions+'</select>'+
    '<label>Record <input id="'+prefix+'Record" type="number" min="1" max="16" value="1" aria-label="'+title+' record number"></label></div>'+
    '<div class="rrRow"><button id="'+prefix+'Open" class="outline">Open file…</button><small id="'+prefix+'Name"></small></div>'
}
const shell='<header><h2 id="rrTitle">Reaction review</h2><button id="rrBuild">New drawing</button>'+
  '<button id="rrExample">Example</button><button id="rrClose" class="outline">Done</button></header>'+
  '<div id="rrBody"><aside aria-label="Reaction inputs"><div id="rrInputs">'+sourceBox(false)+
  '<small>Select SMARTS for a query. Up to 1 MiB per file, 16 records per RD file, 12 components and 256 atoms per reaction.</small>'+
  '<details id="rrReference"><summary>Compare a second reaction</summary>'+sourceBox(true)+
  '<button id="rrClear">Remove comparison</button></details>'+
  '<small>Numbers after a colon connect corresponding atoms on both sides. Agents are excluded from the mapping checks.</small></div>'+
  '<div id="rrActions"><button class="primary" id="rrRun" aria-keyshortcuts="Control+Enter">Check reaction</button></div></aside>'+
  '<section id="rrView" aria-label="Reaction drawing and review" tabindex="0">'+
  '<div id="rrWelcome"><h3>What changes between reactants and products?</h3>'+
  '<p>Open a reaction record, draw each side, or use the example to trace the bonds that change.</p>'+
  '<small>Use Ctrl+Enter to review the current record.</small></div>'+
  '<section id="rrBuilder" hidden><h3 id="rrDraftTitle">Edit a copy</h3>'+
  '<p>Separate molecules with a dot. Draw one component at a time or enter mapped SMILES. Keep the same atom numbers on each side.</p>'+
  fields.map(key=>'<div class="rrInputRole"><label for="rr'+key+'">'+key+(key==='Agents'?' · optional':'')+'</label>'+
    '<textarea id="rr'+key+'" spellcheck="false" rows="2"></textarea><div id="rr'+key+'Buttons" class="rrRow"></div></div>').join('')+
  '<small>Checking this draft replaces the input with a single reaction SMILES copy. The source file stays unchanged. File metadata and coordinates stay in the original.</small>'+
  '<div class="rrRow"><button id="rrApply" class="primary">Use draft &amp; check</button><button id="rrBack">Discard draft</button></div></section>'+
  '<div id="rrResult" hidden><div class="rrRow"><h3 id="rrSummary"></h3><button id="rrEdit" class="outline">Edit components</button></div>'+
  '<div id="rrGraph"><img id="rrImage" alt="Reaction scheme. Each component is listed below."></div>'+
  '<div id="rrValidation"></div><div id="rrWarnings"></div><div id="rrChanges"></div>'+
  '<div id="rrMetrics"></div><div id="rrParts"></div><div id="rrNotes"></div><div id="rrConversions"></div><small id="rrScope"></small></div></section></div>'+
  '<footer><span role="status" aria-live="polite" id="rrStatus"></span><button id="rrCSV">Changes CSV</button>'+
  '<button id="rrJSON">Review JSON</button><select id="rrOutput" aria-label="Export format"></select>'+
  '<button id="rrExport" class="outline">Save reaction…</button></footer>'

export function openReactionReview({io,save,notify,draw,load,initial}){
  const dlg=make('dialog')
  dlg.id='reactionReview'
  dlg.setAttribute('aria-labelledby','rrTitle')
  dlg.innerHTML=shell
  document.body.append(dlg)
  const get=id=>dlg.querySelector('#rr'+id)
  const say=(msg,error=false)=>{
    get('Status').textContent=msg
    get('Status').classList.toggle('rrError',error)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dlg.open)say(e.message,true);else notify?.(e.message)}}
  const click=(id,fn)=>get(id).onclick=guard(fn)
  const button=(caption,fn)=>{const b=make('button',caption);b.onclick=guard(fn);return b}
  let report=null,token=0,busy=false,editing=false
  const names=['Text','Format','Record','Compare','CompareFormat','CompareRecord']
  const source=()=>requestFor({
    text:get('Text').value,format:get('Format').value,record:get('Record').valueAsNumber,
    compare:get('Compare').value,compareFormat:get('CompareFormat').value,compareRecord:get('CompareRecord').valueAsNumber
  })
  function controls(){
    const ready=!!report&&!busy&&!editing
    get('Result').hidden=!ready
    get('Builder').hidden=!editing
    get('Welcome').hidden=!!report||editing||busy
    get('Body').setAttribute('aria-busy',String(busy))
    get('Run').disabled=busy||editing||!get('Text').value.trim()
    for(const id of names)get(id).disabled=editing
    for(const key of ['Open','CompareOpen'])get(key).disabled=!load||busy||editing
    for(const key of ['Build','Example','Clear'])get(key).disabled=busy||editing
    get('CSV').disabled=get('JSON').disabled=!ready||!save
    get('Export').disabled=get('Output').disabled=!ready||!save||!get('Output').value
  }
  function reset(){
    token++;report=null;busy=false
    get('Output').replaceChildren(new Option('Export format',''))
    get('Image').removeAttribute('src')
    say('Local review · Ctrl+Enter to check')
    controls()
  }
  function fill(file,second=false){
    const pre=second?'Compare':''
    get(second?'Compare':'Text').value=file.text
    get(pre+'Record').value='1'
    get(pre+'Format').value=fileFormat(file.ext||file.name||'')
    get(pre+'Name').textContent=file.name||''
    reset()
  }
  function validation(data){
    const v=data.validation,info=get('Validation')
    info.className=v.complete?'rrPass':'rrWarn'
    info.replaceChildren(make('strong',v.complete?'Mapping complete':'Review atom maps'),
      make('span',v.errors+' template errors · '+v.warnings+' template warnings · '+v.missing+' unmapped atoms'))
    for(const [list,caption] of [[v.duplicates,'Duplicate maps'],[v.leftOnly,'Reactants only'],[v.rightOnly,'Products only']])
      if(list.length)info.append(make('p',caption+' · '+list.join(', ')))
    const warnings=[],notes=[]
    for(const w of data.warnings){
      const method=/^(This is a record review|Exports cover|Tanimoto uses|SMARTS describes a search pattern)/.test(w)
      ;(method?notes:warnings).push(make('p',w))
    }
    get('Warnings').replaceChildren(...warnings)
    get('Notes').replaceChildren(...(notes.length?[make('details',make('summary','Methods and file limits'),...notes)]:[]))
  }
  function changes(data){
    const box=get('Changes')
    box.replaceChildren(make('h3','Mapped changes'))
    if(!data.changes.length){
      box.append(make('p',data.validation.complete?'No mapped changes reported.':'No resolved changes. Check the map warnings first.'))
      return
    }
    const table=make('table')
    const head=table.createTHead().insertRow()
    for(const label of ['Type','Map','Before','After'])head.append(make('th',label))
    const body=table.createTBody()
    for(const item of data.changes){
      const tr=body.insertRow()
      for(const val of [item.kind,item.site,item.before,item.after])tr.insertCell().textContent=val??'—'
      if(item.kind==='Stereo')tr.className='rrStereo'
    }
    box.append(table)
  }
  function comparison(c){
    const target=get('Metrics')
    target.replaceChildren()
    if(!c)return
    const stats=line()
    for(const [key,label] of [['structural','Structures'],['difference','Changes']]){
      const val=c[key],ok=Number.isFinite(val)
      const row=make('div',make('span',label),make('strong',ok?val.toFixed(3):'Unavailable'))
      if(ok){
        const meter=make('meter')
        meter.min=0;meter.max=1;meter.value=val;meter.setAttribute('aria-label',label+' similarity')
        row.append(meter)
      }
      stats.append(row)
    }
    target.append(make('h3','Fingerprint similarity · reference '+(c.record+1)+' of '+c.recordCount),stats,
      make('small','Tanimoto scores range from 0 to 1. Higher values mean more shared features. The second score compares features lost and gained. Agents are excluded.'))
  }
  function components(data){
    const box=get('Parts')
    box.replaceChildren(make('h3','Components'))
    for(const r of data.components){
      const name=r.role+' '+(r.index+1)
      const row=line(make('strong',name),make('small',r.atoms+' atoms · '+r.bonds+' bonds'))
      if(draw&&!data.query&&r.format==='smiles'){
        const b=button('Open copy in editor',()=>{
          if(!report||editing||busy)return
          dlg.addEventListener('close',guard(()=>draw(r.text)),{once:true})
          dlg.close()
        })
        b.setAttribute('aria-label','Open '+name+' in the molecule editor and leave this review')
        b.title='Closes this review. Save any records you need first.'
        row.append(b)
      }
      const item=make('section',row,make('code',r.text))
      if(r.maps.length)item.append(make('small','Maps in source order · '+r.maps.map(n=>n||'—').join(', ')))
      if(r.missing.length)item.append(make('small','Unmapped source atoms · '+r.missing.map(i=>i+1).join(', ')))
      box.append(item)
    }
  }
  function conversions(data){
    const output=get('Output'),reasons=[]
    output.replaceChildren()
    for(const [key,label] of Object.entries(formats)){
      if(data.exports[key])output.append(new Option(label,key))
      else reasons.push(make('p',label+' · '+(data.reasons?.[key]||'Unavailable for this input.')))
    }
    if(!output.options.length)output.append(new Option('No conversion',''))
    if(data.exports[data.format])output.value=data.format
    get('Conversions').replaceChildren(...(reasons.length?[make('details',make('summary','Unavailable conversions'),...reasons)]:[]))
    get('Scope').textContent=scope+' Exports contain only the selected reaction. Keep the original file for coordinates and data fields. The JSON review includes all input text.'
  }
  function show(data){
    const {svg}=data
    get('Image').hidden=!svg
    if(svg)get('Image').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
    get('Summary').textContent=(formats[data.format]||data.format)+' · '+(data.record+1)+' of '+data.recordCount
    get('Edit').disabled=!!data.query||!data.exports.smiles
    get('Edit').title=get('Edit').disabled?'Edit the input text to retain the query template.':'Edit a mapped SMILES copy'
    validation(data);changes(data);comparison(data.comparison);components(data);conversions(data)
    get('View').scrollTop=0
    say('RDKit '+data.rdkit+' · '+data.components.length+' components · '+data.changes.length+' mapped changes · Single record export')
  }
  async function inspect(){
    if(busy||editing)return
    reset()
    const params=source(),current=token
    busy=true;controls();say('Checking components, atom maps and stereochemistry…')
    try{
      const data=await io.compute('request',{action:'chemistry',op:'reactionReview',params})
      if(!dlg.open||current!==token)return
      const checked=reviewReport(params,data)
      show(data)
      report=checked
    }catch(e){if(current===token)say(e.message,true)}
    finally{if(current===token){busy=false;controls()}}
  }
  function drawButtons(key){
    const items=get(key).value.trim().split('.'),box=get(key+'Buttons')
    const caption=key.slice(0,-1).toLowerCase()
    box.replaceChildren(button('Draw '+caption,()=>sketch(key)))
    if(items.length<=12)items.forEach((text,i)=>{
      if(text.trim())box.append(button('Edit '+caption+' '+(i+1),()=>sketch(key,i)))
    })
  }
  async function sketch(key,index=-1){
    if(!editing||document.getElementById('chemEditor'))return
    const {openChemEditor}=await import('./chem-editor.js')
    if(!editing||!dlg.open)return
    const old=get(key).value.trim(),items=old?old.split('.'):[]
    const request=params=>io.compute('request',{action:'chemistry',op:'editor',params})
    const editor=openChemEditor({
      text:index<0?'':items[index],title:key.slice(0,-1)+' · Reaction draft',request,save,
      load:()=>io.open('chemistry'),
      add:async text=>{
        const r=await request({op:'inspect',text})
        if(!editor.open||!dlg.open||!editing||get(key).value.trim()!==old)throw Error('Reopen this component in the current draft.')
        if(!r.smiles||/[.<>\s]/.test(r.smiles))throw Error('Draw one connected component.')
        items[index<0?items.length:index]=r.smiles
        get(key).value=items.join('.')
        drawButtons(key)
        editor.close()
        return true
      }
    })
    editor.querySelector('#ceAdd').textContent='Use in reaction'
  }
  function begin(roles={}){
    editing=true
    for(const key of fields){get(key).value=roles[key]||'';drawButtons(key)}
    get('DraftTitle').textContent=roles.Reactants?'Edit components':'Draw a reaction'
    controls();get('View').scrollTop=0;get('Reactants').focus()
    say('Local draft · Changes stay here until you check this copy.')
  }
  function back(){
    editing=false;controls()
    say(report?'Previous review restored.':'Reaction draft discarded.')
  }
  for(const key of fields)get(key).oninput=()=>drawButtons(key)
  click('Build',()=>begin())
  click('Edit',()=>begin(roleText(report.analysis)))
  click('Back',back)
  click('Apply',()=>{
    const text=compose(Object.fromEntries(fields.map(k=>[k,get(k).value])))
    editing=false
    fill({text,name:'Edited copy',ext:'rsmi'})
    return inspect()
  })
  click('Example',()=>{
    fill({text:examples.text,ext:'rsmi',name:'Example'})
    fill({text:examples.compare,ext:'rsmi',name:'Reference example'},true)
    get('Reference').open=true
    return inspect()
  })
  click('Clear',()=>fill({text:''},true))
  for(const second of [false,true]){
    const prefix=second?'Compare':'',id=second?'Compare':'Text'
    click(prefix+'Open',async()=>{
      const current=token,file=await load()
      if(!dlg.open||!file||current!==token||editing)return
      fill(file,second)
      if(get('Text').value.trim())await inspect()
    })
    get(id).oninput=()=>{get(prefix+'Name').textContent='';get(prefix+'Record').value='1';reset()}
    get(prefix+'Format').onchange=reset
    get(prefix+'Record').oninput=reset
  }
  click('Run',inspect)
  async function exportText(kind){
    if(!report||busy||editing||!save)return
    const key=get('Output').value,current=token
    const [name,text]=kind==='json'?['reaction-review.json',JSON.stringify(report,null,2)]:
      kind==='csv'?['reaction-changes.csv',reviewCSV(report)]:
      ['reaction.'+suffixes[key],report.analysis.exports[key]]
    if(!text)throw Error('This record has no verified conversion in that format.')
    if(await save(name,text)&&token===current&&dlg.open)say('Saved '+name+'.')
  }
  click('JSON',()=>exportText('json'));click('CSV',()=>exportText('csv'));click('Export',()=>exportText('reaction'))
  click('Close',()=>{if(!editing||confirm('Discard the component draft and close Reaction review?'))dlg.close()})
  dlg.oncancel=e=>{if(editing){e.preventDefault();back()}}
  dlg.onclose=()=>{token++;dlg.remove()}
  dlg.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();get(editing?'Apply':'Run').click()}
  }
  dlg.showModal();reset()
  if(initial?.text){fill(initial);guard(inspect)()}
  else get('Text').focus()
  return dlg
}
