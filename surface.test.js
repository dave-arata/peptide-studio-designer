import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {makeProject,serialize,restore} from './project.js'
import {saveBookmark,recallBookmark} from './bookmarks.js'
import {Viewport} from './viewport.js'
import {surfaceAtoms,surfaceSettings,surfaceHit,hydrophobicColor,previewLimit} from './surface.js'

const fresh=()=>makeProject({kind:'sequence',sequence:'KGLSAW',shape:'helix'})
const sample=()=>({
  residues:[
    {name:'LEU',atoms:[0,1,2,3,4,5],chain:'A'},
    {name:'LIG',hetero:true,atoms:[6,7],chain:'B'},
    {name:'HOH',hetero:true,atoms:[8],chain:'B'},
  ],
  atoms:[
    {element:'C'}, {element:'O',altloc:'B',occupancy:.5}, {element:'O',altloc:'A',occupancy:.5},
    {element:'H',altloc:'B'}, {element:'N',occupancy:0}, {element:'D'},
    {element:'Cl'},{element:'Zn'},{element:'O'},
  ],
})

test('preview uses shared atoms, the major residue conformer, heavy atoms and current visibility',()=>{
  const m=sample(),visible=[true,true,true],selected=new Set([1])
  const visibleAtoms=scope=>surfaceAtoms(m,visible,scope,selected)
  assert.deepEqual(visibleAtoms('visible'),{ids:[0,2,6,7],radii:[1.7,1.52,1.75,1.7],approximate:1})
  assert.deepEqual(visibleAtoms('protein').ids,[0,2])
  assert.deepEqual(visibleAtoms('selection').ids,[6,7])
  m.atoms[1].occupancy=.6
  assert.deepEqual(visibleAtoms('protein').ids,[0,1])
  m.hiddenAtoms=new Set([1])
  visible[1]=false
  assert.deepEqual(visibleAtoms('visible').ids,[0])
  assert.deepEqual(visibleAtoms('selection').ids,[])
})

test('large previews stop before allocating a GPU layer, without silently truncating',()=>{
  const ids=Array.from({length:previewLimit+1},(_,i)=>i)
  const m={residues:[{name:'LIG',atoms:ids}],atoms:ids.map(()=>({element:'C'}))}
  const result=surfaceAtoms(m,[true],'visible',new Set())
  assert.equal(result.overflow,true)
  assert.deepEqual(result.ids,[])
})

test('surface ray picks the front patch of overlapping spheres and respects probe and depth',()=>{
  const model={atoms:[{x:0,y:0,z:2},{x:0,y:0,z:1.9}]}
  const atoms={ids:[0,1],radii:[1.3,1.8]}
  const ray=new THREE.Ray(new THREE.Vector3(0,0,10),new THREE.Vector3(0,0,-1))
  assert.equal(surfaceHit(ray,model,atoms,0),1)
  assert.equal(surfaceHit(ray,model,atoms,0,0,6),-1)
  ray.origin.x=2
  assert.equal(surfaceHit(ray,model,atoms,0),-1)
  assert.equal(surfaceHit(ray,model,atoms,1.4),1)
  ray.direction.negate()
  assert.equal(surfaceHit(ray,model,atoms,1.4),-1)
})

test('surface settings survive project and saved view recovery with safe defaults',()=>{
  const doc=fresh(),base=surfaceSettings()
  assert.equal(base.enabled,false)
  const camera={target:[0,0,0],yaw:.1,pitch:0,distance:35}
  saveBookmark(doc,'views','Ribbon',camera)
  const options={enabled:true,probe:0,opacity:.66,color:'element',scope:'selection',pick:false}
  doc.options.surface=options
  saveBookmark(doc,'views','Side chains',camera)
  const data=JSON.parse(JSON.stringify(serialize(doc,true)))
  const saved=restore(data,true)
  assert.deepEqual(saved.options.surface,options)
  recallBookmark(saved,'views',0)
  assert.deepEqual(saved.options.surface,base)
  recallBookmark(saved,'views',1)
  assert.deepEqual(saved.options.surface,options)
  data.options.surface={enabled:'true',probe:-1,opacity:1.2,color:'other',scope:{}}
  assert.deepEqual(restore(data).options.surface,{...base,probe:0,opacity:1})
})

test('live surface controls reuse GPU buffers and rebuild for visibility, selection and revisions',()=>{
  const v=Object.assign(Object.create(Viewport.prototype),{
    center:new THREE.Vector3(),target:new THREE.Vector3(),camera:new THREE.PerspectiveCamera(32,1,.1,3000),
    keys:new Set(),events:new AbortController(),scene:new THREE.Scene(),canvas:{style:{}},
    base:new THREE.Group(),reference:new THREE.Group(),marks:new THREE.Group(),selection:new THREE.Group(),
    request(){},
  })
  const {model}=fresh(),initial=structuredClone(model)
  let settings={...surfaceSettings(),enabled:true}
  v.setModel(model,{surface:settings})
  const layer=v.shell.group,first=layer.children[0].geometry
  assert.equal(layer.children.length,2)
  assert.equal(layer.children[0].material.colorWrite,false)
  assert.equal(layer.children[1].material.depthFunc,THREE.EqualDepth)
  assert.equal(first.instanceCount,v.shell.atoms.ids.length)
  const original=first.attributes.tint.array.slice()
  settings={...settings,probe:.5,opacity:.47,color:'hydrophobicity'}
  v.update({surface:settings})
  assert.equal(v.shell.group,layer)
  assert.equal(v.shell.drawing.uniforms.probe.value,.5)
  assert.equal(v.shell.drawing.uniforms.opacity.value,.47)
  assert.notDeepEqual(first.attributes.tint.array,original)
  assert.notEqual(hydrophobicColor('A'),hydrophobicColor('R'))
  assert.notEqual(hydrophobicColor('A'),hydrophobicColor('G'))
  v.update({selected:0,surface:{...settings,scope:'selection'}})
  assert.equal(layer.parent,null)
  assert.deepEqual(v.shell.atoms.ids,model.residues[0].atoms)
  v.update({marked:[0,2],selected:2})
  assert.deepEqual(v.shell.atoms.ids,[...model.residues[0].atoms,...model.residues[2].atoms])
  v.update({hidden:['A']})
  assert.equal(v.shell.drawing,null)
  v.setModel(fresh().model,{surface:settings})
  assert.notEqual(v.shell.model,model)
  v.update({surface:surfaceSettings()})
  assert.equal(v.shell,null)
  assert.equal(v.scene.children.length,0)
  assert.deepEqual(model,initial)
})
