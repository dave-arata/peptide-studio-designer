import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {availableDefinitions,availableLabels,defineRegions} from './antibody-regions.js'
import {mapNumbering,numberingCSV} from './engineering.js'
import {makeProject,serialize,restore,change,goTo} from './project.js'

// Identical synthetic columns isolate each boundary convention from the
// alignment. These are not reference assignments for any antibody.
function mock(role='Heavy'){
  const positions=Array.from({length:128},(_,index)=>{
    const n=String(index+1)
    return {index,author:n,imgt:n,kabat:n,chothia:n,letter:'A'}
  })
  return {positions,id:'H',ok:true,role,version:'test'}
}
const loops=row=>row.cdrs.map(c=>c.start+'-'+c.end)

test('observed IMGT boundaries agree with the five SAbDab2 reference chains including missing coordinates',()=>{
  const {structures}=JSON.parse(readFileSync(new URL('./numbering-fixtures.json',import.meta.url),'utf8'))
  for(const [pdb,entry] of Object.entries(structures))for(const [id,chain] of Object.entries(entry.chains)){
    const role=chain.imgt_domain.endsWith('VH')?'Heavy':'Light'
    const positions=chain.labels.split(' ').map((imgt,index)=>({
      index,imgt,author:String(chain.first_author+index),letter:chain.sequence[index]
    }))
    const row=defineRegions({id,role,positions},'imgt','imgt')
    assert.deepEqual(loops(row),chain.cdr_auth,pdb+' '+id)
  }
})

test('definitions use their native column, independently of display labels',()=>{
  const heavy=mock(),light=mock('Light')
  assert.deepEqual(loops(defineRegions(heavy)),['27-38','56-65','105-117'])
  assert.deepEqual(loops(defineRegions(heavy,'kabat')),['31-35','50-65','95-102'])
  assert.deepEqual(loops(defineRegions(heavy,'chothia')),['26-32','52-56','95-102'])
  for(const definition of ['kabat','chothia']){
    assert.deepEqual(loops(defineRegions(light,definition)),['24-34','50-56','89-97'])
  }
  heavy.positions.forEach((p,i)=>p.kabat=String(i+2))
  const row=defineRegions(heavy,'kabat','chothia')
  assert.deepEqual(loops(row),['30-34','49-64','94-101'])
  assert.equal(row.positions[29].displayLabel,'30')
  const relabel=defineRegions(row,'kabat','kabat')
  assert.deepEqual(loops(relabel),loops(row))
  assert.equal(relabel.positions[29].displayLabel,'31')
  assert.equal(heavy.positions[29].region,undefined)
  const csv=numberingCSV([relabel])
  assert.match(csv,/"IMGT_region".*"selected_region"/)
  assert.match(csv,/"27","A","27","28","27","CDR1","test","Kabat","FR1","Kabat","28"/)
})

test('insertion codes retain sequence order and manual ranges use author IDs',()=>{
  const data=mock()
  data.positions[35].author='35A'
  data.positions[36].author='35B'
  data.positions[35].kabat='35A'
  data.positions[36].kabat='35B'
  data.positions[109].imgt='112B'
  data.positions[110].imgt='112A'
  const row=defineRegions(data,'kabat','imgt')
  assert.equal(row.cdrs[0].end,'35B')
  assert.equal(row.positions[36].region,'CDR1')
  assert.equal(row.positions[37].region,'FR2')
  assert.deepEqual(availableDefinitions(row),['imgt','kabat','chothia','manual'])
  row.cdrs[0].end='35A'
  assert.equal(defineRegions(row,'manual').positions[36].region,'FR2')
  row.cdrs[1].start='35A'
  assert.throws(()=>defineRegions(row,'manual'),/ordered/)
})

