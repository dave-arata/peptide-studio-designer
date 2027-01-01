import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {applyLigand} from './ligand.js'
import {saveBookmark} from './bookmarks.js'
import {anchor,matches} from './hitman.js'
import {runAgent} from './agent-loop.js'
import {pinRecords,livePin,copyPin,chemistryTools,focusedContext,receipt,measure} from './agent-chemistry.js'
import assistant from './assistant.cjs'
import gate from './agent-window.cjs'

const mol=readFileSync(new URL('./compute-engine/ethanol-test.sdf',import.meta.url),'utf8').replace('$$$$','>  <chart>\nPRIVATE_VALUE\n\n$$$$')
const fixture=()=>{
  const doc=makeProject({kind:'sequence',sequence:'GASK',shape:'helix'})
  const {model,focus}=applyLigand(doc.model,{mol})
  doc.model=model
  doc.options.selected=focus
  return doc
}
const input={query:'PRIVATE_QUERY',method:'exact',records:[{text:'CCO',patient:'PRIVATE'},{text:'CCN'}]}
const base={tools:[],state:{capabilities:[]},kind:'ligand',revision:0}
const pair=()=>pinRecords(fixture(),'search',input)
const result={rdkit:'2026.01',rows:[
  {id:'C1',properties:{MolWt:46.069,TPSA:20.23,MolLogP:0,NumHDonors:1,NumHAcceptors:1},scaffold:'',smiles:'PRIVATE'},
  {id:'C2',scaffold:'c1ccccc1'}],matrix:[[1,1/3],[1/3,1]],chart:'PRIVATE'}
test('pins use actual graph, strip SD properties and scope to one model independent of later selections',()=>{
  const d=fixture()
  saveBookmark(d,'selections','PRIVATE_SET')
  const a=pinRecords(d,'selection')
  d.options.selected=0
  assert.ok(livePin(d,a))
  assert.equal(chemistryTools(a).length,1)
  assert.deepEqual(copyPin(pinRecords(d,'0')),copyPin(a))
  assert.doesNotMatch(JSON.stringify(copyPin(a)),/PRIVATE|chart|Ethanol/)
  assert.match(a.records[0].text,/M  END/)
  assert.throws(()=>pinRecords(d,'selection'),/1–8/)
  assert.ok(!livePin({...d,preview:true},a))
  assert.ok(!livePin({...d,cursor:1},a))
  assert.ok(!livePin({...d,model:{...d.model}},a))
  d.docking.library=[{mol}]
  const library=pinRecords(d,'library')
  assert.ok(livePin(d,library))
  d.docking.library[0]={mol}
  assert.ok(!livePin(d,library))
  assert.throws(()=>pinRecords(d,'search',{records:Array(9).fill({text:'CCO'})}),/1–8/)
  assert.throws(()=>pinRecords(d,'search',{records:[{text:'CCO chart'}]}),/plain SMILES/)
})
test('review stamp, query projection, local guide and planner require a supported method on this pin',()=>{
  const d=fixture(),pin=pair()
  const ctx=focusedContext(base,pin,7)
  const stamp=anchor(d,ctx)
  assert.ok(!matches(stamp,d,focusedContext(base,pin,8)))
  const request=assistant.conversation({mode:'agent',messages:[{role:'user',text:'Compare similarity'}],context:ctx})
  assert.doesNotMatch(JSON.stringify(request),/CCO|CCN|PRIVATE/)
  assert.equal(request.context.tools.length,3)
  assert.deepEqual(assistant.offline(request).actions,['chem-similarity'])
  assert.deepEqual(assistant.offline({...request,mode:'chat'}).actions,[])
  const reply=action=>JSON.stringify({text:'Inspect',actions:[action]})
  assert.deepEqual(assistant.decode(reply('chem-properties'),{...request,context:base}).actions,[])
  assert.deepEqual(assistant.decode(reply({id:'chem-similarity',value:'CCO'}),request).actions,[])
})
test('background accepts only the exact bounded pinned search even with full access',async()=>{
  const pin=pair()
  const details=await measure({compute:async(op,data)=>{
    for(const full of [true,false]){
      const accepted=d=>gate.acceptsCompute(full,op,d,copyPin(pin))
      assert.ok(accepted(data))
      assert.ok(!gate.acceptsCompute(full,op,data))
      assert.ok(!accepted({...data,action:'export'}))
      for(const change of [{cache:true},{file:'x'},{op:'common'},{mode:'similarity'},{records:[{id:'C1',text:'CC'}]}])
        assert.ok(!accepted({...data,params:{...data.params,...change}}))
    }
    return result
  }},'chem-properties',pin,()=>true)
  assert.match(details,/46.07, 20.23, 0, 1, 1/)
  assert.match(details,/C2 missing/)
  assert.doesNotMatch(details,/PRIVATE|CCO|CCN/)
  assert.match(receipt('chem-similarity',pin,result),/C2 0.333/)
  assert.match(receipt('chem-scaffolds',pin,result),/C1 acyclic · C2 group 1/)
  assert.match(receipt('chem-similarity',pin,{rows:[{id:'C2'}],matrix:[[1]],limited:true}),/C1 unavailable · C2 missing · Incomplete/)
})
test('discard changed or stopped previews and redact runtime errors',async()=>{
  const pin=pair()
  let valid=true
  await assert.rejects(measure({compute:async()=>{valid=false;return result}},'chem-properties',pin,()=>valid),/discarded/)
  await assert.rejects(measure({compute:async()=>{throw Error('PRIVATE')}},'chem-properties',pin,()=>true),e=>!/PRIVATE/.test(e.message)&&/RDKit/.test(e.message))
  await assert.rejects(measure({},'chem-scaffolds',pinRecords(fixture(),'selection'),()=>true),/unavailable/)
})
test('numeric receipts reach the next step while local keys, molecule text and tables stay in the UI',async()=>{
  const pin=pair(),history=[],log=[]
  const context=focusedContext(base,pin,1)
  await runAgent({auto:true,snapshot:()=>context,unchanged:()=>true,active:()=>true,cancelled:()=>false,progress:()=>{},
    ask:async ctx=>{
      history.push(assistant.conversation({mode:'agent',messages:[{role:'user',text:'compare'}],context:ctx}))
      return {text:'Inspect',actions:history.length===1?['chem-properties']:[],continue:true}
    },perform:async()=>{
      const report=receipt('chem-properties',pin,result,true)
      report.table.labels=['PRIVATE']
      return report
    },log:msg=>log.push(msg)})
  assert.ok(log[0].receipts[0].table.cells.length===2)
  assert.match(history[1].context.results[0].detail,/46.07/)
  assert.doesNotMatch(JSON.stringify(history),/PRIVATE|CCO|CCN|table.labels/)
})

