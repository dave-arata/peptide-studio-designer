import test from 'node:test'
import assert from 'node:assert/strict'
import {poseCanvas} from './pose-canvas.js'

// A drawing recorder tests display geometry and input without a browser or GPU.
function fixture(t){
  const previous=globalThis.ResizeObserver
  let disconnects=0
  globalThis.ResizeObserver=class{observe(){} disconnect(){disconnects++}}
  t.after(()=>{if(previous)globalThis.ResizeObserver=previous;else delete globalThis.ResizeObserver})
  const circles=[],labels=[],patterns=[],picks=[],attrs={},fills=[]
  const noop=()=>{}
  const pen={
    beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,fill:noop,setTransform:noop,strokeText:noop,
    measureText:s=>({width:7*s.length}),createRadialGradient:()=>({addColorStop(t,c){if(t===.56)fills.push(c)}}),
    clearRect(){circles.length=labels.length=patterns.length=fills.length=0},
    arc(x,y,r){circles.push({x,y,r})},fillText(s,x,y){labels.push({s,x,y})},setLineDash(v){patterns.push(v)}
  }
  const canvas=Object.assign(new EventTarget(),{
    style:{},tabIndex:-1,clientWidth:500,clientHeight:330,focus:noop,setPointerCapture:noop,getContext:()=>pen,
    setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},
    getBoundingClientRect:()=>({left:10,top:20,width:500,height:330})
  })
  const dispatch=(type,params)=>canvas.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),params))
  const pointer=(type,{x,y})=>dispatch(type,{clientX:x+10,clientY:y+20,pointerId:1,button:0})
  const key=key=>dispatch('keydown',{key})
  const viewer=poseCanvas(canvas,p=>picks.push(p))
  return {viewer,canvas,attrs,circles,labels,patterns,picks,pointer,key,dispatch,fills,disconnects:()=>disconnects}
}
const molecule=x=>({atoms:[{x,y:0,z:0,element:'C'},{x:x+1.2,y:.1,z:.3,element:'O'}],bonds:[[0,1,2]]})
const example={reference:molecule(0),probe:molecule(5),before:true,
  pairs:[{probe:1,reference:1,before:5,after:0}],showErrors:true}

test('Pose overlay preserves common coordinates, atom ids and 3D gaps through camera changes',t=>{
  const {viewer,circles,labels,patterns,key,pointer,picks,dispatch}=fixture(t)
  const state=structuredClone(example)
  viewer.show(state)
  const start=structuredClone(circles)
  assert.equal(start.length,4)
  assert.ok(patterns.some(v=>v.join()==='2,4'))
  const first=start.find(c=>c.r===Math.max(...start.map(p=>p.r)))
  pointer('pointerdown',first);pointer('pointerup',first)
  const oxygen=labels.some(l=>l.s==='O'&&Math.hypot(l.x-first.x,l.y-first.y)<=first.r+12)
  assert.deepEqual(picks,[{side:'reference',atom:oxygen?2:1}])
  pointer('pointerdown',first);pointer('pointermove',{x:first.x+18,y:first.y});pointer('pointerup',first)
  assert.equal(picks.length,1)
  assert.notDeepEqual(circles,start)
  key('Home')
  assert.deepEqual(circles,start)
  dispatch('wheel',{deltaY:-1})
  assert.notDeepEqual(circles,start)
  viewer.reset()
  viewer.show({...state,highlight:state.pairs[0]})
  assert.ok(labels.some(l=>l.s.includes('5.00 Å')))
  viewer.show({...state,probe:molecule(0),before:false,highlight:state.pairs[0]})
  assert.ok(labels.some(l=>l.s.includes('0.00 Å')))
  // Exact overlap draws a smaller amber sphere at the center of each teal one.
  assert.equal(circles[0].x,circles[1].x)
  assert.equal(circles[0].y,circles[1].y)
  assert.ok(circles[0].r>circles[1].r)
  assert.deepEqual(state,example)
})

test('Keyboard cycling can pick either coincident structure and stops on teardown',t=>{
  const {viewer,canvas,attrs,key,picks,disconnects}=fixture(t)
  viewer.show({...example,probe:molecule(0)})
  assert.equal(canvas.tabIndex,0)
  key(']');key('Enter')
  assert.match(attrs['aria-label'],/Reference.*atom 1/)
  key('[');key('Enter')
  assert.match(attrs['aria-label'],/Probe.*atom 2/)
  viewer.destroy()
  key(']');key('Enter')
  assert.deepEqual(picks,[{side:'reference',atom:1},{side:'probe',atom:2}])
  assert.equal(disconnects(),1)
})

