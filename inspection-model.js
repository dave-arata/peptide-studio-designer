import {AA,measure,annotatedSites,topology} from './model.js'
import {preflight,complexPreview,dynamicsPreview} from './preflight.js'
import {readRows} from './cif.js'
import {Color,Vector3 as V,Matrix3 as M,Matrix4,Euler} from './node_modules/three/build/three.module.js'

const water=r=>/^(HOH|WAT|DOD|H2O|SOL|TIP|OH2)$/.test(r.name)
const hydrogen=a=>/^[HDT]$/.test(a.element)
const amino=new Set(Object.values(AA))
const occupied=a=>a.occupancy>0&&!hydrogen(a)
const compatible=(a,b)=>!a.altloc||!b.altloc||a.altloc===b.altloc
const point=a=>new V(a.x,a.y,a.z)
const address=({name,chain,number,icode,segment})=>({name,chain,number,icode,segment})
export const siteLabel=r=>(r.chain||'–')+' · '+r.name+' '+r.number+r.icode
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
function valid(value,lo,hi){
  if(!Number.isFinite(value)||value<lo||value>hi)throw Error('Value must be between '+lo+' and '+hi+'.')
  return value
}

// These are explicit review hypotheses, never predicted pKa or charges.
// The inventory is side-chain only. Proton coordinates require external work.
export const alternatives={
  HIS:{'Neutral · δ':['ND1'],'Neutral · ε':['NE2'],'Positive · both':['ND1','NE2']},
  ASP:{'Negative':[],'Neutral · OD1':['OD1'],'Neutral · OD2':['OD2']},
  GLU:{'Negative':[],'Neutral · OE1':['OE1'],'Neutral · OE2':['OE2']},
  CYS:{'Negative':[],'Neutral':['SG']},TYR:{'Negative':[],'Neutral':['OH']},
  LYS:{'Positive':['NZ','NZ','NZ'],'Neutral':['NZ','NZ']}
}
export function stateSites(m){
  return m.residues.flatMap((r,i)=>!r.hetero&&Object.hasOwn(alternatives,r.name)?[i]:[])
}

