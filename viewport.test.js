import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as THREE from 'three'
import {buildPeptide, parsePDB, mutate} from './model.js'
import {Viewport, chainColors, measure} from './viewport.js'

const {Vector3: V} = THREE
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a+' vs '+b)
const emit = (node,name,fields={}) =>
  node.dispatchEvent(Object.assign(new Event(name,{cancelable:true}),fields))

// Exercise the production event handlers, camera, geometry and raycaster without a
// GPU. Substitute DOM event targets and a manually advanced animation clock.
function headless(t) {
  const host = Object.assign(new EventTarget(),{clientWidth:900,clientHeight:640})
  const canvas = Object.assign(new EventTarget(),{
    style:{},
    focus() { document.activeElement = canvas },
    blur() { document.activeElement = null },
    setPointerCapture(id) { this.captured = id },
    hasPointerCapture(id) { return id === this.captured },
    releasePointerCapture() { this.captured = null },
    getBoundingClientRect:() => ({left:60,top:20,width:900,height:640}),
  })
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(),{activeElement:canvas,hasFocus:()=>true})
  const picks = []
  const v = Object.assign(Object.create(Viewport.prototype),{
    host,canvas,center:new V(),target:new V(),camera:new THREE.PerspectiveCamera(32,900/640,.1,3000),
    keys:new Set(),events:new AbortController(),ray:new THREE.Raycaster(),
    base:new THREE.Group(),reference:new THREE.Group(),marks:new THREE.Group(),selection:new THREE.Group(),
    request(){}, render(){}, onPick:id=>picks.push(id),
  })
  t.after(()=>{
    v.events.abort()
    v.setModel(null)
    delete globalThis.window
    delete globalThis.document
  })
  v.bind()
  v.setModel(buildPeptide('AFWLRG'),{mode:'fly'})
  const key = (code,mods={}) => {
    // Emulate the browser's bubbling order for a focused viewport.
    const e=Object.assign(new Event('keydown',{cancelable:true}),{code,...mods})
    Object.defineProperty(e,'target',{value:document.activeElement})
    host.dispatchEvent(e)
    document.dispatchEvent(e)
    return window.dispatchEvent(e)
  }
  const up = code => emit(window,'keyup',{code})
  const pointer = (name,x,y) => emit(canvas,name,{pointerId:1,button:0,clientX:x,clientY:y})
  // Measure a 40 ms interval, after keyboard shortcut detection has settled.
  const move = () => {
    const before = v.camera.position.clone()
    v.lastFrame = performance.now()+150
    v.tick(v.lastFrame+40)
    return v.camera.position.clone().sub(before)
  }
  return {v,canvas,key,up,move,pointer,picks}
}

test('trajectory color maps persist through frame rebuilds and clear without changing coordinates',t=>{
  const {v}=headless(t)
  const original=structuredClone(v.model)
  v.update({style:'sticks',trajectory:true})
  const color=()=>{
    const c=new THREE.Color()
    v.base.children[0].getColorAt(0,c)
    return c.getHex()
  }
  const initial=color()
  v.update({residueColors:v.model.residues.map(()=>0x682a7e)})
  assert.equal(color(),0x682a7e)
  v.rebuild(true)
  assert.equal(color(),0x682a7e)
  v.update({residueColors:null})
  assert.equal(color(),initial)
  assert.deepEqual(v.model,original)
})

test('flight uses local WASD, vertical Space/Ctrl and normalized, scalable Shift boost',t=>{
  const {v,key,up,move} = headless(t)
  for (const [code,axis] of [
    ['KeyW',[0,0,-1]],['KeyS',[0,0,1]],['KeyA',[-1,0,0]],['KeyD',[1,0,0]],
    ['ArrowUp',[0,0,-1]],['ArrowDown',[0,0,1]],['ArrowLeft',[-1,0,0]],['ArrowRight',[1,0,0]],
    ['Space',[0,1,0]],['ControlLeft',[0,-1,0]],['ControlRight',[0,-1,0]],
  ]) {
    key(code,{ctrlKey:code.startsWith('Control')})
    const delta = move()
    assert.ok(delta.length() > 0,code)
    close(delta.normalize().dot(new V(...axis)),1)
    up(code)
    close(move().length(),0)
  }
  key('KeyW')
  const normal = move().length()
  key('KeyA')
  close(move().length(),normal)
  key('ShiftLeft')
  assert.ok(move().length() > normal)
  up('ShiftLeft')
  v.update({speed:2})
  close(move().length(),2*normal)
  v.update({mode:'orbit'})
  key('KeyW')
  close(move().length(),0)
})

