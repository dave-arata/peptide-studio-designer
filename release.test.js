import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {recoveryCounts,replayInputs,measurementCSV} from './benchmark.js'
import {combinePartners,partnerPDB} from './partner-model.js'
import {parsePDB} from './model.js'
import {parseSDF} from './ligand.js'
import {flexReceptor} from './dock-model.js'
import {receptorMatch} from './receptor-set.js'
import {restore,serialize,makeProject} from './project.js'
const example=name=>readFileSync(new URL('./examples/'+name,import.meta.url),'utf8')
test('Suite labels and pinned desktop packages agree with the release metadata',()=>{
  const source=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
  const pkg=JSON.parse(source('package.json'))
  const lock=JSON.parse(source('package-lock.json'))
  const {version,investigatorVersion}=pkg
  for(const value of [version,investigatorVersion])assert.match(value,/^\d+\.\d+\.\d+$/)
  assert.ok(source('index.html').includes(`Designer ${version} · Investigator ${investigatorVersion}`))
  assert.ok(source('patient.js').includes(`Investigator ${investigatorVersion} · Designer ${version}`))
  assert.equal(lock.version,version)
  assert.equal(lock.packages[''].version,version)
  for(const [section,name] of [['dependencies','three'],['devDependencies','electron']]){
    const entry=lock.packages['node_modules/'+name]
    assert.equal(pkg[section][name],entry.version)
    assert.equal(lock.packages[''][section][name],entry.version)
    assert.ok(entry.integrity?.startsWith('sha512-'))
  }
})
for(const [name,counts,total] of [
  ['pose-recovery.json',[[6,2,2],[12,0,4],[2,2,2]],146],
  ['pose-recovery-2.json',[[4,0,0],[4,0,0]],69]
])test(name+' loads with held-out reference separate from search input',()=>{
  const data=JSON.parse(example(name))
  assert.deepEqual(recoveryCounts(data).map(r=>r.slice(1)),counts)
  assert.equal(measurementCSV(data).trim().split('\n').length,total+1)
  for(const entry of data.cases){
    const [pdb,input,,s]=replayInputs(data,entry)
    const m=parsePDB(pdb)
    assert.equal(s.geometry,'generate')
    assert.equal(s.reference,false)
    assert.equal(parseSDF(input)[0].is3D,false)
    for(const pose of entry.poses){
      assert.ok(Number.isInteger(pose.clashPairs)&&pose.clashPairs>=0)
      assert.ok(entry.searches.some(r=>r.seed===pose.seed&&pose.rank>=1&&pose.rank<=r.modes))
      assert.equal(Boolean(pose.recovered),pose.symmetry_A<=data.threshold)
      assert.ok(parseSDF(pose.mol)[0].atoms.length)
      assert.equal(flexReceptor(m,s,pose).atoms.length,m.atoms.length)
    }
    assert.equal(receptorMatch(m,m,s.chains,s,s.flex).rmsd,0)
    assert.throws(()=>receptorMatch(m,{...m,atoms:m.atoms.map(a=>({...a,x:a.x+10}))},s.chains,s))
  }
})
test('Fab partner exports preserve intragroup disulfides and reject a split antibody',()=>{
  const m=parsePDB(example('1FDL.pdb'))
  const ss=m=>m.header.filter(l=>l.startsWith('SSBOND')).length
  const out=parsePDB(partnerPDB(m,{fixed:['L','H'],mobile:['Y']},'demo',1))
  assert.equal(ss(out),9)
  assert.throws(()=>partnerPDB(m,{fixed:['L'],mobile:['H','Y']},'demo',1))
  const merged=combinePartners(m,m)
  const doc=makeProject({kind:'pdb',text:merged.pdb})
  doc.partnerGroups=merged.groups
  assert.equal(ss(doc.model),18)
  assert.deepEqual(restore(serialize(doc)).partnerGroups,merged.groups)
})