function prepare(m,{scope=null,removeWaters=false,stripH=false,bond=null,choices=[],refinement='Unresolved'}){
  if(scope!==null&&(!Array.isArray(scope)||!scope.length||scope.length>m.residues.length||
    scope.some(i=>!Number.isInteger(i)||!m.residues[i])))throw Error('Select at least one valid residue.')
  if(typeof removeWaters!=='boolean'||typeof stripH!=='boolean'||!Array.isArray(choices)||choices.length>m.residues.length||
    !['Unresolved','Review restrained minimization','Keep coordinates'].includes(refinement))throw Error('Invalid preparation choices.')
  const ids=scope&&new Set(scope),protectedSites=annotatedSites(m),removed=new Set()
  let waters=0,hydrogens=0
  const residues=[],atoms=[],removedAtoms=[]
  for(const [i,r] of m.residues.entries()){
    const inside=!ids||ids.has(i),drop=inside&&removeWaters&&water(r)
    if(drop)waters++
    const keep={...r,atoms:[]}
    for(const j of r.atoms){
      const a=m.atoms[j]
      if(drop||inside&&stripH&&hydrogen(a)){
        if(protectedSites.has(i))throw Error('Resolve LINK, SSBOND or MODRES at '+siteLabel(r)+' before removing atoms.')
        if(!drop)hydrogens++
        removed.add(a.serial)
        removedAtoms.push({...address(r),atom:a.name,serial:a.serial,reason:drop?'Water':'Hydrogen isotope'})
      }else{
        keep.atoms.push(atoms.length)
        atoms.push({...a,ri:residues.length})
      }
    }
    if(keep.atoms.length)residues.push(keep)
    else if(!drop)throw Error('Hydrogen removal would empty '+siteLabel(r)+'.')
  }
  if(!atoms.length)throw Error('Removal would leave an empty entry.')
  let conect=m.conect.filter(([i,j])=>!removed.has(i)&&!removed.has(j))
  const lost=m.conect.length-conect.length
  let bondChange=null
  if(bond){
    const {from,to,order}=bond
    const A=m.atoms.find(a=>a.serial===from),B=m.atoms.find(a=>a.serial===to)
    if(!A||!B||A===B||!Number.isInteger(order)||order<0||order>3||removed.has(from)||removed.has(to))
      throw Error('Use two distinct retained atom serial numbers and a valid bond order.')
    const r=m.residues[A.ri]
    if(A.ri!==B.ri||!r.hetero||water(r)||amino.has(r.name)||A.altloc||B.altloc||protectedSites.has(A.ri)||
      !occupied(A)||!occupied(B)||ids&&!ids.has(A.ri))throw Error('Choose occupied, unlinked heavy atoms in one selected ligand without alternate locations.')
    const count=(a,b)=>conect.filter(([x,y])=>x===a&&y===b).length
    const prior=Math.max(count(from,to),count(to,from))
    if(!prior)throw Error('Select an existing ligand CONECT pair. Inferred display edges cannot establish chemistry.')
    conect=conect.filter(([x,y])=>!(x===from&&y===to||x===to&&y===from))
    for(let i=0;i<order;i++)conect.push([from,to],[to,from])
    bondChange={...address(r),from,to,prior,order}
  }
  const chosen=new Map()
  for(const choice of choices){
    const {ri,state}=choice, r=m.residues[ri]
    if(!Number.isInteger(ri)||!r||r.hetero||!Object.hasOwn(alternatives,r.name)||
      typeof state!=='string'||!Object.hasOwn(alternatives[r.name],state)||chosen.has(ri))
      throw Error('Invalid or duplicate site-state proposal.')
    chosen.set(ri,state)
  }
  const next=topology({...m,residues,atoms,conect,warnings:[...m.warnings]})
  const states=stateSites(m).map(ri=>{
    const r=m.residues[ri],state=chosen.get(ri)??null
    return {...address(r),ri,state,proposedProtonSites:state?alternatives[r.name][state]:null}
  })
  return {next,states,removedAtoms,waters,hydrogens,lost,bondChange}
}

