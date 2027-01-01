import {safeImport} from './campaign-drafts.js'

const fileField=f=>['file','folder','peptide'].includes(f.kind)
const question=(ok,reason)=>{if(!ok)throw Error(reason)}
const keyOf=({stage,field})=>JSON.stringify([stage,field])
const unsafe=/password|secret|access[_-]?token|credential|private[_-]?key|api[_-]?key|patient|specimen|chart|case[_-]?notes?|observation/i
const pathText=/^(?:[A-Za-z]:[\\/]|[\\/]|~[\\/])/
function fieldOf(types,stage,key){
  const f=types.find(t=>t.id===stage?.kind)?.fields.find(f=>f.key===key)
  question(f&&!unsafe.test(key)&&!['constructor','prototype','__proto__'].includes(key),
    'A template input is unavailable in this Scheduler or contains a private field.')
  return f
}
function title(text){
  question(typeof text==='string'&&text.trim().length>0&&text.length<=80&&
    !/[\u0000-\u001f\u007f\\/]/.test(text)&&!unsafe.test(text),'Use a short, non-identifying name for each input.')
  return text.trim()
}
function ref(v,s,ids){
  const match=/^@([\w-]+)((?:\/[\w .-]+)*)$/.exec(v)
  question(match&&s.depends.includes(match[1])&&ids.has(match[1])&&
    !match[2].split('/').slice(1).some(a=>a==='.'||a==='..'||/[. ]$/.test(a)||unsafe.test(a)),
    'Check the prerequisite and relative output path in '+s.name+'.')
  return '@'+ids.get(match[1])+match[2]
}
function plainPlan(raw,types){
  question(raw?.version===1,'Choose a supported version 1 campaign.')
  const {reuseRun,...plan}=raw
  return safeImport(plan,types)
}
// Every local path becomes a named input. Free text is also parameterized
// on export, so notes, pasted records and file paths cannot leak as defaults.
export function prepareTemplate(raw,types,legacy=false){
  const plan=plainPlan(raw,types)
  question(plan.stages.length>0,'Add at least one step before saving a template.')
  const ids=new Map(plan.stages.map((s,i)=>[s.id,legacy?s.id:'s'+(i+1)]))
  const devices=new Map(),byFile=new Map(),fields=[]
  const alias=id=>{
    if(!devices.has(id))devices.set(id,legacy||id==='local'?id:'device'+(devices.size+1))
    return devices.get(id)
  }
  for(const [index,s] of plan.stages.entries()){
    const id=ids.get(s.id),kind=types.find(t=>t.id===s.kind)
    for(const [k,v] of Object.entries(s.params)){
      const f=fieldOf(types,s,k)
      if(v==='')continue
      if(fileField(f)&&String(v).startsWith('@')){
        s.params[k]=ref(v,s,ids)
        continue
      }
      const fixed=['int','float'].includes(f.kind)&&Number.isFinite(Number(v))||
        f.kind==='bool'&&/^(true|false)$/i.test(String(v))||
        f.kind==='choice'&&f.options?.includes(v)&&!pathText.test(v)
      const required=fileField(f)||!fixed&&!legacy
      if(legacy&&!required)continue
      const use={stage:id,field:k}
      const identity=fileField(f)?JSON.stringify([f.kind,v]):null
      if(identity&&byFile.has(identity)){
        byFile.get(identity).uses.push(use)
      }else{
        const input={id:'i'+(fields.length+1),name:('Step '+(index+1)+' · '+(f.label||k)).replace(/[\\/]/g,' or ').slice(0,80),
          uses:[use],field:f,source:v,required,ask:required,attach:false}
        fields.push(input)
        if(identity)byFile.set(identity,input)
      }
      if(required)delete s.params[k]
    }
    if(!legacy)s.name=('Step '+(index+1)+' · '+(kind.title||s.kind)).slice(0,100)
    s.id=id
    s.depends=s.depends.map(d=>ids.get(d))
    s.target=alias(s.target)
  }
  if(!legacy)plan.name='Research template'
  plan.targets=[...new Set(plan.stages.map(s=>s.target))]
  return {plan,fields}
}
export function exportTemplate(model){
  const plan=structuredClone(model.plan),slots=[],files=[]
  plan.name=title(plan.name)
  for(const field of model.fields){
    if(!field.required&&!field.ask)continue
    const {id,uses}=field,name=title(field.name)
    question(!slots.some(s=>s.name.toLowerCase()===name.toLowerCase()),'Give each named input a different name.')
    slots.push({id,name,uses})
    for(const use of uses)delete plan.stages.find(s=>s.id===use.stage).params[use.field]
    if(field.attach)files.push({id,path:field.source})
  }
  return {plan,slots,files}
}
export function inspectTemplate(data,types){
  if(data.legacy)return prepareTemplate(data.plan,types,true)
  const plan=plainPlan(data.plan,types)
  const ids=new Map(plan.stages.map(s=>[s.id,s.id]))
  // Never dereference arbitrary paths from a downloaded file.
  for(const s of plan.stages)for(const [k,v] of Object.entries(s.params)){
    if(v==='')continue
    const field=fieldOf(types,s,k)
    if(fileField(field))ref(v,s,ids)
    else question((['int','float'].includes(field.kind)&&Number.isFinite(Number(v)))||
      (field.kind==='bool'&&/^(true|false)$/i.test(String(v)))||
      (field.kind==='choice'&&field.options?.includes(v)&&!pathText.test(v)),
      'An imported setting requires a named input. Re-export the template with the current version.')
  }
  const seen=new Set()
  const fields=data.slots.map(slot=>{
    let field
    for(const use of slot.uses){
      const s=plan.stages.find(s=>s.id===use.stage),f=fieldOf(types,s,use.field)
      question(!seen.has(keyOf(use))&&!Object.hasOwn(s.params,use.field)&&(!field||fileField(field)&&f.kind===field.kind),
        'A named input conflicts with another value or has incompatible destinations.')
      seen.add(keyOf(use))
      field=f
    }
    const attached=data.files.find(f=>f.id===slot.id)
    question(!attached||['peptide','file'].includes(field.kind),'Only data files can be attached to a file input.')
    return {...slot,name:title(slot.name),field,attached}
  })
  return {plan,fields}
}
export function bindTemplate(model,types,values,devices){
  const plan=structuredClone(model.plan)
  for(const s of plan.stages){
    const dest=devices.get(s.target)
    question(!!dest,'Choose a destination for '+s.name+'.')
    s.target=dest
  }
  plan.targets=[...new Set(plan.stages.map(s=>s.target))]
  for(const input of model.fields){
    const f=input.field
    let value=values.get(input.id)
    question(value!=null&&String(value).trim()!==''&&(!fileField(f)||!String(value).startsWith('@')),
      'Provide an input for '+input.name+'.')
    if(['float','int'].includes(f.kind)){
      value=Number(value)
      question(Number.isFinite(value)&&(f.kind!=='int'||Number.isInteger(value))&&
        (f.min==null||value>=f.min)&&(f.max==null||value<=f.max),'Check the numeric limits for '+input.name+'.')
    }
    if(f.kind==='bool'){
      question(['true','false'].includes(String(value)),'Choose yes or no for '+input.name+'.')
      value=String(value)==='true'
    }
    if(f.kind==='choice')question(f.options?.includes(value),'Choose a listed value for '+input.name+'.')
    for(const use of input.uses)plan.stages.find(s=>s.id===use.stage).params[use.field]=value
  }
  return plainPlan(plan,types)
}

