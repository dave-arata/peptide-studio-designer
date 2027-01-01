import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultPreferences,normalizePreferences,readPreferences,writePreferences} from './preferences.js'

test('missing, corrupt or unavailable storage returns fresh workspace defaults',()=>{
  assert.deepEqual(defaultPreferences,{
    gridOpen:true,showDeposited:true,style:'auto',color:'chain',water:false,ligands:true,
    radius:5,mode:'orbit',speed:1
  })
  for(const raw of [null,'{broken','null','2','true','[]','"foreign"']){
    const preferences=readPreferences({getItem:()=>raw})
    assert.deepEqual(preferences,defaultPreferences)
    assert.notEqual(preferences,defaultPreferences)
  }
  assert.deepEqual(readPreferences({getItem(){throw Error('storage blocked')}}),defaultPreferences)
})

test('saved preferences round trip without one-time application flags or provider credentials',()=>{
  const map=new Map()
  const storage={setItem:(key,value)=>map.set(key,value),getItem:key=>map.get(key)}
  const custom={
    gridOpen:false,showDeposited:false,style:'spheres',color:'secondary',water:true,
    ligands:false,radius:15,mode:'fly',speed:0.25
  }
  writePreferences({...custom,applyCurrent:true,agentToken:'private',computeAccount:'private'},storage)
  assert.deepEqual(Array.from(map.keys()),['peptideStudio.preferences.v1'])
  assert.deepEqual(JSON.parse(map.get('peptideStudio.preferences.v1')),custom)
  assert.deepEqual(readPreferences(storage),custom)
})

test('invalid fields fall back independently and unknown or inherited properties are ignored',()=>{
  const input=Object.assign(Object.create({gridOpen:false}),{
    showDeposited:false,style:'wireframe',color:'constructor',water:'true',
    ligands:0,radius:'5',mode:'fly',speed:4,unknown:123
  })
  assert.deepEqual(normalizePreferences(input),{...defaultPreferences,showDeposited:false,mode:'fly',speed:4})
  for(const radius of [1,2.5,16,NaN,Infinity,null,'10'])assert.equal(normalizePreferences({radius}).radius,5)
  for(const speed of [0,0.125,1.2,4.25,NaN,Infinity,null,'2'])assert.equal(normalizePreferences({speed}).speed,1)
  assert.equal(normalizePreferences({radius:2}).radius,2)
  assert.equal(normalizePreferences({speed:3.75}).speed,3.75)
})

test('a blocked write reports the failure to the dialog',()=>{
  const storage={setItem(){throw Error('quota limit')}}
  assert.throws(()=>writePreferences(defaultPreferences,storage),/quota limit/)
})
