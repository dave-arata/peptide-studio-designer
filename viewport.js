import * as THREE from './node_modules/three/build/three.module.js'
import {measure as numericMeasure} from './model.js'
import {showSurface} from './surface-mesh.js'
import {surfaceHit} from './surface.js'

const V = THREE.Vector3
const up = new V(0, 1, 0)
const clamp = THREE.MathUtils.clamp
const point = a => new V(a.x, a.y, a.z)
const colors = [0x169d99, 0x426ed2, 0xe59b35, 0x9167cc, 0xce607c, 0x46a06b, 0x528faa, 0xad7948]
const elementColors = { C: 0x697d91, O: 0xe24d49, H: 0xf8f8fa, N: 0x446fe6, P: 0xfd8d23, S: 0xe6bf26, CL: 0x53b958, BR: 0x9e492c, F: 0x68d9aa, I: 0x8a5cc9, FE: 0xb75534, MG: 0x4cc378, ZN: 0x8392a7, CA: 0x87b246, NA: 0x9c89e2 }
const radii = { H: 1.2, C: 1.7, O: 1.52, N: 1.55, P: 1.8, S: 1.8, CL: 1.75, F: 1.47, BR: 1.85, I: 1.98 }
const secColors = { helix: 0xbc5288, sheet: 0xeaad33, coil: 0x4496af }
const accent = 0xff8419
const element = a => (a.element || 'C').toUpperCase()
const water = r => /^(HOH|DOD|WAT|H2O)$/i.test(r.name)
const side = x => Math.sign(x) * Math.pow(Math.abs(x), .51)
const residueColor = r => {
  const l = r.letter
  if (!l) return 0x8295a2
  if ('DE'.includes(l)) return 0xdc5155
  if ('KRH'.includes(l)) return 0x406fda
  if ('STNQ'.includes(l)) return 0x27aa87
  if ('FWY'.includes(l)) return 0x935bbb
  if ('CM'.includes(l)) return 0xdbac20
  if ('GP'.includes(l)) return 0xd98351
  return 0x6d99aa
}

function surface(ghost = false) {
  return new THREE.MeshPhongMaterial({
    specular: 0x30383d, shininess: 34, side: THREE.DoubleSide,
    transparent: ghost, opacity: ghost ? .25 : 1, depthWrite: !ghost,
  })
}

function dispose(group) {
  group.traverse(o => {
    if (o.isInstancedMesh) o.dispose()
    o.geometry?.dispose()
    o.material?.map?.dispose()
    o.material?.dispose()
  })
  group.clear()
}

// Split discontinuous chains at missing alpha carbons or large coordinate gaps.
function traces(model, visible) {
  const chains = new Map(), loose = []
  model.residues.forEach((r, ri) => {
    if (!visible[ri]) return
    const atom = name => r.atoms.filter(i => model.atoms[i].name.trim() === name)
      .sort((a,b) => model.atoms[b].occupancy-model.atoms[a].occupancy)[0]
    const ca = !r.hetero && atom('CA')
    if (!Number.isInteger(ca)) {
      loose.push(ri)
      return
    }
    if (!chains.has(r.chain)) chains.set(r.chain, [])
    const runs = chains.get(r.chain)
    const p = point(model.atoms[ca])
    const prev = runs.at(-1)?.at(-1)
    const gap = prev?.p.distanceTo(p)
    if (!prev || model.residues[prev.ri].segment !== r.segment || gap > 4.8 || gap < .1) runs.push([])
    const oxygen = model.atoms[atom('O')], carbon = model.atoms[atom('C')]
    runs.at(-1).push({ p, ca, ri, ss: r.ss || 'coil', co: oxygen && carbon ? point(oxygen).sub(point(carbon)) : null })
  })
  const paths = []
  for (const runs of chains.values()) {
    for (const run of runs) {
      if (run.length > 1) paths.push(run)
      else loose.push(run[0].ri)
    }
  }
  return { paths, loose }
}