function node(tag,text='',cls=''){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(cls)n.className=cls
  return n
}
function line(...items){
  const row=node('div','','cpPortableLine')
  row.append(...items)
  return row
}
function label(name,input){
  const l=node('label',name)
  l.append(input)
  return l
}
function picker(items){
  const select=node('select')
  for(const [key,name] of items)select.add(new Option(name,key))
  return select
}
function button(text,action,cls='outline'){
  const b=node('button',text,cls)
  b.type='button'
  b.onclick=action
  return b
}
function checkbox(text,value,change){
  const check=node('input')
  check.type='checkbox'
  check.checked=value
  check.onchange=()=>change(check.checked)
  const l=label('',check)
  l.className='cpPortableCheck'
  l.append(text)
  return l
}
function editName(model,desc){
  const input=node('input')
  input.type='text'
  input.maxLength=80
  input.value=model.name
  input.oninput=()=>model.name=input.value
  input.setAttribute('aria-label',desc)
  return input
}
function outputFields(model,body){
  body.append(node('p','Save a reusable template without local paths, device IDs, case links or run history. Each named input is supplied when a copy opens.'),
    label('Template name',editName(model.plan,'Template name')),
    node('h3','Named inputs'),
    node('p','Use non-identifying names. File contents stay on this computer unless you check Include file. Folders and free-text inputs always need new values. The combined attachment limit is 32 MiB.'))
  const optional=node('details')
  optional.append(node('summary','Make additional settings adjustable on import'))
  for(const item of model.fields){
    const key=item.name
    const input=editName(item,'Input name for '+key)
    const row=line(input)
    if(fileField(item.field)){
      const path=node('span',item.source,'cpPortablePath')
      path.title=item.source
      row.append(path)
      if(item.field.kind!=='folder'&&pathText.test(item.source))
        row.append(checkbox('Include file',false,on=>item.attach=on))
    }else if(!item.required){
      input.disabled=true
      row.prepend(checkbox(key+' ('+item.source+')',false,on=>{
        item.ask=on;input.disabled=!on
      }))
    }else row.append(node('span',key+' · provide on import'))
    if(item.uses.length>1)row.append(node('small','Used '+item.uses.length+' times'))
    ;(item.required?body:optional).append(row)
  }
  if(!model.fields.some(x=>x.required))body.append(node('p','This plan has no external inputs.'))
  if(optional.children.length>1)body.append(optional)
  const review=node('details'),preview=node('pre')
  review.append(node('summary','Preview included settings and names'),preview)
  review.ontoggle=()=>{
    if(!review.open)return
    try{
      const {plan,slots}=exportTemplate(model)
      preview.textContent=JSON.stringify({plan,slots},null,2)
    }catch(error){preview.textContent=error.message}
  }
  body.addEventListener('input',()=>{if(review.open)queueMicrotask(review.ontoggle)})
  body.append(review)
}
function dataControl(io,entry,values,report){
  const {field:f,attached,id,name}=entry
  const originalName=typeof entry.source==='string'?entry.source.split(/[\\/]/).filter(Boolean).at(-1):''
  const prompt='Select a local '+(f.kind==='folder'?'folder':'file')+(originalName?' for '+originalName:'')
  const path=node('span',attached?'Bundled file · '+attached.ext+' · '+attached.size.toLocaleString()+' bytes':prompt,'cpPortablePath')
  const browse=button('Browse…',async()=>{
    try{
      const value=await io.compute('pick',{title:'Choose '+name,kind:f.kind==='peptide'?'pdb':f.kind})
      if(value){values.set(id,value);path.textContent=value;report('')}
    }catch(error){report(error.message)}
  })
  browse.setAttribute('aria-label','Choose '+name)
  const row=line(node('strong',name),path,browse)
  if(attached){
    const original=path.textContent
    row.append(button('Use bundled file',()=>{values.delete(id);path.textContent=original}))
  }else if(f.kind==='peptide'&&f.options?.length){
    const known=picker([['','Known structure…'],...f.options.map(v=>[v,v])])
    known.setAttribute('aria-label','Use a known structure for '+name)
    known.onchange=()=>{if(known.value){values.set(id,known.value);path.textContent=known.value;known.value=''}}
    row.append(known)
  }
  return row
}
function valueControl({field:f,name,id},values){
  const options=f.kind==='bool'?[['true','Yes'],['false','No']]:f.kind==='choice'?f.options.map(v=>[v,v]):null
  const input=options?picker([['','Choose…'],...options]):node(f.key==='molBlock'?'textarea':'input')
  if(['float','int'].includes(f.kind)){
    input.type='number'
    input.step=f.kind==='int'?1:'any'
    if(f.min!=null)input.min=f.min
    if(f.max!=null)input.max=f.max
  }
  input.oninput=input.onchange=()=>values.set(id,input.value)
  return label(name,input)
}
function inputFields(io,model,data,catalog,body,report){
  const values=new Map(),devices=new Map()
  const {fields,plan}=model
  body.append(node('h3',plan.name+' · '+plan.stages.length+' steps'),
    node('p',data.legacy?'This version 1 plan contains settings only. Choose your own files and devices.':'The manifest and all attachments passed SHA-256 verification. Only use files from a trusted source.'),
    node('p','Opening creates an unlinked draft. Nothing runs until you review and launch it.'))
  if(fields.length)body.append(node('h3','Supply the named inputs'))
  for(const entry of fields){
    body.append(fileField(entry.field)?dataControl(io,entry,values,report):valueControl(entry,values))
    if(entry.attached){
      const info=node('details')
      info.append(node('summary','Verified file digest'),node('code',entry.attached.sha256))
      body.append(info)
    }
  }
  if(fields.some(f=>f.attached))body.append(node('p','Selected attachments will be copied to Campaign inputs in the local application data folder.'))
  body.append(node('h3','Choose destinations'))
  const options=new Map([['local','This computer']])
  for(const device of catalog.devices||[])options.set(device.id,device.name||device.id)
  if(catalog.devices?.some(d=>d.auto&&d.id!=='local'))options.set('auto','Automatic · all eligible workers')
  for(const id of new Set(plan.stages.map(s=>s.target))){
    const control=picker([...options])
    devices.set(id,'local')
    control.onchange=()=>devices.set(id,control.value)
    const list=plan.stages.filter(s=>s.target===id).map(s=>s.name)
    body.append(label(id+' · '+list.length+' step'+(list.length>1?'s':''),control),
      node('small',list.join(' · ')))
  }
  const review=node('details')
  review.append(node('summary','Inspect the imported plan'),node('pre',JSON.stringify(plan,null,2)))
  body.append(review)
  return async()=>{
    const staged=new Map(values),ids=[]
    for(const f of fields)if(f.attached&&!values.has(f.id)){
      staged.set(f.id,'attached'+f.attached.ext)
      ids.push(f.id)
    }
    // Complete validation before writing any verified inputs to disk.
    const draft=bindTemplate(model,catalog.types,staged,devices)
    if(!ids.length)return draft
    const restored=await io.campaignPortable('restore',{token:data.token,ids})
    for(const id of ids)values.set(id,restored[id])
    return bindTemplate(model,catalog.types,values,devices)
  }
}

