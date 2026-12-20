import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {makeProject,change,goTo,serialize,restore} from './project.js'
import {Viewport} from './viewport.js'
import {selectedSites,extendSelection,readBookmarks,saveBookmark,recallBookmark,removeBookmark,resolveBookmark} from './bookmarks.js'

const fresh=()=>makeProject({kind:'sequence',sequence:'GLAFWY',shape:'helix'})
const camera=()=>({target:[1.281,-8.5,0],yaw:.3,pitch:-.47,distance:26})
const json=x=>JSON.parse(JSON.stringify(x))
const choose=(doc,...sites)=>Object.assign(doc.options,{selected:sites.at(-1)??-1,marked:sites.length>1?sites:[]})
const labels=()=>makeProject({kind:'pdb',text:[
  'ATOM      1  CA  LEU L  55       2.000   1.000   1.000  1.00 20.00           C',
  'ATOM      2  CA  GLY L  55A      3.000   1.000   2.000  1.00 20.00           C',
  'ATOM      3  CA  GLY L  57       5.000   1.000   4.000  1.00 20.00           C',
  'TER',
  'ATOM      4  CA  GLY L  55       8.000   1.000   5.000  1.00 20.00           C',
  'HETATM    5 ZN    ZN Z  55      11.000   1.000   7.000  1.00 20.00          ZN',
  'END'
].join('\n')})

test('toggling sites keeps the newest site active and shift selects observed polymer order',()=>{
  const d=labels()
  assert.deepEqual(selectedSites(d.options),[0])
  choose(d,...extendSelection(d,2,true))
  assert.deepEqual(selectedSites(d.options),[0,1,2])
  choose(d,...extendSelection(d,1))
  assert.deepEqual(selectedSites(d.options),[0,2])
  choose(d,2)
  assert.deepEqual(extendSelection(d,0,true),[2,1,0])
  assert.throws(()=>extendSelection(d,3,true),/segment/)
  assert.throws(()=>extendSelection(d,4,true),/segment/)
  assert.throws(()=>extendSelection(d,5),/residue/)
  assert.deepEqual(extendSelection(d,2),[])
})

test('recall targets exact insertion codes, segments and ligands, even if currently hidden',()=>{
  const d=labels()
  choose(d,1,3,4)
  saveBookmark(d,'selections','  Site A  ')
  assert.ok(d.dirty)
  assert.equal(d.cursor,0)
  choose(d,0)
  Object.assign(d.options,{ligands:false,hidden:['L','Z','B'],atom:0,distance:[0,1]})
  assert.equal(recallBookmark(d,'selections',0),'Site A')
  assert.deepEqual(d.options.marked,[1,3,4])
  assert.equal(d.options.selected,4)
  assert.deepEqual(d.options.hidden,['B'])
  assert.equal(d.options.ligands,true)
  assert.deepEqual(d.options.distance,[])
  assert.equal(d.options.atom,-1)
})

test('the viewport frames visible members together, with explicit single-site focus still available',()=>{
  const d=labels()
  choose(d,1,3,4)
  const v=Object.assign(Object.create(Viewport.prototype),{model:d.model,options:d.options,
    selection:new THREE.Group(),marks:new THREE.Group(),visible:[true,true,true,false,true],
    camera:new THREE.PerspectiveCamera(),target:new THREE.Vector3(),yaw:0,pitch:0,request(){}})
  v.drawSelection()
  // Use isolated atoms so this checks the actual sphere instances rather than the bond mesh.
  assert.deepEqual(v.selection.children[0].userData.ids,[1,4])
  v.focus()
  assert.deepEqual(v.getCamera().target,[7,1,4.5])
  v.focus(4)
  assert.deepEqual(v.getCamera().target,[11,1,7])
})

