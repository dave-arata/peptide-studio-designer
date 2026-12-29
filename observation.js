import {makeProject,serialize,restore} from './project.js'
import {candidates,validateReference,verifyMapping} from './reference-map.js'
import {verifyLink,checkedLink,receiptOf,attachInspection,inspectionPDB,createLink} from './observation-link.js'
import {siteMap} from './reports.js'
import {deviceLabel} from './pane-state.js'
import {toolAPI} from './tool-api.js'
import {observationTarget,openObservation} from './workspace.js'

const pretty=x=>JSON.stringify(x,null,2)
const siteName=m=>'Chain '+(m.chain||'(blank)')+' · '+m.number+(m.icode||'')+' · insertion '+(m.icode||'(none)')
const siteKey=m=>[m.chain,m.number,m.icode].join(':')
const get=id=>document.getElementById('obs'+id)

export async function observationReview({io,docs,current,add,render,focus,act},payload={}){
  const dialog=get('Dialog')
  if(dialog.open||current().preview)throw Error('Finish the current review first.')
  let reference,link,doc,rows=[],source,selected,busy=false
  const status=text=>{get('Status').textContent=text}
  const clear=()=>{get('Error').hidden=true}
  function error(e){
    get('Error').hidden=false
    get('Error').textContent=e.message||String(e)
    get('Error').scrollIntoView({block:'nearest'})
  }
  async function run(fn){
    if(busy)return
    busy=true
    clear()
    dialog.setAttribute('aria-busy','true')
    const body=dialog.querySelector('.obsBody')
    const active=document.activeElement
    body.inert=true
    get('Close').disabled=true
    try{await fn()}catch(e){error(e)}
    finally{
      busy=false
      body.inert=false
      get('Close').disabled=false
      dialog.setAttribute('aria-busy','false')
      if(dialog.open)(active?.offsetWidth?active:get('Close')).focus({preventScroll:true})
    }
  }
  const click=(key,fn)=>{get(key).onclick=()=>run(fn)}
  const layout=mode=>{
    get('Candidates')?.remove()
    get('Ref').hidden=!reference
    get('Mapping').hidden=mode!=='map'
    get('Linked').hidden=mode!=='linked'
    get('Source').hidden=mode==='linked'
    get('Locate').hidden=!reference
    get('Choice').hidden=true
    for(const d of dialog.querySelectorAll('details'))d.open=false
    get('Report').hidden=true
    get('Job').textContent=''
    dialog.querySelector('.obsBody').scrollTop=0
    if(!reference)return
    const {accession,isoform,position,residue,sequence}=reference
    get('Label').textContent=accession+' · '+isoform+' · '+residue+position+' of '+sequence.length
    const marker=document.createElement('mark')
    marker.textContent=residue
    const idx=position-1
    get('Sequence').replaceChildren((idx>13?'…':'')+sequence.slice(Math.max(0,idx-13),idx),marker,
      sequence.slice(position,position+13)+(sequence.length>position+13?'…':''))
    get('Raw').textContent=pretty(reference)
  }
  function choose(){
    clear()
    selected=rows[get('Site').selectedIndex-1]
    get('Isoform').value=''
    get('Copy').disabled=true
    get('Alignment').textContent=selected?
      'Reference '+reference.residue+reference.position+' maps to '+siteName(selected)+
      '. Segment '+(selected.segment+1)+', position '+(reference.position-selected.offset)+'.':'Select one exact match to continue.'
    get('Review').textContent='Check the source annotation for '+reference.accession+' and type “'+reference.isoform+
      '” above. Matching residues alone cannot distinguish isoforms with identical segments.'
  }
  function inspectSource(){
    clear()
    source=docs[Number(get('Tab').value)]
    rows=source&&!source.preview?candidates(source.model,reference):[]
    get('Choice').hidden=!rows.length
    get('Matches').textContent=rows.length===0?
      'No exact match at a complete, uniquely numbered site. Choose another tab or locate the original structure. Check gaps, sequence version and isoform.':
      rows.length===1?'One exact sequence match. Confirm its chain and insertion code.':
      rows.length+' possible mappings. Multiple chains or repeated sequences match. Choose explicitly.'
    get('Site').replaceChildren(new Option('Select a residue…',''))
    for(const [i,row] of rows.entries())get('Site').add(new Option(siteName(row)+' · segment '+(row.segment+1)+' · position '+(reference.position-row.offset),String(i)))
    choose()
  }
  function map(tab){
    layout('map')
    status('Review the reference against the source tab. Opening a copy keeps your original structure unchanged.')
    get('Tab').replaceChildren(...docs.map((d,i)=>new Option((i+1)+' · '+d.name+' · r'+d.cursor+(d.preview?' · editing':''),String(i))))
    get('Tab').value=String(docs.indexOf(tab))
    inspectSource()
  }
  get('Tab').onchange=inspectSource
  get('Site').onchange=choose
  get('Isoform').oninput=()=>{get('Copy').disabled=!selected||get('Isoform').value!==reference.isoform}
  function saveLink(value){
    doc.observation=link=value
    doc.dirty=true
    doc.saved=-1
    render('Observation linked · save the project to keep this mapping')
  }
  async function openCopy(parent,value){
    if(parent.preview)throw Error('Complete the mutation preview first.')
    const copy=restore(structuredClone(serialize(parent)))
    await verifyLink(copy,value)
    copy.name=parent.name+' · '+reference.residue+reference.position+' '+(value.site.chain||'')
    copy.token=null
    copy.options.pocket=undefined
    copy.options.hidden=copy.options.hidden.filter(c=>c!==value.site.chain)
    copy.options.selected=value.site.ri
    copy.options.atom=-1
    copy.options.marked=[]
    copy.interfaceView=copy.compare=copy.measuring=false
    doc=copy
    add(doc)
    saveLink(value)
    focus(value.site.ri)
    await linked()
  }
  click('Copy',async()=>{
    if(!selected||get('Isoform').value!==reference.isoform)throw Error('Confirm the isoform and select a site.')
    const choice=verifyMapping(source.model,reference,selected)
    await openCopy(source,await createLink(source,reference,choice))
  })
  function updateLink(){
    get('Portable').textContent=pretty(link)
    get('Receipt').textContent=pretty(receiptOf(link))
    get('Preview').open=false
    const submitted=!!link.taskId
    get('Queue').hidden=submitted
    get('Refresh').hidden=!submitted
    get('Radius').readOnly=submitted
    get('Device').parentElement.hidden=submitted
    get('Payload').hidden=submitted
    get('Notice').hidden=submitted
    if(submitted){
      get('Payload').open=false
      get('PayloadText').textContent=''
    }
    get('Job').textContent=submitted?'Inspection '+link.taskId+' · Refresh to check the original queue.':''
  }
  function api(){return toolAPI(doc,io,current,render,docs)}
  async function devices(){
    if(link.taskId)return
    const list=(await api().devices()).filter(d=>d.kinds?.includes('inspect')&&d.id!=='colab')
    get('Device').replaceChildren(...list.map(d=>new Option(deviceLabel(d,'cpu'),d.id)))
    if(!list.length)get('Device').add(new Option('Local CPU','local'))
    else if(list.some(d=>d.id==='local'))get('Device').value='local'
  }
  async function linked(){
    layout('linked')
    status('Mapping verified. Save this Designer project to keep the reference and any inspection ID.')
    get('Mapped').textContent=siteName(link.site)+' · '+reference.residue+reference.position
    get('Revision').textContent=doc.name+' · revision '+link.revision+' · SHA-256 '+link.structureHash.slice(0,16)+'…'
    get('Radius').value=String(link.radius)
    get('Device').replaceChildren(new Option('Local CPU','local'))
    updateLink()
    await devices()
    if(!link.taskId&&get('Payload').open)preview()
  }
  function options(){
    const radius=get('Radius').valueAsNumber
    if(!get('Radius').checkValidity()||!Number.isFinite(radius))throw Error('Choose a radius from 1 to 10 Å.')
    return {site:siteKey(link.site),positions:'',radius}
  }
  function preview(){
    if(!get('Payload').open||!doc||!link||link.taskId)return
    try{
      const settings=options()
      get('PayloadText').textContent=pretty({title:'Site inspection',kind:'inspect',revision:link.revision,
        lineage:link.lineage,target:get('Device').value,settings,fastest:false,structureHash:link.structureHash})+
        '\n\nCoordinates\n'+inspectionPDB(doc.model)+'\nAtom map\n'+JSON.stringify(siteMap(doc.model))
    }catch(e){get('PayloadText').textContent=e.message}
  }
  get('Payload').ontoggle=preview
  get('Radius').oninput=get('Device').onchange=preview
  async function inspect(action){
    const {radius,site}=options()
    await verifyLink(doc,link)
    const tool=api()
    tool.route(get('Device').value)
    const job=await tool.ticket(action,'',radius,site,link.taskId)
    const verified=await attachInspection(doc,link,job,radius)
    if(!link.taskId)saveLink(verified)
    updateLink()
    get('Report').hidden=!job.report
    get('Report').textContent=job.report||''
    get('Job').textContent=job.state+' · '+job.id+(job.state==='Held'?' · Release in Scheduler to run.':'')
    if(action==='submit')await io.pane('refresh')
  }
  click('Connect',async()=>{await api().connect();await devices()})
  click('Queue',()=>inspect('submit'))
  click('Refresh',()=>inspect('status'))
  click('Show',async()=>{await io.pane('show',{id:link.taskId});dialog.close()})
  click('Focus',async()=>{await verifyLink(doc,link);dialog.close();focus(link.site.ri)})
  const pose=document.createElement('button')
  pose.id='obsPose'
  pose.className='outline'
  pose.textContent='Link or compare docking poses…'
  get('Pose')?.remove()
  get('Export').after(pose)
  click('Pose',async()=>{
    await verifyLink(doc,link)
    if(doc!==current())throw Error('Return to the linked tab first.')
    dialog.close()
    await act('portableCheck',{poseSelection:{linked:true}})
  })
  click('Export',async()=>{
    const verified=await verifyLink(doc,link)
    if(await io.write('pslink','Observation-'+link.reference.referenceId,pretty(verified),null))
      status('Link exported. Reconnect it using this exact revision of the project.')
  })
  click('SaveReceipt',async()=>{
    if(!get('Preview').open)throw Error('Review the receipt fields first.')
    const verified=await verifyLink(doc,link)
    const file=await io.saveReceipt(receiptOf(verified))
    status(file?'Saved '+file.name+'. The patient chart is unchanged.':'Receipt export canceled.')
    get('Status').scrollIntoView({block:'nearest'})
  })
  async function showTarget(target){
    if(target.doc.observation?.checksum!==target.link.checksum){
      if(!docs.includes(target.doc)||target.doc.model!==target.model||target.doc.cursor!==target.cursor)
        throw Error('The source entry changed. Open the link again.')
      const source=restore({...serialize(target.doc),cursor:target.link.revision})
      return openCopy(source,target.link)
    }
    await openObservation(target,docs,current,act)
    doc=target.doc
    link=target.link
    return linked()
  }
  async function resolveTargets(targets){
    if(!targets.length)return false
    if(targets.length===1){await showTarget(targets[0]);return true}
    layout('missing')
    status('Ambiguous link. '+targets.length+' entries match the observation. Choose the exact entry and revision to open.')
    const block=document.createElement('section')
    block.id='obsCandidates'
    const label=document.createElement('label')
    label.textContent='Matching entry'
    const select=document.createElement('select')
    select.id='obsLinkedEntry'
    select.add(new Option('Choose an entry…',''))
    for(const [i,t] of targets.entries()){
      const text='Tab '+(docs.indexOf(t.doc)+1)+' · '+t.doc.name+' · r'+t.link.revision+' · '+siteName(t.link.site)
      select.add(new Option(text,String(i)))
    }
    const button=document.createElement('button')
    button.id='obsUseEntry'
    button.textContent='Open linked entry'
    button.className='primary'
    button.disabled=true
    select.onchange=()=>{button.disabled=!select.value}
    button.onclick=()=>run(()=>showTarget(targets[Number(select.value)]))
    label.append(select)
    block.append(label,button)
    get('Status').after(block)
    return true
  }
  async function reconnect(raw,own=false){
    const value=await checkedLink(raw)
    reference=value.reference
    link=value
    layout('missing')
    status('Looking for the original structure revision…')
    const targets=[]
    for(const candidate of own?[current()]:docs){
      try{targets.push(await observationTarget(candidate,link))}catch{continue}
    }
    const attached=targets.filter(t=>t.doc.observation?.checksum===link.checksum)
    if(await resolveTargets(attached.length?attached:targets))return
    status('Source missing or changed. Locate the original project at r'+link.revision+
      ' or close this window and return to that revision. The source file is never requested over the network.')
  }
  click('Import',async()=>{
    const file=await io.open('reference')
    if(file)await reconnect(JSON.parse(file.text))
  })
  click('Locate',async()=>{
    const file=await io.open()
    if(!file)return
    const {ext,text,name}=file
    if(!['.psdesign','.pdb','.ent','.cif','.mmcif'].includes(ext))throw Error('Choose a Designer project, PDB or mmCIF structure.')
    const parent=ext==='.psdesign'?restore(JSON.parse(text)):makeProject({kind:['.cif','.mmcif'].includes(ext)?'cif':'pdb',text},{name})
    if(link)return openCopy(parent,link)
    add(parent)
    map(parent)
  })
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  get('Close').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    if(dialog.open)return
    get('Candidates')?.remove()
    for(const id of ['Raw','PayloadText','Receipt','Portable','Report','Sequence','Label','Revision'])get(id).textContent=''
    for(const e of dialog.querySelectorAll('button,select,input,details'))e.onclick=e.oninput=e.onchange=e.ontoggle=null
    dialog.onclose=dialog.oncancel=null
  }
  layout('empty')
  clear()
  status('Open a portable .pslink file to review its mapped residue and save an observation receipt.')
  dialog.showModal()
  await run(async()=>{
    if(payload.reference){
      reference=validateReference(payload.reference)
      const targets=[]
      for(const tab of docs){
        const saved=tab.observation
        if(saved?.reference?.referenceId===reference.referenceId){
          const original=await checkedLink(saved)
          if(pretty(original.reference)!==pretty(reference))throw Error('The original sequence or isoform has changed. Send a new reference version.')
          try{targets.push(await observationTarget(tab,original))}catch{continue}
        }
      }
      if(!await resolveTargets(targets))map(current())
    }else if(payload.link)await reconnect(payload.link)
    else if(current().observation)await reconnect(current().observation,true)
  })
}
