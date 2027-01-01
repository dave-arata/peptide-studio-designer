// Shared by the renderer and the main process. Empty means omit the override.
// Reject arbitrary strings even if a request bypasses the settings form.
export const modelDefaults=Object.freeze({
  antigravity:'',ollama:'',gemini:'gemini-3.5-flash-lite',codex:'',
  claude:'claude-sonnet-4-6',kimi:'kimi-k3.1-pro'
})
const levels={none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Max',on:'Thinking on',off:'Thinking off'}
const basic=['low','medium','high']
function choices(provider,id){
  switch(provider){
    case 'codex':
      if(/^gpt-5(?:-mini|-nano)?(?:$|-20)/.test(id))return ['minimal',...basic]
      if(/^(?:o[134]|gpt-5(?:\.1)?-codex(?!-max)|gpt-5\.1(?:$|-20))/.test(id))return basic
      return [...basic,'xhigh']
    case 'antigravity':
      if(id.startsWith('claude'))return [...basic,'max']
      if(/^gemini-3(?:\.0)?-pro/.test(id))return ['low','high']
      if(id.startsWith('gemini-3'))return basic
      if(/^gemini-(neon|helium|hydrogen)/.test(id))return [...basic,'xhigh']
      return ['none',...basic,'xhigh','max']
    case 'claude':
      if(/^claude-opus-4-5(?:-|$)/.test(id))return basic
      if(/^claude-((opus|sonnet)-4-6|mythos-preview)(?:-|$)/.test(id))return [...basic,'max']
      if(/^claude-(opus|sonnet|haiku|fable|mythos)-(4-[789]|[5-9])(?:-|$)/.test(id))return [...basic,'xhigh','max']
      break
    case 'kimi':
      if(/^kimi-k3\.2(?:-|$)/.test(id))return [...basic,'xhigh','max']
      if(/^kimi-k3(?:\.1)?(?:-|$)/.test(id))return ['low','high','max']
      if(/^kimi-k2\.[56](?:-|$)/.test(id))return ['on','off']
      break
    case 'gemini':
      if(/^gemini-3(?:\.0)?-pro/.test(id))return ['low','high']
      if(/^gemini-3(?:\.\d+)?-pro/.test(id))return basic
      if(/^gemini-3(?:\.\d+)?-flash/.test(id))return ['minimal',...basic]
      if(id.startsWith('gemini-2.5-pro'))return basic
      if(id.startsWith('gemini-2.5-flash'))return ['off',...basic]
      break
    case 'ollama':
      if(/(^|\/)gpt-oss[:.-]?/.test(id))return basic
      if(/(^|\/)(qwen3|deepseek-r1|deepseek-v3\.1|magistral)/.test(id))return ['on','off']
      break
  }
  return []
}
export function reasoningOptions(provider,model=''){
  if(provider==='offline')return [['','Offline guide · no reasoning model']]
  const opts=choices(provider,String(model||'').trim().toLowerCase())
  return [['',opts.length?'Provider default':'Model default · no known override'],...opts.map(k=>[k,levels[k]])]
}
export function thinkingFields(provider,model,level){
  if(!level)return {}
  if(!reasoningOptions(provider,model).some(([v])=>v===level))throw Error('Choose a reasoning level supported by this model.')
  if(provider==='claude')return {
    ...(!/^claude-opus-4-5/.test(model)?{thinking:{type:'adaptive'}}:{}),output_config:{effort:level}
  }
  if(provider==='kimi')return ['on','off'].includes(level)?{thinking:{type:level==='on'?'enabled':'disabled'}}:{reasoning_effort:level}
  if(provider==='ollama')return {think:level==='on'?true:level==='off'?false:level}
  if(provider==='gemini')return {thinkingConfig:model.startsWith('gemini-2.5')?
    {thinkingBudget:{off:0,low:1024,medium:4096,high:8192}[level]}:{thinkingLevel:level.toUpperCase()}}
  throw Error('Use a CLI setting for this provider.')
}
