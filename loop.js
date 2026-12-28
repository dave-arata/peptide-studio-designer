// Deterministic inverse kinematics for a short, trans peptide bridge.
// Keep both boundary residues fixed. Minimize the position errors of N and CA
// predicted at the right anchor using a damped least-squares step in torsions.
const rad=Math.PI/180
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const length=a=>Math.sqrt(dot(a,a))
const distance=(a,b)=>length(sub(a,b))
function unit(a){
  const d=length(a)
  if(!(d>1e-7))throw Error('Choose nondegenerate anchor coordinates.')
  return [a[0]/d,a[1]/d,a[2]/d]
}
function angle(a,b,c) {
  const v=dot(unit(sub(a,b)),unit(sub(c,b)))
  return Math.acos(Math.max(-1,Math.min(1,v)))/rad
}

function place(a,b,c,r,theta,q){
  const x=unit(sub(c,b)),z=unit(cross(sub(b,a),x)),y=cross(z,x)
  const along=-r*Math.cos(theta*rad),perp=r*Math.sin(theta*rad)
  const cy=perp*Math.cos(q),cz=perp*Math.sin(q)
  return [0,1,2].map(i=>c[i]+along*x[i]+cy*y[i]+cz*z[i])
}

function build(left,right,q){
  const segment=[],axes=[]
  let {CA:prevCA,C:prevC}=left
  let N=place(left.O,prevCA,prevC,1.329,116.2,Math.PI)
  for(let k=0;k<q.length;k+=3){
    // The final N–CA is a measured bond wholly within the right anchor.
    // Its length stays fixed, even when it differs from the ideal template.
    const caLength=k===q.length-1?distance(right.N,right.CA):1.458
    const CA=place(prevCA,prevC,N,caLength,121.7,Math.PI+q[k])
    axes.push([prevC,N])
    if(k===q.length-1) {
      const error=[...sub(right.N,N),...sub(right.CA,CA)]
      return {segment,axes,N,CA,error,loss:error.reduce((sum,v)=>sum+v*v,0)}
    }
    const C=place(prevC,N,CA,1.525,111.2,q[k+1])
    axes.push([N,CA],[CA,C])
    const O=place(N,CA,C,1.231,120.8,q[k+2]+Math.PI)
    segment.push({N,CA,C,O})
    N=place(N,CA,C,1.329,116.2,q[k+2])
    prevCA=CA
    prevC=C
  }
}

// Solve (J W Jᵀ + λ I) y = target - prediction. The six-dimensional
// damped matrix is positive definite, even near an extended conformation.
function step(state,weights,damping) {
  const columns=state.axes.map(([a,b])=>{
    const axis=unit(sub(b,a))
    return [...cross(axis,sub(state.N,b)),...cross(axis,sub(state.CA,b))]
  })
  const matrix=state.error.map((error,i)=>{
    const row=new Float64Array(7)
    row[i]=damping
    row[6]=error
    return row
  })
  for(let k=0;k<columns.length;k++) {
    const col=columns[k]
    for(let i=0;i<6;i++){
      const value=weights[k]*col[i]
      for(let j=0;j<6;j++)matrix[i][j]+=value*col[j]
    }
  }
  for(let i=0;i<6;i++){
    const pivot=matrix[i][i]
    for(let j=i;j<7;j++)matrix[i][j]/=pivot
    for(let k=0;k<6;k++)if(i!==k){
      const factor=matrix[k][i]
      for(let j=i;j<7;j++)matrix[k][j]-=factor*matrix[i][j]
    }
  }
  return columns.map((col,k)=>weights[k]*col.reduce((sum,value,i)=>sum+value*matrix[i][6],0))
}