export const applyPreparation=(model,edit)=>prepare(model,edit).next
export function preparationChecks(m){
  // Author numbers alone cannot establish a missing loop. Flag discontinuities
  // for source review without inserting residues into a working model.
  const rows=[],metals=new Set('LI NA K MG CA MN FE CO NI CU ZN CD HG PT AU AG CR SR BA PB AL'.split(' '))
  function add(ri,reason){rows.push({ri,site:siteLabel(m.residues[ri]),reason})}
  let prior=null
  for(const [i,r] of m.residues.entries()){
    const atoms=r.atoms.map(id=>m.atoms[id])
    const alt=[...new Set(atoms.map(a=>a.altloc).filter(Boolean))]
    if(alt.length)add(i,'Alternate positions '+alt.join(', ')+'. Check occupancies before choosing coordinates.')
    if(atoms.some(a=>a.occupancy<=0))add(i,'Zero occupancy. Check whether this site belongs in the model.')
    if(!r.hetero){
      if(prior&&r.chain===prior.chain&&r.segment===prior.segment&&r.number>prior.number+1)
        add(i,'Numbering gap after '+prior.number+prior.icode+'. Check the deposition for unresolved residues or a numbering change.')
      const names=new Set(atoms.map(a=>a.name))
      const missing=['N','CA','C','O'].filter(a=>!names.has(a))
      if(missing.length)add(i,'Missing backbone atoms '+missing.join(', ')+'. Review geometry and local repair options.')
      if(!amino.has(r.name))add(i,'Modified residue. Verify the template and force-field support.')
      prior=r
    }else if(!water(r)){
      if(atoms.some(a=>metals.has(a.element.toUpperCase())))add(i,'Metal site. Verify coordination, formal charge and parameters.')
      else if(!r.ligand&&atoms.length>1)add(i,'Component without a ligand record. Check bond orders and external links.')
    }
  }
  return rows
}
export function preparationPreview(doc,params){
  const {model}=doc
  const {next,states,removedAtoms,waters,hydrogens,lost,bondChange}=prepare(model,params)
  const issues=[],unresolved=[]
  if(states.some(s=>!s.state))unresolved.push('Side-chain choices pending at '+states.filter(s=>!s.state).length+' sites.')
  if(states.some(s=>s.state))unresolved.push('Proposed side-chain hydrogens require external application and validation.')
  if(!params.refinement||params.refinement==='Unresolved')unresolved.push('Refinement decision pending.')
  if(params.refinement==='Review restrained minimization')unresolved.push('Restrained minimization has not been run.')
  if(bondChange)unresolved.push('Check ligand valence, aromaticity and force-field templates. Display bonds can be inferred after CONECT removal.')
  if(lost)unresolved.push('Review '+lost+' removed CONECT endpoints.')
  if(next.atoms.some(a=>a.altloc||a.occupancy<=0))issues.push('Resolve alternate locations and zero occupancies before submission.')
  if(next.residues.some(r=>!r.hetero&&!['N','CA','C','O'].every(name=>r.atoms.some(i=>next.atoms[i].name===name))))
    issues.push('Check incomplete protein backbones before submission.')
  let scheduler=null
  try{
    const checked=preflight(next),complex=complexPreview(checked),chain=dynamicsPreview(checked)
    if(!checked.inspection.atoms)issues.push('No eligible ATOM records for Scheduler inspection.')
    scheduler={intactComplexIssues:complex.issues,automaticChain:chain.segment?.chain??null,
      chainTotals:chain.totals,chainComponents:chain.rows.map(({component:r,action,reason})=>({
        chain:r.chain,number:r.num,icode:r.icode,name:r.name,segment:r.segment,kind:r.kind,action,reason})),
      inspectionExcludedAtoms:checked.atoms-checked.inspection.atoms}
    if(!chain.segment)issues.push('No eligible chain for automatic single-chain preparation.')
    if(chain.totals.Check||chain.totals.Replace)issues.push('Review nonstandard chemistry in single-chain preparation.')
  }catch(error){issues.push('Scheduler export unsupported. '+error.message)}
  const report={format:'designer-preparation',version:1,source:{name:doc.name,entryId:doc.entryId,revision:doc.cursor},
    reviewSites:preparationChecks(model),
    scope:params.scope?.map(i=>address(model.residues[i]))??'All sites',atomsBefore:model.atoms.length,atomsAfter:next.atoms.length,
    watersRemoved:waters,hydrogensRemovedOutsideDroppedWaters:hydrogens,removedAtoms,conectEndpointsRemovedWithAtoms:lost,
    bondChange,refinement:params.refinement??'Unresolved',sideChainProposals:states,unresolved,issues,scheduler,
    limits:'Side-chain protonation, tautomers and refinement are review decisions only. No charges, hydrogens or optimization added. Scheduler estimates use exported PDB records.'}
  return {next,report}
}

