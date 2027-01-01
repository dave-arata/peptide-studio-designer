// Draft coordinates use Å with +y up. Track input IDs separately from mutable graph indices.
const atom=(symbol,x,y)=>({symbol,x,y,sourceIndex:null,charge:0,isotope:0,radicals:0,h:0,map:0,label:''})
export const empty=()=>({atoms:[],bonds:[]})
export function fromResult(result){
  return {atoms:result.atoms.map((a,i)=>({...atom(a.symbol,a.x,a.y),sourceIndex:i,
    charge:a.charge??0,isotope:a.isotope??0,radicals:a.radicals??0,map:a.map??0,h:a.h??0,label:a.label||''})),
    bonds:result.bonds.map(({begin,end,order})=>({begin,end,order}))}
}

export function remap(atoms,previous){
  return atoms.map(a=>Number.isInteger(a.sourceIndex)?previous[a.sourceIndex]??null:null)
}
export function bondIndex(g,i,j){
  return g.bonds.findIndex(b=>b.begin===i&&b.end===j||b.begin===j&&b.end===i)
}
// A preview's source IDs always refer to its immediate input, even when an
// earlier stage removed atoms. Avoid matching solely by element and position.
export function differences(previous,next){
  const ids=new Set(),keys=['symbol','charge','isotope','radicals','h','map','label']
  const atoms=[]
  for(const [n,a] of next.atoms.entries()){
    const i=a.sourceIndex,old=previous.atoms[i]
    if(old){
      ids.add(i)
      const changes=keys.filter(k=>old[k]!==a[k]).map(k=>k+' '+old[k]+' → '+a[k])
      if(changes.length)atoms.push('Atom '+(i+1)+' · '+changes.join(', '))
    }else atoms.push('New atom '+(n+1)+' · '+a.symbol+' (no source match)')
  }
  previous.atoms.forEach((a,i)=>{if(!ids.has(i))atoms.push('No output match for atom '+(i+1)+' · '+a.symbol)})
  const bonds=[],seen=new Set()
  for(const b of next.bonds){
    const i=next.atoms[b.begin].sourceIndex,j=next.atoms[b.end].sourceIndex
    const k=bondIndex(previous,i,j)
    if(k<0)bonds.push('New bond '+(b.begin+1)+'–'+(b.end+1)+' · '+b.order)
    else {
      seen.add(k)
      const old=previous.bonds[k]
      if(old.order!==b.order)bonds.push('Bond '+(i+1)+'–'+(j+1)+' · '+old.order+' → '+b.order)
      else if(old.order==='dative'&&old.begin!==i)bonds.push('Bond '+(i+1)+'–'+(j+1)+' · direction reversed')
    }
  }
  previous.bonds.forEach((b,k)=>{if(!seen.has(k))bonds.push('Removed bond '+(b.begin+1)+'–'+(b.end+1))})
  return [...atoms,...bonds]
}
function link(g,begin,end,order){
  if(!g.atoms[begin]||!g.atoms[end]||begin===end)throw Error('Choose two different atoms.')
  const i=bondIndex(g,begin,end)
  if(i<0)g.bonds.push({begin,end,order})
  else if(order==='dative')g.bonds[i]={begin,end,order}
  else g.bonds[i].order=order
}
// Only commit a whole operation. Invalid valence is still editable pending RDKit review.
export function edit(graph,cmd){
  const g=structuredClone(graph),{atoms,bonds}=g
  const {type,i,j,order=1,symbol='C'}=cmd
  let focus=i
  switch(type){
    case 'atom': {
      const {x,y}=cmd
      if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Choose a location for the new atom.')
      focus=atoms.push(atom(symbol,x,y))-1
      if(Number.isInteger(i))link(g,i,focus,order)
      break
    }
    case 'ring': {
      const n=cmd.size
      if(![3,4,5,6,7,8].includes(n))throw Error('Ring size must be between 3 and 8.')
      const radius=.75/Math.sin(Math.PI/n)
      const first=atoms.length
      const x=atoms[i]?atoms[i].x+1.5+radius:cmd.x
      const y=atoms[i]?atoms[i].y:cmd.y
      for(let k=0;k<n;k++){
        const t=2*Math.PI*k/n
        atoms.push(atom('C',x-radius*Math.cos(t),y+radius*Math.sin(t)))
      }
      for(let k=0;k<n;k++)link(g,first+k,first+(k+1)%n,cmd.alternating&&k%2===0?2:1)
      if(atoms[i]&&i<first)link(g,i,first,1)
      focus=first
      break
    }
    case 'set':
      if(!atoms[i])throw Error('Select an atom in the drawing or atom list.')
      Object.assign(atoms[i],cmd.values)
      break
    case 'remove':
      if(!atoms[i])throw Error('Choose an atom to erase.')
      atoms.splice(i,1)
      g.bonds=bonds.filter(b=>b.begin!==i&&b.end!==i).map(b=>({...b,
        begin:b.begin>i?b.begin-1:b.begin,end:b.end>i?b.end-1:b.end}))
      focus=null
      break
    case 'bond': link(g,i,j,order);focus=j;break
    case 'cut': {
      const k=bondIndex(g,i,j)
      if(k===-1)throw Error('Those atoms are not bonded.')
      bonds.splice(k,1)
      break
    }
    default:throw Error('Unknown drawing operation.')
  }
  if(g.atoms.length>512||g.bonds.length>1024)throw Error('Use up to 512 atoms and 1,024 bonds in this editor.')
  return {g,focus}
}
export function boxFor(g){
  const xx=g.atoms.map(a=>a.x),yy=g.atoms.map(a=>-a.y)
  if(!xx.length)return [-6,-4,12,8]
  const x0=Math.min(...xx),y0=Math.min(...yy),w=Math.max(...xx)-x0,h=Math.max(...yy)-y0
  const width=Math.max(10,w+2.5),height=Math.max(7,h+2.5)
  return [x0+(w-width)/2,y0+(h-height)/2,width,height]
}

// Rotate about a fixed center. Retain source indices so depth sorting never changes selection.
export function projection(atoms){
  if(!atoms?.length||atoms.length>2048||!atoms.every(a=>[a.x,a.y,a.z].every(Number.isFinite)))return null
  const center=['x','y','z'].map(key=>atoms.reduce((n,a)=>n+a[key],0)/atoms.length)
  const points=atoms.map((a,i)=>({i,x:a.x-center[0],y:a.y-center[1],z:a.z-center[2]}))
  const scale=86/Math.max(.1,...points.map(p=>Math.hypot(p.x,p.y,p.z)))
  return (yaw,pitch)=>{
    const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(pitch),b=Math.sin(pitch)
    return points.map(({i,x,y,z})=>{
      const w=z*c-x*s
      return {i,x:scale*(x*c+z*s),y:scale*(b*w-a*y),depth:scale*(w*a+y*b)}
    })
  }
}
// One bounded draft history. Every node is immutable to its successors.
export function history(initial,limit=32){
  const stack=[initial]
  let n=0
  return {
    get value(){return stack[n]},
    get canUndo(){return n>0},
    get canRedo(){return n+1<stack.length},
    push(next){
      stack.splice(n+1)
      stack.push(next)
      if(stack.length>limit)stack.shift()
      n=stack.length-1
    },
    undo(){if(n>0)n--},
    redo(){if(n+1<stack.length)n++}
  }
}
