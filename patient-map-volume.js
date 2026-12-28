// Native NIfTI voxel order throughout (x fastest). Coordinates supplied by the
// investigator always refer to the original voxel centres. A separate review
// gates projection of markers across scans without resampling the raw slices.
import {niftiFrame} from './patient-registration.js'
const limit=192*1024*1024
const voxelLimit=128*1024*1024
const tooLarge='Choose a volume of up to 192 MiB after decompression.'
const invalid='Choose a single 3D NIfTI-1 volume (.nii or .nii.gz).'

export async function loadPatientScan(file) {
  if(file.size>limit)throw Error(tooLarge)
  if(!/\.gz$/i.test(file.name))return parsePatientScan(await file.arrayBuffer())
  const reader=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks=[]
  let total=0
  try {
    for(;;) {
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>limit)throw Error(tooLarge)
      chunks.push(value)
    }
  } catch(error) {
    await reader.cancel().catch(()=>{})
    throw Error(total>limit?tooLarge:'Could not decompress the scan.',{cause:error})
  }
  return parsePatientScan(await new Blob(chunks).arrayBuffer())
}

const types={
  2:['getUint8',1],4:['getInt16',2],8:['getInt32',4],16:['getFloat32',4],
  64:['getFloat64',8],256:['getInt8',1],512:['getUint16',2],768:['getUint32',4],
}

export function parsePatientScan(buffer) {
  const h=new DataView(buffer)
  if(h.byteLength>limit)throw Error(tooLarge)
  if(h.byteLength<352||h.getUint32(344)!==0x6e2b3100)throw Error(invalid)
  const little=h.getInt32(0,true)===348
  if(h.getInt32(0,little)!==348)throw Error(invalid)
  const int=i=>h.getInt16(i,little),float=i=>h.getFloat32(i,little)
  const rank=int(40)
  if(rank<3||rank>7)throw Error(invalid)
  for(let d=4;d<=rank;d++)if(int(40+2*d)!==1)throw Error(invalid)
  const dims=[int(42),int(44),int(46)]
  const spacing=[float(80),float(84),float(88)]
  if(!validGrid(dims,spacing))throw Error('Check voxel spacing and dimensions (2–2048 per axis).')
  const [getter,stride]=types[int(70)]||[]
  if(!stride||int(72)!==stride*8)throw Error('Choose a scalar integer or floating-point scan.')
  const start=float(108),count=dims[0]*dims[1]*dims[2]
  if(count>voxelLimit)throw Error('The preview supports up to 128 Mi voxels.')
  if(!Number.isInteger(start)||start<352||start+stride*count>h.byteLength)
    throw Error('Incomplete or invalid NIfTI voxel data.')
  const slope=float(112),intercept=slope?float(116):0
  if(!Number.isFinite(slope)||!Number.isFinite(intercept))throw Error('Invalid intensity scaling.')
  // Preserve the full voxel grid for slices. Linear windowing removes the
  // offset and slope magnitude. A negative slope reverses the grayscale.
  const read=h[getter].bind(h)
  let lo=Infinity,hi=-Infinity
  for(let i=0;i<count;i++){
    const v=read(start+stride*i,little)
    if(!Number.isFinite(v))throw Error('The scan contains non-finite intensities.')
    if(v<lo)lo=v
    if(v>hi)hi=v
  }
  if(!(hi>lo)||!Number.isFinite(hi-lo))throw Error('No usable scan contrast.')
  const data=new Uint8Array(count)
  for(let i=0;i<count;i++){
    const v=Math.round((read(start+stride*i,little)-lo)/(hi-lo)*255)
    data[i]=slope<0?255-v:v
  }
  const frame=niftiFrame(h,little,spacing)
  return frame?{dims,spacing,data,frame}:{dims,spacing,data}
}

function validGrid(dims,spacing) {
  return Array.isArray(dims)&&dims.length===3&&dims.every(d=>Number.isInteger(d)&&d>=2&&d<=2048)&&
    Array.isArray(spacing)&&spacing.length===3&&spacing.every(n=>Number.isFinite(n)&&n>0)&&
    Math.max(...spacing)/Math.min(...spacing)<1e4
}
export function validScan(scan) {
  return validGrid(scan?.dims,scan?.spacing)&&scan.data instanceof Uint8Array&&
    scan.data.length===scan.dims[0]*scan.dims[1]*scan.dims[2]&&scan.data.length<=voxelLimit
}