// Rotations of a symmetric covariance matrix. Keep a right-handed camera
// frame even when the eigenvalue sort swaps two axes.
export function principalCamera(atoms,aspect,fov=32){
  const pts=atoms.filter(occupied).map(point)
  if(pts.length<3)throw Error('Principal axes need at least three occupied heavy atoms.')
  const center=pts.reduce((s,p)=>s.add(p),new V()).divideScalar(pts.length)
  const c=[[0,0,0],[0,0,0],[0,0,0]], axes=[[1,0,0],[0,1,0],[0,0,1]]
  for(const p of pts){
    const v=p.sub(center).toArray()
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)c[i][j]+=v[i]*v[j]
  }
  function rotate(row,i,j,s,t){
    const a=row[i],b=row[j]
    row[i]=a*t-b*s
    row[j]=a*s+b*t
  }
  for(let n=0;n<32;n++){
    const [[i,j]]=[[0,1],[0,2],[1,2]].sort(([a,b],[u,v])=>Math.abs(c[u][v])-Math.abs(c[a][b]))
    if(Math.abs(c[i][j])<1e-10)break
    const angle=.5*Math.atan2(2*c[i][j],c[j][j]-c[i][i])
    const s=Math.sin(angle),t=Math.cos(angle)
    for(const row of [...axes,...c])rotate(row,i,j,s,t)
    for(let k=0;k<3;k++)[c[i][k],c[j][k]]=[c[i][k]*t-c[j][k]*s,c[i][k]*s+c[j][k]*t]
  }
  const order=[0,1,2].sort((i,j)=>c[j][j]-c[i][i])
  if(c[order[1]][order[1]]<1e-9)throw Error('Principal axes are undefined for a line.')
  const [x,y]=order.map(i=>new V(...axes.map(row=>row[i])))
  const z=new V().crossVectors(x,y)
  const e=new Euler().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z),'YXZ')
  let depth=12
  for(const p of pts)depth=Math.max(depth,p.dot(z)+1.08*Math.max((Math.abs(p.dot(x))+2)/aspect,Math.abs(p.dot(y))+2)/Math.tan(fov*Math.PI/360))
  return {target:center.toArray(),pitch:e.x,yaw:e.y,roll:e.z,distance:depth}
}

// Use raw input fields. The coordinate import convention supplies zeros for
// missing values, and an idealized coordinate has no experimental B factor.
export function sourceMetadata(doc){
  const b=new Map(),occ=new Map(),symmetry=[],warnings=[],assembly=[]
  const {input,model}=doc
  let cell,group,first
  if(input.kind==='cif'){
    readRows(input.text,(tag,r)=>{
      if(tag==='_atom_site'){
        const n=r.pdbx_pdb_model_num??'1'
        first??=n
        if(n!==first)return
        if(r.b_iso_or_equiv!=null)b.set(+r.id,+r.b_iso_or_equiv)
        if(r.occupancy!=null)occ.set(+r.id,+r.occupancy)
      }else if(tag==='_cell')cell=['length_a','length_b','length_c','angle_alpha','angle_beta','angle_gamma'].map(k=>Number(r[k]))
      else if(tag==='_symmetry'||tag==='_space_group')group=r.space_group_name_h_m||r['name_h-m_alt']||group
      else if(tag==='_space_group_symop'||tag==='_symmetry_equiv')
        symmetry.push({id:r.id||String(symmetry.length+1),xyz:r.operation_xyz||r.pos_as_xyz})
    },new Set(['_atom_site','_cell','_space_group_symop','_symmetry_equiv','_space_group','_symmetry']))
  }else if(input.kind==='pdb'){
    const matrices=new Map()
    let chains=[],unit=''
    for(const line of input.text.split(/\r\n?|\n/)){
      if(/^END(?:MDL|\s|$)/.test(line))break
      if(/^(ATOM  |HETATM)/.test(line)){
        const id=+line.slice(6,11)
        if(line.slice(60,66).trim())b.set(id,+line.slice(60,66))
        if(line.slice(54,60).trim())occ.set(id,+line.slice(54,60))
      }
      if(line.startsWith('CRYST1')){
        cell=[6,15,24,33,40,47].map((n,i)=>Number(line.slice(n,n+(i<3?9:7))))
        group=line.slice(55,66).trim()
      }
      const biomolecule=line.match(/^REMARK 350\s+BIOMOLECULE:\s*(\S+)/)
      if(biomolecule){unit=biomolecule[1];chains=[]}
      const list=line.match(/^REMARK 350\s+(APPLY THE FOLLOWING TO CHAINS|AND CHAINS):\s*(.*)/)
      if(list)chains=[...(list[1].startsWith('AND')?chains:[]),...list[2].split(/,\s*/).map(x=>x.trim()).filter(Boolean)]
      const match=line.match(/^REMARK (290\s+SMTRY|350\s+BIOMT)([123])\s+(\d+)\s+(.+)$/)
      if(!match)continue
      const bio=match[1].startsWith('350'), id=match[3], key=bio?[unit,chains,id].join('|'):id
      if(!matrices.has(key))matrices.set(key,{bio,id,unit,chains,rows:[]})
      matrices.get(key).rows[+match[2]-1]=match[4].trim().split(/\s+/).map(Number)
    }
    for(const {bio,id,unit,chains,rows} of matrices.values()){
      if(![0,1,2].every(i=>rows[i]?.length===4&&rows[i].every(Number.isFinite))){
        warnings.push('Incomplete operation '+id+' skipped.');continue
      }
      const matrix=new M().set(...rows.flatMap(r=>r.slice(0,3)))
      const t=new V(...rows.map(r=>r[3]))
      if(!rigid(matrix)){warnings.push('Invalid operation '+id+' skipped.');continue}
      if(bio)assembly.push({matrix,t,id,unit,chains})
      else symmetry.push({matrix,t,id})
    }
  }
  const originals=new Map(doc.original.model.atoms.map(a=>[a.serial,a]))
  const read=(a,values)=>{
    const original=originals.get(a.serial)
    return original?.name===a.name&&original.element===a.element?values.get(a.serial)??null:null
  }
  const factors=model.atoms.map(a=>read(a,b)),occupancies=model.atoms.map(a=>read(a,occ))
  let low=Infinity,high=-Infinity,missing=0
  model.atoms.forEach((a,i)=>{
    if(a.name!=='CA'||model.residues[a.ri].hetero)return
    if(factors[i]==null){missing++;return}
    low=Math.min(low,factors[i]);high=Math.max(high,factors[i])
  })
  const scale=factors.map(v=>v==null?null:high===low?.5:Math.max(0,Math.min(1,(v-low)/(high-low))))
  const tube=Number.isFinite(low)?{low,high,missing,
    radii:scale.map(v=>v==null?.30:.20+.73*v),
    colors:scale.map(v=>v==null?0x9ba9b2:new Color().setHSL(.62-.61*v,.73,.47).getHex())}:null
  return {factors,occupancies,tube,cell,group,symmetry,assembly,warnings}
}