test('Feature annotation distinguishes unmatched centers and reports matched distances',t=>{
  const {viewer,canvas,labels,patterns,pointer}=fixture(t)
  const donor={id:1,position:[0,0,0],direction:[1,0,0],type:'Donor',atoms:[1]}
  const ring={id:2,position:[1.2,.1,.3],direction:[0,1,0],type:'Aromatic',axial:true,atoms:[2]}
  viewer.show({...example,probe:molecule(.5),showFeatures:true,referenceFeatures:[donor,ring],
    probeFeatures:[{...donor,position:[.5,0,0]}],matches:[{reference:1,probe:1,distance:.5}]})
  assert.ok(patterns.some(v=>v.join()==='3,3'))
  assert.equal(labels.filter(l=>l.s==='D').length,2)
  pointer('pointermove',labels.find(l=>l.s==='Ar'))
  assert.match(canvas.title,/Aromatic.*unmatched/)
  pointer('pointermove',labels.find(l=>l.s==='D'))
  assert.match(canvas.title,/Donor.*0.50 Å/)
  viewer.show(null)
  assert.deepEqual(labels,[])
})

const pattern={
  features:[
    {id:4,type:'Donor',position:[0,0,0],tolerance:1.5,required:true},
    {id:6,type:'Aromatic',position:[4,0,0],tolerance:1,required:false}
  ],
  distances:[{a:4,b:6,min:3.2,max:4.3}],
  excluded:[{position:[3,2,0],radius:1.2}]
}
test('Pattern can stand alone, with optional sites, missed features, Å bounds and selectable exclusions',t=>{
  const {viewer,canvas,labels,patterns,circles,pointer,key,attrs}=fixture(t)
  const picked=[]
  const state={pattern:structuredClone(pattern),missing:[6],showRadii:true,selectedFeature:4,onSite:s=>picked.push(s)}
  viewer.show(state)
  assert.ok(patterns.some(v=>v.join()==='4,3'))
  assert.ok(patterns.some(v=>v.join()==='6,4'))
  assert.ok(labels.find(l=>l.s==='3.2–4.3 Å'))
  assert.ok(labels.find(l=>l.s==='D4'))
  const ring=labels.find(l=>l.s==='Ar6!')
  const clear=labels.find(l=>l.s==='X1')
  pointer('pointermove',ring)
  assert.match(canvas.title,/Aromatic 6.*optional.*missing/)
  pointer('pointerdown',ring);pointer('pointerup',ring)
  pointer('pointerdown',clear);pointer('pointerup',clear)
  assert.deepEqual(picked,[{feature:6},{excluded:1}])
  for(const {x,y,r} of circles.slice(0,3)){
    assert.ok(x>=r&&x<=canvas.clientWidth-r)
    assert.ok(y>=r&&y<=canvas.clientHeight-r)
  }
  assert.ok(Math.abs(circles[0].r/circles[2].r-1.5/1.2)<1e-10)
  key(']');key('Enter')
  assert.match(attrs['aria-label'],/Donor 4.*required.*1.5 Å/)
  key('[');key('Enter')
  assert.match(attrs['aria-label'],/Keep clear 1.*1.2 Å/)
  assert.deepEqual(picked.slice(2),[{feature:4},{excluded:1}])
  assert.deepEqual(state.pattern,pattern)
})
test('Pattern selections keep zoom and orientation and work over molecules without replacing probe labels',t=>{
  const {viewer,circles,labels,key,pointer,canvas,dispatch}=fixture(t)
  const state={...example,pattern,showRadii:true,showFeatures:true,
    referenceFeatures:[{id:17,type:'Acceptor',atoms:[2],position:[1.2,.1,.3]}],
    probeFeatures:[{id:3,type:'Donor',atoms:[1],position:[.6,.1,.3]}],
    matches:[{reference:4,probe:3,distance:.68}]}
  viewer.show(state)
  assert.ok(labels.find(l=>l.s==='D'))
  assert.ok(!labels.find(l=>l.s==='A'))
  pointer('pointermove',labels.find(l=>l.s==='D4'))
  assert.match(canvas.title,/matched at 0.68 Å/)
  const start=structuredClone(circles.slice(0,3))
  key('ArrowRight');dispatch('wheel',{deltaY:-1})
  const rotated=structuredClone(circles.slice(0,3))
  assert.notDeepEqual(rotated,start)
  viewer.show({...state,selectedFeature:6,missing:[6]})
  assert.deepEqual(circles.slice(0,3),rotated)
  viewer.show({...state,selectedExclusion:1,showFeatures:false})
  assert.deepEqual(circles.slice(0,3),rotated)
  assert.ok(!labels.find(l=>l.s==='D'))
  viewer.show({pattern:{features:[],distances:[],excluded:[{position:[0,0,0],radius:4}]}})
  assert.ok(labels.find(l=>l.s==='X1'))
  viewer.show({pattern:{features:[],distances:[],excluded:[]}})
  assert.deepEqual(labels,[])
})