test('arrow keys share Fly axes, release separately and stay native outside the focused viewport',t=>{
  const {v,canvas,key,up,move}=headless(t)
  assert.equal(key('ArrowUp'),false)
  const step=move()
  key('KeyW')
  close(move().distanceTo(step),0)
  up('KeyW')
  close(move().distanceTo(step),0)
  key('ArrowDown')
  close(move().length(),0)
  up('ArrowDown')
  up('ArrowUp')
  key('ArrowRight')
  key('ControlLeft',{ctrlKey:true})
  const dive=move()
  assert.ok(dive.x>0&&dive.y<0)
  up('ArrowRight')
  up('ControlLeft')
  canvas.blur()
  assert.equal(key('ArrowLeft'),true)
  close(move().length(),0)
  canvas.focus()
  v.update({mode:'orbit'})
  assert.equal(key('ArrowLeft'),true)
  close(move().length(),0)
})

test('dragging in fly mode turns in place and redirects W, orbit keeps its pivot',t=>{
  const {v,key,move,pointer,picks} = headless(t)
  const position = v.camera.position.clone()
  pointer('pointerdown',250,200)
  pointer('pointermove',450,280)
  pointer('pointerup',450,280)
  assert.deepEqual(picks,[])
  close(v.camera.position.distanceTo(position),0)
  const forward = v.camera.getWorldDirection(new V())
  assert.ok(forward.x > 0 && forward.y < 0)
  key('KeyW')
  close(move().normalize().dot(forward),1)
  const flightEnd = v.camera.position.clone()
  v.update({mode:'orbit'})
  close(v.camera.position.distanceTo(flightEnd),0)
  const pivot = v.target.clone()
  pointer('pointerdown',300,200)
  pointer('pointermove',550,300)
  pointer('pointerup',550,300)
  assert.ok(v.camera.position.distanceTo(flightEnd) > .5)
  close(v.target.distanceTo(pivot),0)
})

test('descending while moving forward never triggers the close-tab shortcut',t=>{
  const {key,move}=headless(t)
  key('ControlLeft',{ctrlKey:true})
  assert.equal(key('KeyW',{ctrlKey:true}),false)
  const delta=move()
  assert.ok(delta.z<0 && delta.y<0)
})

test('Ctrl+A reaches the workspace in flight without descending or strafing',t=>{
  const {key,up,move}=headless(t)
  key('ControlLeft',{ctrlKey:true})
  assert.equal(key('KeyA',{ctrlKey:true}),true)
  close(move().length(),0)
  up('KeyA')
  up('ControlLeft')
  assert.equal(key('KeyA'),false)
  assert.ok(move().x<0)
})

test('only a primary click on empty canvas requests deselection',t=>{
  const {v,canvas,pointer,picks}=headless(t)
  let cleared=0
  v.onEmpty=()=>cleared++
  for(const mode of ['fly','orbit']) {
    v.update({mode})
    const before=cleared
    assert.equal(v.hit(72,32),-1)
    pointer('pointerdown',72,32)
    pointer('pointerup',72,32)
    assert.equal(cleared,before+1)
    pointer('pointerdown',72,32)
    pointer('pointermove',82,42)
    pointer('pointerup',72,32)
    pointer('pointerdown',72,32)
    pointer('pointerup',82,42)
    pointer('pointerdown',72,32)
    emit(canvas,'pointercancel')
    pointer('pointerup',72,32)
    for(const button of [1,2])for(const event of ['pointerdown','pointerup'])
      emit(canvas,event,{pointerId:1,button,clientX:72,clientY:32})
    assert.equal(cleared,before+1)
    assert.deepEqual(picks,[])
  }
})

test('flight continues during mouse-look, stops in a tool panel and requires a fresh key after refocus',t=>{
  const {v,canvas,key,move,pointer} = headless(t)
  document.activeElement=v.host
  key('KeyW')
  emit(v.host,'focusout',{relatedTarget:canvas})
  pointer('pointerdown',250,200)
  pointer('pointermove',450,280)
  close(move().normalize().dot(v.camera.getWorldDirection(new V())),1)
  const field={tagName:'INPUT'}
  document.activeElement=field
  emit(v.host,'focusout',{relatedTarget:field})
  assert.equal(v.drag,null)
  assert.equal(canvas.captured,null)
  canvas.focus()
  key('KeyW',{repeat:true})
  key('KeyA',{isComposing:true})
  close(move().length(),0)
  key('KeyW')
  assert.ok(move().length()>0)
})

