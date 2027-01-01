import {AA,buildPeptide,mutate,topology,setTorsion,toPDB,annotatedSites,backboneAngles} from './model.js'
import {packSideChain,setChi} from './packing.js'
import {analyzeStructure,representative,sidechains} from './quality.js'
import {closeLoop} from './loop.js'

const axes=['x','y','z']
const xyz=a=>axes.map(k=>a[k])
const diff=(a,b)=>a.map((v,i)=>v-b[i])
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0)
const unit=a=>{
  const len=Math.hypot(...a)
  if(!(len>1e-6))throw Error('Cannot use a degenerate backbone frame.')
  return a.map(v=>v/len)
}
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const at=(m,r,id)=>m.atoms[r.atoms.find(i=>m.atoms[i].name===id)]
const tag=r=>(r.chain||'–')+':'+r.number+r.icode+' '+r.name
const pair=(a,b)=>a.chain===b.chain&&a.segment===b.segment
const peptide=r=>r&&!r.hetero&&AA[r.letter]===r.name
const sourceRow=(model,ri)=>({r:model.residues[ri],atoms:model.residues[ri].atoms.map(i=>model.atoms[i])})
const baseRows=m=>m.residues.map((_,ri)=>sourceRow(m,ri))

function assemble(m,rows) {
  const out={...m,edited:true,residues:[],atoms:[],warnings:[...m.warnings]}
  const serials=new Set(m.atoms.map(a=>a.serial))
  let serial=0
  for(const {r,atoms} of rows) {
    const ri=out.residues.length,group={...r,atoms:[]}
    out.residues.push(group)
    for(const a of atoms) {
      group.atoms.push(out.atoms.length)
      if(a.serial==null) {
        while(serials.has(++serial))continue
        if(serial>99999)throw Error('Insufficient unused serial numbers for this edit.')
      }
      out.atoms.push({...a,ri,serial:a.serial??serial})
    }
  }
  if(out.atoms.length>100000)throw Error('This edit exceeds the project atom limit.')
  return topology(out)
}

function assertFree(m,ids) {
  const chosen=new Set(ids),serials=new Set()
  for(const i of ids) {
    const r=m.residues[i]
    for(const j of r.atoms)serials.add(m.atoms[j].serial)
  }
  if(m.conect.some(([a,b])=>serials.has(a)||serials.has(b))||
    [...annotatedSites(m)].some(i=>chosen.has(i))||
    m.bonds.some(([i,j])=>chosen.has(m.atoms[i].ri)!==chosen.has(m.atoms[j].ri)))
    throw Error('Resolve explicit links or modified residues before changing chain topology.')
}

export function chainIndices(m,chain) {
  return m.residues.map((r,i)=>!r.hetero&&r.chain===chain?i:-1).filter(i=>i>=0)
}

function chainForRebuild(m,chain) {
  const ids=chainIndices(m,chain)
  if(new Set(ids.map(i=>m.residues[i].number+m.residues[i].icode)).size!==ids.length)
    throw Error('Resolve repeated author numbers before editing chain length.')
  if(!ids.length||ids.some((i,k)=>i!==ids[0]+k||!pair(m.residues[ids[0]],m.residues[i])||
    !peptide(m.residues[i])||m.residues[i].atoms.some(j=>m.atoms[j].altloc)))
    throw Error('Choose one continuous standard chain without alternate positions.')
  assertFree(m,ids)
  return ids
}

function frame(m,r,names=['CA','N','C']) {
  const atoms=names.map(name=>at(m,r,name))
  if(!atoms.every(Boolean))throw Error('The anchor residue needs '+names.join(', ')+'.')
  const [origin,n,c]=atoms.map(xyz),u=unit(diff(n,origin)),w=unit(cross(u,diff(c,origin)))
  return {origin,basis:[u,cross(w,u),w]}
}

function placeRows(rows,labels,chain,segment,src,dst) {
  return rows.map(({r,atoms},j)=>({
    r:{...r,chain,segment,number:labels[j].number,icode:labels[j].icode},
    atoms:atoms.map(a=>{
      const local=src.basis.map(axis=>dot(axis,diff(xyz(a),src.origin)))
      const [x,y,z]=dst.origin.map((v,k)=>v+dot(local,dst.basis.map(axis=>axis[k])))
      return {...a,x,y,z,serial:null}
    })
  }))
}

