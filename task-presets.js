// Personal presets contain validated settings only. Even a hand-edited storage
// entry cannot supply a file, target, job ID, account, free text or structure.
function allowed(f,value){
  if(f.kind==='bool')return typeof value==='boolean'
  if(f.kind==='choice')return typeof value==='string'&&f.options.includes(value)&&value.length<=180&&!/[\\/:@]/.test(value)
  if(!['int','float'].includes(f.kind)||!['string','number'].includes(typeof value)||!String(value).trim())return false
  const n=Number(value)
  return Number.isFinite(n)&&(f.kind!=='int'||Number.isInteger(n))&&(f.min==null||n>=f.min)&&(f.max==null||n<=f.max)
}
export function settingsOnly(spec,values){
  const out={}
  for(const f of spec.fields){
    if(!Object.hasOwn(values,f.key)||!allowed(f,values[f.key]))continue
    out[f.key]=['int','float'].includes(f.kind)?Number(values[f.key]):values[f.key]
  }
  return out
}
export function localPresets(store,spec,edit){
  const key='ps.task-settings.v1.'+spec.id
  let old=[]
  try{old=JSON.parse(store.getItem(key)||'[]')}catch{}
  const data=new Map()
  if(Array.isArray(old))for(const item of old.slice(0,25)){
    if(!item?.name||typeof item.name!=='string'||item.name.length>54||!item.settings||typeof item.settings!=='object')continue
    const settings=settingsOnly(spec,item.settings)
    if(Object.keys(settings).length)data.set(item.name,settings)
  }
  if(edit){
    const name=edit.name.trim()
    if(!name||name.length>54)throw Error('Name the preset using 1–54 characters.')
    if(edit.remove)data.delete(name)
    else {
      const settings=settingsOnly(spec,edit.values)
      if(!Object.keys(settings).length)throw Error('This task has no reusable numerical, checkbox or menu settings.')
      data.set(name,settings)
    }
    if(data.size>25)throw Error('Remove an existing preset first. Each task type supports 25 personal presets.')
  }
  const list=Array.from(data,([name,settings])=>({name,settings}))
  if(edit)store.setItem(key,JSON.stringify(list))
  return list
}
export function presetInput(spec,values,patch){
  const retained={}
  for(const f of spec.fields)if(!['int','float','choice','bool'].includes(f.kind))retained[f.key]=values[f.key]
  return {...retained,...settingsOnly(spec,patch)}
}
