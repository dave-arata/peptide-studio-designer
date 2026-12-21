import {groupOf,visibleValues,valuesFor,eligibleOutputs,structureOptions,repairModel,routes,destinationFor,supportsFastest,submission} from './task-fields.js'

function node(tag,text='',props={}) {
  return Object.assign(document.createElement(tag),{textContent:text},props)
}
function box(style,...children) {
  const wrap=node('div','',{className:style})
  wrap.append(...children)
  return wrap
}
function button(label,onclick,id='',className='outline') {
  return node('button',label,{id,onclick,type:'button',className})
}
function select(id,items=[],initial) {
  const el=node('select','',{id})
  for(const [value,label] of items)el.add(new Option(label,value))
  if(initial!==undefined)el.value=initial
  return el
}
function row(label,input,help='',extra=[]) {
  const group=box('teValue',input,...extra)
  if(help) {
    const description=node('p',help,{id:input.id+'Hint'})
    group.append(description)
    input.setAttribute('aria-describedby',description.id)
  }
  return box('teRow',node('label',label,{htmlFor:input.id}),group)
}
function check(id,text,checked=false) {
  const label=node('label','',{className:'teCheck'})
  const input=node('input','',{type:'checkbox',id,checked})
  label.append(input,text)
  return {label,input}
}
function modal(id,title) {
  const dialog=node('dialog','',{id,className:'teModal'})
  dialog.setAttribute('aria-labelledby',id+'Title')
  const heading=node('h2',title,{id:id+'Title'})
  const body=box('teBody')
  const foot=box('teFooter')
  const feedback=node('p')
  feedback.setAttribute('role','status')
  const report=(text,failed=false)=>{
    feedback.textContent=text||''
    feedback.className=failed?'teError':''
    feedback.hidden=!text
  }
  const actions=box('teActions')
  const cancel=button('Cancel',()=>dialog.close(),id==='taskEditor'?'taskCancel':id+'Cancel')
  actions.append(cancel)
  foot.append(feedback,actions)
  dialog.append(box('teHeader',heading),body,foot)
  document.body.append(dialog)
  const closed=new Promise(resolve=>dialog.onclose=()=>{dialog.remove();resolve()})
  return {dialog,heading,body,foot,actions,cancel,report,closed}
}

async function askRepair(model) {
  const m=modal('taskRepair','Use a prepared model?')
  m.body.append(node('p','The internal gap exceeds the repair limit. Use '+model+' instead?'))
  m.actions.append(button('Use prepared model',()=>m.dialog.close('yes'),'','primary'))
  m.report('')
  m.dialog.showModal()
  await m.closed
  return m.dialog.returnValue==='yes'
}

async function browse(request) {
  const m=modal('taskDatabase','Browse Peptide Database')
  const query=node('input','',{id:'taskQuery',type:'search',maxLength:150,placeholder:'Protein name, gene or PDB ID'})
  query.setAttribute('aria-label','Protein name, gene or PDB ID')
  const search=button('Search',()=>find(0),'taskSearch','primary')
  const results=box('teResults')
  const previous=button('Previous',()=>find(start-15),'taskPrev')
  const next=button('Next',()=>find(start+15),'taskNext')
  m.actions.prepend(box('tePager',previous,next))
  const use=button('Use structure',download,'taskFetch','primary')
  m.actions.append(use)
  const controls=box('teInline',query,search)
  m.body.before(controls)
  m.body.append(results)
  let start=0,total=0,term='',selected=null,busy=false,path=null
  function sync() {
    previous.disabled=busy||start<=0
    next.disabled=busy||start+15>=total
    use.disabled=busy||!selected?.protein
    query.disabled=search.disabled=results.inert=busy
  }
  function choose(hit,entry) {
    selected=hit
    for(const child of results.children)child.setAttribute('aria-pressed',String(child===entry))
    sync()
  }
  async function find(offset) {
    if(busy)return
    if(!offset)term=query.value.trim()
    if(term.length<2)return m.report('Enter a protein name, gene or PDB ID.',true)
    busy=true
    sync()
    m.report('Searching the RCSB Protein Data Bank…')
    try {
      const response=await request({action:'search',start:offset,query:term})
      if(!m.dialog.open)return
      results.replaceChildren()
      start=offset
      total=response.total
      selected=null
      for(const hit of response.hits) {
        const entry=button('',()=>choose(hit,entry),'','teHit')
        entry.append(box('teHitInfo',node('b',hit.code),node('span',hit.detail)),node('span',hit.title))
        entry.disabled=!hit.protein
        entry.ondblclick=()=>{choose(hit,entry);download()}
        results.append(entry)
        if(!selected&&hit.protein)choose(hit,entry)
      }
      m.body.scrollTop=0
      m.report(total?(start+1)+'–'+(start+response.hits.length)+' of '+total.toLocaleString()+' entries. Selected structures are saved locally.':'No matches. Try a different protein name or PDB ID.')
    }catch(error){m.report(error.message,true)}
    finally{busy=false;sync()}
  }
  async function download() {
    if(!selected?.protein||busy)return
    busy=true
    sync()
    m.report('Checking '+selected.code+' coordinates…')
    try {
      const result=await request({action:'fetch',code:selected.code})
      if(m.dialog.open){path=result.path;m.dialog.close()}
    }catch(error){m.report(error.message,true)}
    finally{busy=false;sync()}
  }
  query.onkeydown=event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();find(0)}
  }
  m.report('Find experimental structures by protein name, gene or PDB ID.')
  sync()
  m.dialog.showModal()
  query.focus()
  await m.closed
  return path
}