// Each cross section follows the local peptide plane. Projection and sign
// matching avoid the 180-degree flips of alternating carbonyl directions.
function ribbon(path, paint, tube, ghost, quality, tubeRadius) {
  const n = path.length, last = n - 1, steps = quality ? 7 : 4, sides = quality ? 12 : 8
  const get = i => path[clamp(i, 0, last)]
  const delta = (i, k) => get(i+k).p.clone().sub(get(i-k).p)
  const points = path.map(({p,ss},i) => {
    const smooth = get(i-1).p.clone().add(get(i+1).p).multiplyScalar(.5)
    return p.clone().lerp(smooth, !i || i === last || tube ? 0 : ss === 'sheet' ? .44 : ss === 'helix' ? .11 : .15)
  })
  const curve = new THREE.CatmullRomCurve3(points)
  const axes = []
  const albedos = path.map(({ca}) => new THREE.Color(paint(ca, true)))
  for (let i = 0; i < n; ++i) {
    const tangent = delta(i, 1).normalize()
    const a = get(i).ss === 'helix' ? delta(i, 2) : get(i).co?.clone() || axes.at(-1)?.clone() || up.clone()
    a.projectOnPlane(tangent)
    if (a.lengthSq() < .001) a.set(1, 0, 0).projectOnPlane(tangent)
    if (a.lengthSq() < .001) a.set(0, 0, 1).projectOnPlane(tangent)
    if (i && a.dot(axes[i-1]) < 0) a.negate()
    axes.push(a.normalize())
  }
  // Store the end of each strand to shape a single tapered arrowhead.
  const end = []
  for (let i = last; i >= 0; --i)
    end[i] = i < last && get(i+1).ss === 'sheet' ? end[i+1] : i
  const positions = [], rgb = [], indices = [], atomIds = []
  const p = new V(), tan = new V(), a = new V(), b = new V(), v = new V(), c = new THREE.Color()
  for (let j = 0; j <= steps * last; ++j) {
    const u = j/steps, t = u/last, i = Math.floor(u), k = Math.min(i+1,last), f = u-i, m = Math.round(u)
    curve.getPoint(t, p)
    curve.getTangent(t, tan)
    a.lerpVectors(axes[i], axes[k], f).projectOnPlane(tan)
    if (a.lengthSq() < .001) a.set(Math.abs(tan.y) > .8 ? 1 : 0, Math.abs(tan.y) > .8 ? 0 : 1, 0).projectOnPlane(tan)
    a.normalize()
    b.crossVectors(tan, a).normalize()
    const shape = name => tube ? 0 : (path[i].ss === name ? 1-f : 0) + (path[k].ss === name ? f : 0)
    const strand = shape('sheet'), helix = shape('helix'), flat = strand+helix
    let w = tube ? .36 : .315 + .73*strand + .92*helix
    let h = tube ? .36 : .315 - .11*flat
    if (tube && tubeRadius) w = h = THREE.MathUtils.lerp(tubeRadius[path[i].ca],tubeRadius[path[k].ca],f)
    if (strand && path[i].ss === 'sheet') {
      const left = Math.min(last, end[i]+.5) - u
      if (left < 1.45) {
        w = left > 1.22 ? 1.05 + .65*(1.45-left)/.23 : Math.max(.28, 1.7*left/1.22)
        h = .2
      }
    }
    c.copy(albedos[i]).lerp(albedos[k], THREE.MathUtils.smoothstep(f,.3,.7))
    const start = positions.length/3
    for (let s = 0; s < sides; ++s) {
      const theta = 2*Math.PI*s/sides, x = Math.cos(theta), y = Math.sin(theta)
      v.copy(p).addScaledVector(a, w*(x+(side(x)-x)*flat)).addScaledVector(b, h*(y+(side(y)-y)*flat))
      positions.push(v.x,v.y,v.z)
      rgb.push(c.r,c.g,c.b)
      atomIds.push(path[m].ca)
      if (j) {
        const x1 = start+s, x2 = start+(s+1)%sides
        indices.push(x1-sides,x2-sides,x1, x2-sides,x2,x1)
      }
    }
  }
  const final = positions.length/3 - sides
  for (let s = 1; s < sides-1; ++s) indices.push(0,s+1,s, final,final+s,final+s+1)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const material = surface(ghost)
  material.vertexColors = true
  const mesh = new THREE.Mesh(geometry, material)
  mesh.userData.ids = atomIds
  return mesh
}

function drawAtoms(group, model, ids, paint, radius, bondWidth) {
  if (!ids.length) return
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), scale = new V(), color = new THREE.Color()
  const detail = ids.length > 15000 ? 10 : ids.length > 4000 ? 15 : 22
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, detail, Math.ceil(detail*.68)),surface(),ids.length)
  balls.userData.ids = ids
  ids.forEach((id,i) => {
    const a = model.atoms[id], r = radius(id)
    balls.setMatrixAt(i,matrix.makeScale(r,r,r).setPosition(a.x,a.y,a.z))
    balls.setColorAt(i,color.setHex(paint(id)))
  })
  group.add(balls)
  if (!bondWidth) return
  const selected = new Set(ids)
  const pairs = model.bonds.filter(([i,j]) => selected.has(i) && selected.has(j))
  if (!pairs.length) return
  const sticks = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,Math.min(detail,12),1,true),surface(),pairs.length*2)
  sticks.userData.ids = []
  let k = 0
  for (const [i,j] of pairs) {
    const from = point(model.atoms[i]), dir = point(model.atoms[j]).sub(from), len = dir.length()
    if (len < .001) continue
    rotation.setFromUnitVectors(up, dir.normalize())
    scale.set(bondWidth,len*.5,bondWidth)
    from.addScaledVector(dir, len*.25)
    for (const id of [i,j]) {
      sticks.setMatrixAt(k,matrix.compose(from,rotation,scale))
      sticks.setColorAt(k++,color.setHex(paint(id)))
      sticks.userData.ids.push(id)
      from.addScaledVector(dir, len*.5)
    }
  }
  sticks.count = k
  group.add(sticks)
}


export function chainColors(model) {
  const chains = new Set(model.residues.map(r => r.chain))
  return Object.fromEntries([...chains].map((chain,i) => [chain,'#'+colors[i%colors.length].toString(16).padStart(6,'0')]))
}

export function measure(model,ids) {
  if (!model || ids.length < 2 || ids.length > 4) return ''
  try {
    const value = numericMeasure(model,ids)
    return ids.length === 2 ? value.toFixed(2)+' Å' : value.toFixed(1)+'°'
  } catch {
    return 'Undefined'
  }
}

function distanceMark(group, points, text) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  const line = new THREE.Line(geometry,new THREE.LineDashedMaterial({color:0x263c57, dashSize:.36, gapSize:.14, depthTest:false, transparent:true}))
  line.computeLineDistances()
  line.renderOrder = 10
  group.add(line)
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 88
  const g = canvas.getContext('2d')
  g.fillStyle = '#173049'
  g.beginPath()
  g.roundRect(0,0,320,88,20)
  g.fill()
  g.fillStyle = '#ffffff'
  g.font = 'bold 45px Segoe UI, sans-serif'
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  g.fillText(text,160,43,292)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const label = new THREE.Sprite(new THREE.SpriteMaterial({map, depthTest:false, sizeAttenuation:false, fog:false}))
  label.position.copy(points[Math.floor((points.length-1)/2)]).lerp(points[Math.floor(points.length/2)],.5)
  label.center.set(.5,-.16)
  label.renderOrder = 11
  group.add(label)
}