test('views recover camera, display and isolation without rewinding edits or aliasing stored coordinates',()=>{
  const d=fresh(), cam=camera()
  choose(d,2,3,4)
  Object.assign(d.options,{style:'sticks',color:'element',mode:'fly',water:true,ligands:false,
    hidden:['X'],radius:7,pocket:{center:3,style:'spheres',camera:camera()}})
  d.interfaceView=true
  const expected=json(d.options)
  saveBookmark(d,'views','Catalytic site',cam)
  d.options.pocket.camera.target[0]=800
  cam.target[0]=900
  change(d,{action:'mutate',ri:3,letter:'K',rotamer:1})
  d.interfaceView=false
  const copy=restore(json(serialize(d)))
  copy.options=fresh().options
  const model=copy.model
  recallBookmark(copy,'views',0)
  assert.deepEqual(copy.options,expected)
  assert.equal(copy.interfaceView,true)
  assert.equal(copy.model,model)
  assert.equal(copy.model.residues[3].letter,'K')
  assert.equal(copy.cursor,1)
  assert.deepEqual(copy.camera,camera())
  copy.camera.target[0]=80
  copy.options.pocket.camera.target[0]=70
  copy.options.hidden.pop()
  recallBookmark(copy,'views',0)
  assert.deepEqual(copy.camera,camera())
  assert.deepEqual(copy.options,expected)
})

test('bookmark changes survive session recovery and undo without changing revision identity',()=>{
  const d=labels()
  assert.equal(d.dirty,false)
  saveBookmark(d,'selections','First')
  goTo(d,0)
  assert.equal(d.dirty,true)
  const session=restore(json(serialize(d,true)),true)
  assert.equal(session.dirty,true)
  const saved=restore(json(serialize(d)))
  assert.equal(saved.dirty,false)
  removeBookmark(saved,'selections',0)
  assert.equal(saved.dirty,true)
  assert.equal(saved.bookmarks.selections.length,0)
  assert.equal(d.bookmarks.selections.length,1)
  assert.equal(session.bookmarks.selections[0].name,'First')
  const old=serialize(d)
  delete old.bookmarks
  delete old.options.marked
  assert.deepEqual(restore(old).bookmarks,{views:[],selections:[]})
})

test('undoing a cap makes its selection and camera unavailable instead of retargeting another cap',()=>{
  const d=fresh()
  change(d,{action:'chemistry',ri:0,kind:'acetyl'})
  choose(d,1,6)
  saveBookmark(d,'selections','Start')
  d.options.pocket={center:6,style:'cartoon',camera:camera()}
  saveBookmark(d,'views','Start',camera())
  goTo(d,0)
  assert.deepEqual(selectedSites(d.options),[1])
  assert.equal(resolveBookmark(d.model,d.bookmarks.selections[0]).missing,1)
  assert.throws(()=>recallBookmark(d,'views',0),/unavailable/)
  goTo(d,1)
  recallBookmark(d,'views',0)
  assert.equal(d.options.pocket.center,6)
  goTo(d,0)
  change(d,{action:'chemistry',ri:5,kind:'amide'})
  assert.equal(d.model.residues[6].name,'NH2')
  assert.throws(()=>recallBookmark(d,'selections',0),/unavailable/)
  assert.equal(d.cursor,1)
})

test('invalid names, untrusted saved display data and empty selections fail before changing the project',()=>{
  const d=labels()
  choose(d)
  assert.throws(()=>saveBookmark(d,'selections','Empty'),/Select/)
  assert.throws(()=>saveBookmark(d,'views','   ',camera()),/name/)
  assert.throws(()=>saveBookmark(d,'views','Bad',{...camera(),distance:-1}),/Invalid/)
  assert.equal(d.dirty,false)
  saveBookmark(d,'views','Overview',camera())
  assert.throws(()=>saveBookmark(d,'views','overview',camera()),/name/)
  const before=json(d.bookmarks)
  for(const patch of [{keys:[{}]},{keys:['k','k']},{hidden:null},{camera:{...camera(),pitch:4}},
      {camera:{...camera(),target:[0,Infinity,1]}},{pocket:{center:2}},{style:'missing'}])
    assert.throws(()=>readBookmarks({selections:[],views:[{...d.bookmarks.views[0],...patch}]}))
  assert.throws(()=>removeBookmark(d,'views',-1))
  assert.deepEqual(d.bookmarks,before)
})