// Anchor just the new terminal fragment. Preserve every retained heavy atom
// except the old C-terminal OXT when it would become an internal atom.
function terminalEdit(m,e,ids,rows,labels,notes) {
  const front=e.start===0
  const retained=front?ids.slice(e.count):ids.slice(0,ids.length-e.count)
  if(!retained.length)throw Error('A chain must retain at least one residue.')
  const anchor=front?retained[0]:retained.at(-1)
  const {r,atoms}=rows[anchor]
  if(atoms.some(a=>['H','D','T'].includes(a.element)||a.occupancy<=0)||
    new Set(atoms.map(a=>a.name)).size!==atoms.length)
    throw Error('Use a complete, unambiguous heavy-atom anchor at the new junction.')
  const changed=ids.filter(i=>front?i<=anchor:i>=anchor)
  const start=ids[0]+e.start
  if(!e.letters) {
    rows.splice(start,e.count)
    notes.push('Trim '+e.count+' residues at the '+(front?'N':'C')+' terminus. Retain all remaining coordinates. Check terminal chemistry'+(front?'.':' and add OXT in Repair geometry if appropriate.'))
  } else {
    const seq=front?e.letters+r.letter:r.letter+e.letters
    const built=buildPeptide(seq,e.shape),index=front?e.letters.length:0
    const plane=front?['N','CA','C']:['C','CA','O']
    const src=frame(built,built.residues[index],plane),dst=frame(m,r,plane)
    const extension=placeRows(baseRows(built).filter((_,i)=>i!==index),
      growLabels(labels,e.start,e.letters.length),e.chain,r.segment,src,dst)
    notes.push('Extend the '+(front?'N':'C')+' terminus by '+e.letters.length+' residues. Keep the existing fold and place an idealized '+e.shape+' at '+tag(r)+'.')
    if(!front&&atoms.some(a=>a.name==='OXT')) {
      rows[anchor].atoms=atoms.filter(a=>a.name!=='OXT')
      notes.push('Remove the previous terminal OXT before joining the extension.')
    }
    rows.splice(start,0,...extension)
  }
  return {model:assemble(m,rows),changed,chains:[e.chain],reset:true,
    focus:front?ids[0]:e.letters?start:anchor}
}

// Length edits deliberately rebuild a named chain. Author labels are never
// silently shifted on retained positions. Internal inserts get insertion codes.
function growLabels(chain,offset,n) {
  if(n<=0)return []
  const prev=chain[offset-1],next=chain[offset]
  const taken=new Set(chain.map(r=>r.number+r.icode))
  const labels=[]
  if(!prev||!next) {
    const start=prev?prev.number+1:next.number-n
    for(let j=0;j<n;j++)labels.push({number:start+j,icode:''})
  } else {
    const number=prev.number
    for(let j=number+1;j<next.number&&labels.length<n;j++)labels.push({number:j,icode:''})
    if(labels.length<n) {
      const codes=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(ic=>ic>prev.icode&&
        (number!==next.number||ic<next.icode)&&!taken.has(number+ic))
      labels.unshift(...codes.slice(0,n-labels.length).map(icode=>({number,icode})))
    }
  }
  if(labels.length!==n||labels.some(r=>taken.has(r.number+r.icode)||r.number< -999||r.number>9999))
    throw Error('No unambiguous author numbers for this insertion. Try a shorter insert or a new chain.')
  return labels
}