test('unavailable conventions cannot be silently substituted or used after an edit',()=>{
  const data=mock()
  data.positions[30].kabat=''
  data.positions[1].chothia='1'
  assert.deepEqual(availableDefinitions(data),['imgt'])
  assert.deepEqual(availableLabels(data),['author','imgt'])
  assert.throws(()=>defineRegions(data,'kabat'))
  assert.throws(()=>defineRegions(data,'imgt','chothia'))
  assert.throws(()=>defineRegions({...data,numberingStale:true}))
  data.positions[5].index=4
  assert.throws(()=>defineRegions(data),/order/)
})

test('Scheduler assignments round trip with displayed scheme, selected regions, undo and replay checks',()=>{
  const text=readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')
  const doc=makeProject({kind:'pdb',text},{example:'antibody'})
  const chain=mock()
  chain.cdrs=[{name:'CDR1',start:26,end:37},{name:'CDR2',start:55,end:64},{name:'CDR3',start:104,end:116}]
  const [numbered]=mapNumbering(doc.model,{version:'test',chains:[chain]})
  const changed=defineRegions(numbered,'chothia','kabat')
  change(doc,{action:'number',rows:[changed]})
  const saved=JSON.parse(JSON.stringify(serialize(doc)))
  const reopened=restore(saved)
  assert.equal(reopened.roles.H.definition,'chothia')
  assert.equal(reopened.roles.H.display,'kabat')
  assert.deepEqual(reopened.roles.H.cdrs,changed.cdrs)
  goTo(reopened,0)
  assert.equal(reopened.roles.H.positions,undefined)
  goTo(reopened,1)
  assert.equal(reopened.roles.H.positions[25].region,'CDR1')
  saved.history[0].rows[0].positions[25].region='FR1'
  assert.throws(()=>restore(saved),/CDR boundaries/)
  chain.cdrs[0].start=25
  assert.throws(()=>mapNumbering(doc.model,{version:'test',chains:[chain]}),/disagree/)
})

test('chain annotation keeps valid numbering, remaps manual ranges and preserves stale warnings',()=>{
  const text=readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8')
  const cache=JSON.parse(readFileSync(new URL('./examples/fab-domains.json',import.meta.url),'utf8'))
  const doc=makeProject({kind:'pdb',text})
  const chain=mapNumbering(doc.model,cache['1FDL']).find(row=>row.id==='H')
  const numbered=defineRegions(chain,'kabat','chothia')
  change(doc,{action:'number',rows:[numbered]})
  const mark=cdrs=>change(doc,{action:'annotate',chain:'H',role:'Heavy',cdrs})
  mark(numbered.cdrs)
  assert.equal(doc.roles.H.definition,'kabat')
  assert.equal(doc.roles.H.display,'chothia')
  assert.deepEqual(doc.roles.H.positions,numbered.positions)
  const cdrs=structuredClone(numbered.cdrs)
  const first=numbered.positions.findIndex(p=>p.region==='CDR1')
  cdrs[0].start=numbered.positions[first+1].author
  mark(cdrs)
  const reopened=restore(serialize(doc))
  assert.deepEqual(reopened.roles.H,doc.roles.H)
  assert.equal(doc.roles.H.definition,'manual')
  assert.equal(doc.roles.H.display,'chothia')
  assert.equal(doc.roles.H.positions[first].region,'FR1')
  assert.equal(doc.roles.H.positions[first+1].region,'CDR1')
  mark(cdrs.slice(0,1))
  assert.equal(doc.roles.H.positions[first].imgt,numbered.positions[first].imgt)
  assert.ok(doc.roles.H.positions.every(p=>p.region==='Unassigned'))
  mark(cdrs)
  assert.equal(doc.roles.H.definition,'manual')
  const ri=doc.model.residues.findIndex(r=>r.chain==='H'&&r.number===27)
  change(doc,{action:'mutate',ri,letter:'D',rotamer:0})
  mark(cdrs)
  assert.equal(restore(serialize(doc)).roles.H.numberingStale,true)
  goTo(doc,2)
  change(doc,{action:'annotate',chain:'H',role:'Antigen'})
  assert.equal(doc.roles.H.positions,undefined)
})
