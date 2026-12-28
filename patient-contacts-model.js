// The contact worker receives only residue labels, atom names, and coordinates.
const requireValue=(ok,message)=>{if(!ok)throw Error(message)}
export function chainInfo(model){
  const entries=new Map()
  requireValue(model?.atoms.length<=100000,'Use a structure with at most 100,000 atoms.')
  for(const [ri,r] of model.residues.entries()){
    if(r.hetero)continue
    const id=r.chain,position=String(r.number)+(r.icode||'')
    if(!entries.has(id))entries.set(id,{id,rows:[],keys:new Set(),sequence:''})
    const c=entries.get(id)
    if(c.keys.has(position))c.duplicate=true
    c.keys.add(position)
    c.rows.push({ri,position,letter:r.letter})
    c.sequence+=r.letter
  }
  requireValue(entries.size>=2&&entries.size<=64,'Choose a complex containing 2–64 protein chains.')
  return [...entries.values()]
}

function compatibility(a,b){
  if(!a||!b||a.duplicate||b.duplicate||a.rows.length!==b.rows.length||a.sequence.includes('X')||b.sequence.includes('X'))return null
  const author=a.rows.every((r,i)=>r.position===b.rows[i].position)
  const changes=a.rows.reduce((n,r,i)=>n+(r.letter!==b.rows[i].letter),0)
  // Renumbering needs an exact ordered sequence. Substitutions need author positions.
  if(changes&&(!author||changes>Math.floor(a.rows.length*.15)))return null
  return {changes,author}
}

export function suggest(reference,model){
  return reference.map(a=>{
    const options=model.filter(b=>compatibility(a,b))
    const unique=options.length===1&&reference.filter(r=>compatibility(r,options[0])).length===1
    return {options:options.map(o=>o.id),id:unique&&!compatibility(a,options[0]).changes?options[0].id:null}
  })
}

export function mapping(reference,model,selection){
  const used=new Set(),matches=[],suggestions=suggest(reference,model)
  const warnings=new Set()
  requireValue(reference.length===selection.length,'Choose a role for every reference chain.')
  reference.forEach((a,i)=>{
    const {side,id}=selection[i]
    if(side==='omit')return
    requireValue(side==='A'||side==='B','Choose a partner group or omit the chain.')
    requireValue(!a.duplicate,'Duplicate residue numbers in chain '+(a.id||'–')+'. Resolve the identifiers first.')
    const b=model.find(c=>c.id===id)
    const compatible=compatibility(a,b)
    const message=suggestions[i].options.length?'Ambiguous or changed sequence. Choose the modeled partner for chain ':'No compatible sequence for chain '
    requireValue(compatible,message+(a.id||'–')+'.')
    requireValue(!used.has(id),'A modeled chain cannot represent two partners.')
    used.add(id)
    if(suggestions[i].id===null)warnings.add('Ambiguous partner or substitution. Verify the selected chains.')
    if(!compatible.author)warnings.add('Author numbering differs. Pairs follow the exact sequence in file order.')
    if(compatible.changes)warnings.add('Substitutions mapped by matching author positions.')
    matches.push({a,b,side,changes:compatible.changes})
  })
  requireValue(matches.some(m=>m.side==='A')&&matches.some(m=>m.side==='B'),'Assign at least one reference chain to each partner.')
  return {matches,warnings:[...warnings],changes:matches.reduce((s,m)=>s+m.changes,0)}
}

function residue(model,ri){
  const r=model.residues[ri],atoms=[],names=new Set()
  for(const i of r.atoms){
    const a=model.atoms[i]
    if(a.element==='H'||a.element==='D'||a.occupancy===0)continue
    requireValue(!a.altloc&&!names.has(a.name),'Resolve alternate or duplicate atoms before comparing contacts.')
    requireValue([a.x,a.y,a.z].every(Number.isFinite),'Coordinates must be finite.')
    atoms.push([a.x,a.y,a.z,a.name])
    names.add(a.name)
  }
  requireValue(atoms.length&&atoms.length<=32,'Each selected residue needs 1–32 resolved heavy atoms.')
  return {ri,label:(r.chain||'–')+' '+r.name+' '+r.number+(r.icode||''),atoms,names:[...names].sort().join('.')}
}
export function pairedRows(reference,model,matches){
  const rows=[]
  for(const {a,b,side} of matches)for(const [i,site] of a.rows.entries()){
    const ref=residue(reference,site.ri),pose=residue(model,b.rows[i].ri)
    rows.push({side,ref,pose,partial:site.letter===b.rows[i].letter&&ref.names!==pose.names})
  }
  return rows
}
const d2=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2
const bin=(atom,cut)=>atom.slice(0,3).map(x=>Math.floor(x/cut))
function minimum(a,b){
  let closest=Infinity,names
  for(const x of a.atoms)for(const y of b.atoms){
    const d=d2(x,y)
    if(d<closest){closest=d;names=x[3]+' · '+y[3]}
  }
  return {distance:Math.sqrt(closest),names,sites:[a.ri,b.ri],labels:[a.label,b.label]}
}

export function compareContacts(rows,cutoff){
  requireValue(Number.isFinite(cutoff)&&cutoff>=2&&cutoff<=8,'Choose a cutoff from 2 to 8 Å.')
  const keys=new Set(),n=rows.length
  let visits=0
  for(const field of ['ref','pose']){
    const grid=new Map()
    rows.forEach((r,i)=>{
      if(r.side==='A')for(const a of r[field].atoms){
        const k=bin(a,cutoff).join()
        if(!grid.has(k))grid.set(k,[])
        grid.get(k).push([i,a])
      }
    })
    rows.forEach((r,j)=>{
      if(r.side==='B')for(const b of r[field].atoms){
        const [x,y,z]=bin(b,cutoff)
        for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++)for(let w=-1;w<=1;w++){
          const bucket=grid.get([x+u,y+v,z+w].join())
          if(!bucket)continue
          visits+=bucket.length
          requireValue(visits<=15000000,'Too many neighbors. Narrow the partner groups or decrease the cutoff.')
          for(const [i,a] of bucket)if(d2(a,b)<=cutoff**2)keys.add(i*n+j)
        }
        requireValue(keys.size<=25000,'Choose a smaller interface or a shorter cutoff.')
      }
    })
  }
  const contacts=[],counts={Retained:0,Lost:0,Extra:0,Uncertain:0}
  for(const key of keys){
    const a=rows[Math.floor(key/n)],b=rows[key%n]
    const ref=minimum(a.ref,b.ref),pose=minimum(a.pose,b.pose)
    const partial=a.partial||b.partial
    const state=partial?'Uncertain':ref.distance>cutoff?'Extra':pose.distance>cutoff?'Lost':'Retained'
    counts[state]++
    contacts.push({state,ref,pose})
  }
  contacts.sort((a,b)=>Math.min(a.ref.distance,a.pose.distance)-Math.min(b.ref.distance,b.pose.distance))
  return {contacts,counts,cutoff}
}

// Deliberate rigid offset for the control. No model is fitted to the observation.
export function shiftedControl(pdb){
  return pdb.split(/\r?\n/).map(line=>{
    if(!line.startsWith('ATOM  ')||line[21]!=='Y')return line
    return line.slice(0,30)+(Number(line.slice(30,38))+3).toFixed(3).padStart(8)+line.slice(38)
  }).join('\n')
}