function layerLabel(group,box,text,tint) {
  if (!text || box.isEmpty() || !globalThis.document?.createElement) return
  const canvas=document.createElement('canvas')
  canvas.width=512
  canvas.height=68
  const g=canvas.getContext('2d')
  g.fillStyle='#14343f'
  g.beginPath()
  g.roundRect(0,0,512,68,12)
  g.fill()
  g.fillStyle=tint||'#75dcca'
  g.fillRect(14,12,12,44)
  g.fillStyle='#fff'
  g.font='600 32px Segoe UI, sans-serif'
  g.textBaseline='middle'
  g.fillText(text,41,34,453)
  const map=new THREE.CanvasTexture(canvas)
  map.colorSpace=THREE.SRGBColorSpace
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map,depthTest:false,sizeAttenuation:false,fog:false}))
  box.getCenter(sprite.position)
  sprite.position.y=box.max.y
  sprite.center.set(.5,-.12)
  sprite.renderOrder=11
  group.add(sprite)
}

// Named sets may contain a fraction of one residue. A trace without a CA
// or a single point falls back to sticks using only the included atoms.
function drawLayer(group,layer,model,ids) {
  if(!ids.length)return
  const tint=layer.color?parseInt(layer.color.slice(1),16):null
  const paint=id=>tint??elementColors[element(model.atoms[id])]??0xa267bc
  const spheres=layer.style==='spheres'
  if(layer.style==='cartoon'||layer.style==='backbone'){
    const visible=model.residues.map(()=>false)
    for(const id of ids){
      const a=model.atoms[id]
      if(a.name.trim()==='CA')visible[a.ri]=true
    }
    const {paths}=traces(model,visible)
    const drawn=new Set()
    for(const path of paths){
      group.add(ribbon(path,paint,layer.style==='backbone',false,ids.length<90000))
      for(const site of path)drawn.add(site.ri)
    }
    ids=ids.filter(i=>!drawn.has(model.atoms[i].ri))
  }
  drawAtoms(group,model,ids,paint,id=>(radii[element(model.atoms[id])]||1.6)*(spheres?1.01:.21),spheres?0:.183)
}

const defaults = {
  style: 'cartoon', color: 'chain', mode: 'orbit', selected: -1, atom: -1,
  hidden: [], water: false, ligands: true, ghost: null, distance: [], speed: 1, highlight: [], marked: [],
}
const same = (a,b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v,i) => v === b[i]))
const vectorOK = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)