function bridgeEdit(m,e,ids,labels,notes) {
  const {chain,start,count,flank,letters}=e
  if(!Number.isInteger(flank)||flank<0||flank>4||(!letters&&!count))
    throw Error('Specify an edit and allow 0–4 movable neighbors on each side.')
  const low=start-flank,high=start+count+flank
  if(low<1||high>=ids.length)throw Error('Leave one fixed anchor on each side. Reduce the movable neighbors for short chains.')
  const window=ids.slice(low-1,high+1),left=window[0],right=window.at(-1)
  if(new Set(labels.map(r=>r.number+r.icode)).size!==ids.length||
    window.some((ri,k)=>ri!==left+k||!pair(m.residues[left],m.residues[ri])||!peptide(m.residues[ri])))
    throw Error('Use a contiguous standard protein segment with unique author positions.')
  const movable=window.slice(1,-1),moving=new Set(movable)
  const inserted=labels.slice(low,start).map(r=>r.letter).join('')+letters+
    labels.slice(start+count,high).map(r=>r.letter).join('')
  if(!inserted||inserted.length>12||count>24)
    throw Error('Rebuild 1–12 residues including movable neighbors and remove at most 24. For a deletion, allow neighbors to move.')
  const touched=movable.length?movable:[left,right]
  if(e.locked?.some(i=>touched.includes(i)))throw Error('This edit affects a protected site.')
  if(window.some(i=>m.residues[i].atoms.some(j=>{
    const a=m.atoms[j]
    return a.altloc||a.occupancy<=0||['H','D','T'].includes(a.element)||a.name==='OXT'&&i!==right
  })))throw Error('Use unambiguous heavy-atom residues without an internal terminus.')
  const serials=new Set(movable.flatMap(i=>m.residues[i].atoms.map(j=>m.atoms[j].serial)))
  if(!movable.length)for(const [i,name] of [[left,'C'],[right,'N']]) {
    const atom=at(m,m.residues[i],name)
    if(atom)serials.add(atom.serial)
  }
  if(m.conect.some(([a,b])=>serials.has(a)||serials.has(b))||
    [...annotatedSites(m)].some(i=>moving.has(i))||
    m.bonds.some(([a,b])=>{
      const x=m.atoms[a],y=m.atoms[b]
      if(x.ri===y.ri||(!moving.has(x.ri)&&!moving.has(y.ri)))return false
      const [u,v]=x.ri<y.ri?[x,y]:[y,x]
      return u.ri+1!==v.ri||u.name!=='C'||v.name!=='N'
    }))throw Error('Resolve explicit links or modified residues in the region to rebuild.')
  const anchor=i=>Object.fromEntries(['N','CA','C','O'].map(name=>{
    const site=m.residues[i].atoms.filter(j=>m.atoms[j].name===name)
    if(site.length!==1)throw Error('Each boundary anchor needs unique N, CA, C and O atoms.')
    return [name,xyz(m.atoms[site[0]])]
  }))
  const a=anchor(left),b=anchor(right)
  const nearby=[]
  for(const atom of m.atoms) {
    if(moving.has(atom.ri)||['H','D','T'].includes(atom.element))continue
    const point=xyz(atom)
    if(Math.hypot(...diff(point,a.CA))>4*inserted.length+6)continue
    nearby.push({point,adjacent:atom.ri===left?0:atom.ri===right?inserted.length-1:-1,
      side:!['CA','C','O','N'].includes(atom.name)})
  }
  if(nearby.length>20000)throw Error('Choose a smaller local structure for an interactive bridge.')
  const starting=Array.from(inserted,(_,k)=>{
    const i=k<flank?low+k:k>=flank+letters.length?low+k+count-letters.length:null
    if(i==null)return e.donorAngles?.[k-flank]??null
    const {phi,psi}=backboneAngles(m,ids[i])
    return phi==null||psi==null?null:{phi,psi}
  })
  if(e.donorAngles&&(!Array.isArray(e.donorAngles)||flank!==0||e.donorAngles.length!==inserted.length||
     starting.some(p=>!p||![p.phi,p.psi].every(x=>Number.isFinite(x)&&Math.abs(x)<=180))))throw Error('Invalid donor torsions.')
  const candidates=closeLoop({letters:inserted,left:a,right:b,environment:nearby,starting,donor:!!e.donorAngles})
  const author=labels.slice(low,start+Math.min(letters.length,count)).concat(
    growLabels(labels,start+count,letters.length-count),labels.slice(start+count,high))
  const built=buildPeptide(inserted)
  const project=fitted=>baseRows(built).map((row,i)=>{
    const backbone=fitted.backbone[i]
    const points=['N','CA','C'].map(name=>{
      const [x,y,z]=backbone[name]
      return {name,x,y,z}
    })
    const dst=frame({atoms:points},{atoms:[0,1,2]})
    const [moved]=placeRows([row],[author[i]],chain,labels[low-1].segment,frame(built,row.r),dst)
    moved.r.ss='coil'
    moved.atoms=moved.atoms.filter(a=>a.name!=='OXT').map(a=>{
      if(!Object.hasOwn(backbone,a.name))return a
      const [x,y,z]=backbone[a.name]
      return {...a,x,y,z}
    })
    return moved
  })
  // Recheck a bounded number of promising closures with full side chains.
  // Favor fewer close atom pairs, then fewer local torsion warnings.
  const limit=Math.max(1,Math.min(6,Math.floor(12000/m.atoms.length)))
  let best
  for(const candidate of candidates.slice(0,limit)) {
    const rows=baseRows(m)
    rows.splice(left+1,movable.length,...project(candidate))
    let structure=assemble(m,rows),packedCount=0
    for(let k=0;k<inserted.length;k++) {
      if('GAPC'.includes(inserted[k]))continue
      const packed=packSideChain(structure,left+1+k,{minimize:false})
      if(packed.after<packed.before){structure=packed.model;packedCount++}
    }
    let penalty=0
    if(limit>1)for(const issue of analyzeStructure(structure,{maxIssues:2000}).issues) {
      if(![issue.ri,issue.rj].some(ri=>ri>=left&&ri<=left+inserted.length+1))continue
      if(issue.level==='error')penalty+=1000
      else if(issue.code==='clash')penalty+=10
      else if(issue.level==='warning')penalty++
    }
    if(!best||penalty<best.penalty)best={model:structure,adjusted:packedCount,fitted:candidate,penalty}
    if(!penalty)break
  }
  const {model,adjusted,fitted}=best
  notes.push('Fit '+inserted.length+' residues between fixed '+tag(m.residues[left])+' and '+tag(m.residues[right])+'. Keep both outside regions unchanged.')
  notes.push('Junction C–N distances '+fitted.bonds.map(n=>n.toFixed(3)).join(' and ')+' Å. Right-anchor N/CA fit RMSD '+fitted.error.toFixed(3)+' Å.')
  if(adjusted)notes.push('Choose lower-overlap rotamers for '+adjusted+' rebuilt side chains.')
  notes.push('Rebuild '+flank+' neighbors per side and reset chain annotations. Inspect torsions, contacts and side-chain placements before use.')
  return {model,changed:touched,chains:[chain],reset:true,focus:left+1+Math.min(flank,inserted.length-1),
    closure:{error:fitted.error,bonds:fitted.bonds,anchors:[left,right]}}
}

