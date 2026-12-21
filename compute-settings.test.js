import test from 'node:test'
import assert from 'node:assert/strict'
import {assignment,idleTime,sshDetails} from './compute-settings.js'

test('idle rules are specific to a computer and keep its previous threshold when turned off',()=>{
  const d={id:'desktop',minutes:12,auto:true}
  assert.deepEqual(assignment(d,false,true,'240'),{action:'deviceSave',id:'desktop',auto:false,idleOnly:true,minutes:240})
  assert.equal(assignment(d,true,false,'').minutes,12)
  for(const time of [0,'',-1,0.5,'one',241])assert.throws(()=>assignment(d,true,true,time),/1 to 240/)
  assert.equal(d.minutes,12)
})

test('unknown or stale idle estimates display distinctly from a recently active user',()=>{
  for(const value of [-1,null,undefined,NaN])assert.equal(idleTime(value),'Idle time unknown')
  assert.equal(idleTime(0),'Idle for less than a minute')
  assert.equal(idleTime(187),'Idle for 3 min')
})

test('a new device sends only the selected key path, host fingerprint and connection settings',()=>{
  const fingerprint='SHA256:'+'z'.repeat(43)
  const details={name:'Computer',os:'Linux',port:'22',host:' node.local ',user:' member ',fingerprint,key:'fixture',other:'extra'}
  assert.deepEqual(sshDetails(details),{
    action:'deviceAdd',name:'Computer',os:'Linux',host:'node.local',port:22,user:'member',fingerprint,key:'fixture'
  })
  for(const change of [{host:''},{user:'  '},{os:'unknown'},{port:0},{port:65536},{port:'22.5'},{fingerprint:'bad'}, {fingerprint:fingerprint+'='}])
    assert.throws(()=>sshDetails({...details,...change}))
})
