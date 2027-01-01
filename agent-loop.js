// Only a user-initiated Agent turn enters this loop. The caller supplies a fresh
// catalog for every model request and rechecks identity before each action.
export function resolveActions(actions,ctx){
  const map=new Map(ctx.tools.map(t=>[t.id,t]))
  for(const c of ctx.controls||[])map.set(c.id,{...c,auto:!c.blocked,control:true})
  if(!Array.isArray(actions)||actions.length>6)return []
  const result=[]
  for(const action of actions){
    const id=typeof action==='string'?action:action?.id
    const tool=map.get(id)
    if(!tool||tool.blocked||(tool.control&&actions.length!==1)||result.some(t=>t.id===id))return []
    const value=typeof action==='object'?action.value:undefined
    if((tool.argument||tool.kind==='set')?typeof value!=='string':value!==undefined)return []
    if(tool.options&&!tool.options.includes(value))return []
    result.push({...tool,value})
  }
  return result
}

// The hidden renderer sends receipts, not live DOM references. Only a
// successful, typed sidebar command can request a foreground panel switch.
export function lastSidebar(messages){
  for(let i=messages.length-1;i>=0;i--){
    const receipts=messages[i].receipts||[]
    for(let j=receipts.length-1;j>=0;j--){
      const receipt=receipts[j]
      if(receipt.status==='Done'&&typeof receipt.sidebar==='string'&&receipt.sidebar)return receipt
    }
  }
}

export async function runAgent({snapshot,unchanged,ask,perform,log,progress,cancelled,active,auto,replan=false}){
  const results=[],seen=new Set()
  let retries=0
  const check=()=>{if(cancelled())throw Error('Stopped by user.')}
  rounds:for(let round=0;round<12&&results.length<20;round++){
    check()
    const ctx=snapshot()
    const reply=await ask({...ctx,results:[...results],auto})
    check()
    if(!active()||!unchanged(ctx))throw Error('Workspace changed. No further actions were taken.')
    if(typeof reply?.text!=='string')throw Error('No response was returned.')
    const actions=resolveActions(reply.actions,ctx)
    const message={text:reply.text,receipts:[],actions:[]}
    log(message)
    if(!actions.length)return ''
    for(const [i,action] of actions.entries()){
      check()
      if(!active()||(i===0&&!unchanged(ctx)))throw Error('Selection or revision changed. Start a new request.')
      if(!auto||action.auto!==true){
        message.actions=actions.slice(i)
        return auto?'Review the next action to continue.':'Choose an action to run.'
      }
      if(results.length>=20)return 'Stopped at the 20-step limit.'
      const signature=JSON.stringify([ctx.scope,ctx.selection,ctx.revision,action.control?action.label:action.id,action.value,ctx.state?.summary])
      if(seen.has(signature))return 'Stopped before repeating the same action.'
      seen.add(signature)
      const label=action.label+(action.value!==undefined?' · '+action.value:'')
      progress('Step '+(results.length+1)+' · '+label)
      const receipt={label,status:'Running'}
      if(['select-and-focus','focus','fit','view','shell5','shell8','isolate','contacts5','selection'].includes(action.id))receipt.camera=true
      message.receipts.push(receipt)
      try{
        const outcome=await perform(action)
        const report=action.id.startsWith('chem-')&&outcome?.table
        const detail=report?outcome.summary:outcome
        if(report)receipt.table=report
        receipt.status='Done'
        if(action.id==='sidebar'&&!action.control&&typeof action.value==='string')receipt.sidebar=action.value
        const measured=['select-property','rename-chains','ligand-contacts','select-sites','select-and-focus','chem-properties','chem-similarity','chem-scaffolds'].includes(action.id)
        if(measured&&typeof detail==='string')receipt.detail=detail
        results.push({id:action.id,status:'done',detail:(label+(typeof detail==='string'?' · '+detail:'')).slice(0,measured?1600:240)})
      }catch(e){
        receipt.status='Stopped'
        receipt.detail=String(e?.message||'Unavailable').slice(0,220)
        if(replan&&retries<2&&active()&&unchanged(ctx)&&
           (/^The control changed\./.test(receipt.detail)||['select-site','select-and-focus','select-sites','find-site','ligand-contacts','chain','selection','view'].includes(action.id))){
          check()
          receipt.status='Retry'
          retries++
          results.push({id:action.id,status:'unavailable',detail:receipt.detail})
          progress('Checking other available commands…')
          continue rounds
        }
        return receipt.detail
      }
      check()
      if(!active())return 'Project changed. Continue from the new tab.'
      progress('Completed '+results.length+(results.length===1?' step.':' steps.'))
    }
    if(!reply.continue)return results.length+(results.length===1?' step completed.':' steps completed.')
    progress('Checking the result of step '+results.length+'…')
  }
  return 'Reached the run limit. Review the completed steps before continuing.'
}