test('Escape stops flight and leaves focus in the viewport when the workspace cancels a preview',t=>{
  const {canvas,key,move} = headless(t)
  key('KeyW')
  document.addEventListener('keydown',e=>e.preventDefault(),{once:true})
  key('Escape')
  close(move().length(),0)
  assert.equal(document.activeElement,canvas)
  key('Escape')
  assert.equal(document.activeElement,null)
})

test('flight releases on focus loss, cancellation and Escape, and leaves shortcuts alone',t=>{
  const {v,canvas,key,up,move,pointer} = headless(t)
  for (const [node,event] of [[window,'blur'],[document,'visibilitychange'],[v.host,'focusout'],[canvas,'pointercancel']]) {
    pointer('pointerdown',50,80)
    key('KeyW')
    assert.ok(move().length() > 0)
    emit(node,event)
    assert.equal(v.drag,null)
    assert.equal(canvas.captured,null)
    close(move().length(),0)
  }
  key('ControlLeft',{ctrlKey:true})
  assert.equal(key('KeyS',{ctrlKey:true}),true)
  close(move().length(),0)
  up('ControlLeft')
  key('Space')
  key('Escape')
  assert.equal(document.activeElement,null)
  close(move().length(),0)
  document.activeElement = {tagName:'INPUT'}
  assert.equal(key('KeyW'),true)
  close(move().length(),0)
  canvas.focus()
  close(move().length(),0)
  key('KeyW')
  document.hasFocus = () => false
  close(move().length(),0)
})

test('residue focus, serialized camera restore and invalid camera fallback',t=>{
  const {v,key} = headless(t)
  const fit = v.getCamera()
  v.update({selected:2})
  key('KeyF')
  const ids = v.model.residues[2].atoms
  const mean = ids.reduce((acc,id)=>acc.add(v.model.atoms[id]),new V()).divideScalar(ids.length)
  close(v.target.distanceTo(mean),0)
  const focused = JSON.parse(JSON.stringify(v.getCamera()))
  v.setCamera({target:[0,Infinity,0],yaw:0,pitch:0,distance:12})
  assert.deepEqual(v.getCamera(),fit)
  v.setCamera(focused)
  assert.deepEqual(v.getCamera(),focused)
})

test('antibody and peptide meshes are finite, selectable and respect chain visibility in all views',t=>{
  const {v,pointer,picks} = headless(t)
  const complex = parsePDB(readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8'))
  assert.equal(new Set(Object.values(chainColors(complex))).size,3)
  for (const model of [complex,buildPeptide('AFLHAGGE')]) {
    const all = Object.keys(chainColors(model))
    for (const style of ['cartoon','backbone','sticks','spheres']) {
      v.setModel(model,{style})
      assert.ok(v.base.children.length)
      for (const mesh of v.base.children) {
        assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
        assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite))
        if (mesh.isInstancedMesh) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
      }
      // Scan along the centerline, including the canvas offset in the window.
      const x = Array.from({length:19},(_,i)=>285+i*25).find(x=>v.hit(x,340)>=0)
      assert.ok(x,style)
      const id = v.hit(x,340)
      assert.ok(model.atoms[id])
      if (style==='cartoon' || style==='backbone') assert.equal(model.atoms[id].name,'CA')
      picks.length = 0
      pointer('pointerdown',x,340)
      pointer('pointerup',x,340)
      assert.deepEqual(picks,[id])
      v.update({hidden:all,selected:model.atoms[id].ri})
      assert.equal(v.hit(x,340),-1)
      assert.equal(v.selection.children.length,0)
    }
  }
})

test('isolating a site filters original coordinates and overlays and restores the full model',t=>{
  const {v}=headless(t), original=v.model
  v.setModel(mutate(original,2,'G'),{ghost:original,style:'sticks',isolate:[0]})
  assert.deepEqual(v.visible,[true,false,false,false,false,false])
  assert.equal(v.reference.children.length,0)
  v.update({isolate:null})
  assert.ok(v.visible.every(Boolean))
  assert.ok(v.reference.children.length>0)
})

test('substitution overlay exposes old side chains and measurements retain units',t=>{
  const {v} = headless(t)
  const original = v.model
  v.setModel(mutate(original,2,'G'),{ghost:original})
  let instances = 0
  v.reference.traverse(o=>{ if (o.isInstancedMesh) instances += o.count })
  assert.ok(instances >= original.residues[2].atoms.length)
  v.update({ghost:null})
  assert.equal(v.reference.children.length,0)
  assert.match(measure(original,[0,1]),/^\d+\.\d{2} Å$/)
  assert.match(measure(original,[0,1,2]),/^\d+\.\d°$/)
  assert.match(measure(original,[0,1,2,3]),/^-?\d+\.\d°$/)
  assert.equal(measure(original,[1,1,2]),'Undefined')
})
