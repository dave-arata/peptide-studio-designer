import test from 'node:test'
import assert from 'node:assert/strict'
import chat from './explorer-chat.cjs'

const entry={code:'1abc',title:'Example record',names:'Example enzyme',compounds:[{id:'ABC',name:'Sample compound'}],
  genes:['DEMO'],detail:'X-ray',resolution:2.5,chains:'A (42)',constructs:[{chains:'A',changes:'W6F'}],
  privateData:'never-send',chart:'never-send',sequence:'never-send',actions:['never-send']}
const request={code:'1ABC',entry,question:'Which chains?',workspace:'never-send'}

for(const provider of ['claude','kimi','example'])test(provider+' receives only public fields, current conversation and a read-only context',async()=>{
  const calls=[]
  const agent=async(op,args)=>{
    calls.push({op,args})
    return op==='settings'?{provider,[provider+'Model']:'never-send',[provider+'Reasoning']:'never-send'}:
      {text:'Chain A',actions:[{id:'side-effect'}]}
  }
  const history=[{role:'assistant',text:'orphan'}, {role:'user',text:'First question',chart:'never-send'},
    {role:'assistant',text:'First answer'}]
  assert.deepEqual(await chat.askEntry({...request,history},agent),{code:'1ABC',text:'Chain A'})
  assert.deepEqual(calls.map(c=>c.op),['settings','ask'])
  const {mode,messages,context}=calls[1].args
  assert.equal(mode,'chat')
  assert.deepEqual(context.tools,[])
  assert.equal(messages.length,3)
  assert.equal(messages[1].text,'First answer')
  assert.match(messages.at(-1).text,/Which chains\?$/)
  assert.match(context.state.summary,/1ABC/)
  assert.match(context.state.structure.join(' '),/Sample compound/)
  assert.doesNotMatch(JSON.stringify(calls),/never-send|orphan/)
})

test('offline chat answers record questions with evidence boundaries',async()=>{
  const agent=async op=>{assert.equal(op,'settings');return {provider:'offline'}}
  for(const [question,pattern] of [['What ligands?',/Sample compound/],['Is it WT or a mutant?',/W6F/],
    ['How many chains?',/A \(42\)/],['What organism?',/DEMO/],['What resolution?',/2.5 Å/]]){
    const out=await chat.askEntry({...request,question},agent)
    assert.equal(out.local,true)
    assert.match(out.text,pattern)
  }
  const out=await chat.askEntry({...request,question:'What ligand?',entry:{code:'1ABC'}},agent)
  assert.match(out.text,/unavailable/)
})

test('invalid or mismatched requests never reach a provider',async()=>{
  for(const input of [{code:'1UBQ'},{question:'  '},{question:'a'.repeat(1001)},
    {history:[{role:'system',text:'ignored'}]}, {history:Array(11).fill({role:'user',text:'test'})}]){
    await assert.rejects(chat.askEntry({...request,...input},()=>{throw Error('Provider reached')}),/original PDB|question|Reopen/)
  }
  await assert.rejects(chat.askEntry(request,async()=>({})),/no answer/)
})
