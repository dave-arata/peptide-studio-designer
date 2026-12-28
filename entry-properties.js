const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export function normalizeEntryId(id){
  if(id===undefined)return crypto.randomUUID()
  if(typeof id!=='string'||!uuid.test(id))throw Error('Invalid workspace entry ID.')
  return id
}

export const standardColumns=['tab','name','type','source','revision','polymer_chains','polymer_residues','atoms','other_components','bookmarks','investigator_link','unsaved','entry_id','observation_id','inspection_task']
const reserved=new Set([...standardColumns,'constructor','__proto__','prototype'])
const plain=s=>typeof s==='string'&&!/[\x00-\x1f\x7f]/.test(s)

export function normalizeProperties(raw={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||![null,Object.prototype].includes(Object.getPrototypeOf(raw)))
    throw Error('Invalid entry properties.')
  const properties={},seen=new Set()
  for(const [key,value] of Object.entries(raw)){
    const lower=key.toLowerCase()
    if(!plain(key)||!key.trim()||key!==key.trim()||key.length>64||reserved.has(lower)||seen.has(lower)||/^[=+\-@]/.test(key))
      throw Error('Use distinct property names of 1–64 characters, separate from the fixed columns.')
    if(!((plain(value)&&value.length<=500)||Number.isFinite(value)||typeof value==='boolean'))
      throw Error('Property values must fit on one line of up to 500 characters.')
    if(seen.size>=64)throw Error('Each entry supports up to 64 imported properties.')
    seen.add(lower)
    properties[key]=value
  }
  return properties
}

// Parse quoted spreadsheet fields, including doubled quotes. A malformed row
// aborts the complete preview before anything is assigned to a project.
function records(text){
  if(typeof text!=='string'||text.length>2*1024*1024)throw Error('Choose a UTF-8 CSV or TSV file under 2 MB.')
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const sep=text.split('\n',1)[0].includes('\t')?'\t':','
  const out=[]
  let field='',line=[],quoted=false,closed=false
  for(let i=0;i<=text.length;i++){
    const c=text[i]??'\n'
    if(quoted){
      if(c!=='"')field+=c
      else if(text[i+1]==='"'){field+='"';i++}
      else{quoted=false;closed=true}
    }else if(c===sep||c==='\n'){
      line.push(field.trim())
      field=''
      closed=false
      if(line.length>standardColumns.length+64)throw Error('Too many columns in the property table.')
      if(c==='\n'){
        if(line.some(Boolean))out.push(line)
        line=[]
      }
    }else if(!closed&&c==='"'&&!field)quoted=true
    else if(closed||c==='"')throw Error('Unexpected quote or text after a closing quote.')
    else field+=c
  }
  if(quoted||out.length<2)throw Error('Include a header and at least one complete data row.')
  return out
}

export function propertyPlan(text,docs){
  const [columns,...rows]=records(text)
  const ids=columns.map(k=>k.toLowerCase()),id=ids.indexOf('entry_id'),name=ids.indexOf('name')
  if(id<0&&name<0)throw Error('Add entry_id or name to match properties to projects. Tab positions cannot identify entries.')
  if(new Set(ids).size!==ids.length||ids.includes(''))throw Error('Use a distinct name for each column.')
  const fields=columns.map((key,i)=>({key,i})).filter(({i})=>!standardColumns.includes(ids[i]))
  if(!fields.length)throw Error('Add a column to the exported table, such as Series or Score.')
  normalizeProperties(Object.fromEntries(fields.map(({key})=>[key,''])))
  const updates=[],seen=new Set()
  let changes=0
  for(const [i,row] of rows.entries()){
    const message='Row '+(i+2)+'. '
    if(row.length!==columns.length)throw Error(message+'Column count differs from the header.')
    const key=row[id]||row[name]
    if(!key)throw Error(message+'Enter an entry ID or an exact project name.')
    const matches=docs.filter(d=>row[id]?d.entryId===row[id]:d.name===row[name])
    if(matches.length!==1)throw Error(message+(matches.length?'Ambiguous name. Use entry_id from an export.':'No matching project. Check the entry ID or name.'))
    const entry=matches[0]
    if(seen.has(entry))throw Error(message+'The same entry occurs twice.')
    seen.add(entry)
    const next={...entry.properties}
    let changed=false
    for(const {key,i} of fields){
      if(!row[i])continue
      const k=Object.keys(next).find(x=>x.toLowerCase()===key.toLowerCase())??key
      // Undo CSV spreadsheet escaping only when a value was exported by us.
      const value=row[id]&&/^'[=+\-@＝＋＠－]/.test(row[i])?row[i].slice(1):row[i]
      if(String(next[k]??'')===value)continue
      next[k]=value
      changed=true
      changes++
    }
    if(changed)updates.push({entry,before:entry.properties,after:normalizeProperties(next)})
  }
  if(!changes)throw Error('All matching values are unchanged. Blank cells keep their existing values.')
  return {updates,changes,fields:fields.map(f=>f.key)}
}

export function applyProperties(plan,docs){
  if(!plan.updates.every(({entry,before})=>docs.includes(entry)&&before===entry.properties))
    throw Error('The table has changed. Import the file again.')
  for(const {entry,after} of plan.updates){
    entry.properties=after
    entry.saved=-1
    entry.dirty=true
  }
}
