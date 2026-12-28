// Orthographic ray/sphere intersections in the same frame as the threshold
// surface. No graphics context or patient-space registration is required.
export function renderSites(camera,entries,{surface,through=true,plane,active}={}) {
  const {width:w,height:h,size,scale,right,up,front}=camera
  const pixels=new Uint8ClampedArray(w*h*4)
  const owner=new Uint32Array(w*h)
  const zBuffer=new Float64Array(w*h).fill(-Infinity)
  const projected=[]
  const span=Math.max(...size)
  // Annotation radius is a fraction of the field of view, never a lesion
  // measurement. Reduce clutter on large maps while retaining every centre.
  const radius=span*(entries.length>10000?.003:entries.length>1000?.005:entries.length>64?.011:.035)
  const r=radius*scale
  const tissue=(x,y)=>surface?surface.depth[Math.floor(y*surface.height/h)*surface.width+Math.floor(x*surface.width/w)]:-Infinity
  const axis=plane?.axis
  let obscured=0
  for(const entry of entries){
    const [x,y]=camera.project(entry.coord)
    if(x+r<0||x-r>w||y+r<0||y-r>h)continue
    const z=camera.depth(entry.coord)
    const point={x,y,z,r,entry,count:0,hidden:true}
    const id=projected.push(point)
    const [red,green,blue]=entry.rgb
    const left=Math.max(0,Math.floor(x-r)),top=Math.max(0,Math.floor(y-r))
    const bottom=Math.min(h,Math.ceil(y+r)),end=Math.min(w,Math.ceil(x+r))
    // Only test the finite slice rectangle. Its position is in native grid
    // fractions, like the site. Edge-on planes cover no area.
    const planeOffset=plane&&(plane.position-entry.coord[axis])*size[axis]
    for(let j=top;j<bottom;j++)for(let i=left;i<end;i++){
      const dx=i+.5-x,dy=y-j-.5
      const d=Math.sqrt(dx*dx+dy*dy)
      // A subpixel site on a pixel corner still contributes to its nearest
      // pixel. Keep its exact centre and depth for all camera calculations.
      const coverage=r<.5&&i===Math.floor(x)&&j===Math.floor(y)?1:Math.min(1,r+.5-d)
      if(coverage<=0)continue
      const nx=dx/r,ny=dy/r,nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny))
      const hit=z+nz*radius
      const gap=tissue(i+.5,j+.5)-hit
      if(gap<=0)point.hidden=false
      else if(!through)continue
      const k=j*w+i
      if(hit<zBuffer[k]||hit===zBuffer[k]&&entry!==active)continue
      if(owner[k])projected[owner[k]-1].count--
      point.count++
      owner[k]=id
      zBuffer[k]=hit
      // Key light from the upper left, small specular highlight, dark rim.
      const diffuse=Math.max(0,-.45*nx+.58*ny+.68*nz)
      const glint=Math.max(0,-.245*nx+.316*ny+.916*nz)**34
      const shade=(.33+.78*diffuse)*(.7+.3*Math.min(1,(r-d)/1.2))
      const shine=215*glint+18*nz
      let opacity=gap>0?.94-.32*Math.min(1,gap/span):1
      if(plane&&Math.abs(front[axis])>1e-8){
        const t=(planeOffset-(right[axis]*dx+up[axis]*dy)/scale)/front[axis]
        if(t>hit-z){
          let inside=true
          for(let n=0;n<3;n++)if(n!==axis){
            const coord=entry.coord[n]+((right[n]*dx+up[n]*dy)/scale+front[n]*t)/size[n]
            if(coord<0||coord>1)inside=false
          }
          if(inside)opacity*=.74
        }
      }
      const offset=4*k
      pixels[offset]=red*shade+shine
      pixels[offset+1]=green*shade+shine
      pixels[offset+2]=blue*shade+shine
      pixels[offset+3]=255*opacity*coverage
    }
    if(point.hidden)obscured++
  }
  // Use the actual frontmost fragment for picking, including intersecting
  // sites and partially exposed sites when the anatomy is opaque.
  function pick(x,y) {
    if(x<0||x>=w||y<0||y>=h)return
    return projected[owner[Math.floor(y)*w+Math.floor(x)]-1]?.entry
  }
  return {pixels,pick,points:projected.filter(p=>p.count),obscured}
}