function rigid(m){
  const gram=m.clone().transpose().multiply(m)
  return gram.elements.every((x,i)=>Math.abs(x-(i%4===0?1:0))<.001)
}
function basis(cell){
  if(!cell||cell.some(x=>!Number.isFinite(x)||x<=0)||cell.slice(0,3).every(x=>x<=1)||cell.slice(3).some(v=>v>=180))return null
  const [a,b,c]=cell,[ca,cb,cg]=cell.slice(3).map(x=>Math.cos(x*Math.PI/180))
  const sg=Math.sqrt(1-cg*cg),y=(ca-cb*cg)/sg,z=Math.sqrt(1-cb*cb-y*y)
  if(!(z>1e-5))return null
  return new M().set(a,b*cg,c*cb, 0,b*sg,c*y, 0,0,c*z)
}
// Parse a restricted, linear fractional-coordinate expression without eval.
function fractional({xyz,id},B,inverse){
  const fields=String(xyz).replace(/\s/g,'').toLowerCase().split(',')
  if(fields.length!==3||fields.some(s=>s.length>64))return null
  const rows=[],shift=[]
  for(const field of fields){
    const terms=field.match(/[+-]?(?:[xyz]|\d+(?:\/\d+|\.\d+)?)/g)
    if(!terms||terms.join('')!==field)return null
    const row=[0,0,0]
    let sum=0
    for(const term of terms){
      const [n,d=1]=term.replace(/^[+-]/,'').split('/'),sign=term[0]==='-'?-1:1,i='xyz'.indexOf(n)
      if(i<0)sum+=sign*n/d
      else row[i]+=sign
    }
    rows.push(...row);shift.push(sum)
  }
  const matrix=B.clone().multiply(new M().set(...rows)).multiply(inverse)
  return rigid(matrix)&&shift.every(Number.isFinite)?{id,matrix,t:new V(...shift).applyMatrix3(B)}:null
}
const isIdentity=m=>m.elements.every((v,i)=>Math.abs(v-(i%4===0?1:0))<.00001)