function sequenceEdit(m,e,notes) {
  const {chain,start,count,shape}=e
  const ids=chainIndices(m,chain),labels=ids.map(i=>m.residues[i])
  if(!ids.length||!Number.isInteger(start)||!Number.isInteger(count)||start<0||count<0||start+count>ids.length)
    throw Error('Check the sequence range. Positions count from the first observed residue.')
  const letters=e.letters
  if(typeof letters!=='string'||letters.length>9999||[...letters].some(l=>!AA[l]))throw Error('Enter standard one-letter residues.')
  if(e.mode==='loop')return bridgeEdit(m,e,ids,labels,notes)
  if(count===letters.length&&e.mode==='sequence') {
    const edits=Array.from(letters,(l,j)=>[ids[start+j],l]).filter(([i,l])=>m.residues[i].letter!==l)
    if(!edits.length)throw Error('Choose a change to the sequence.')
    if(edits.length>100||edits.length*m.atoms.length>2000000)throw Error('Use a shorter substitution block for an interactive edit.')
    for(const [i,l] of edits) {
      notes.push(tag(m.residues[i])+' → '+AA[l]+' · rebuild side chain and replace residue hydrogens')
      m=mutate(m,i,l,0)
    }
    return {model:m,changed:edits.map(([i])=>i),chains:[chain],focus:edits[0][0]}
  }
  chainForRebuild(m,chain)
  const rows=baseRows(m)
  if(e.mode==='sequence'&&e.keepEnds===true&&(start===0||start+count===ids.length)&&(!count||!letters))
    return terminalEdit(m,e,ids,rows,labels,notes)
  const first=ids[0],old=labels.map(r=>r.letter).join('')
  const changed=[...ids],chains=[chain]
  if(e.mode==='split') {
    if(start<=0||start>=ids.length||!(/^[A-Za-z0-9]$/).test(e.other)||m.residues.some(r=>r.chain===e.other))
      throw Error('Split before an internal position and specify one unused chain letter or digit.')
    const segment=m.residues.reduce((n,r)=>Math.max(n,r.segment),0)+1
    for(const i of ids.slice(start))rows[i].r={...rows[i].r,chain:e.other,segment}
    notes.push('Split '+chain+' before '+tag(labels[start])+' into '+chain+' and '+e.other+'. Coordinates stay fixed. Separate and check the new termini.')
    return {model:assemble(m,rows),changed,chains,added:e.other,focus:first+start}
  }
  let seq,author,remove
  if(e.mode==='join') {
    if(e.other===chain)throw Error('Choose a different partner chain.')
    remove=chainForRebuild(m,e.other)
    changed.push(...remove)
    chains.push(e.other)
    seq=old+remove.map(i=>m.residues[i].letter).join('')
    author=labels.concat(growLabels(labels,labels.length,remove.length))
    notes.push('Append '+e.other+' to '+chain+' and assign new sequential numbers to the appended residues.')
  } else if(e.mode==='sequence'||e.mode==='rebuild') {
    seq=old.slice(0,start)+letters+old.slice(start+count)
    author=labels.slice(0,start+Math.min(letters.length,count)).concat(
      growLabels(labels,start+count,letters.length-count),labels.slice(start+count))
  } else throw Error('Unsupported sequence edit.')
  if(!seq)throw Error('A chain must retain at least one residue.')
  const built=buildPeptide(seq,shape)
  const src=frame(built,built.residues[0]),dst=frame(m,labels[0])
  const replacement=placeRows(baseRows(built),author,chain,labels[0].segment,src,dst)
  const drop=new Set(changed)
  const joined=rows.flatMap((row,i)=>i===first?replacement:drop.has(i)?[]:[row])
  notes.push('Rebuild the full '+chain+' backbone and side chains as an idealized '+shape+' ('+seq.length+' residues). Replace original coordinates and serials on rebuilt chains. Review new contacts and termini before simulation.')
  return {model:assemble(m,joined),changed,chains,remove:e.mode==='join'?e.other:null,
    reset:true,focus:joined.indexOf(replacement[Math.min(start,seq.length-1)])}
}