export async function openTask(io,options={}) {
  if(document.getElementById('taskEditor'))return null
  if(!document.getElementById('taskEditorStyles'))
    document.head.append(node('link','',{id:'taskEditorStyles',rel:'stylesheet',href:new URL('./task-editor.css',import.meta.url).href}))
  const {edit=false,adapt=false,saved='',onHistory}=options
  const request=data=>io.compute('request',data)
  const m=modal('taskEditor',edit?'Edit task':adapt?'New task from template':saved?'Repeat task':'Add task')
  const {body,dialog,report,actions}=m
  report('Loading available tasks…')
  dialog.showModal()
  let result=null,history=false
  async function load() {
    body.replaceChildren()
    report('Loading available tasks…')
    try {
      const data=await request({action:'catalog',saved,adapt})
      if(!dialog.open)return
      if(!data.types?.length)throw Error('No available task types. Check this Scheduler installation.')
      if(saved&&!data.saved)throw Error('The original task could not be loaded.')
      build(data)
    }catch(e){
      report(e.message,true)
      body.replaceChildren(button('Try again',load))
    }
  }
  function build(data) {
    const old=data.saved
    const types=select('taskType',[['','Select task type'],...data.types.map(s=>[s.id,s.title])],old?.kind||'')
    const name=node('input','',{id:'taskName',type:'text',maxLength:100})
    const preset=select('taskPreset')
    const target=select('taskTarget')
    const fast=check('taskFastest','Switch to a faster GPU when available')
    const hold=check('taskHold','Hold until I release it',edit&&old?.state==='Held')
    const save=button(edit?'Save changes':'Add to queue',submit,'taskSave','primary')
    actions.prepend(hold.label)
    actions.append(save)
    const description=node('p')
    const presetRow=row('Parameter preset',preset)
    const destination=row('Compute on',target,'',[fast.label])
    const info=node('p','',{className:'teRoute'})
    destination.lastElementChild.append(info)
    const fields=box('teParameters')
    const intro=box('teList')
    const group=box('teGeneral',presetRow,row('Task name',name),destination)
    let spec,values,controls,saving=false,preferred='',savedCopy,portable=true
    const routeLabel=node('span','',{className:'teDeviceName'})
    m.heading.after(routeLabel)
    if(data.protocol) {
      types.disabled=true
      body.append(row('Task type',types),box('teProcedure',node('strong','Saved procedure'),node('span',data.protocol)))
    }else body.append(row('Task type',types))
    if(data.adapted)body.append(box('teProcedure','Compatible settings copied. Choose new inputs and check the parameters.'))
    body.append(description,intro,group,fields)
    for(const groupName of ['Preparation','Simulation','Design','Docking','Analysis','Visualization']) {
      const tasks=data.types.filter(s=>groupOf(s.id)===groupName)
      if(!tasks.length)continue
      const shortcuts=box('teShortcuts')
      for(const item of tasks) {
        const b=button(item.title,()=>{types.value=item.id;selectType();name.focus({preventScroll:true})})
        b.title=item.description
        shortcuts.append(b)
      }
      intro.append(box('teRow',node('h3',groupName),shortcuts))
    }
    if(onHistory&&!old)intro.append(box('teReuse',button('Task history',()=>{history=true;dialog.close()}),'Review a previous run or reuse its settings.'))

    function selectType() {
      routeLabel.textContent=''
      spec=data.types.find(s=>s.id===types.value)
      intro.hidden=!!spec
      group.hidden=fields.hidden=hold.label.hidden=save.disabled=!spec
      body.scrollTop=0
      fields.replaceChildren()
      description.textContent=spec?.description||'Select a task above or choose a procedure below.'
      if(!spec){report('');return}
      savedCopy=old?.kind===spec.id
      name.value=savedCopy?old.name+(edit||data.adapted?'':' · copy'):spec.title
      const presets=spec.presets||[]
      preset.replaceChildren(new Option('Default settings','default'))
      presets.forEach((p,i)=>preset.add(new Option(p.name,String(i))))
      if(savedCopy)preset.add(new Option(data.adapted?'Transferred settings':'Saved task settings','saved',true,true))
      presetRow.hidden=!presets.length&&!savedCopy
      preferred=savedCopy?old.target||'':''
      fast.input.checked=!!(savedCopy&&!data.adapted&&old.fastest)
      renderFields(savedCopy?old.params:{})
    }
    function renderFields(patch) {
      values=valuesFor(spec,patch)
      portable=values.portable
      controls=new Map()
      fields.replaceChildren(node('h3','Parameters'))
      for(const field of spec.fields) {
        const {key,label,kind}=field
        const id='taskField-'+key
        const extra=[]
        let input
        if(kind==='choice') {
          input=select(id,field.options.map(s=>[s,s]),values[key])
        }else if(kind==='peptide') {
          input=select(id)
          fillStructures(input,field)
          if(field.allowPdb) {
            const online=button('Browse database…',()=>pickStructure(key,true),'taskBrowse-'+key)
            const local=button('Open PDB…',()=>pickStructure(key,false),'taskImport-'+key)
            extra.push(box('teShortcuts',online,local))
          }
        }else if(kind==='bool') {
          input=node('input','',{id,type:'checkbox',checked:values[key]})
        }else{
          const numeric=kind==='int'||kind==='float'
          input=node('input','',{id,type:numeric?'number':'text',value:values[key],maxLength:4096})
          if(numeric) {
            input.step=kind==='int'?1:'any'
            if(field.min!=null)input.min=field.min
            if(field.max!=null)input.max=field.max
            input.title=[field.min,field.max].filter(x=>x!=null).join(' – ')
          }
          if(kind==='folder'||kind==='file') {
            const outputs=kind==='folder'?eligibleOutputs(data.outputs||[],key):[]
            if(outputs.length) {
              const prior=select(id+'Prior',[['','Use a previous task’s output…'],...outputs.map(o=>[o.value,o.label])])
              prior.setAttribute('aria-label','Use prior output for '+label)
              prior.onchange=()=>{
                if(!prior.value)return
                input.value=prior.value
                prior.value=''
                read()
              }
              extra.push(prior)
            }
          }
        }
        input.required=!field.optional&&kind!=='bool'
        const line=row(label,input,field.help,extra)
        if(kind==='folder'||kind==='file') {
          const picker=button('Browse…',async()=>{
            try {
              const path=await io.compute('pick',{kind,title:label,extensions:/pdbqt/i.test(label)?['pdbqt']:[]})
              if(path&&input.isConnected){input.value=path;read()}
            }catch(e){report(e.message,true)}
          })
          line.lastElementChild.prepend(box('teInline',input,picker))
        }
        if(kind==='bool')line.classList.add('teBoolean')
        function read() {
          if(kind==='peptide'&&['@database','@import'].includes(input.value)){
            const online=input.value==='@database'
            input.value=values[key]
            pickStructure(key,online)
            return
          }
          values[key]=kind==='bool'?input.checked:input.value
          if(key==='portable')portable=input.checked
          update()
        }
        input.addEventListener(input.tagName==='SELECT'||kind==='bool'?'change':'input',read)
        controls.set(key,{input,line,field})
        fields.append(line)
      }
      update()
      body.scrollTop=0
    }
    function fillStructures(input,field) {
      const value=values[field.key]
      input.replaceChildren()
      for(const option of structureOptions(data,spec,field,value)) {
        const item=new Option(option.label,option.value)
        item.title=option.value
        input.add(item)
      }
      if(field.allowPdb) {
        input.add(new Option('Browse Peptide Database…','@database'))
        input.add(new Option('Open local PDB file…','@import'))
      }
      input.value=value
    }
    async function pickStructure(key,online) {
      const {input,field}=controls.get(key)
      try {
        let path
        if(online)path=await browse(request)
        else {
          const file=await io.compute('pick',{kind:'pdb',title:'Select a protein',extensions:['pdb']})
          if(!file||!input.isConnected)return
          body.inert=true
          save.disabled=true
          report('Checking protein coordinates…')
          path=(await request({action:'import',path:file})).path
        }
        if(!path||!input.isConnected)return
        data.recent=[path,...(data.recent||[]).filter(p=>p!==path)]
        values[key]=path
        fillStructures(input,field)
        update()
      }catch(e){report(e.message,true)}
      finally{body.inert=false;save.disabled=false}
    }

    function update() {
      report('')
      const visible=visibleValues(spec,values)
      for(const [key,{line,input}] of controls) {
        line.hidden=!(key in visible)
        input.disabled=line.hidden
        if(input.tagName==='SELECT')input.title=input.value
      }
      const route=routes(data,spec,values)
      const selected=destinationFor(route,preferred)
      const choices=selected?route.choices:[{id:'',name:'Select another computer…'},...route.choices]
      if(choices.length!==target.options.length||choices.some((d,i)=>d.id!==target.options[i].value||d.name!==target.options[i].text)) {
        target.replaceChildren()
        for(const device of choices){
          const option=new Option(device.name,device.id)
          option.disabled=!device.id
          if(device.info)option.title=device.info
          target.add(option)
        }
      }
      target.value=selected?.id||''
      target.title=selected?.info||''
      const cloud=target.value==='colab'
      if(controls.has('portable')){
        const input=controls.get('portable').input
        input.checked=values.portable=cloud||portable
        input.disabled=cloud
      }
      hold.label.hidden=cloud
      fast.label.hidden=!supportsFastest(spec,values,target.value)
      fast.label.title='Compare measured GPU speed and switch at a verified checkpoint when the expected gain is at least 20%.'
      save.textContent=edit?'Save changes':cloud?'Add held notebook':'Add to queue'
      const device=data.devices.find(d=>d.id===target.value)
      const notes=[]
      routeLabel.textContent=selected?(cloud?'Free Colab T4':(device?.name||'Automatic')+' · '+(route.gpu?'GPU':'CPU')):''
      routeLabel.title=selected?.name||''
      if(!selected)report(choices.length>1?'That computer no longer supports this setup. Select another computer.':'No computer supports this procedure. Check Settings.',true)
      if(cloud)notes.push('One CUDA replica, 20 ps portable checkpoints and up to 25 ns. Confirm the free T4 launch in Queue.')
      else if(target.value==='auto')notes.push('Uses an eligible local or SSH computer as it becomes available.')
      else if(device) {
        if(device.id!=='local')notes.push('This SSH computer will receive the required inputs.')
        if(route.gpu&&device.reserved)notes.push(device.reserved)
        if(device.idleOnly)notes.push('Waits for '+device.minutes+' idle minutes.')
      }
      if(values.source==='Extend a Studio dynamics job')notes.push('Native continuation requires the original computer and platform.')
      if(data.canColab&&spec.id==='md_dynamics'&&route.gpu&&!route.choices.some(d=>d.id==='colab'))
        notes.push('For a free T4, select a saved project model or a PDB with a Studio preparation.')
      if(/\.pdb$/i.test(values.peptide)) {
        if(['dock_vina','dock_search'].includes(spec.id))notes.push('Check the box center and size against the imported coordinates.')
        if(spec.id.startsWith('md_')&&values.chain==='*')notes.push('All-chain mode requires a resolved standard protein complex.')
      }
      info.textContent=notes.join(' ')
      info.hidden=!notes.length
    }
    async function submit() {
      if(saving||!spec)return
      if(!target.value){target.focus();report('Select a computer to run this task.',true);return}
      const alternate=repairModel(data,spec,values.peptide)
      if(alternate) {
        if(!await askRepair(alternate))return
        values.peptide=alternate
        const {input,field}=controls.get('peptide')
        fillStructures(input,field)
        update()
        report('Prepared model selected. Review the updated settings before submitting.')
        return
      }
      for(const {line,input,field} of controls.values()) {
        if(!line.hidden&&!input.checkValidity()) {
          input.focus()
          report(field.label+' — '+input.validationMessage,true)
          return
        }
      }
      try {
        const payload=submission(spec,values,{name:name.value,target:target.value,hold:hold.input.checked,
          fastest:fast.input.checked,edit:edit?old.id:''})
        saving=true
        body.inert=actions.inert=true
        report('Saving task…')
        result=await request(payload)
        if(!result?.id)throw Error('Scheduler did not confirm this task. Check Queue before trying again.')
        dialog.close()
      }catch(e){
        result=null
        report(e.message,true)
      }finally{
        saving=false
        body.inert=actions.inert=false
      }
    }
    dialog.oncancel=e=>{if(saving)e.preventDefault()}
    types.onchange=selectType
    preset.onchange=()=>{
      const chosen=spec.presets?.[Number(preset.value)]
      if(!savedCopy&&[spec.title,...(spec.presets||[]).map(p=>p.name)].includes(name.value))
        name.value=chosen?.name||spec.title
      renderFields(preset.value==='saved'?old.params:chosen?.values||{})
    }
    target.onchange=()=>{preferred=target.value;update()}
    selectType()
    const firstControl=types.disabled?name:types
    firstControl.focus()
  }
  load()
  await m.closed
  if(history)onHistory?.()
  return result
}