export async function campaignPortable(io,{mode,plan,catalog}){
  const exporting=mode==='export'
  const data=exporting?null:await io.campaignPortable('open')
  if(!exporting&&!data)return null
  const dialog=node('dialog')
  try{
    const model=exporting?prepareTemplate(plan,catalog.types):inspectTemplate(data,catalog.types)
    if(!document.getElementById('cpPortableStyle')){
      const style=node('link')
      Object.assign(style,{id:'cpPortableStyle',rel:'stylesheet',href:new URL('./campaign-portable.css',import.meta.url).href})
      document.head.append(style)
    }
    dialog.id='cpPortable'
    dialog.setAttribute('aria-labelledby','cpPortableTitle')
    const top=node('header'),title=node('h2',exporting?'Save campaign template':'Open campaign copy')
    title.id='cpPortableTitle'
    top.append(title)
    const body=node('div','','cpPortableBody'),footer=node('div','','dialogButtons')
    const status=node('div','','cpPortableError')
    status.setAttribute('role','alert')
    const report=text=>status.textContent=String(text).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')
    let finish
    if(exporting){
      outputFields(model,body)
      finish=()=>io.campaignPortable('save',exportTemplate(model))
    }else finish=inputFields(io,model,data,catalog,body,report)
    let result=null
    const cancel=button('Cancel',()=>dialog.close())
    const accept=button(exporting?'Save template…':'Open as draft',async()=>{
      report('')
      body.inert=cancel.disabled=accept.disabled=true
      try{
        const value=await finish()
        if(value){result=value;dialog.close()}
      }catch(error){report(error.message)}
      finally{body.inert=cancel.disabled=accept.disabled=false}
    },'primary')
    accept.id='cpPortableAccept'
    footer.append(status,cancel,accept)
    dialog.oncancel=e=>{if(accept.disabled)e.preventDefault()}
    dialog.append(top,body,footer)
    document.body.append(dialog)
    return await new Promise(resolve=>{
      dialog.onclose=()=>resolve(result)
      dialog.showModal()
    })
  }finally{
    dialog.remove()
    if(data?.token)await io.campaignPortable('release',{token:data.token}).catch(()=>{})
  }
}