// Find nearest occupied heavy pairs per mate residue. Enumerate translations
// about the selected site in fractional space, including skew cells and inputs
// more than one unit cell from the origin. Never attach mates to model.atoms.
export function neighborCopies(model,metadata,ri,mode='crystal',radius=5){
  valid(radius,2,12)
  const B=basis(metadata.cell), warnings=[...metadata.warnings], rows=[]
  const crystal=mode==='crystal', r=model.residues[ri]
  const fail=msg=>({rows:[],warnings:[...warnings,msg]})
  if(crystal&&!B)return fail('No usable unit cell. Placeholder cells are excluded.')
  const inverse=B?.clone().invert()
  let ops=crystal?metadata.symmetry:metadata.assembly
  if(crystal&&!ops.length&&/^P\s*1$/i.test(metadata.group||''))ops=[{id:'1',matrix:new M(),t:new V()}]
  if(!ops.length)return fail(crystal?'No explicit symmetry operations. A space-group name alone is insufficient.':'No PDB REMARK 350 assembly operators for this structure.')
  if(!crystal){
    const units=new Set(ops.filter(o=>o.chains.includes(r.chain)&&isIdentity(o.matrix)&&o.t.length()<.0001).map(o=>o.unit))
    if(!units.size)return fail('The selected chain lacks an assembly identity operation.')
    ops=ops.filter(o=>units.has(o.unit))
  }
  const sites=r.atoms.filter(i=>occupied(model.atoms[i]))
  if(!sites.length)return fail('No occupied heavy atoms at this site.')
  if(sites.length>300||ops.length>384||model.atoms.length*ops.length>6e6)return fail('This search exceeds the local review limit. Use a smaller structure or site.')
  const origin=point(model.atoms[sites[0]])
  let span=radius
  for(const i of sites)span=Math.max(span,radius+origin.distanceTo(model.atoms[i]))
  const margin=crystal?[0,1,2].map(k=>span*Math.hypot(...[0,3,6].map(j=>inverse.elements[k+j]))):[0,0,0]
  if(margin.some(v=>v>4))return fail('The site is too large for this cell. Choose a smaller residue or radius.')
  let checks=0
  for(const item of ops){
    const op=item.matrix?item:fractional(item,B,inverse)
    if(!op){warnings.push('Skipped unsupported operator '+item.id+'.');continue}
    const identity=isIdentity(op.matrix)
    const contacts=new Map()
    for(let j=0;j<model.atoms.length;j++){
      const atom=model.atoms[j],other=model.residues[atom.ri]
      if(!occupied(atom)||(!crystal&&!op.chains.includes(other.chain)))continue
      const p=point(atom).applyMatrix3(op.matrix).add(op.t)
      const f=crystal?origin.clone().sub(p).applyMatrix3(inverse).toArray():[0,0,0]
      const [a,b,c]=f.map((v,k)=>Math.ceil(v-margin[k]-1e-8)), end=f.map((v,k)=>Math.floor(v+margin[k]+1e-8))
      if(![a,b,c,...end].every(Number.isSafeInteger))return fail('Invalid cell or coordinate range.')
      for(let x=a;x<=end[0];x++)for(let y=b;y<=end[1];y++)for(let z=c;z<=end[2];z++){
        if((checks+=sites.length)>2e7)return fail('The search exceeds the local review limit. Choose a smaller radius.')
        const offset=op.t.clone()
        if(crystal)offset.add(new V(x,y,z).applyMatrix3(B))
        const original=identity&&offset.length()<.0001
        if(original&&(crystal||other.chain===r.chain))continue
        const target=point(atom).applyMatrix3(op.matrix).add(offset)
        for(const i of sites){
          const d=target.distanceTo(model.atoms[i])
          if(d>radius||!compatible(atom,model.atoms[i]))continue
          const key=[x,y,z,atom.ri].join(',')
          if(contacts.has(key)&&contacts.get(key).distance<=d)continue
          const label=crystal?'Crystal '+op.id+' ['+[x,y,z].join(',')+']':'Assembly '+op.unit+' · BIOMT '+op.id
          contacts.set(key,{label,original,i,j,ri:atom.ri,distance:d,matrix:op.matrix,offset})
        }
      }
    }
    if(rows.length+contacts.size>5000)return fail('Too many contacts. Decrease the radius.')
    rows.push(...contacts.values())
  }
  rows.sort((a,b)=>a.distance-b.distance)
  return {rows,warnings}
}