function solve(left,right,letters,seed) {
  let q=[...seed,0]
  const weights=q.map((_,i)=>i%3===0?.035:i%3===1&&letters[Math.floor(i/3)]==='P'?0:1)
  let state=build(left,right,q),damping=.15
  for(let n=0;n<56&&state.loss>.0001;n++){
    const delta=step(state,weights,damping)
    const ratio=Math.min(1,.52/Math.max(...delta.map(Math.abs)))
    const next=q.map((angle,i)=>{
      const trial=angle+delta[i]*ratio
      return i%3?trial:Math.max(-8*rad,Math.min(8*rad,trial))
    })
    const proposed=build(left,right,next)
    if(proposed.loss<state.loss){
      state=proposed
      q=next
      damping=Math.max(.0005,damping*.55)
    } else {
      damping*=4
      if(damping>2000)break
    }
  }
  const end=state.segment.at(-1)
  if(state.loss>.01||Math.abs(distance(end.C,right.N)-1.329)>.065||
      Math.abs(angle(end.C,right.N,right.CA)-121.7)>7||
      Math.abs(angle(end.CA,end.C,right.N)-116.2)>7)return null
  const u=unit(cross(sub(end.C,end.CA),sub(right.N,end.C)))
  const v=unit(cross(sub(right.N,end.C),sub(right.CA,right.N)))
  if(dot(u,v)>-Math.cos(15*rad))return null
  return {backbone:state.segment,q,error:Math.sqrt(state.loss/2)}
}

const basins=[[-57,-47],[-125,130],[-75,145],[-75,-20],[-95,5],[60,35]]
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
function cost(trial,letters,environment) {
  let penalty=trial.error**2*200
  const atoms=trial.backbone.map((frame,i)=>{
    const points=Object.values(frame)
    // Include an approximate Cβ so backbone-only fits through a side chain
    // are disfavored before the template side chains are built.
    if(letters[i]!=='G'){
      const {N,CA,C}=frame,x=unit(sub(C,CA)),z=unit(cross(x,sub(N,CA))),y=cross(z,x)
      points.push(CA.map((v,k)=>v-.558*x[k]-.755*y[k]-1.212*z[k]))
    }
    return points
  })
  const hit=(a,b,side)=>{
    const d=distance(a,b)
    if(d<1.8&&!side)penalty=Infinity
    if(d<2.8)penalty+=(side?4:40)*(2.8-d)**2
  }
  for(let i=0;i<letters.length;i++) {
    const phi=trial.q[3*i+1],psi=trial.q[3*i+2]
    penalty+=Math.min(...basins.map(([a,b])=>
      (wrap(phi-rad*a)**2+wrap(psi-rad*b)**2)+(a>0&&letters[i]!=='G'?1.5:0)))
    for(const a of atoms[i]) {
      for(let j=0;j<i-1;j++)for(const b of atoms[j])hit(a,b,false)
      for(const {point,adjacent,side} of environment) {
        if(i===adjacent||Math.abs(point[0]-a[0])>2.8||Math.abs(point[1]-a[1])>2.8)continue
        hit(a,point,side)
      }
    }
  }
  return penalty
}

export function closeLoop({letters,left,right,environment,starting,donor=false}) {
  if(distance(left.CA,right.CA)>3.9*(letters.length+1))
    throw Error('These anchors are too far apart. Allow more neighbors to move or use a longer insert.')
  if(Math.abs(angle(left.CA,left.C,left.O)-120.8)>9||Math.abs(distance(right.N,right.CA)-1.458)>.12)
    throw Error('Repair the boundary backbone before fitting an internal segment.')
  const candidates=[]
  let rng=19521
  const random=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296)
  for(let attempt=0;attempt<56;attempt++){
    const seed=Array.from(letters,(code,i)=>{
      let [phi,psi]=basins[attempt<5?attempt:Math.floor(random()*(code==='G'?6:5))]
      if(attempt===0&&starting[i])({phi,psi}=starting[i])
      if(attempt>=24){
        phi+=30*(random()-.5)
        psi+=50*(random()-.5)
      }
      return [0,(code==='P'?-65:phi)*rad,psi*rad]
    }).flat()
    const trial=solve(left,right,letters,seed)
    if(!trial)continue
    let score=cost(trial,letters,environment)
    if(donor){
      // Restrain the ranking to the donor's torsion basin, allowing anchor closure.
      for(let k=0;k<starting.length;k++){
        const {phi,psi}=starting[k]
        score+=4*(wrap(trial.q[3*k+1]-phi*rad)**2+wrap(trial.q[3*k+2]-psi*rad)**2)
      }
    }
    if(!Number.isFinite(score))continue
    const last=trial.backbone.at(-1)
    candidates.push({score,backbone:trial.backbone,error:trial.error,
      bonds:[distance(left.C,trial.backbone[0].N),distance(last.C,right.N)]})
    if(score<.0001)break
  }
  if(!candidates.length)throw Error('Could not close the bridge within the geometry limits. Adjust the movable region or edit length.')
  return candidates.sort((a,b)=>a.score-b.score)
}