// Analytic phantom. It contains no acquired image and no inferred lesion or
// biopsy locations. Real cases never fall back to this volume.
let phantom
export function demoScan() {
  if(phantom)return phantom
  const dims=[136,160,128]
  const data=new Uint8Array(136*160*128)
  let i=0
  for(let k=0;k<128;k++)for(let j=0;j<160;j++){
    const z=(k-63.5)/61,y=(j-79.5)/77
    const mid=.024*Math.sin(7*y+z*3),bend=Math.sin(5*z+6*y)
    for(let n=0;n<136;n++,i++){
      const x=(n-67.5)/66,a=Math.abs(x-mid)
      const r=x*x+y*y+z*z
      if(r>1)continue
      const noise=((n*191+j*83+k*467+n*j*19)%53-26)*.28
      const fold=Math.sin(18*a+2*bend+3*Math.sin(6*y))*Math.sin(19*y+3*Math.sin(7*a+4*z)+8*z)
      const cortex=r+.28*fold*fold+.22*Math.exp(-a*35)
      let v=126+fold*12
      if(r>.945)v=69
      else if(r>.876)v=17
      else if(cortex>.815||a<.012&&r>.12)v=31
      else if(cortex<.59)v=183+fold*9
      if(((a-.14-.15*Math.sin(y*4)**2)/.077)**2+((y+.04)/.46)**2+((z-.05)/.14)**2<1)v=43
      data[i]=v+noise
    }
  }
  phantom={dims,spacing:[1,1,1],data}
  return phantom
}

export function sitePoint(site,dims) {
  const pos=[site.x,site.y,site.z]
  if(!pos.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return null
  return pos.map((v,i)=>Math.round(v*(dims[i]-1)))
}

// The same voxel centres are used for 2D raster pixels and 3D projection.
export function sliceFrame(scan,axis,index) {
  const {dims,spacing}=scan
  const u=axis===0?1:0,v=axis===2?1:2
  const width=dims[u],height=dims[v]
  const strides=[1,dims[0],dims[0]*dims[1]]
  const pixels=new Uint8ClampedArray(width*height*4)
  let k=0
  for(let j=height-1;j>=0;j--){
    let row=index*strides[axis]+j*strides[v]
    for(let i=0;i<width;i++,row+=strides[u]){
      const tone=scan.data[row]
      pixels[k++]=tone
      pixels[k++]=tone
      pixels[k++]=tone
      pixels[k++]=255
    }
  }
  return {width,height,pixels,u,v,ratio:width*spacing[u]/(height*spacing[v]),
    project:point=>[(point[u]+.5)/width,1-(point[v]+.5)/height]}
}

// Cap only the surface preview. Sample across the entire volume so cropping
// or changing the intensity threshold cannot shift the overlay origin.
export function previewGrid(scan) {
  const [nx,ny]=scan.dims
  const dims=scan.dims.map(n=>Math.min(n,124))
  const [xs,ys,zs]=dims.map((n,i)=>Array.from({length:n},(_,j)=>
    Math.floor((j+.5)*scan.dims[i]/n)*[1,nx,nx*ny][i]))
  const data=new Uint8Array(xs.length*ys.length*zs.length)
  let i=0
  for(const z of zs)for(const y of ys)for(const x of xs)data[i++]=scan.data[x+y+z]
  // Smooth the gradient field only. The first hit still uses the original
  // sampled intensities, even for low contrast scans and thin structures.
  let light=data
  const scratch=new Uint8Array(data.length),smooth=new Uint8Array(data.length)
  let stride=1
  for(let axis=0;axis<3;axis++){
    const dest=axis===1?scratch:smooth
    const n=dims[axis]
    for(let j=0;j<data.length;j++){
      const pos=Math.floor(j/stride)%n
      dest[j]=(light[j]*6+(pos>=1?light[j-stride]*4:0)+(pos+1<n?light[j+stride]*4:0)+
        (pos>=2?light[j-stride*2]:0)+(pos+2<n?light[j+stride*2]:0)+8)>>4
    }
    light=dest
    stride*=n
  }
  return {dims,data,smooth,size:scan.dims.map((n,i)=>n*scan.spacing[i])}
}

export function cameraFrame(size,yaw,pitch,zoom,width,height) {
  const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch)
  const right=[c,-s,0],up=[s*b,c*b,a],front=[-s*a,-c*a,b]
  const scale=zoom*Math.min(width,height)/Math.max(...size)
  function project(coord){
    let x=0,y=0
    for(let i=0;i<3;i++){
      const d=(coord[i]-.5)*size[i]*scale
      x+=d*right[i]
      y+=d*up[i]
    }
    return [width/2+x,height/2-y]
  }
  // Positive depth points towards the viewer. Distances stay in native
  // spacing units, including for scans whose slices are farther apart.
  function depth(coord){
    return front.reduce((z,f,i)=>z+f*(coord[i]-.5)*size[i],0)
  }
  return {right,up,front,scale,project,depth,size,width,height}
}