export class Viewport {
  constructor(element, {pick, hover, empty} = {}) {
    this.host = element
    this.onPick = pick
    this.onEmpty = empty
    this.onHover = hover
    this.options = {...defaults}
    this.renderer = new THREE.WebGLRenderer({antialias:true, alpha:false, powerPreference:'high-performance'})
    this.canvas = this.renderer.domElement
    this.canvas.tabIndex = 0
    this.canvas.setAttribute('aria-label','Molecular structure. Drag to rotate, right drag to pan, wheel to zoom. Press F to focus the selection.'+
      (empty?' Click empty space to clear the selection. Press Ctrl+A to select all sites.':''))
    Object.assign(this.canvas.style,{display:'block', width:'100%',height:'100%',touchAction:'none',outline:'none',cursor:'grab'})
    element.append(this.canvas)
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xf3f7fa)
    this.scene.fog = new THREE.Fog(0xf3f7fa,80,180)
    this.camera = new THREE.PerspectiveCamera(32,1,.1,3000)
    this.camera.rotation.order = 'YXZ'
    this.center = new V()
    this.target = new V()
    this.radius = 20
    this.distance = 85
    this.yaw = 0
    this.pitch = 0
    this.reposition()
    this.scene.add(this.camera,new THREE.HemisphereLight(0xfaffff,0xd7e0ed,1.28))
    for (const [x,y,z,col,power] of [[-4,6,5,0xfffaf0,1.88], [4,0,3,0xeaf4ff,.68], [3,3,-5,0xf4fcff,1.3]]) {
      const light = new THREE.DirectionalLight(col,power)
      light.position.set(x,y,z)
      this.camera.add(light,light.target)
    }
    this.base = new THREE.Group()
    this.selection = new THREE.Group()
    this.reference = new THREE.Group()
    this.marks = new THREE.Group()
    this.overlays = new THREE.Group()
    this.layerLabels = new THREE.Group()
    this.scene.add(this.base,this.reference,this.selection,this.marks,this.overlays,this.layerLabels)
    this.keys = new Set()
    this.ray = new THREE.Raycaster()
    this.tick = this.tick.bind(this)
    this.scheduleResize = () => {
      if(this.resizeFrame)return
      this.resizeFrame=requestAnimationFrame(()=>{
        this.resizeFrame=0
        this.resize()
      })
    }
    this.observe = new ResizeObserver(this.scheduleResize)
    this.observe.observe(this.host)
    this.events = new AbortController()
    this.bind()
    this.resize()
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    // Keep supersampling affordable on high-DPI and multi-monitor displays.
    const ratio=Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(5000000/(w*h)))
    if(w===this.lastWidth&&h===this.lastHeight&&ratio===this.lastRatio)return
    this.lastWidth=w;this.lastHeight=h;this.lastRatio=ratio
    if(this.renderer.getPixelRatio?.()!==ratio)this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w,h,false)
    this.camera.aspect = w/h
    this.camera.updateProjectionMatrix()
    if (this.autoFit && this.model) this.fit()
    // setSize clears the drawing buffer. Redraw in this resize frame so a
    // throttled background window never waits on another frame to refill it.
    if(this.model)this.render()
    else this.request()
  }

  setModel(model,options = {}) {
    this.options = {...defaults, ...options}
    this.release()
    this.model = model
    this.rebuild()
    this.fit()
  }

  update(options = {}) {
    const prev = this.options
    this.options = {...prev,...options}
    const changed = keys => keys.some(key => !same(prev[key],this.options[key]))
    if (changed(['mode'])) {
      this.release()
      if (this.options.mode === 'orbit') this.orientOrbit()
    }
    const layerChange=prev.layers?.base!==this.options.layers?.base||prev.layers?.items!==this.options.layers?.items
    if (layerChange||changed(['hidden','style','water','ligands','color','highlight','isolate','residueColors','tubeScale'])) this.rebuild()
    else {
      if (changed(['ghost'])) this.drawReference()
      if (changed(['selected','atom','distance','marked'])||prev.layers?.selected!==this.options.layers?.selected) this.drawSelection()
      if (changed(['surface','selected','marked'])) {
        showSurface(this,this.surfaceChains,elementColors)
        if (this.autoFit && (prev.surface?.enabled!==this.options.surface?.enabled ||
            prev.surface?.probe!==this.options.surface?.probe)) this.fit()
      }
    }
    this.request()
  }

  rebuild(keepReference=false) {
    dispose(this.base)
    dispose(this.selection)
    if (!keepReference) dispose(this.reference)
    if(this.overlays)dispose(this.overlays)
    if(this.layerLabels)dispose(this.layerLabels)
    dispose(this.marks)
    this.box = new THREE.Box3()
    const {model,options:o} = this
    if (!model) { showSurface(this,null,elementColors);return }
    const chains = new Map(), highlight = new Set(o.highlight)
    const hidden = new Set(o.hidden)
    const isolate=o.isolate?new Set(o.isolate):null
    const base=o.layers?.base, style=base?.style||o.style
    const tint=base?.color?parseInt(base.color.slice(1),16):null
    this.visible = model.residues.map((r,i) => {
      if (!chains.has(r.chain)) chains.set(r.chain,colors[chains.size % colors.length])
      if (isolate && !isolate.has(i) || base?.visible===false || base?.included===false) return false
      return !hidden.has(r.chain) && (water(r) ? o.water : !r.hetero || o.ligands)
    })
    const paint = (id, band=false) => {
      const a = model.atoms[id], r = model.residues[a.ri], e = element(a)
      if (band && o.tubeScale) return o.tubeScale.colors[id]
      if (highlight.has(a.ri)) return 0xc74288
      if (o.trajectory && o.residueColors) return o.residueColors[a.ri]
      if (tint!==null) return tint
      if (o.color === 'element' || (!band && (e !== 'C' || water(r)))) return elementColors[e] || 0xa267bc
      if (r.hetero) return 0xbb55a2
      if (o.color === 'residue') return residueColor(r)
      if (o.color === 'secondary') return secColors[r.ss] ?? secColors.coil
      return chains.get(r.chain)
    }
    const ids = []
    model.atoms.forEach((atom,i) => {
      if (!this.visible[atom.ri]||model.hiddenAtoms?.has(i)) return
      ids.push(i)
      this.box.expandByPoint(atom)
    })
    if(base?.label)layerLabel(this.layerLabels,this.box,base.name,base.color)
    if (style === 'sticks' || style === 'spheres') {
      const spheres = style === 'spheres'
      drawAtoms(this.base,model,ids,paint,id => (radii[element(model.atoms[id])] || 1.6) * (spheres ? 1 : .151), spheres ? 0 : .148)
    } else {
      const {paths,loose} = traces(model,this.visible)
      for (const path of paths) {
        this.base.add(ribbon(path,paint,style === 'backbone',false,ids.length < 90000,o.tubeScale?.radii))
      }
      drawAtoms(this.base,model,loose.flatMap(ri => model.residues[ri].atoms),paint,
        id => (radii[element(model.atoms[id])] || 1.6)*.215,.17)
    }
    this.surfaceChains=chains
    showSurface(this,chains,elementColors)
    if (!keepReference) this.drawReference()
    this.visibleAtoms=o.layers?new Set(ids):null
    for(const layer of o.layers?.items||[]){
      const m=layer.model||model
      const box=new THREE.Box3()
      const indices=layer.indices.filter(i=>{
        const a=m.atoms[i]
        if(!a||m.hiddenAtoms?.has(i))return false
        if(!layer.model){
          if(isolate&&!isolate.has(a.ri))return false
          this.visibleAtoms.add(i)
          this.visible[a.ri]=true
        }
        box.expandByPoint(a)
        return true
      })
      // Other entries have independent numbering. Never send their atom
      // indices to the active entry's mutation, selection or measurement UI.
      drawLayer(layer.model?this.overlays:this.base,layer,m,indices)
      this.box.union(box)
      if(layer.label)layerLabel(this.layerLabels,box,layer.name,layer.color)
    }
    for(const label of o.layers?.labels||[]){
      layerLabel(this.layerLabels,new THREE.Box3().setFromPoints(label.points),label.text,label.color)
    }
    this.box.getCenter(this.center)
    this.radius = Math.max(4,this.box.getBoundingSphere(new THREE.Sphere()).radius)
    this.drawSelection()
    this.request()
  }

  drawReference() {
    dispose(this.reference)
    const model = this.options.ghost
    if (!model || !this.model) return
    if (this.options.trajectory) {
      const {style}=this.options, paint=()=>0xd47a28
      if (style==='spheres' || style==='sticks') {
        const spheres=style==='spheres'
        drawAtoms(this.reference,model,model.atoms.flatMap((a,i)=>this.visible[a.ri]&&!model.hiddenAtoms?.has(i)?[i]:[]),paint,
          id=>(radii[element(model.atoms[id])]||1.6)*(spheres?1:.15),spheres?0:.12)
      } else {
        const {paths,loose}=traces(model,this.visible)
        for (const path of paths) this.reference.add(ribbon(path,paint,style==='backbone',true,false))
        drawAtoms(this.reference,model,loose.flatMap(i=>model.residues[i].atoms),paint,()=>.31,.13)
      }
      for (const obj of this.reference.children) {
        obj.material.transparent=true
        obj.material.opacity=.42
        obj.material.depthWrite=false
      }
      return
    }
    const hidden = new Set(this.options.hidden)
    const {paths} = traces(model,model.residues.map((r,i) => this.visible[i] && !r.hetero && !hidden.has(r.chain)))
    for (const path of paths) this.reference.add(ribbon(path, () => 0x657b96, false, true, false))
    const changed = model.residues.flatMap((r,i) => {
      if (!this.visible[i] || hidden.has(r.chain) || r.hetero) return []
      const next=this.model.residues[i]
      if (r.name!==next?.name || r.rotamer!==next.rotamer || r.chi1!==next.chi1) return r.atoms
      return []
    })
    if (changed.length) {
      const original = new THREE.Group()
      drawAtoms(original,model,changed,() => 0x586e88,() => .32,.14)
      for (const obj of original.children) {
        obj.material.transparent = true
        obj.material.opacity = .42
        obj.material.depthWrite = false
      }
      this.reference.add(original)
    }
  }

  drawSelection() {
    dispose(this.selection)
    dispose(this.marks)
    const {model,options:o} = this
    if (!model) return
    const shown=id=>this.visible[model.atoms[id]?.ri]&&(!this.visibleAtoms||this.visibleAtoms.has(id))
    const marked = o.distance.filter(shown)
    const sites = o.marked.length ? o.marked : [o.selected]
    const active = new Set(marked)
    if (shown(o.atom)) active.add(o.atom)
    // An open query can highlight several atoms. Keep this outside project state.
    if(this.compoundMatch?.model===model){
      for(const id of this.compoundMatch.atoms)if(shown(id))active.add(id)
    }
    const chosen=o.layers?.selected||sites.flatMap(i=>this.visible[i]?model.residues[i].atoms:[])
    const ids = [...new Set([...chosen.filter(shown), ...active])]
    const style=o.layers?.base?.style||o.style
    const paint = id => active.has(id) ? 0xff5e09 : model.atoms[id].ri===o.selected ? (o.selectionTint??accent) : 0x00acc5
    drawAtoms(this.selection,model,ids,paint,id => {
      const r = radii[element(model.atoms[id])] || 1.6
      if (style === 'spheres') return r + (active.has(id) ? .17 : .05)
      return active.has(id) ? .61 : r*.255
    },style === 'spheres' ? 0 : .2)
    if (marked.length >= 2 && marked.length === o.distance.length) distanceMark(this.marks,marked.map(i => point(model.atoms[i])),measure(model,marked))
  }

  getCamera() {
    return {target:this.target.toArray(), yaw:this.yaw, pitch:this.pitch, distance:this.distance}
  }

  // Keep the search grid and candidate poses out of picking and project edits.
  dockOverlay({grid,sphere,record,reference,cloud,lines=[],backbone=[]}) {
    if(!this.guides) {
      this.guides=new THREE.Group()
      this.scene.add(this.guides)
    }
    dispose(this.guides)
    if(sphere){
      const {center,radius}=sphere
      const guide=new THREE.Group()
      guide.position.fromArray(center)
      const color=0x007b87
      const points=Array.from({length:96},(_,i)=>{
        const angle=2*Math.PI*i/96
        return new V(radius*Math.cos(angle),radius*Math.sin(angle),0)
      })
      for(const [x,y] of [[0,0],[Math.PI/2,0],[0,Math.PI/2]]){
        const ring=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({color,transparent:true,opacity:.85,depthWrite:false}))
        ring.rotation.set(x,y,0)
        guide.add(ring)
      }
      const axes=[new V(1,0,0),new V(0,1,0),new V(0,0,1)]
      const arm=Math.min(.4,radius*.25)
      const cross=axes.flatMap(axis=>[axis.clone().multiplyScalar(-arm),axis.multiplyScalar(arm)])
      guide.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cross),
        new THREE.LineBasicMaterial({color,transparent:true,depthTest:false,depthWrite:false})))
      guide.add(new THREE.Mesh(new THREE.SphereGeometry(radius,48,24),
        new THREE.MeshBasicMaterial({color,transparent:true,opacity:.07,depthWrite:false})))
      this.guides.add(guide)
    }
    if(grid) {
      const cube=new THREE.BoxGeometry(...grid.size)
      const border=new THREE.LineSegments(new THREE.EdgesGeometry(cube),
        new THREE.LineBasicMaterial({color:0x126698,transparent:true,opacity:.78,depthTest:false,fog:false}))
      border.position.fromArray(grid.center)
      border.renderOrder=2
      this.guides.add(border)
      cube.dispose()
    }
    if(cloud?.length) {
      const points=new THREE.BufferGeometry().setFromPoints(cloud.map(v=>new V(...v)))
      this.guides.add(new THREE.Points(points,new THREE.PointsMaterial({
        size:.72,color:0x078683,transparent:true,opacity:.55,depthWrite:false})))
    }
    for(const r of [reference,record]) {
      if(!r)continue
      const ghost=r===reference
      const ids=r.atoms.map((_,i)=>i).filter(i=>!['H','D'].includes(r.atoms[i].element))
      drawAtoms(this.guides,r,ids,i=>ghost?0x8b95a8:r.atoms[i].element==='C'?0xe79117:
        elementColors[r.atoms[i].element]||0x995bb5,()=>ghost?.19:.38,ghost?.09:.2)
    }
    if(backbone.length){
      // Keep transformed comparison coordinates out of the editable atom list.
      const atoms=backbone.flatMap(({a,b})=>[a,b])
      const bonds=backbone.map((_,i)=>[i*2,i*2+1])
      drawAtoms(this.guides,{atoms,bonds},atoms.map((_,i)=>i),()=>0xe58b19,()=>.18,.145)
    }
    for(const polar of [false,true]){
      const positions=lines.filter(l=>!!l.polar===polar).flatMap(l=>[point(l.a),point(l.b)])
      if(!positions.length)continue
      const material=new THREE.LineDashedMaterial({color:polar?0x117870:0x7e6b57,dashSize:.23,gapSize:.15})
      const connectors=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(positions),material)
      this.guides.add(connectors.computeLineDistances())
    }
    this.request()
  }
  fitGrid(grid) {
    const span=Math.max(grid.size[0]/Math.max(.3,this.camera.aspect),grid.size[1])
    this.setCamera({target:grid.center,yaw:0,pitch:0,distance:Math.max(12,grid.size[2]/2+
      span*.58/Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2)))})
  }

  setCamera(saved) {
    if (!saved || !vectorOK(saved.target) || ![saved.yaw,saved.pitch,saved.distance].every(Number.isFinite)) return this.fit()
    this.autoFit = false
    this.target.fromArray(saved.target)
    this.yaw = saved.yaw
    this.pitch = clamp(saved.pitch,-1.565,1.565)
    this.distance = clamp(saved.distance,.5,100000)
    this.reposition()
    this.request()
  }

  fit() {
    this.autoFit = true
    this.roll = 0
    this.yaw = this.pitch = 0
    this.target.copy(this.center)
    const half = (this.box || new THREE.Box3()).getSize(new V()).multiplyScalar(.5)
    // Fit near and far atoms individually to keep sparse or elongated molecules legible.
    const slope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))
    const d = this.shell?.drawing ? 2+this.shell.settings.probe : this.options.style === 'spheres' ? 2 : 1.2
    let dist = 0
    if(this.options.layers)dist=half.z+Math.max((half.x+2)/this.camera.aspect,half.y+2)*1.08/slope
    if (this.model) for (const a of this.model.atoms) {
      if (!this.visible[a.ri]) continue
      const height = Math.max((Math.abs(a.x-this.center.x)+d)/this.camera.aspect, Math.abs(a.y-this.center.y)+d)
      dist = Math.max(dist, a.z-this.center.z + height*1.115/slope)
    }
    this.distance = Math.max(14,half.z+6,dist)
    this.reposition()
    this.request()
  }

  focus(ri,region) {
    const sites = region ?? (ri!==undefined ? [ri] : this.options.marked.length ? this.options.marked : [this.options.selected])
    const atoms = (region==null&&ri==null&&this.options.layers?.selected || sites.flatMap(i=>this.model&&this.visible[i]?this.model.residues[i].atoms:[]))
      .filter(i=>!this.visibleAtoms||this.visibleAtoms.has(i))
    if (!atoms.length) return this.fit()
    this.autoFit = false
    this.target.set(0,0,0)
    for (const id of atoms) this.target.add(this.model.atoms[id])
    this.target.divideScalar(atoms.length)
    let size = 0
    for (const id of atoms) size = Math.max(size,this.target.distanceTo(this.model.atoms[id]))
    this.distance = Math.max(29, (size+2)*4.5)/Math.min(1,this.camera.aspect)
    this.reposition()
    this.request()
  }

  reposition() {
    this.camera.rotation.set(this.pitch,this.yaw,0,'YXZ')
    if(this.roll)this.camera.rotateZ(this.roll)
    this.camera.position.set(0,0,this.distance).applyQuaternion(this.camera.quaternion).add(this.target)
  }

  render() {
    const {camera,radius} = this
    const dist = this.center.distanceTo(camera.position)
    camera.far = Math.max(100,dist + radius*1.4+10)
    camera.near = Math.max(.04, (dist-radius-5)*.4)
    const {near=0,far=0}=this.options.layers||{}
    if((near||far)&&!this.box.isEmpty()){
      const direction=camera.getWorldDirection(new V())
      const depth=direction.dot(this.center.clone().sub(camera.position))
      const half=this.box.getSize(new V()).multiplyScalar(.5)
      const span=Math.abs(direction.x)*half.x+Math.abs(direction.y)*half.y+Math.abs(direction.z)*half.z+2
      if(near)camera.near=Math.max(camera.near,depth+span*(near/50-1))
      if(far)camera.far=Math.max(camera.near+.02,depth+span*(1-far/50))
      camera.far=Math.max(camera.far,camera.near+.02)
    }
    camera.updateProjectionMatrix()
    this.scene.fog.near = Math.max(6,dist - radius*.35)
    this.scene.fog.far = this.scene.fog.near + Math.max(26,radius*2.35)
    for(const sprite of this.layerLabels?.children||[]){
      const h=12/Math.max(100,this.host.clientHeight)
      sprite.scale.set(h*512/68,h,1)
    }
    for (const mark of this.marks.children) if (mark.isSprite) {
      const h = 13.5 / Math.max(100,this.host.clientHeight)
      mark.scale.set(h*320/88,h,1)
    }
    this.renderer.render(this.scene,camera)
  }

  snapshot(longEdge) {
    const capture=()=>{
      this.render()
      return this.canvas.toDataURL('image/png')
    }
    if(!longEdge)return capture()
    if(![2048,3072,4096].includes(longEdge))throw Error('Choose a supported PNG resolution.')
    const {renderer,canvas}=this, size=renderer.getSize(new THREE.Vector2()), ratio=renderer.getPixelRatio()
    const scale=longEdge/Math.max(size.x,size.y)
    const w=Math.round(size.x*scale), h=Math.round(size.y*scale)
    try{
      renderer.setDrawingBufferSize(w,h,1)
      if(canvas.width!==w||canvas.height!==h||renderer.getContext().drawingBufferWidth!==w||renderer.getContext().drawingBufferHeight!==h)
        throw Error('The graphics device cannot render this size. Choose a smaller image.')
      return capture()
    }finally{
      renderer.setDrawingBufferSize(size.x,size.y,ratio)
      this.render()
    }
  }

  request() {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick)
  }

  tick(now) {
    this.frame = null
    const dt = Math.min(.06,(now-(this.lastFrame || now))/1000)
    this.lastFrame = now
    if (this.keys.size && this.options.mode === 'fly' && this.hasFocus()) {
      // Keep physical keys independent so releasing W never cancels a held ↑.
      const pressed = (code,alias) => Number(this.keys.has(code)||this.keys.has(alias))
      const delta = new V(
        pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft'),0,
        pressed('KeyS','ArrowDown')-pressed('KeyW','ArrowUp')
      ).applyQuaternion(this.camera.quaternion)
      delta.y += pressed('Space') - +(this.down && now >= this.down)
      if (delta.lengthSq()) {
        this.autoFit = false
        delta.normalize().multiplyScalar(dt * this.speed())
        this.target.add(delta)
        this.reposition()
      }
      this.request()
    }
    this.render()
    const pointer = this.pointer
    if (pointer && !this.drag) {
      this.pointer = null
      this.onHover?.(this.hit(...pointer),...pointer)
    }
  }

  speed() {
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    return (boost ? 70 : 15) * clamp(+this.options.speed || 1,.05,20)
  }

  hit(x,y) {
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return -1
    const xy = new THREE.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2)
    this.camera.updateMatrixWorld()
    this.ray.setFromCamera(xy,this.camera)
    const cosine=this.camera.getWorldDirection(new V()).dot(this.ray.ray.direction)
    this.ray.near=this.camera.near/cosine
    this.ray.far=this.camera.far/cosine
    const first = this.ray.intersectObjects([this.base,this.selection],true)[0]
    if (this.shell?.settings.pick && this.shell.drawing) {
      const id=surfaceHit(this.ray.ray,this.model,this.shell.atoms,this.shell.settings.probe,
        this.camera.near/cosine,Math.min(first?.distance??Infinity,this.camera.far/cosine))
      if (id>=0) return id
    }
    return first ? first.object.userData.ids[first.instanceId ?? first.face.a] : -1
  }

  look(dx,dy) {
    this.autoFit = false
    if (this.options.mode === 'fly') {
      // Rotate in place rather than swinging the camera around the model.
      this.yaw -= dx*.0035
      this.pitch = clamp(this.pitch-dy*.0035,-1.565,1.565)
      this.camera.rotation.set(this.pitch,this.yaw,0,'YXZ')
      this.target.set(0,0,-this.distance).applyQuaternion(this.camera.quaternion).add(this.camera.position)
    } else {
      this.yaw -= dx*.007
      this.pitch = clamp(this.pitch-dy*.007,-1.565,1.565)
    }
    this.reposition()
  }

  pan(dx,dy) {
    this.autoFit = false
    const s = 2*this.distance*Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))/this.host.clientHeight
    this.target.add(new V(-dx*s,dy*s,0).applyQuaternion(this.camera.quaternion))
    this.reposition()
  }

  orientOrbit() {
    const forward = this.camera.getWorldDirection(new V())
    const projection = this.center.clone().sub(this.camera.position).dot(forward)
    this.distance = Math.max(3, projection)
    this.target.copy(this.camera.position).addScaledVector(forward,this.distance)
  }

  release() {
    if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) this.canvas.releasePointerCapture(this.drag.id)
    this.pointer = this.drag = null
    this.down = 0
    this.keys.clear()
    this.canvas.style.cursor = this.options.mode === 'fly' ? 'crosshair' : 'grab'
    this.onHover?.(-1,0,0)
  }

  hasFocus() {
    return document.hasFocus() && (document.activeElement === this.host || document.activeElement === this.canvas)
  }

  bind() {
    const on = (node,name,handler,opts) => node.addEventListener(name,handler,{...opts,signal:this.events.signal})
    const canvas = this.canvas
    on(canvas,'contextmenu',e => e.preventDefault())
    on(canvas,'pointerdown',e => {
      if (this.drag || e.button > 2) return
      e.preventDefault()
      canvas.focus({preventScroll:true})
      canvas.setPointerCapture(e.pointerId)
      this.drag = {id:e.pointerId, x:e.clientX, y:e.clientY, pan:e.button !== 0, moved:false}
      canvas.style.cursor = e.button ? 'move' : 'grabbing'
      this.pointer = null
      this.onHover?.(-1,0,0)
    })
    on(canvas,'pointermove',e => {
      const d = this.drag
      if (d) {
        if (e.pointerId !== d.id) return
        const dx = e.clientX-d.x, dy = e.clientY-d.y
        if (!d.moved && Math.abs(dx)+Math.abs(dy) < 3) return
        d.moved = true
        d.x = e.clientX
        d.y = e.clientY
        if (d.pan) this.pan(dx,dy)
        else this.look(dx,dy)
      } else if (this.onHover) this.pointer = [e.clientX,e.clientY]
      this.request()
    })
    on(canvas,'pointerup',e => {
      const d = this.drag
      if (!d || e.pointerId !== d.id) return
      this.drag = null
      canvas.style.cursor = this.options.mode === 'fly' ? 'crosshair' : 'grab'
      if (!d.moved && !d.pan && e.button===0 && Math.abs(e.clientX-d.x)+Math.abs(e.clientY-d.y)<3) {
        const id = this.hit(e.clientX,e.clientY)
        if (id >= 0) this.onPick?.(id,e)
        else this.onEmpty?.(e)
      }
      if (!d.moved && d.pan && e.button===2) this.onContext?.(this.hit(e.clientX,e.clientY),e)
    })
    on(canvas,'dblclick',e => {
      const id = this.hit(e.clientX,e.clientY)
      if (id >= 0) this.focus(this.model.atoms[id].ri)
    })
    on(canvas,'pointercancel',() => this.release())
    on(canvas,'lostpointercapture',() => { if (this.drag) this.release() })
    on(canvas,'pointerleave',() => {
      this.pointer = null
      this.onHover?.(-1,0,0)
    })
    on(canvas,'wheel',e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      this.pointer = null
      this.onHover?.(-1,0,0)
      this.autoFit = false
      const amount = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 500 : 1), -350,350)
      if (this.options.mode === 'fly')
        this.target.add(new V(0,0,amount*.0018*this.speed()).applyQuaternion(this.camera.quaternion))
      else this.distance = clamp(this.distance*Math.exp(amount*.00145),.55,Math.max(10000,this.radius*20))
      this.reposition()
      this.request()
    },{passive:false})
    on(this.host,'keydown',e => {
      if (!this.hasFocus() || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey) return
      if (e.code === 'Escape') {
        this.release()
        return
      }
      // In flight, descending and moving forward must never close a project.
      // A quick Ctrl+S can still save before descent starts.
      // Leave Ctrl+A to the workspace. Plain A still strafes in flight.
      const arrow=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)
      const flying=this.options.mode==='fly' && (arrow||['KeyW','KeyD','Space','ShiftLeft','ShiftRight'].includes(e.code))
      const backing=this.options.mode==='fly' && e.code==='KeyS' &&
        (this.keys.has('KeyS') || (this.down && performance.now()>=this.down))
      if (e.ctrlKey && !e.code.startsWith('Control') && !flying && !backing) {
        this.down = 0
        return
      }
      if (e.code === 'KeyF') {
        if (!e.repeat) this.focus()
        e.preventDefault()
        return
      }
      if (this.options.mode !== 'fly' || (!arrow&&!['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','ShiftRight','ControlLeft','ControlRight'].includes(e.code))) return
      if (e.code.startsWith('Control')) {
        if (!e.repeat) this.down = performance.now()+110
      } else if (!e.code.startsWith('Shift')) e.preventDefault()
      // Refocusing the canvas while a key is held is not a new movement.
      if (e.repeat) return
      this.keys.add(e.code)
      this.request()
    })
    // The document gets first refusal on Escape for previews and measurements.
    on(window,'keydown',e => {
      if (e.code==='Escape' && !e.repeat && !e.isComposing && !e.defaultPrevented &&
          e.target===document.activeElement && this.hasFocus()) e.target.blur()
    })
    on(window,'keyup',e => {
      this.keys.delete(e.code)
      if (!this.keys.has('ControlLeft') && !this.keys.has('ControlRight')) this.down = 0
    })
    on(this.host,'focusout',e => {
      // Mouse-look moves focus from the viewport to its canvas during flight.
      if (e.relatedTarget!==canvas && e.relatedTarget!==this.host) this.release()
    })
    on(window,'blur',() => this.release())
    on(document,'visibilitychange',() => this.release())
    if (this.scheduleResize) on(window,'resize',this.scheduleResize)
    on(canvas,'webglcontextrestored',() => this.request())
  }

  dispose() {
    this.release()
    this.events.abort()
    this.observe.disconnect()
    if(this.resizeFrame)cancelAnimationFrame(this.resizeFrame)
    if (this.frame) cancelAnimationFrame(this.frame)
    for (const group of [this.selection,this.base,this.reference,this.marks,this.overlays,this.layerLabels]) dispose(group)
    if(this.guides)dispose(this.guides)
    if(this.shell) {
      dispose(this.shell.group)
      this.shell.group.removeFromParent()
      this.shell=null
    }
    this.renderer.dispose()
    this.canvas.remove()
  }
}
