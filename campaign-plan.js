// Version 1 plans contain only task settings. Importing one never submits work.
export const gates={verified:'Verify output files',review:'Verify, then wait for approval',complete:'Task completion only'}
export const conditions={always:'Require all prerequisites',skip:'Skip this stage',ifComplete:'Skip if any prerequisite was skipped',ifSkipped:'Run only if a prerequisite was skipped',join:'Wait for all branches, allow skipped stages'}
export function blank(){
  return {version:1,name:'New campaign',computeHours:72,storageMB:8192,targets:['local'],stages:[]}
}
// Keep a fresh draft independent of the installed example directory. A fixture
// test checks this against the portable .pscampaign file shipped with the app.
export function cpuValidation(){
  const stage=(id,mode,depends)=>({
    id,name:id,kind:'analysis_cpu_panel',params:{mode},target:'local',
    depends,gate:'verified',computeHours:0.2,storageMB:10
  })
  return {version:1,name:'CPU validation',computeHours:1,storageMB:50,targets:['local'],stages:[
    stage('timeMatched','Full frozen panel',[]),
    stage('routeCheck','Installation check',['timeMatched'])
  ]}
}
export function ordered(stages){
  const done=new Set(),remaining=stages.slice(),sorted=[]
  while(remaining.length){
    const index=remaining.findIndex(s=>s.depends.every(id=>done.has(id)))
    if(index<0)throw Error('Check for a circular dependency or a missing stage at '+remaining.map(s=>s.id).join(', ')+'.')
    const [s]=remaining.splice(index,1)
    if(done.has(s.id))throw Error('Every stage needs a unique ID.')
    sorted.push(s)
    done.add(s.id)
  }
  return sorted
}
export function readPlan(data,types){
  const id=x=>typeof x==='string'&&/^[\w-]{1,64}$/.test(x)
  const ids=x=>Array.isArray(x)&&x.every(id)&&new Set(x).size===x.length
  const name=x=>typeof x==='string'&&x.trim()&&x.length<=100
  const item=x=>name(x?.name)&&['computeHours','storageMB'].every(k=>Number.isFinite(x[k])&&x[k]>0)&&Number.isInteger(x.storageMB)
  if(data?.version!==1||!item(data)||!ids(data.targets)||!Array.isArray(data.stages)||data.stages.length>100)
    throw Error('Choose a version 1 Research Campaigns file with valid budgets.')
  for(const [key,min,max] of [['maxParallel',1,100],['retryLimit',0,3]]){
    if(key in data&&(!Number.isInteger(data[key])||data[key]<min||data[key]>max))
      throw Error('Check the parallel job and automatic retry limits.')
  }
  if('reuseRun' in data&&data.reuseRun!==''&&!id(data.reuseRun))throw Error('Check the source run ID.')
  for(const s of data.stages){
    const spec=types.find(t=>t.id===s?.kind)
    if(!spec)throw Error('This plan needs a task missing from the connected Scheduler.')
    if(!item(s)||!id(s.id)||!id(s.target)||!ids(s.depends)||!Object.hasOwn(gates,s.gate)||
       ('condition' in s&&!Object.hasOwn(conditions,s.condition))||
       !s.params||typeof s.params!=='object'||Array.isArray(s.params)||
       !Object.entries(s.params).every(([k,v])=>spec.fields.some(f=>f.key===k)&&['number','string','boolean'].includes(typeof v)))
      throw Error('Check the task fields and enter positive estimates with whole MB for storage.')
  }
  return structuredClone({...data,stages:ordered(data.stages)})
}
export function references(task,spec){
  return [...new Set(spec.fields.filter(f=>['folder','file','peptide'].includes(f.kind))
    .map(f=>/^@([\w-]+)(?:\/|$)/.exec(task.params[f.key])?.[1]).filter(Boolean))]
}
export function addTask(plan,task,spec,old){
  const {params:p}=task
  const runs=Number(p.replicas)||1
  const ps=(Number(p.production_ns)*1000+Number(p.eq_ps||0))*runs
  const md=task.kind==='md_dynamics'&&ps>0
  let i=1
  while(plan.stages.some(s=>s.id==='s'+i))i++
  // Deliberately editable starting allowances, not hardware predictions.
  const base=old||{id:'s'+i,gate:'verified',depends:[],
    computeHours:md?Math.ceil(ps/1000*(p.platform==='CUDA'?2:24)):1,
    storageMB:md?Math.ceil(256*runs+ps/Math.max(1,Number(p.stride)||1)*.1):100}
  return {...base,...task,depends:[...new Set([...base.depends,...references(task,spec)])]}
}
export function totals(plan){
  return ['computeHours','storageMB'].map(k=>Number(plan.stages.reduce((n,s)=>n+s[k],0).toFixed(5)))
}