// Orthographic first-hit intensity surface. A bounded software renderer also
// works when the molecular viewport owns the available graphics context.
export function renderSurface(grid,camera,width,height,threshold,depth) {
  const {dims,data,smooth,size}=grid
  const {front,right,up,scale}=camera
  const [nx,ny,nz]=dims,slab=nx*ny
  const rates=dims.map((d,i)=>d/size[i])
  const step=1/Math.max(...rates.map((r,i)=>r*Math.abs(front[i])))
  const [dx,dy,dz]=front.map((f,i)=>-f*step*rates[i])
  // The preview texture can be smaller than the viewport. Use the actual
  // camera along both axes so rounding its dimensions never moves a site.
  const [rx,ry,rz]=right.map((f,i)=>f*rates[i]/scale*camera.width/width)
  const [ux,uy,uz]=up.map((f,i)=>f*rates[i]/scale*camera.height/height)
  depth?.fill(-Infinity)
  const pixels=new Uint8ClampedArray(width*height*4)
  const speed=[dx,dy,dz]
  const low=speed.map((d,i)=>d>0?0:dims[i])
  const high=speed.map((d,i)=>d>0?dims[i]:0)
  const value=(x,y,z)=>x<0||y<0||z<0||x>=nx||y>=ny||z>=nz?0:smooth[x+y*nx+z*slab]
  const light=front.map((f,i)=>-.45*right[i]+up[i]+f)
  for(let j=0;j<height;j++){
    const t=height/2-j-.5
    for(let i=0;i<width;i++){
      const h=i+.5-width/2
      const x=nx/2+h*rx+t*ux,y=ny/2+h*ry+t*uy,z=nz/2+h*rz+t*uz
      const start=Math.max(dx?(low[0]-x)/dx:-Infinity,dy?(low[1]-y)/dy:-Infinity,dz?(low[2]-z)/dz:-Infinity)+.00001
      const end=Math.min(dx?(high[0]-x)/dx:Infinity,dy?(high[1]-y)/dy:Infinity,dz?(high[2]-z)/dz:Infinity)
      for(let k=start;k<end;k++){
        const p=Math.floor(x+k*dx),q=Math.floor(y+k*dy),r=Math.floor(z+k*dz)
        if(p<0||q<0||r<0||p>=nx||q>=ny||r>=nz)break
        const tone=data[p+q*nx+r*slab]
        if(tone<threshold)continue
        const gx=(value(p-1,q,r)-value(p+1,q,r))*rates[0]
        const gy=(value(p,q-1,r)-value(p,q+1,r))*rates[1]
        const gz=(value(p,q,r-1)-value(p,q,r+1))*rates[2]
        const normal=Math.max(.00001,Math.sqrt(gx*gx+gy*gy+gz*gz))
        const lit=Math.max(0,(gx*light[0]+gy*light[1]+gz*light[2])/normal)
        const l=(.32+.45*lit)*(.87+tone/1400)
        const offset=(j*width+i)*4
        if(depth)depth[j*width+i]=-k*step
        pixels[offset]=139*l
        pixels[offset+1]=205*l
        pixels[offset+2]=220*l
        pixels[offset+3]=255
        break
      }
    }
  }
  return pixels
}