function transform(m,e,notes) {
  const ids=new Set(e.sites)
  if(!ids.size||[...ids].some(i=>!Number.isInteger(i)||!m.residues[i]))throw Error('Select residues to move.')
  if(m.bonds.some(([i,j])=>ids.has(m.atoms[i].ri)!==ids.has(m.atoms[j].ri)))
    throw Error('Moving these sites would break a covalent bond. Include the full connected component.')
  if(!Array.isArray(e.values)||e.values.length!==6||e.values.some(v=>!Number.isFinite(v)||Math.abs(v)>9999))
    throw Error('Provide three translations and three rotations.')
  const atoms=m.atoms.filter(a=>ids.has(a.ri))
  const center=axes.map(k=>atoms.reduce((n,a)=>n+a[k],0)/atoms.length)
  const out=m.atoms.map(a=>{
    if(!ids.has(a.ri))return a
    const q=diff(xyz(a),center)
    for(let k=0;k<3;k++) {
      const i=(k+1)%3,j=(k+2)%3,t=e.values[k+3]*Math.PI/180,c=Math.cos(t),s=Math.sin(t)
      ;[q[i],q[j]]=[q[i]*c-q[j]*s,q[i]*s+q[j]*c]
    }
    const [x,y,z]=q.map((v,k)=>v+center[k]+e.values[k])
    return {...a,x,y,z,anisou:null}
  })
  notes.push('Move '+atoms.length+' atoms around their centroid. XYZ translation (Å) '+e.values.slice(0,3).join(', ')+'. XYZ rotation (°) '+e.values.slice(3).join(', ')+'.')
  return {model:{...m,atoms:out,edited:true},changed:[...ids],focus:[...ids][0]}
}

