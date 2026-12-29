import {preparationFromMol} from './ligand-states.js'
import {toPDB} from './model.js'
import {sidechains} from './quality.js'
import {parseSDF} from './ligand.js'
import {csv} from './reports.js'

const xyz=a=>[a.x,a.y,a.z]
const heavy=a=>!['H','D','T'].includes(a.element)
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
export const siteName=r=>(r.chain||'–')+':'+r.number+r.icode+' '+r.name
export const proteinChains=m=>[...new Set(m.residues.filter(r=>!r.hetero).map(r=>r.chain))]
export const fmt=n=>Number(n.toFixed(3))
export const labelOf=m=>m.name||'Unnamed molecule'
export const water=r=>['HOH','WAT','DOD'].includes(r.name)
export function checkGrid({center,size}) {
  if(!vector(center)||!vector(size)||center.some(v=>Math.abs(v)>10000))throw Error('Enter three valid spatial coordinates and lengths.')
  const volume=size[0]*size[1]*size[2]
  if(size.some(v=>v<4||v>60)||volume>64000)throw Error('Use full side lengths of 4–60 Å and a total volume up to 64,000 Å³.')
  return volume
}

export function readDocking(data) {
  if(data==null)return {library:[],boxes:[]}
  const {library,boxes}=data
  if(!Array.isArray(library)||library.length>256||!Array.isArray(boxes)||boxes.length>64)
    throw Error('Invalid project library. Use up to 256 ligands and 64 saved boxes.')
  let bytes=0
  return {library:library.map(entry=>{
    if(typeof entry?.mol!=='string'||typeof entry.fields!=='string'||(bytes+=entry.mol.length+entry.fields.length)>8000000)
      throw Error('The project ligand library exceeds 8 MB or contains invalid data.')
    const records=parseSDF(entry.mol)
    if(records.length!==1||/^\$\$\$\$/m.test(entry.fields))throw Error('Invalid saved ligand.')
    preparationFromMol(records[0].mol)
    return {mol:records[0].mol,fields:entry.fields}
  }),boxes:boxes.map(b=>{
    checkGrid(b)
    if(typeof b.name!=='string'||!b.name.trim()||b.name.length>65||
      !Array.isArray(b.chains)||!b.chains.every(c=>typeof c==='string'&&c.length<=1)||b.chains.length>128)
      throw Error('Invalid saved binding site.')
    return {center:b.center.slice(),size:b.size.slice(),name:b.name,chains:b.chains.slice()}
  })}
}
export function importRecords(data,text) {
  const records=parseSDF(text)
  if(!records.length)throw Error('No ligand records in this file.')
  const list=data.library.slice(),index=new Map(list.map((r,i)=>[r.mol+'\n'+r.fields,i]))
  let first
  for(const r of records) {
    const key=r.mol+'\n'+(r.fields||'')
    if(!index.has(key)){
      index.set(key,list.length)
      list.push({mol:r.mol,fields:r.fields||''})
    }
    first??=index.get(key)
  }
  return {data:readDocking({...data,library:list}),first,added:list.length-data.library.length}
}
export function placed(record,center) {
  if(!center)return record
  const heavyAtoms=record.atoms.filter(heavy)
  if(!heavyAtoms.length)throw Error('The molecule has no heavy atoms.')
  const shift=center.map((v,i)=>v-heavyAtoms.reduce((sum,a)=>sum+xyz(a)[i],0)/heavyAtoms.length)
  return {...record,atoms:record.atoms.map(a=>({...a,x:a.x+shift[0],y:a.y+shift[1],z:a.z+shift[2]}))}
}
export function recordBox(r,padding=5) {
  const atoms=r.atoms.filter(heavy)
  if(!atoms.length)throw Error('The molecule has no heavy atoms.')
  const axes=[0,1,2].map(i=>atoms.map(a=>xyz(a)[i]))
  return {center:axes.map(v=>fmt((Math.min(...v)+Math.max(...v))*.5)),
          size:axes.map(v=>fmt(Math.max(4,Math.max(...v)-Math.min(...v)+padding*2)))}
}
export function receptorReport(m,chains,grid) {
  const use=new Set(chains),keep=new Set(),issues=[],omitted=new Map(),ids=new Set(),segments=new Map()
  let protons=0,inside=0,count=0,residues=0
  if(!use.size)issues.push('Select at least one protein chain.')
  if(use.size>62||chains.some(c=>!/^([A-Za-z0-9])?$/.test(c)))issues.push('Choose up to 62 single-letter or numeric chain IDs.')
  if(m.header.some(l=>l.startsWith('LINK  ')&&[21,51].some(i=>use.has(l[i]?.trim()))||
    l.startsWith('MODRES')&&use.has(l[16]?.trim())))
    issues.push('Resolve LINK or modified residue records on selected chains before docking.')
  m.residues.forEach((r,i)=>{
    if(r.hetero||!use.has(r.chain)) {
      const label=r.hetero?r.name:'Chain '+(r.chain||'–')
      omitted.set(label,(omitted.get(label)||0)+1)
      return
    }
    residues++
    const tag=siteName(r)
    const atoms=r.atoms.map(j=>m.atoms[j])
    const names=new Set(atoms.map(a=>a.name))
    if(!sidechains.has(r.name))issues.push(tag+' is not a standard amino acid.')
    else {
      const absent=['N','CA','C','O',...sidechains.get(r.name)].filter(n=>!names.has(n))
      if(absent.length)issues.push(tag+' is missing '+absent.join(', ')+'.')
    }
    const key=JSON.stringify([r.chain,r.number,r.icode])
    if(ids.has(key)||names.size!==atoms.length||atoms.some(a=>a.altloc||!(a.occupancy>0&&a.occupancy<=1)))
      issues.push(tag+' has ambiguous or unoccupied positions.')
    if(segments.has(r.chain)&&segments.get(r.chain)!==r.segment)issues.push(tag+' starts another segment with the same chain ID.')
    ids.add(key)
    segments.set(r.chain,r.segment)
    for(const a of atoms) {
      if(!heavy(a)){protons++;continue}
      count++
      keep.add(a.serial)
      if(grid&&xyz(a).every((v,k)=>Math.abs(v-grid.center[k])<=grid.size[k]*.5))inside++
    }
  })
  if(use.size!==segments.size)issues.push('A selected chain no longer exists in this revision.')
  if(grid&&!inside)issues.push('The search box contains no receptor atom. Center it on a binding site.')
  if(m.bonds.some(([a,b])=>{
    const x=m.atoms[a],y=m.atoms[b]
    return heavy(x)&&heavy(y)&&keep.has(x.serial)!==keep.has(y.serial)
  }))issues.push('The selected receptor would break a link to an excluded component.')
  return {count,residues,protons,inside,omitted:[...omitted],issues}
}
// Keep annotations only when both ends survive the coordinate selection.
// A serial assignment belongs to its source model, including when two tabs
// start with the same chain names and serials.
export function proteinPDB(parts,remark) {
  const out={header:remark?[remark]:[],residues:[],atoms:[],conect:[]}
  const used=new Set()
  let ss=0
  for(const {model:m,chains,moving=[]} of parts) {
    const serials=new Map(),sulfur=new Map(),seen=new Set()
    let last
    for(const r of m.residues) {
      if(r.hetero||!chains.has(r.chain))continue
      const chain=chains.get(r.chain)
      if(!last||last.chain!==r.chain||last.segment!==r.segment) {
        if(used.has(chain))throw Error('Resolve repeated protein chain IDs across separate segments before docking.')
        used.add(chain)
        seen.add(r.chain)
      }
      last=r
      const ri=out.residues.length
      out.residues.push({...r,chain,segment:used.size})
      for(const i of r.atoms) {
        const a=m.atoms[i]
        if(!heavy(a))continue
        if(a.altloc)throw Error('Resolve alternate protein positions before docking.')
        const serial=parts.length>1?out.atoms.length+1:a.serial
        if(serial>99999)throw Error('The model exceeds the PDB serial limit.')
        if(serials.has(a.serial))throw Error('Duplicate protein atom serial.')
        serials.set(a.serial,serial)
        out.atoms.push({...a,serial,ri,anisou:undefined})
        if(r.name==='CYS'&&a.name==='SG') {
          const key=r.chain+':'+r.number+r.icode
          if(sulfur.has(key))throw Error('Ambiguous cysteine at '+key+'.')
          sulfur.set(key,a)
        }
      }
    }
    if(!seen.size||seen.size!==chains.size)throw Error('Could not find all selected protein chains.')
    for(const [i,j] of m.bonds) {
      const a=m.atoms[i],b=m.atoms[j]
      if(!heavy(a)||!heavy(b))continue
      const left=serials.has(a.serial),right=serials.has(b.serial)
      if(left!==right||left&&moving.includes(m.residues[a.ri].chain)!==moving.includes(m.residues[b.ri].chain))
        throw Error('A covalent bond would cross the partner or selection boundary.')
    }
    for(const [a,b] of m.conect)if(serials.has(a)&&serials.has(b))
      out.conect.push([serials.get(a),serials.get(b)])
    for(const line of m.header) {
      if(!line.startsWith('SSBOND'))continue
      const [c,d]=[15,29].map(i=>line.slice(i,i+1).trim())
      if(!chains.has(c)&&!chains.has(d))continue
      if(!chains.has(c)||!chains.has(d)||moving.includes(c)!==moving.includes(d))
        throw Error('A disulfide would cross the partner or selection boundary.')
      const [a,b]=[15,29].map(i=>sulfur.get(line.slice(i,i+1).trim()+':'+line.slice(i+2,i+6).trim()+line.slice(i+6,i+7).trim()))
      if(!a||!b||[59,66].some(i=>!['','1555'].includes(line.slice(i,i+6).trim())))
        throw Error('Resolve missing or symmetry-related disulfide atoms before docking.')
      const distance=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
      if(!(distance>1.5&&distance<3))throw Error('Check the disulfide distance before exporting this pose.')
      if(++ss>999)throw Error('The model exceeds the PDB disulfide record limit.')
      out.header.push('SSBOND '+String(ss).padStart(3)+line.slice(10,15)+(chains.get(c)||' ')+
        line.slice(16,29)+(chains.get(d)||' ')+line.slice(30,73).padEnd(43)+distance.toFixed(2).padStart(5))
    }
  }
  return toPDB(out)
}
export function receptorPDB(m,chains) {
  const check=receptorReport(m,chains)
  if(check.issues.length)throw Error(check.issues[0])
  return proteinPDB([{model:m,chains:new Map(chains.map(c=>[c,c]))}],'REMARK 900 SELECTED PROTEIN HEAVY ATOMS')
}
export const fixedProtocol='vinardo-fixed-v1'
export function recipe({record,chains,grid,seeds,modes,exhaustiveness,energy_range,geometry,reference,scoring='vina',rescore,flex}) {
  if(!['vina','vinardo'].includes(scoring))throw Error('Select Vina or Vinardo scoring.')
  if(rescore!==undefined&&(rescore!==fixedProtocol||scoring!=='vina'||flex?.length))
    throw Error('Fixed Vinardo rescoring requires a rigid receptor and Vina search.')
  checkGrid(grid)
  if(!record||record.approximate)throw Error('Import a MOL or SDF with reviewed bond orders and charges before docking.')
  if(record.mol.length>64000||record.atoms.length<2||record.atoms.length>256||!record.bonds.length||record.bonds.length>512)
    throw Error('Use a connected V2000 ligand of 2–256 atoms with up to 512 bonds and a MOL block up to 64 KB.')
  if(!['generate','keep'].includes(geometry)||(!record.is3D&&geometry==='keep'))throw Error('Generate a 3D conformer for a 2D input.')
  const preparation=preparationFromMol(record.mol)
  if(preparation&&reference)throw Error('A generated conformer cannot be an experimental reference pose.')
  if(reference&&geometry!=='keep')throw Error('A reference pose needs original 3D coordinates in the receptor frame.')
  if(reference&&record.atoms.some(a=>heavy(a)&&xyz(a).some((v,k)=>Math.abs(v-grid.center[k])>grid.size[k]/2)))
    throw Error('The search box must contain all reference heavy atoms.')
  if(!/^\d+(?:(?:\s*,\s*|\s+)\d+)*$/.test(String(seeds).trim()))throw Error('Separate positive whole-number seeds with commas or spaces.')
  const values=String(seeds).trim().split(/[\s,]+/).map(Number)
  if(!values.length||values.length>12||values.some(v=>!Number.isInteger(v)||v<=0||v>=2147483648)||new Set(values).size!==values.length)
    throw Error('Enter up to 12 distinct positive 32-bit seeds.')
  if(!Number.isInteger(modes)||modes<1||modes>15||!Number.isInteger(exhaustiveness)||exhaustiveness<1||exhaustiveness>64||
    !(energy_range>=.1&&energy_range<=50))throw Error('Use 1–15 poses, 1–64 exhaustiveness and 0.1–50 kcal/mol range.')
  if(!chains.length)throw Error('Select a receptor chain.')
  return {ligand:record.mol,...(preparation?{preparation}:{}),name:labelOf(record).slice(0,60),chains,...grid,seeds:values,modes,exhaustiveness,energy_range,reference,geometry,
    ...(scoring==='vina'?{}:{scoring}),...(rescore?{rescore}:{})}
}
export const rescoreColumns=['fixed_protocol','fixed_vinardo_kcal_mol','fixed_vinardo_rank','positions_gained','pose_pdbqt_sha256']
export const rescoreValues=(p,pose)=>[p.rescore,pose.vinardoScore,pose.vinardoRank,pose.rank-pose.vinardoRank,pose.pdbqtSha256]
export function scoreCSV(job) {
  const {settings:p}=job
  return csv([['task','ligand','chains','seed','rank',(p.scoring??'vina')+'_score_kcal_mol','reference_rmsd_A','symmetry_rmsd_A','symmetry_note','moving_sites','center_A','box_size_A','exhaustiveness','energy_range_kcal_mol','geometry','clash_pairs_lt_2_A',
    ...(p.preparation?['state_type','state_id','formal_charge','input_conformer','embedding_seed','source_sha256','atom_map_1_based']:[]),
    ...(p.rescore?[...rescoreColumns,'vina_sha256']:[])],
    ...job.poses.map(v=>[job.id,p.name,p.chains.join(','),v.seed,v.rank,v.score,v.rmsd,v.symmetryRmsd,v.symmetryWarning,p.flex?.join(','),p.center.join(' '),p.size.join(' '),p.exhaustiveness,p.energy_range,p.geometry,v.clashPairs,
      ...(p.preparation?[p.preparation.kind,p.preparation.state,p.preparation.charge,p.preparation.conformer,p.preparation.seed,p.preparation.sourceSha256,p.preparation.atomMap.join(' ')]:[]),
      ...(p.rescore?[...rescoreValues(p,v),job.engine.vina_sha256]:[])])])
}

