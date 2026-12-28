import test from 'node:test'
import assert from 'node:assert/strict'
import {makeProject,serialize,restore,change,goTo} from './project.js'
import {packWorkspace,unpackWorkspace,observationTarget,openObservation} from './workspace.js'
import {propertyPlan,applyProperties,normalizeEntryId,normalizeProperties} from './entry-properties.js'
import {projectRows,visibleRows,projectCSV,reordered} from './project-table.js'
import {createLink,attachInspection} from './observation-link.js'
import {candidates} from './reference-map.js'
import {addresses,readLayers} from './scene-layers.js'

const entry=name=>makeProject({kind:'sequence',sequence:'GAKLSDW',shape:'helix'},{name})
const json=data=>JSON.parse(JSON.stringify(data))
async function link(doc){
  const pin={version:1,projectId:crypto.randomUUID(),observationId:crypto.randomUUID(),referenceId:crypto.randomUUID(),
    accession:'TEST',isoform:'iso-1',sequence:'GAKLSDW',residue:'K',position:3}
  const mapped=await createLink(doc,pin,candidates(doc.model,pin)[0])
  doc.observation=await attachInspection(doc,mapped,{kind:'inspect',revision:doc.cursor,digest:mapped.structureHash,
    settings:{site:'A:3:',radius:4},id:'a'.repeat(32)},4)
}

test('workspace preserves entry, tab, revision, layers, sketch, selection, observation and task',async()=>{
  const a=entry('First'),b=entry('Second'),c=entry('Third')
  await link(a)
  change(a,{action:'torsion',ri:2,kind:'phi',degrees:-86})
  a.properties={score:'-1.5'}
  a.options.marked=[2,4]
  a.options.selected=4
  b.options.style='spheres'
  a.layers=readLayers({version:1,entries:[{entryId:b.entryId,visible:false},{entryId:c.entryId,color:'#225599',style:'sticks'}],
    sets:[{id:'A',name:'Active',atoms:addresses(a.model,[0,1])}],selection:addresses(a.model,[1])})
  a.sketch={['b'.repeat(64)]:{grid:1,seed:12,regions:[]}}
  const {docs,active}=unpackWorkspace(json(packWorkspace([c,a,b],1)))
  const restored=docs[active]
  assert.equal(restored.entryId,a.entryId)
  for(const key of ['layers','properties','sketch','observation','history'])assert.deepEqual(restored[key],a[key])
  assert.equal(restored.cursor,1)
  assert.equal(restored.observation.taskId,'a'.repeat(32))
  assert.deepEqual(restored.options.marked,[2,4])
  assert.equal(docs.find(d=>d.entryId===b.entryId).options.style,'spheres')
  assert.deepEqual(restored.model.atoms,a.model.atoms)
  const target=await observationTarget(restored)
  assert.equal(target.link.revision,0)
  assert.equal(restored.cursor,1)
  let selected=docs[0]
  await openObservation(target,docs,()=>selected,async(op,value)=>{
    if(op==='tab')selected=docs[value]
    else if(op==='revision')goTo(selected,value)
    else if(op==='select')selected.options.selected=value
  })
  assert.equal(selected,restored)
  assert.equal(selected.cursor,0)
  assert.equal(selected.options.selected,2)
  assert.equal(selected.history.length,1)
})

test('duplicate imports remap scene IDs together and reject partial saves',()=>{
  const docs=[entry('A'),entry('B')],standalone=entry('Omitted')
  docs[0].layers=readLayers({version:1,sets:[],entries:[{entryId:docs[1].entryId},{entryId:standalone.entryId}]})
  const packed=json(packWorkspace(docs,1))
  const opened=unpackWorkspace(packed,docs.concat(standalone))
  assert.notEqual(opened.docs[0].entryId,docs[0].entryId)
  assert.equal(opened.docs[0].layers.entries[0].entryId,opened.docs[1].entryId)
  assert.notEqual(opened.docs[0].layers.entries[1].entryId,standalone.entryId)
  assert.equal(opened.active,1)
  assert.throws(()=>unpackWorkspace({...packed,activeId:''}),/active/)
  assert.throws(()=>unpackWorkspace({...packed,entries:[packed.entries[0],packed.entries[0]]}),/duplicate/)
  assert.throws(()=>packWorkspace([...docs,{...standalone,preview:{}}],0),/preview/)
  assert.throws(()=>normalizeEntryId('unsafe'))
  const legacy=json(serialize(docs[0]))
  delete legacy.entryId
  delete legacy.properties
  assert.ok(restore(legacy).entryId)
})

test('ID and name property imports survive sorting and filtered moves',()=>{
  const docs=[entry('A, one'),entry('B'),entry('C')]
  const plan=propertyPlan('\ufeffname,Series,Score\r\n"A, one","Q, ""alpha""",2\r\nC,Beta,-4.8\r\n',docs)
  assert.equal(plan.changes,4)
  assert.deepEqual(docs[0].properties,{})
  applyProperties(plan,docs)
  assert.equal(docs[0].properties.Series,'Q, "alpha"')
  const all=projectRows(docs,docs[0])
  const sorted=visibleRows(all,{order:'asc',metric:'p:Score'})
  assert.deepEqual(sorted.map(r=>r.index),[3,1,2])
  assert.deepEqual(reordered(docs,sorted.slice(0,2)),[docs[2],docs[1],docs[0]])
  assert.equal(visibleRows(all,{group:'p:Series',query:'beta'})[0].group,'Beta')
  const text=projectCSV(sorted)
  assert.match(text,/"entry_id"/)
  assert.match(text,/"'-4.8"/)
  docs[2].properties={}
  applyProperties(propertyPlan(text,docs),docs)
  assert.equal(docs[2].properties.Score,'-4.8')
  const id=docs[0].entryId
  applyProperties(propertyPlan('entry_id\tScore\tSeries\n'+id+'\t3.5\t\n',docs),docs)
  assert.equal(docs[0].properties.Score,'3.5')
  assert.equal(docs[0].properties.Series,'Q, "alpha"')
})

test('malformed, ambiguous and stale imports never partially update entries',()=>{
  const docs=[entry('A'),entry('A'),entry('B')]
  for(const text of ['name,Info\nA,1','tab,Score\n2,44','name,Info\nB,b\nMissing,2','name,Info\nB,c\nB,d',
    'name,__proto__\nB,x','name,Info\nB,"bad','name,Info\nB,2,3','name,Info,info\nB,1,2']){
    assert.throws(()=>propertyPlan(text,docs))
    assert.deepEqual(docs[2].properties,{})
  }
  assert.throws(()=>normalizeProperties({bad:{}}))
  const plan=propertyPlan('name,Score\nB,5',docs)
  docs[2].properties={Different:'now'}
  assert.throws(()=>applyProperties(plan,docs),/changed/)
})

test('copied pins are flagged and another branch at the same revision cannot be opened',async()=>{
  const original=entry('A')
  change(original,{action:'torsion',ri:2,kind:'phi',degrees:-86})
  await link(original)
  const copy=restore(json(serialize(original)))
  copy.entryId=normalizeEntryId()
  assert.ok(projectRows([original,copy],copy).every(row=>row.ambiguous))
  goTo(copy,0)
  change(copy,{action:'torsion',ri:2,kind:'phi',degrees:-78})
  await assert.rejects(observationTarget(copy),/different structure revision/)
  assert.equal(copy.cursor,1)
})