function repair(m,e,notes) {
  if(!Array.isArray(e.sites)||!e.sites.length||!e.flags?.length)throw Error('Select the sites and repairs to propose.')
  const flags=new Set(e.flags),target=new Set(e.sites),changed=new Set(),rows=baseRows(m)
  const linked=new Set(m.conect.flat())
  const external=new Set()
  for(const [i,j] of m.bonds) {
    const a=m.atoms[i],b=m.atoms[j]
    if(a.ri!==b.ri&&!(Math.abs(a.ri-b.ri)===1&&pair(m.residues[a.ri],m.residues[b.ri])&&
       [a.name,b.name].sort().join()==='C,N')) {external.add(a.ri);external.add(b.ri)}
  }
  const restricted=annotatedSites(m),locked=new Set(e.locked||[])
  const tasks=[],packable=new Set()
  for(const ri of target) {
    const row=rows[ri]
    if(!Number.isInteger(ri)||!row)throw Error('Unknown repair site.')
    const {r}=row
    if(!peptide(r))continue
    if(locked.has(ri)) {
      notes.push(tag(r)+' · skipped protected site')
      continue
    }
    const note=msg=>{notes.push(tag(r)+' · '+msg);changed.add(ri)}
    const alt=row.atoms.some(a=>a.altloc)
    if(external.has(ri)||row.atoms.some(a=>linked.has(a.serial))||restricted.has(ri)) {
      notes.push(tag(r)+' · skipped linked or annotated residue')
      continue
    }
    if(alt) {
      if(!flags.has('alt'))continue
      const keep=representative(m.atoms,r.atoms)
      if(!keep.size||row.atoms.some(a=>!a.altloc&&!keep.has(a.name)))continue
      const kept=[...keep.values()].sort((a,b)=>a-b).map(i=>m.atoms[i])
      const discarded=row.atoms.filter(a=>!kept.includes(a))
      row.atoms=kept.map(a=>({...a,altloc:''}))
      note('keep major alternate and preserve occupancy. Remove serials '+(discarded.map(a=>a.serial).join(', ')||'none'))
    }
    const named=new Map(row.atoms.map(a=>[a.name,a]))
    if(named.size!==row.atoms.length||row.atoms.some(a=>a.occupancy<=0))continue
    const carbon=named.get('C'),ca=named.get('CA'),next=m.residues[ri+1]
    if(!carbon||!ca||!named.has('N')) {
      notes.push(tag(r)+' · skipped missing N, CA or C. Model the backbone manually.')
      continue
    }
    packable.add(ri)
    const terminal=!next||!pair(r,next)||next.hetero
    const neighbor=terminal?null:at(m,next,'N')
    const addO=(name,other,length)=>{
      const u=unit(diff(xyz(ca),xyz(carbon))),v=unit(diff(xyz(other),xyz(carbon)))
      const w=unit(u.map((x,i)=>x+v[i]))
      const [x,y,z]=xyz(carbon).map((x,i)=>x-w[i]*length)
      row.atoms.push({x,y,z,name,element:'O',occupancy:1,bfactor:0,altloc:'',serial:null})
      note('add '+name+' in the carbonyl plane')
    }
    if(flags.has('oxygen')&&!named.has('O')) {
      if(neighbor&&!neighbor.altloc&&Math.hypot(...diff(xyz(neighbor),xyz(carbon)))<1.8)addO('O',neighbor,1.231)
      else if(terminal&&named.has('OXT'))addO('O',named.get('OXT'),1.231)
    }
    if(flags.has('terminal')&&terminal&&named.has('O')&&!named.has('OXT')&&
       (!next||next.chain!==r.chain||!next.hetero))addO('OXT',named.get('O'),1.25)
    const missing=sidechains.get(r.name).filter(n=>!named.has(n))
    if(flags.has('side')&&missing.length) {
      if(row.atoms.some(a=>['H','D','T'].includes(a.element))) {
        notes.push(tag(r)+' · skip incomplete hydrogenated side chain')
        continue
      }
      tasks.push(ri)
    }
  }
  if(changed.size)m=assemble(m,rows)
  if(tasks.length>80||tasks.length*m.atoms.length>1800000)throw Error('Select a smaller region for side-chain repair.')
  for(const ri of tasks) {
    const r=m.residues[ri]
    const replaced=r.atoms.map(i=>m.atoms[i]).filter(a=>!['N','CA','C','O','OXT'].includes(a.name))
    m=mutate(m,ri,r.letter,0)
    changed.add(ri)
    notes.push(tag(r)+' · rebuild missing side chain from the backbone'+(replaced.length?' replacing '+replaced.map(a=>a.name).join(', '):''))
  }
  if(flags.has('plane')) {
    let attempts=0
    for(const ri of packable) {
      if(!packable.has(ri+1))continue
      const {omega}=backboneAngles(m,ri)
      if(omega==null||Math.abs(omega)<120||Math.abs(omega)>=150)continue
      if(++attempts>32||attempts*m.atoms.length>1000000)throw Error('Select a smaller region for peptide-plane repair.')
      const label=tag(m.residues[ri])
      try {
        const rotated=setTorsion(m,ri,'omega',180)
        const moved=new Set()
        rotated.atoms.forEach((a,i)=>{if(a!==m.atoms[i])moved.add(a.ri)})
        if([...moved].some(i=>!packable.has(i))) {
          notes.push(label+' · skipped rotation affecting a protected site or a site outside this region')
          continue
        }
        m=rotated
        for(const i of moved)changed.add(i)
        notes.push(label+' · rotate ω from '+omega.toFixed(1)+'° to 180°. Check '+moved.size+' downstream residues.')
      } catch(error) {notes.push(label+' · skipped. '+error.message)}
    }
  }
  if(flags.has('pack')) {
    const issues=analyzeStructure(m,{maxIssues:2000}).issues
    const hits=new Set(issues.filter(i=>i.code==='clash').flatMap(i=>[i.ri,i.rj]))
    let attempts=0
    for(const ri of hits)if(packable.has(ri)) {
      if(++attempts>32||attempts*m.atoms.length>1000000)throw Error('Select a smaller region for clash repair.')
      try {
        const packed=packSideChain(m,ri,{minimize:true})
        if(packed.model!==m&&packed.after<packed.before) {
          m=packed.model
          changed.add(ri)
          notes.push(tag(m.residues[ri])+' · repack to reduce overlap')
        }
      } catch(error) {notes.push(tag(m.residues[ri])+' · skipped. '+error.message)}
    }
  }
  if(!changed.size)throw Error('No supported repairs for this selection. '+notes.slice(0,2).join(' '))
  return {model:m,changed:[...changed],focus:[...changed][0]}
}

