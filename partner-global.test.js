import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB} from './model.js'
import {makeProject} from './project.js'
import {clusters,coordinates,checkCyclic,cyclicCopies,cdrSites,partnerPDB,trialCSV,partnerCSV} from './partner-model.js'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const data=JSON.parse(read('test-fixtures/partner-global.json'))
const input=makeProject({kind:'pdb',text:read('examples/1FDL.pdb')},{example:'antibody'})
const source=makeProject({kind:'sequence',sequence:'AELAKLM',shape:'helix'}).model
const identity={rotation:[[1,0,0],[0,1,0],[0,0,1]],translation:[0,0,0]}

test('global reporter accounts for every trial and rejects altered assignments',()=>{
  const {result:r,settings:s}=data
  const lineage=clusters(r,s.samples)
  assert.equal(lineage.groups.flat().length+lineage.unassigned.length,s.samples)
  assert.equal(trialCSV(data).trim().split('\n').length,65)
  assert.match(partnerCSV(data),/cyclic_transforms/)
  assert.equal(coordinates(input.model,s,r.poses[0]).atoms.length,input.model.atoms.length)
  for(const damage of [
    x=>x.poses[0].population++,x=>x.poses[1].representative=0,
    x=>x.clustering.unassigned.pop(),x=>x.trials[0].id++,x=>x.poses[1].members[0]=x.poses[0].members[0]
  ]){
    const dup=structuredClone(r);damage(dup)
    assert.throws(()=>clusters(dup,s.samples),/membership/)
  }
  assert.equal(clusters({poses:[identity]},123),null)
})
test('annotated CDRs follow current chain roles and fail on stale numbering',()=>{
  const sites=cdrSites(input,['L','H'])
  assert.deepEqual(sites,data.settings.fixedSites.slice().sort((a,b)=>a[0]==='L'&&b[0]!=='L'?-1:a[0]!=='L'&&b[0]==='L'?1:0))
  assert.throws(()=>cdrSites(input,['Y']))
  assert.throws(()=>cdrSites({...input,roles:{H:{...input.roles.H,numberingStale:true}}},['H']))
})
for(const mode of ['c2','c3'])test(mode+' uses fixed template coordinates for each image and preserves the source',()=>{
  const {pdb,groups:[fixed,mobile]}=cyclicCopies(source,'A',mode)
  const model=parsePDB(pdb)
  const s={fixed,mobile,mode}
  checkCyclic(model,s)
  const transforms=mobile.map((chain,i)=>({...identity,chain,translation:[0,20*(i+1),0]}))
  const placed=coordinates(model,s,{...identity,transforms,rank:1})
  const a=placed.atoms[0]
  for(const [i,name] of mobile.entries()){
    const j=placed.residues.find(r=>r.chain===name).atoms[0]
    assert.notEqual(model.atoms[j].x,a.x)
    assert.equal(placed.atoms[j].x,a.x)
    assert.equal(placed.atoms[j].y,a.y+20*(i+1))
  }
  assert.equal(parsePDB(partnerPDB(placed,s,'test',1)).atoms.length,model.atoms.length)
  assert.throws(()=>coordinates(model,s,{...identity,rank:1}),/Missing/)
  assert.throws(()=>coordinates(model,s,{...identity,rank:1,transforms:transforms.map(t=>({...t,chain:'X'}))}))
  model.residues.at(-1).name='GLY'
  assert.throws(()=>checkCyclic(model,s),/identical/)
})