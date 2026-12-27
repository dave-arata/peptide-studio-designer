import * as THREE from './node_modules/three/build/three.module.js'
import {hydrophobicColor, surfaceAtoms, surfaceSettings} from './surface.js'

// Each heavy atom contributes one projected quad. Intersecting the view ray
// in camera space avoids faceted outlines, voxel grids and background jobs.
const vertexShader=`
  attribute vec4 sphere;
  attribute vec3 tint;
  uniform float probe;
  varying vec3 ray;
  varying vec3 albedo;
  varying vec4 ball;
  void main() {
    vec3 c=(modelViewMatrix*vec4(sphere.xyz,1.)).xyz;
    float r=sphere.w+probe;
    ball=vec4(c,r);
    albedo=tint;
    float nearDepth=max(.0001,-c.z-r), farDepth=max(.0001,-c.z+r);
    vec2 low=min((c.xy-r)/nearDepth,(c.xy-r)/farDepth);
    vec2 high=max((c.xy+r)/nearDepth,(c.xy+r)/farDepth);
    vec2 inverseScale=vec2(1./projectionMatrix[0][0],1./projectionMatrix[1][1]);
    vec2 slope=mix(clamp(low,-inverseScale,inverseScale),clamp(high,-inverseScale,inverseScale),position.xy*.5+.5);
    ray=vec3(slope,-1.);
    gl_Position=vec4(slope/inverseScale,c.z>r?2.:0.,1.);
  }
`

const fragmentShader=`
  varying vec3 ray;
  varying vec3 albedo;
  varying vec4 ball;
  uniform mat4 projectionMatrix;
  uniform float opacity;
  uniform vec2 haze;
  uniform vec3 backgroundColor;
  void main() {
    vec3 d=normalize(ray);
    float t=dot(ball.xyz,d);
    vec3 diff=ball.xyz-t*d;
    float disc=ball.w*ball.w-dot(diff,diff);
    if(disc<0.) discard;
    float entry=t-sqrt(disc);
    if(entry<=0.) discard;
    vec3 p=d*entry;
    vec4 ndc=projectionMatrix*vec4(p,1.);
    if(abs(ndc.z)>ndc.w) discard;
    gl_FragDepth=.5*(ndc.z/ndc.w+1.);
    vec3 n=(p-ball.xyz)/ball.w;
    vec3 light=normalize(vec3(-.45,.68,.84));
    float diffuse=max(0.,dot(light,n));
    float fill=max(0.,dot(n,normalize(vec3(.68,-.12,.45))));
    float shine=pow(max(0.,dot(n,normalize(light-d))),38.)*.085;
    vec3 lit=albedo*(.36+.64*diffuse+.23*fill)+vec3(shine);
    gl_FragColor=vec4(mix(lit,backgroundColor,smoothstep(haze.x,haze.y,-p.z)),opacity);
    #include <colorspace_fragment>
  }
`

function layer(group,model,atoms) {
  const g=new THREE.InstancedBufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
  g.setIndex([0,1,2, 0,2,3])
  const centers=new THREE.InstancedBufferAttribute(new Float32Array(atoms.ids.length*4),4)
  const tints=new THREE.InstancedBufferAttribute(new Float32Array(atoms.ids.length*3),3)
  atoms.ids.forEach((id,i)=>{
    const {x,y,z}=model.atoms[id]
    centers.setXYZW(i,x,y,z,atoms.radii[i])
  })
  g.setAttribute('sphere',centers)
  g.setAttribute('tint',tints)
  g.instanceCount=atoms.ids.length
  const uniforms={probe:{value:0},opacity:{value:1},haze:{value:new THREE.Vector2(80,180)},
    backgroundColor:{value:new THREE.Color(0xf3f7fa)}}
  // Retain only the front boundary. Overlapping atoms must not darken a
  // translucent shell. Both passes follow opaque structure geometry.
  for (const front of [false,true]) {
    const m=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,
      transparent:true,depthWrite:!front,colorWrite:front,
      depthFunc:front?THREE.EqualDepth:THREE.LessEqualDepth})
    const mesh=new THREE.Mesh(g,m)
    mesh.frustumCulled=false
    mesh.renderOrder=front?5:4
    mesh.onBeforeRender=(_,scene)=>{
      if (scene.fog) uniforms.haze.value.set(scene.fog.near,scene.fog.far)
    }
    group.add(mesh)
  }
  return {uniforms,tints}
}

export function showSurface(view,chains,elements) {
  const {model,options:o,visible}=view
  const s=surfaceSettings(o.surface)
  const selected=new Set(o.marked)
  if (o.selected>=0) selected.add(o.selected)
  const selectedKey=Array.from(selected).join(',')
  const key=s.scope==='selection'?s.scope+selectedKey:s.scope
  let cache=view.shell
  if (!s.enabled || !model || cache?.key!==key || cache.model!==model || cache.visible!==visible) {
    if (cache) {
      const [depth,color]=cache.group.children
      depth?.geometry.dispose()
      depth?.material.dispose()
      color?.material.dispose()
      cache.group.removeFromParent()
      view.shell=null
    }
    if (!s.enabled || !model) {
      view.onSurface?.(s,null)
      return
    }
    const atoms=surfaceAtoms(model,visible,s.scope,selected)
    const group=new THREE.Group()
    group.name='Molecular surface'
    const drawing=atoms.ids.length?layer(group,model,atoms):null
    view.scene.add(group)
    cache=view.shell={group,model,key,visible,atoms,drawing}
  }
  const {atoms,drawing}=cache
  cache.settings=s
  const colorKey=s.color+'|'+selectedKey+'|'+o.selected
  if (drawing) {
    const {tints,uniforms}=drawing
    uniforms.probe.value=s.probe
    uniforms.opacity.value=s.opacity
    if (cache.colorKey!==colorKey) {
      const c=new THREE.Color()
      atoms.ids.forEach((id,i)=>{
        const a=model.atoms[id],r=model.residues[a.ri]
        // Keep chemical labels visible when a site is selected. Accent only
        // the chain view when it is showing surrounding residues as well.
        const tint=s.color==='hydrophobicity'?hydrophobicColor(r.letter):
          s.color==='element'?(elements[(a.element||'').toUpperCase()]||0xa267bc):
          s.scope!=='selection'&&selected.has(a.ri)?(a.ri===o.selected?0xff8419:0x00acc5):
          chains.get(r.chain)
        c.setHex(tint)
        tints.setXYZ(i,c.r,c.g,c.b)
      })
      tints.needsUpdate=true
      cache.colorKey=colorKey
    }
  }
  view.onSurface?.(s,atoms)
}