export function editModel(model,e) {
  const notes=[]
  let result
  if(e.mode==='fragment')result=fragmentSite(model,e,notes)
  else if(e.mode==='refined')result=refinedSites(model,e,notes)
  else if(e.mode==='move')result=transform(model,e,notes)
  else if(e.mode==='repair')result=repair(model,e,notes)
  else if(e.mode==='angle') {
    if(!Number.isInteger(e.site)||!model.residues[e.site]||!Number.isFinite(e.degrees)||Math.abs(e.degrees)>180)
      throw Error('Select a residue and enter an angle from −180° to 180°.')
    const updated=/^chi[1-4]$/.test(e.axis)?setChi(model,e.site,+e.axis.slice(-1),e.degrees):
      setTorsion(model,e.site,e.axis,e.degrees)
    if(updated===model)throw Error('Choose a new torsion angle.')
    const changed=new Set()
    updated.atoms.forEach((a,i)=>{if(a!==model.atoms[i])changed.add(a.ri)})
    notes.push(tag(model.residues[e.site])+' · set '+e.axis+' to '+e.degrees+'°')
    result={model:updated,changed:[...changed],focus:e.site}
  } else result=sequenceEdit(model,e,notes)
  const locked=new Set(e.locked||[])
  if(result.changed.some(i=>locked.has(i)))throw Error('This edit affects a protected site. Change the selection first.')
  if(result.model.atoms.some(a=>axes.some(k=>!Number.isFinite(a[k]))))throw Error('Nonfinite coordinates in preview.')
  toPDB(result.model)
  return {...result,notes}
}

export function editState(model,roles,e) {
  const result=editModel(model,e)
  const next={...roles}
  for(const chain of result.chains||[]) {
    const prior=roles[chain]
    if(!prior)continue
    if(result.reset||result.added||prior.positions)next[chain]={
      role:prior.role,cdrs:result.reset||result.added?[]:prior.cdrs,numberingStale:true}
  }
  if(result.added)next[result.added]={role:'Protein',cdrs:[]}
  if(result.remove)delete next[result.remove]
  return {model:result.model,roles:next,reference:model}
}