export function flexSites(m,chains,grid) {
  return m.residues.flatMap((r,ri)=>{
    const key=r.chain+':'+r.number
    if(r.hetero||r.icode||!chains.includes(r.chain)||!/^[A-Za-z0-9]:[1-9]\d{0,3}$/.test(key)||
       !sidechains.has(r.name)||['GLY','ALA','CYS','PRO'].includes(r.name))return []
    const atoms=r.atoms.map(i=>m.atoms[i]).filter(heavy)
    const names=new Set(atoms.map(a=>a.name))
    if(names.size!==atoms.length||atoms.some(a=>a.altloc||!(a.occupancy>0&&a.occupancy<=1))||
       ['N','CA','C','O',...sidechains.get(r.name)].some(n=>!names.has(n)))return []
    const group=atoms.filter(a=>!['N','C','O','OXT'].includes(a.name))
    if(!group.every(a=>xyz(a).every((v,j)=>Math.abs(v-grid.center[j])<=grid.size[j]/2)))return []
    return [{key,ri,name:r.name,atoms:group.filter(a=>a.name!=='CA').map(a=>a.name)}]
  })
}

// The prepared receptor has no input hydrogens. Hide stale hydrogens in the
// preview, and use the heavy-atom export when opening a flexible complex.
export function flexReceptor(model,p,pose) {
  if(!p.flex?.length){
    if(pose.flex?.length)throw Error('Unexpected flexible coordinates.')
    return model
  }
  const eligible=flexSites(model,p.chains,p).filter(site=>p.flex.includes(site.key))
  const targets=new Map(),removed=new Set(),atoms=model.atoms.slice(),residues=model.residues.slice()
  if(!pose.flex?.length||eligible.length!==p.flex.length)throw Error('Cannot match the flexible receptor to this revision.')
  for(const {key,ri,atoms:names} of eligible) {
    const r=model.residues[ri]
    for(const i of r.atoms) {
      const a=atoms[i]
      if(names.includes(a.name))targets.set(key+':'+a.name,i)
      if(!heavy(a))removed.add(i)
    }
    residues[ri]={...r,atoms:r.atoms.filter(i=>!removed.has(i))}
  }
  for(const a of pose.flex) {
    const id=a.chain+':'+a.number+':'+a.name,i=targets.get(id)
    if(i==null||!vector(xyz(a))||xyz(a).some(v=>Math.abs(v)>10000)||
        (a.name==='CB'&&Math.hypot(...xyz(a).map((v,k)=>v-xyz(atoms[i])[k]))>.003))
      throw Error('Invalid side-chain atom in pose.')
    atoms[i]={...atoms[i],x:a.x,y:a.y,z:a.z,anisou:undefined}
    targets.delete(id)
  }
  if(targets.size)throw Error('The pose has incomplete side-chain coordinates.')
  return {...model,edited:true,atoms,residues,hiddenAtoms:removed,bonds:model.bonds.filter(([i,j])=>!removed.has(i)&&!removed.has(j))}
}

// Only compare poses reconstructed from the same submitted atom map.
export function poseDistance(a,b) {
  const x=a.atoms.filter(heavy),y=b.atoms.filter(heavy)
  if(!x.length||x.length!==y.length||x.some((p,i)=>p.element!==y[i].element))
    throw Error('Pose heavy-atom order differs.')
  return Math.sqrt(x.reduce((s,p,i)=>s+(p.x-y[i].x)**2+(p.y-y[i].y)**2+(p.z-y[i].z)**2,0)/x.length)
}