test('Signed atom colors saturate at the supplied limit without clipping the selected value',t=>{
  const {viewer,fills,labels,attrs,key,picks}=fixture(t)
  const reference=molecule(0)
  const properties={kind:'charge',limit:.25,unit:'e',values:[-.392,.25]}
  const state={reference,properties,highlight:{reference:1}}
  viewer.show(state)
  assert.deepEqual([...fills].sort(),['#2067b2','#b94431'])
  assert.ok(labels.some(l=>l.s==='C1 · -0.392 e'))
  key('[');key('Enter')
  assert.match(attrs['aria-label'],/O2 · \+0\.250 e/)
  assert.deepEqual(picks,[{side:'reference',atom:2}])
  viewer.show({...state,properties:{...properties,values:[0,null]}})
  assert.deepEqual([...fills].sort(),['#9ba7af','#f5f1e9'])
  assert.ok(labels.some(l=>l.s==='C1 · 0.000 e'))
  assert.ok(labels.some(l=>l.s==='O2 · Unavailable'))
  assert.match(attrs['aria-label'],/O2 · Unavailable/)
  assert.deepEqual(properties.values,[-.392,.25])
})

test('Area colors use a separate sequential scale and the hovered atom follows the displayed property',t=>{
  const {viewer,fills,labels,circles,canvas,pointer,dispatch}=fixture(t)
  const properties={kind:'area',unit:'Å²',limit:20,values:[0,25.188]}
  const state={reference:molecule(0),properties}
  viewer.show(state)
  assert.deepEqual([...fills].sort(),['#006e67','#dff5ef'])
  const [x,y]=circles
  pointer('pointermove',x)
  if(!canvas.title.startsWith('O2'))pointer('pointermove',y)
  assert.equal(canvas.title,'O2 · 25.19 Å²')
  assert.ok(labels.some(l=>l.s==='O2 · 25.19 Å²'))
  viewer.show({...state,properties:{...properties,values:[5,10]}})
  assert.equal(canvas.title,'O2 · 10.00 Å²')
  assert.equal(new Set(fills).size,2)
  assert.ok(fills.every(c=>!['#006e67','#dff5ef'].includes(c)))
  dispatch('pointerleave',{})
  assert.ok(!labels.some(l=>l.s.includes('Å²')))
  viewer.show({...state,showNumbers:true,properties:{...properties,values:[-1,NaN]}})
  assert.deepEqual(fills,['#9ba7af','#9ba7af'])
  assert.ok(labels.some(l=>l.s==='C1'))
})

test('Incomplete property maps and invalid scales are unavailable and never assigned to adjacent atoms',t=>{
  const {viewer,fills,labels}=fixture(t)
  const reference=molecule(0)
  for(const [values,limit] of [[[.5],.5],[[1,0],0],[[1,2],Infinity],[[null,undefined],1]]){
    viewer.show({reference,properties:{values,limit,kind:'charge',unit:'e'},highlight:{reference:2}})
    assert.deepEqual(fills,['#9ba7af','#9ba7af'])
    assert.ok(labels.some(l=>l.s==='O2 · Unavailable'))
  }
  viewer.show({reference})
  assert.deepEqual(fills,['#00756f','#00756f'])
  assert.ok(!labels.some(l=>l.s.includes('Unavailable')))
})
