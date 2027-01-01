import {depositedChains} from './deposited-chains.js'

// A label belongs to one entry. It never replaces the author chain ID used
// in selections, exported coordinates or Scheduler input digests.
const deposits=new WeakMap(), stacks=new WeakMap()
let preferDeposited=true
export const getShowDepositedNames=()=>preferDeposited
export function showDepositedNames(value){preferDeposited=value!==false}
function sourceNames(doc){
  const source=doc.original?.model||doc.model
  if(!deposits.has(source))deposits.set(source,depositedChains(source))
  return deposits.get(source)
}
export function chainInfo(doc,id){
  const deposited=sourceNames(doc)[id]||''
  const custom=doc.chainNames?.[id]||''
  const role=doc.roles?.[id]?.role||'Other'
  return {id,role,custom,deposited,name:custom||(preferDeposited&&deposited)||role}
}
export function normalizeChainName(name){
  if(typeof name!=='string'||name.length>100||/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(name))
    throw Error('Use up to 100 characters on one line for the chain name.')
  return name.replace(/\s+/g,' ').trim()
}
const validKey=id=>typeof id==='string'&&id.length<=1&&!/[\x00-\x1f\x7f-\x9f]/.test(id)
export function readChainNames(raw){
  if(raw===undefined)return Object.freeze({})
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length>256)throw Error('Invalid chain name list.')
  const names={}
  for(const [id,value] of Object.entries(raw)){
    if(!validKey(id))throw Error('Invalid chain ID.')
    const name=normalizeChainName(value)
    if(name)names[id]=name
  }
  return Object.freeze(names)
}
export function renameChains(doc,changes){
  if(doc.preview)throw Error('Finish the current preview before renaming chains.')
  if(!Array.isArray(changes)||changes.length<1||changes.length>256)throw Error('Choose one or more chains to rename.')
  const ids=new Set(doc.model.residues.map(r=>r.chain)),seen=new Set()
  const before=doc.chainNames||readChainNames(),next={...before}
  for(const entry of changes){
    const id=entry?.chain
    if(!validKey(id)||!ids.has(id)||seen.has(id))throw Error('Use each existing chain ID once. IDs are case-sensitive.')
    seen.add(id)
    const name=normalizeChainName(entry.name)
    if(name)next[id]=name
    else delete next[id]
  }
  if([...seen].every(id=>next[id]===before[id]))return false
  return recordChange(doc,before,readChainNames(next))
}
// Keep these changes outside molecular history. The next geometry operation
// must still undo normally, without changing a submitted revision's identity.
function activeStack(doc){
  const stack=stacks.get(doc)
  return stack?.model===doc.model&&stack?.cursor===doc.cursor&&stack?.current===doc.chainNames?stack:null
}
export function recordChange(doc,before,after){
  const stack=activeStack(doc)||{model:doc.model,cursor:doc.cursor,past:[],future:[]}
  stack.past.push(before)
  if(stack.past.length>50)stack.past.shift()
  stack.future.length=0
  stacks.set(doc,stack)
  installNames(doc,stack,after)
  return true
}
function installNames(doc,stack,names){
  doc.chainNames=stack.current=names
  doc.saved=-1
  doc.dirty=true
}
export function hasNameStep(doc,op){
  const stack=activeStack(doc)
  return !!stack?.[op==='undo'?'past':'future'].length
}
export function stepNames(doc,op){
  const stack=activeStack(doc)
  if(!stack||!hasNameStep(doc,op))return false
  const undo=op==='undo'
  stack[undo?'future':'past'].push(stack.current)
  installNames(doc,stack,stack[undo?'past':'future'].pop())
  return true
}
export function parseChainRename(text){
  if(typeof text!=='string'||!text.trim()||text.length>2048)throw Error('Use H=Heavy chain; L=Light chain.')
  return text.split(';').map(pair=>{
    const parts=pair.trim().match(/^(blank|[^\s;=])\s*=\s*(.*)$/u)
    if(!parts)throw Error('Use H=Heavy chain; L=Light chain. Use H= to reset.')
    return {chain:parts[1]==='blank'?'':parts[1],name:normalizeChainName(parts[2])}
  })
}