// Place donor side-chain coordinates in the recipient N–CA–C frame.
// A custom three-character name is a geometry definition, with no force-field type.
const backboneNames=new Set(['CA','N','C','O','OXT'])
function fragmentSite(m,e,notes){
  const ri=e.ri,r=m.residues[ri],f=e.fragment
  if(!Number.isInteger(ri)||!peptide(r)||!f||!Array.isArray(f.atoms)||f.atoms.length<4||
      f.atoms.length>60||!(Object.hasOwn(AA,f.sequence)||f.code&&f.sequence==='X'))throw Error('Choose one standard recipient and a donor residue.')
  const custom=!!f.code
  const name=custom?f.code:AA[f.sequence]
  if(typeof name!=='string'||!/^[A-Z0-9]{3}$/.test(name)||
      (custom&&[...Object.values(AA),'HOH','WAT','DOD','UNK'].includes(name)))throw Error('Use a distinct three-character residue code.')
  const names=new Set(f.atoms.map(a=>a.name))
  if(names.size!==f.atoms.length||f.atoms.some(a=>!(/^[A-Z0-9]{1,4}$/).test(a.name)||
    !['C','O','N','S','P','SE','F','CL','BR','I'].includes(a.element)||
    !xyz(a).every(v=>Number.isFinite(v)&&Math.abs(v)<10000))||!['N','CA','C','O'].every(k=>names.has(k)))
    throw Error('Use one set of unambiguous heavy atoms with N, CA, C and O.')
  if(!custom){
    const side=sidechains.get(name)
    if(!side.every(k=>names.has(k))||[...names].some(k=>!backboneNames.has(k)&&!side.includes(k)))
      throw Error('Complete the standard side chain or define a custom code.')
  }
  const serials=new Set(r.atoms.map(i=>m.atoms[i].serial))
  if(annotatedSites(m).has(ri)||m.conect.some(p=>p.some(s=>serials.has(s)))||
    m.bonds.some(([a,b])=>{
      const p=m.atoms[a],q=m.atoms[b]
      return p.ri!==q.ri&&(p.ri===ri&&!['N','C'].includes(p.name)||q.ri===ri&&!['N','C'].includes(q.name))
    })||r.atoms.some(i=>{const a=m.atoms[i];return a.altloc||a.occupancy<=0||['H','D','T'].includes(a.element)}))
    throw Error('Resolve links, alternate positions and hydrogens before replacing a side chain.')
  const rows=baseRows(m)
  const src=frame({atoms:f.atoms},{atoms:f.atoms.map((_,i)=>i)})
  const side=f.atoms.filter(a=>!backboneNames.has(a.name)).map(({x,y,z,name,element})=>({x,y,z,name,element,altloc:'',occupancy:1,bfactor:0}))
  const moved=placeRows([{r,atoms:side}],[r],r.chain,r.segment,src,frame(m,r))[0]
  rows[ri]={r:{...r,name,letter:custom?'X':f.sequence},atoms:[...rows[ri].atoms.filter(a=>backboneNames.has(a.name)),...moved.atoms]}
  const model=assemble(m,rows)
  if(custom){
    const added=[]
    // CONECT preserves custom polymer junctions through PDB export.
    for(const [left,right] of [[ri-1,ri],[ri,ri+1]]){
      const a=model.residues[left],b=model.residues[right]
      if(!a||!b||!pair(a,b)||a.hetero||b.hetero)continue
      const c=at(model,a,'C'),n=at(model,b,'N')
      if(c&&n&&Math.hypot(...diff(xyz(c),xyz(n)))<1.85)added.push([c.serial,n.serial])
    }
    model.conect=[...model.conect,...added]
    topology(model)
    notes.push('Custom residue '+name+' uses geometric bonds. No force-field parameters are assigned.')
  }
  notes.push('Transferred '+side.length+' side-chain atoms onto '+tag(r)+'. Backbone and flanking coordinates unchanged.')
  return {model,changed:[ri],chains:[r.chain],focus:ri}
}
function refinedSites(m,e,notes){
  const sites=new Set(e.sites)
  if(!sites.size||sites.size>(e.backbone?12:32)||[...sites].some(i=>!Number.isInteger(i)||!peptide(m.residues[i]))||
     !Array.isArray(e.coordinates)||!e.coordinates.length||e.coordinates.length>1024)throw Error('Invalid local refinement.')
  const atoms=m.atoms.slice(),seen=new Set()
  for(const p of e.coordinates){
    const i=p.i,a=atoms[i]
    if(!Number.isInteger(i)||seen.has(i)||!a||!sites.has(a.ri)||p.name!==a.name||p.serial!==a.serial||
       (!e.backbone&&backboneNames.has(a.name))||!xyz(p).every(Number.isFinite)||Math.hypot(...diff(xyz(a),xyz(p)))>5)
      throw Error('The refinement does not match the selected region or exceeds the displacement limit.')
    seen.add(i)
    atoms[i]={...a,x:p.x,y:p.y,z:p.z,anisou:null}
  }
  notes.push('Applied '+seen.size+' coordinates to '+sites.size+' sites. Other atoms remain fixed.')
  return {model:topology({...m,edited:true,atoms}),changed:[...sites],focus:e.sites[0]}
}
