import {blank,readPlan} from './campaign-plan.js'

// Links stay local to Investigator. Never add observations to the plan,
// worker payload, exported file, or a new copy of a saved template.
export function linkFor(chart,revision,site,specimen=''){
  if(!chart?.id)throw Error('Select a chart to link this draft.')
  if(site&&!chart.sites.some(item=>item.id===site.id))throw Error('Select an observation from the current chart.')
  if(specimen&&!chart.sites.some(item=>item.specimen===specimen))throw Error('Select a specimen from the current chart.')
  if(site&&specimen&&site.specimen!==specimen)throw Error('The observation belongs to a different specimen.')
  return {chart:chart.id,revision,site:site?.id??null,specimen:site?.specimen||specimen,date:site?.date||''}
}
export function describeLink(link,chart,revision){
  if(!link)return 'Unlinked research'
  if(!chart||link.chart!==chart.id)return 'Linked to a different chart'
  const site=chart.sites.find(item=>item.id===link.site)
  if(revision!==link.revision||link.specimen&&!chart.sites.some(s=>s.specimen===link.specimen)||link.site!=null&&(!site||link.specimen!==(site.specimen||'')||link.date!==(site.date||'')))
    return chart.code+' · earlier chart version · review link'
  return [chart.code,link.specimen,link.date,site?.label,site?.gene,site?.mutation].filter(Boolean).join(' · ')
}
export function comparisonExample(root){
  const base=root.replace(/[\\/]+$/,'')
  return {...blank(),name:'Compare two structures',computeHours:1,storageMB:50,stages:['1CRN','1UBQ'].map((code,i)=>({
    id:'s'+(i+1),name:code+' · '+(i?'Ubiquitin':'Crambin'),kind:'inspect',
    params:{peptide:base+'/molecule-examples/'+code+'.pdb',positions:'5',radius:4},target:'local',
    depends:[],gate:'verified',computeHours:.05,storageMB:10
  }))}
}
export function changedElsewhere(saved,updated){
  return !saved||!Number.isFinite(updated)||saved.updated!==updated
}
export function safeImport(data,types){
  // Accept only the portable version 1 schema. Report unsupported settings
  // before replacing the current draft or attempting to save it.
  const allowed=(obj,keys)=>{
    const extra=Object.keys(obj||{}).filter(k=>!keys.includes(k))
    if(extra.length)throw Error('Unsupported campaign fields: '+extra.join(', ').slice(0,160)+'. Original draft retained.')
  }
  allowed(data,[...Object.keys(blank()),'maxParallel','retryLimit','reuseRun'])
  if(Array.isArray(data?.stages))for(const task of data.stages){
    allowed(task,['id','kind','params','name','gate','target','depends','computeHours','storageMB','condition'])
    const spec=types.find(t=>t.id===task?.kind)
    if(!spec)throw Error('This campaign uses an unavailable task type. Original draft retained.')
    allowed(task.params,spec.fields.map(f=>f.key))
  }
  return readPlan(data,types)
}
export function recoverDraft(value,types,drafts){
  if(!value?.plan)return null
  const {plan,draft='',updated,link=null,selected}=value
  // A crash while typing can leave a blank name or allowance. Keep the
  // other edits and restore those fields visibly for correction.
  const valid=s=>({...s,name:s.name||'Untitled',computeHours:1,storageMB:1})
  if(!Array.isArray(plan.stages))throw Error('Cannot restore this draft. Load a saved plan instead.')
  const test=safeImport({...valid(plan),stages:plan.stages.map(valid)},types)
  const stages=test.stages.map(t=>plan.stages.find(s=>s.id===t.id))
  const conflict=!!draft&&changedElsewhere(drafts.find(d=>d.id===draft),updated)
  const next={...plan,stages}
  if(conflict)next.name=(next.name||'Recovered draft').slice(0,86)+' · recovered'
  return {plan:next,draft:conflict?'':draft,updated:conflict?null:updated,
    selected:stages.some(s=>s.id===selected)?selected:stages[0]?.id||'',
    dirty:conflict||!!value.dirty,link,conflict}
}
