import {ordered,totals,references} from './campaign-plan.js'
import {visibleValues,valuesFor} from './task-fields.js'

// The Python catalog is the single source of file types and relative paths.
// Preserve a previously saved custom path without offering it on new plans.
export function compatibleOutputs(schema,stages,kind,key,values) {
  const form=schema?.tasks?.[kind]
  if(!form)return []
  const rule=form.rules[key]
  const accepted=rule?(Object.hasOwn(rule,values[rule.field])?rule[values[rule.field]]:rule['*']):form.inputs[key]
  const entries=[]
  for(const s of stages){
    for(const [path,type] of Object.entries(schema.tasks[s.kind]?.outputs||{})){
      if(!accepted?.includes(type))continue
      if(path==='registration.csv'&&(!s.params.registration||s.params.registration==='Off'))continue
      if(path.startsWith('models/PDB/')&&!/\.pdb$/i.test(s.params.peptide))continue
      entries.push(['@'+s.id+(path?'/'+path:''),s.id+' · '+s.name+' · '+schema.types[type]+(path?' · '+path:'')])
    }
  }
  return entries
}

export function splitFields(spec,params) {
  const active=visibleValues(spec,valuesFor(spec,params))
  return spec.fields.filter(f=>f.key in active&&
    ['seed','seeds','embed_seed','peptide','variant','variants','sequence','mutation','mutations','ligand_file',
     'ligandFile','smiles','file','batch','positions','chain','replicas','library','folder'].includes(f.key))
}

// The first branch retains the original ID. Other branches receive fresh IDs.
// File edges retain their exact source, while explicit join edges await all copies.
export function splitPlan(plan,id,spec,key,raw,join=false){
  const out=structuredClone(plan),at=out.stages.findIndex(s=>s.id===id)
  const old=out.stages[at]
  if(!old||old.kind!==spec.id)throw Error('Reopen the stage to split.')
  const repeat=key==='$repeat'
  const field=splitFields(spec,old.params).find(f=>f.key===key)
  if(!repeat&&!field)throw Error('Choose an active task field.')
  const input=String(raw).trim()
  if(repeat&&(!/^\d{1,3}$/.test(input)||+input<2||+input>100))throw Error('Use 2 to 100 repeats.')
  const entries=repeat?Array(+input).fill(null):input.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
  if(entries.length<2||new Set(entries).size!==entries.length&&!repeat)
    throw Error('Use at least two distinct values, one per line.')
  if(entries.length+out.stages.length-1>100)throw Error('The expanded campaign exceeds 100 stages.')
  const ids=new Set(out.stages.map(s=>s.id))
  let n=1
  const parts=entries.map((raw,i)=>{
    const s=structuredClone(old)
    if(i){
      while(ids.has('s'+n))n++
      s.id='s'+n++
      ids.add(s.id)
    }
    if(field){
      if(raw.startsWith('@')&&['folder','file','peptide'].includes(field.kind))
        throw Error('Choose individual source files here. Link prior outputs in Edit task.')
      if(field.kind==='int'){
        if(!/^-?\d+$/.test(raw)||!Number.isSafeInteger(+raw)||+raw<field.min||+raw>field.max)
          throw Error('Check the range for '+field.label+' on line '+(i+1)+'.')
        s.params[key]=+raw
      }else{
        if(field.kind==='choice'&&!field.options.includes(raw))throw Error('Choose a listed value for '+field.label+'.')
        if(raw.length>(field.maxLength||4096))throw Error('The value on line '+(i+1)+' is too long.')
        s.params[key]=raw
      }
      const prior=references(old,spec),next=references(s,spec)
      s.depends=s.depends.filter(src=>!prior.includes(src)||next.includes(src))
    }
    const suffix=repeat?'repeat '+(i+1):field.label+' '+(raw.split(/[\\/]/).pop()||String(i+1)).slice(0,26)
    s.name=s.name.slice(0,Math.max(1,96-suffix.length))+' · '+suffix
    return s
  })
  if(join)for(const s of out.stages){
    if(s.depends.includes(id))s.depends.push(...parts.slice(1).map(t=>t.id))
  }
  out.stages.splice(at,1,...parts)
  ordered(out.stages)
  return {plan:out,count:parts.length,ids:parts.map(s=>s.id),totals:totals(out)}
}

export function changedStages(plan,source) {
  const changed=new Set()
  const sameMap=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k])
  for(const s of ordered(plan.stages)){
    const old=source?.stages.find(item=>item.id===s.id)
    if(!old||old.kind!==s.kind||old.target!==s.target||old.gate!==s.gate||
       (old.condition||'always')!==(s.condition||'always')||!sameMap(old.params,s.params)||
       JSON.stringify(old.depends)!==JSON.stringify(s.depends)||s.depends.some(id=>changed.has(id)))changed.add(s.id)
  }
  return changed
}

export function sourceTrail(stages,id){
  const byId=new Map(stages.map(s=>[s.id,s])),seen=new Set(),trail=[]
  function add(key){
    if(seen.has(key)||!byId.has(key))return
    seen.add(key)
    const s=byId.get(key)
    for(const dep of s.depends||[])add(dep)
    if(key!==id)trail.push(s)
  }
  add(id)
  return trail
}
