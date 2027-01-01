// NIfTI-1 voxel centres, srow and quaternion formulas
// https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h
// Store only the numeric spatial transform in mm. Do not keep the raw header.
export const spaces=['Unknown','Scanner','Aligned','Talairach','MNI 152','Other template']
const unitMM=[0,1000,1,.001]
const apply=(m,x)=>[0,4,8].map(i=>m[i]*x[0]+m[i+1]*x[1]+m[i+2]*x[2]+m[i+3])
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const columns=m=>[0,1,2].map(i=>[m[i],m[i+4],m[i+8]])
function inverse(m){
  if(!Array.isArray(m)||m.length!==12||!m.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7))return
  const [x,y,z]=columns(m),det=dot(x,cross(y,z)),offset=[m[3],m[7],m[11]]
  const norms=[x,y,z].map(v=>Math.hypot(...v))
  if(Math.min(...norms)<1e-6||Math.max(...norms)>1e4*Math.min(...norms)||
    Math.abs(det)<1e-6*norms.reduce((a,b)=>a*b))return
  return [cross(y,z),cross(z,x),cross(x,y)].flatMap(v=>[...v,-dot(v,offset)].map(k=>k/det))
}
function qmatrix(float,spacing){
  let b=float(256),c=float(260),d=float(264)
  const qfac=float(76),norm=b*b+c*c+d*d
  if(![0,1,-1].includes(qfac)||!Number.isFinite(norm)||norm>1+1e-5)return
  const a=norm>1-1e-7?0:Math.sqrt(1-norm)
  if(!a){const t=Math.sqrt(norm);b/=t;c/=t;d/=t}
  const [x,y,z]=spacing.map((s,i)=>i===2&&qfac<0?-s:s)
  return [
    (1-2*c*c-2*d*d)*x,2*(b*c-a*d)*y,2*(b*d+a*c)*z,float(268),
    2*(b*c+a*d)*x,(1-2*b*b-2*d*d)*y,2*(c*d-a*b)*z,float(272),
    2*(b*d-a*c)*x,2*(c*d+a*b)*y,(1-2*b*b-2*c*c)*z,float(276)]
}
export function niftiFrame(header,little,spacing){
  const float=i=>header.getFloat32(i,little)
  const q=header.getInt16(252,little),s=header.getInt16(254,little)
  if(!q&&!s)return
  const scale=unitMM[header.getUint8(123)&7]
  if(!scale)return {issue:'Unknown NIfTI spatial units.'}
  if(!spaces[s]||!spaces[q])return {issue:'Unknown NIfTI coordinate frame.'}
  const sm=s?Array.from({length:12},(_,i)=>float(280+4*i)*scale):null
  const qm=q?qmatrix(float,spacing)?.map(v=>v*scale):null
  if((s&&!inverse(sm))||(q&&!inverse(qm)))return {issue:'Invalid or singular spatial transform.'}
  if(s&&q&&(s!==q||sm.some((v,i)=>Math.abs(v-qm[i])>.0001)))
    return {issue:'Conflicting sform and qform. Verify registration externally.'}
  return {form:s?q?'sform + qform':'sform':'qform',code:s||q,mm:sm||qm}
}
const endpoints=[0,1,2]
const size=scan=>scan.dims.map(n=>n-1)
const mul=(a,b)=>a.map((v,i)=>v*b[i])
const half=d=>d.map(n=>n/2)
function combine(inv,m){
  return inv.flatMap((_,k)=>k%4?[]:[0,1,2,3].map(j=>
    inv[k]*m[j]+inv[k+1]*m[4+j]+inv[k+2]*m[8+j]+(j===3?inv[k+3]:0)))
}
// Separating-axis test on the two voxel-centre parallelepipeds. Rotations,
// anisotropic scales and shears make comparing raw image dimensions unsafe.
function overlap(m,src,dst){
  const a=columns(m).map((v,i)=>v.map(n=>n*src[i]/2))
  const b=endpoints.map(i=>endpoints.map(j=>i===j?dst[i]/2:0))
  const diff=apply(m,half(src)).map((n,i)=>n-dst[i]/2)
  const edges=[...a,...b]
  return edges.every((v,i)=>edges.slice(i+1).every(w=>{
    const n=cross(v,w),length=Math.hypot(...n)
    if(length<1e-12)return true
    const extent=edges.reduce((total,e)=>total+Math.abs(dot(n,e)),0)
    return Math.abs(dot(diff,n))<=extent+1e-7*length
  }))
}
function issue(scan){
  const f=scan?.frame
  if(!f)return 'No spatial transform. The native image remains available.'
  if(f.issue)return f.issue
  if(!Array.isArray(scan.dims)||scan.dims.length!==3||scan.dims.some(n=>!Number.isInteger(n)||n<2||n>2048)||
     !Number.isInteger(f.code)||!f.code||!spaces[f.code]||!inverse(f.mm))return 'Invalid spatial transform.'
}
export function reviewRegistration(source,target,sites){
  const fail=message=>({ok:false,message,inside:[],outside:[]})
  if(issue(source))return fail('Reference · '+issue(source))
  if(issue(target))return fail('Other series · '+issue(target))
  const ref=source.frame,dst=target.frame
  if(ref.code!==dst.code)return fail('Different coordinate frames ('+spaces[ref.code]+' and '+spaces[dst.code]+').')
  const m=combine(inverse(dst.mm),ref.mm),back=inverse(m)
  if(!back)return fail('Unstable voxel transform.')
  const a=size(source),b=size(target)
  if(!overlap(m,a,b))return fail('Scan fields do not overlap.')
  const inside=[],outside=[]
  for(const s of sites){
    const fraction=[s.x,s.y,s.z]
    if(!fraction.every(v=>Number.isFinite(v)&&v>=0&&v<=1))continue
    // Match the original native marker. Round at the final target only after
    // checking the unrounded target centre against its field of view.
    const from=mul(fraction,a).map(Math.round),to=apply(m,from)
    if(apply(back,to).some((v,i)=>!Number.isFinite(v)||Math.abs(v-from[i])>1e-5))return fail('Unstable round trip.')
    if(to.some((v,i)=>v< -1e-6||v>b[i]+1e-6)){outside.push({site:s,from,to});continue}
    const normalized=to.map((v,i)=>Math.round(v)/b[i])
    inside.push({from,to,site:{...s,x:normalized[0],y:normalized[1],z:normalized[2]}})
  }
  const fingerprint=JSON.stringify([source.dims,ref.code,ref.mm,target.dims,dst.mm])
  return {ok:true,matrix:m,fingerprint,inside,outside}
}
export function registeredView(patient,source,target,key){
  if(!key)return {sites:patient.sites,scan:source}
  const review=reviewRegistration(source,target,patient.sites)
  const approved=review.ok&&patient.frameChecks?.[key]?.fingerprint===review.fingerprint
  const sites=approved?review.inside.map(o=>o.site):[]
  const warning=!review.ok?'Incompatible frames. '+review.message:!approved?'Review registration before showing sample sites.':
    review.outside.length?review.outside.length+' outside this scan.':''
  return {scan:target,review,approved,warning,sites}
}

// Use a mirrored, reindexed copy of the synthetic phantom. Both images have
// identical physical anatomy. The second exercise intentionally lacks a frame.
export function trainingScans(phantom){
  const width=phantom.dims[0],data=new Uint8Array(phantom.data.length)
  for(let i=0;i<data.length;i++)data[i]=phantom.data[i+width-1-2*(i%width)]
  const frame=mm=>({code:2,form:'Synthetic',mm})
  return {
    primary:{...phantom,frame:frame([1,0,0,0,0,1,0,0,0,0,1,0])},
    flipped:{...phantom,data,frame:frame([-1,0,0,width-1,0,1,0,0,0,0,1,0])},
    unregistered:{...phantom,data}
  }
}
