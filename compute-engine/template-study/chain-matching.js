const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
export function projectPoint({rotation,translation},p){
  const [x,y,z]=rotation.map(([a,b,c],i)=>a*p.x+b*p.y+c*p.z+translation[i])
  return {x,y,z}
}

// Dynamic programming uses observed order within a chain, never author numbers.
// Walk all optimal predecessors before choosing an example traceback. A residue
// with two possible partners (including a gap) is excluded on every path.
export function align(a,b,frame=null){
  const n=a.length,m=b.length,w=m+1,gap=frame?-15:-3
  const routes=new Uint8Array((n+1)*w)
  const prev=new Int32Array(w),row=new Int32Array(w)
  const moved=frame&&b.map(s=>s.ca&&projectPoint(frame,s.ca))
  for(let j=1;j<=m;j++){prev[j]=gap*j;routes[j]=4}
  for(let i=1;i<=n;i++){
    const x=a[i-1]
    row[0]=gap*i
    routes[i*w]=2
    for(let j=1;j<=m;j++){
      const y=b[j-1]
      let score=x.letter!=='X'&&x.letter===y.letter?3:-2
      if(frame){
        const d=x.ca&&moved[j-1]?distance(x.ca,moved[j-1]):Infinity
        score=d<=4?40-Math.round(d*9):-100
      }
      const diag=prev[j-1]+score,up=prev[j]+gap,left=row[j-1]+gap
      const best=row[j]=Math.max(diag,up,left)
      routes[i*w+j]=(diag===best?1:0)|(up===best?2:0)|(left===best?4:0)
    }
    prev.set(row)
  }
  const A=new Int32Array(n+1),B=new Int32Array(m+1)
  const add=(v,i,j)=>{if(!v[i])v[i]=j;else if(v[i]!==j)v[i]=-2}
  routes[n*w+m]|=8
  for(let i=n;i>=0;i--)for(let j=m;j>=0;j--){
    const k=i*w+j,r=routes[k]
    if(!(r&8))continue
    if(r&1){add(A,i,j);add(B,j,i);routes[k-w-1]|=8}
    if(r&2){add(A,i,-1);routes[k-w]|=8}
    if(r&4){add(B,j,-1);routes[k-1]|=8}
  }
  const rows=[]
  let i=n,j=m,same=0,paired=0
  while(i||j){
    const r=routes[i*w+j]
    const x=(r&3)?a[i-1]:null
    const y=((r&1)||!(r&2))?b[j-1]:null
    const ambiguous=!!(x&&(A[i]===-2||x.duplicate)||y&&(B[j]===-2||y.duplicate))
    rows.push({x,y,ambiguous})
    if(x&&y){paired++;if(x.letter!=='X'&&x.letter===y.letter)same++}
    if(x)i--
    if(y)j--
  }
  return {rows:rows.reverse(),same,paired}
}

export function pairChains(ref,mob,budget){
  const candidates=[]
  for(const x of ref)for(const y of mob){
    const n=x.items.length,m=y.items.length
    budget.cells-=n*m
    if(budget.cells<0||n*m>6000000)throw Error('Alignment exceeds 6 million cells per chain pair or 16 million total. Choose a smaller set.')
    const {same,rows}=align(x.items,y.items)
    const paired=r=>r.x&&r.y
    const span=rows.findLastIndex(paired)-rows.findIndex(paired)+1
    const coverage=Math.max(span,Math.min(n,m))
    if(same>=Math.min(3,n,m)&&same>=coverage*.5){
      candidates.push({x,y,rank:same*3-2*(coverage-same)})
    }
  }
  const best=group=>{
    const rows=candidates.filter(c=>c.x===group||c.y===group).sort((a,b)=>b.rank-a.rank)
    return rows.length&&rows[0].rank!==rows[1]?.rank?rows[0]:null
  }
  const picks=new Map([...ref,...mob].map(g=>[g,best(g)]))
  const pairs=candidates.filter(c=>picks.get(c.x)===c&&picks.get(c.y)===c)
  const excluded=[]
  for(const [side,groups] of [['reference',ref],['moving',mob]])for(const g of groups){
    if(pairs.some(p=>p.x===g||p.y===g))continue
    const ambiguous=candidates.some(p=>p.x===g||p.y===g)
    excluded.push({side,chain:g.chain,segment:g.segment,count:g.items.length,first:g.items[0].site,last:g.items.at(-1).site,
      reason:ambiguous?'Ambiguous chain assignment':'Unmatched chain'})
  }
  return {pairs,excluded}
}