const donorNames=new Set('ARG:NE ARG:NH1 ARG:NH2 ASN:ND2 GLN:NE2 LYS:NZ TRP:NE1 HIS:ND1 HIS:NE2 SER:OG THR:OG1 TYR:OH'.split(' '))
const acceptorNames=new Set('ASP:OD1 ASP:OD2 GLU:OE1 GLU:OE2 ASN:OD1 GLN:OE1 HIS:ND1 HIS:NE2 SER:OG THR:OG1 TYR:OH'.split(' '))
export function hydrogenContacts(model,ri,{cutoff=3.5,minAngle=120,explicit=false,group='all',crossChain=false}={}){
  valid(cutoff,2,5);valid(minAngle,0,180)
  const {atoms,residues}=model, site=residues[ri], hydrogens=new Map(), bonded=new Set()
  for(const [i,j] of model.bonds){
    for(const [x,y] of [[i,j],[j,i]]){
      if(atoms[x].ri===ri)bonded.add(x*atoms.length+y)
      if(!hydrogen(atoms[y])||atoms[y].occupancy<=0||!compatible(atoms[x],atoms[y]))continue
      if(!hydrogens.has(x))hydrogens.set(x,[])
      hydrogens.get(x).push(y)
    }
  }
  const polar=[]
  atoms.forEach((a,i)=>{
    if(!occupied(a)||!['N','O'].includes(a.element))return
    const r=residues[a.ri], key=r.name+':'+a.name, w=water(r)&&a.element==='O'
    if(!amino.has(r.name)&&!w)return
    const hs=hydrogens.get(i)||[]
    const backbone=!w&&['O','OXT','N'].includes(a.name)
    const donor=w||donorNames.has(key)||a.name==='N'&&(r.name!=='PRO'||hs.length>0)
    const acceptor=w||((a.name==='O'||a.name==='OXT'||acceptorNames.has(key))&&!a.charge?.includes('+')&&!(a.element==='N'&&hs.length))
    polar.push({i,r,a,hs,donor,acceptor,group:w?'water':backbone?'backbone':'side'})
  })
  const result=[]
  for(const x of polar.filter(p=>p.a.ri===ri))for(const y of polar){
    if(y.a.ri===ri||crossChain&&y.r.chain===site.chain||group!=='all'&&group!==y.group||
      !compatible(x.a,y.a)||bonded.has(x.i*atoms.length+y.i))continue
    const d=distance(x.a,y.a)
    if(d>cutoff||d<1.5)continue
    const candidates=[]
    for(const [donor,acceptor] of [[x,y],[y,x]]){
      if(!donor.donor||!acceptor.acceptor)continue
      let best=null,h=null
      for(const k of donor.hs){
        if(!compatible(atoms[k],acceptor.a))continue
        let v
        try{v=measure(model,[donor.i,k,acceptor.i])}catch{continue}
        if(v>=(best??0)){h=k;best=v}
      }
      if(best===null?explicit:best<minAngle)continue
      candidates.push({i:x.i,j:y.i,ri:y.a.ri,donor:donor.i,acceptor:acceptor.i,h,angle:best,distance:d})
    }
    if(candidates.length)result.push(candidates.sort((a,b)=>(b.angle??-1)-(a.angle??-1))[0])
  }
  return result.sort((a,b)=>a.distance-b.distance)
}
