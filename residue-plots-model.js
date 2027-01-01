import {measure} from './model.js'
import {sidechains,representative} from './quality.js'
import {surfaceAtoms,previewLimit} from './surface.js'
import {selectedSites} from './bookmarks.js'
import {hashText,inspectionPDB,revisionLineage} from './observation-link.js'
import {csv} from './reports.js'
import {contours} from './residue-plots-contours.js'

export const metrics={
  rama:['Ramachandran','°'],exposed:['Solvent exposure','Å²'],polar:['Polar area','Å²'],
  nonpolar:['Nonpolar area','Å²'],hydropathy:['Hydropathy','unitless'],rotatable:['Rotatable bonds','bonds']
}
export const methods={
  rama:'Richardson Lab, Duke University · Top8000, Williams et al. (2018) doi.org/10.1002/pro.3330 · CC BY 4.0. Approximate classes at the nearest 2° grid center. Review points near contour boundaries.',
  exposed:'Shrake–Rupley estimate · 192 samples per heavy atom, 1.4 Å probe. Internal cavities may contribute.',
  polar:'Exposed area on N, O and atoms with explicit nonzero formal charge.',
  nonpolar:'Remaining exposed area, including neutral C and S by convention.',
  hydropathy:'Kyte–Doolittle (1982) residue scale · no sequence averaging. Higher values are more hydrophobic.',
  rotatable:'Template estimate of side-chain torsions with nonterminal heavy atoms. Excludes backbone, ring and conjugated C–N bonds. Crosslinked side chains are unscored.'
}
export const scope='All chains of this entry, including hidden chains and ligand occlusion. Excludes other entries, water and hydrogen. Major occupied heavy-atom conformer per residue.'
// https://web.expasy.org/protscale/pscale/Hphob.Doolittle.html
const kd={ALA:1.8,ARG:-4.5,ASN:-3.5,ASP:-3.5,CYS:2.5,GLN:-3.5,GLU:-3.5,GLY:-.4,HIS:-3.2,ILE:4.5,
  LEU:3.8,LYS:-3.9,MET:1.9,PHE:2.8,PRO:-1.6,SER:-.8,THR:-.7,TRP:-.9,TYR:-1.3,VAL:4.2}
// Number of non-ring heavy-atom chi axes in the standard complete template.
const rotors={ALA:0,ARG:4,ASN:2,ASP:2,CYS:1,GLN:3,GLU:3,GLY:0,HIS:2,ILE:2,
  LEU:2,LYS:4,MET:3,PHE:2,PRO:0,SER:1,THR:1,TRP:2,TYR:2,VAL:1}
const classes=['Outlier','Allowed','Favored']
export function ramaClass(reference,phi,psi) {
  if(!reference||!Number.isFinite(phi)||!Number.isFinite(psi))return 'Missing'
  const index=a=>Math.floor(((a+180)%360+360)%360/2)
  const row=contours[reference][index(psi)],x=index(phi)
  for(let i=0;i<row.length;i+=3)if(x>=row[i]&&x<row[i+1])return classes[row[i+2]]
  return 'Outlier'
}

const samples=Array.from({length:192},(_,i)=>{
  const z=1-(2*i+1)/192, radius=Math.sqrt(1-z*z), t=i*Math.PI*(3-Math.sqrt(5))
  return [radius*Math.cos(t),radius*Math.sin(t),z]
})
const charged=a=>/^[1-9][+-]$/.test(a.charge)
// Spatial buckets contain every possible occluder in the central or adjacent
// cell. A density guard rejects the whole estimate instead of partial sums.
function exposure(model,rows){
  const {ids,radii,overflow,approximate}=surfaceAtoms(model,model.residues.map(()=>true),'visible')
  if(overflow)return 'Area unavailable above '+previewLimit.toLocaleString()+' heavy atoms'
  const grid=new Map(),totals=new Map(),cell=(i,j,k)=>i+','+j+','+k
  for(let p=0;p<ids.length;p++){
    const index=ids[p],{x,y,z,ri}=model.atoms[index],radius=radii[p]+1.4
    if(![x,y,z].every(Number.isFinite))return 'Invalid coordinates'
    const i=Math.floor(x/7),j=Math.floor(y/7),k=Math.floor(z/7),key=cell(i,j,k)
    if(!grid.has(key))grid.set(key,[])
    grid.get(key).push({x,y,z,i,j,k,index,ri,radius,r2:radius*radius})
  }
  let budget=10_000_000
  for(const atoms of grid.values())for(const a of atoms){
    const near=[]
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
      const bucket=grid.get(cell(a.i+i,a.j+j,a.k+k))
      if(!bucket)continue
      if((budget-=bucket.length)<0)return 'Area unavailable at extreme local density'
      for(const b of bucket)if(a!==b&&(b.x-a.x)**2+(b.y-a.y)**2+(b.z-a.z)**2<(a.radius+b.radius)**2)near.push(b)
    }
    let accessible=0
    sample:for(const [u,v,w] of samples){
      const x=a.x+u*a.radius,y=a.y+v*a.radius,z=a.z+w*a.radius
      for(const b of near)if((b.x-x)**2+(b.y-y)**2+(b.z-z)**2<b.r2)continue sample
      accessible++
    }
    const atom=model.atoms[a.index],polar=['N','O'].includes(atom.element)||charged(atom)
    const sums=totals.get(a.ri)??{polar:0,nonpolar:0,sideArea:0,sideAtoms:[]}
    if(!polar&&accessible&&sidechains.get(model.residues[a.ri].name)?.includes(atom.name)){
      sums.sideArea+=4*Math.PI*a.r2*accessible/samples.length
      sums.sideAtoms.push(a.index)
    }
    sums[polar?'polar':'nonpolar']+=4*Math.PI*a.r2*accessible/samples.length
    totals.set(a.ri,sums)
  }
  for(const r of rows){
    const sums=totals.get(r.ri)
    if(!sums||!r.complete)continue
    r.polar=sums.polar
    r.nonpolar=sums.nonpolar
    r.exposed=sums.polar+sums.nonpolar
    r.sideArea=sums.sideArea
    r.sideAtoms=sums.sideAtoms
  }
  return approximate?approximate+' atoms use a fallback radius of 1.70 Å':''
}

const cache=new WeakMap()
export function residueReport(model){
  if(cache.has(model))return cache.get(model)
  const {atoms,residues,bonds}=model,rows=[],chains=new Map(),linked=new Set(),edges=new Set()
  const key=(a,b)=>Math.min(a,b)*atoms.length+Math.max(a,b)
  const sites=residues.map(r=>representative(atoms,r.atoms.filter(i=>!['H','D','T'].includes(atoms[i].element))))
  for(const [i,j] of bonds){
    edges.add(key(i,j))
    if(atoms[i].ri!==atoms[j].ri)for(const item of [atoms[i],atoms[j]])
      if(sidechains.get(residues[item.ri].name)?.includes(item.name))linked.add(item.ri)
  }
  function peptide(i){
    const a=residues[i],b=residues[i+1],c=sites[i]?.get('C'),n=sites[i+1]?.get('N')
    return a&&b&&!a.hetero&&!b.hetero&&a.chain===b.chain&&a.segment===b.segment&&
      sidechains.has(a.name)&&sidechains.has(b.name)&&edges.has(key(c,n))&&measure(model,[c,n])<1.85
  }
  function angle(ids){
    if(ids.includes(undefined))return null
    try{const a=measure(model,ids);return Number.isFinite(a)?a:null}catch{return null}
  }
  for(const [ri,r] of residues.entries()){
    if(r.hetero)continue
    const {name,chain,number,icode='',segment=0}=r,site=sites[ri],standard=sidechains.has(name)
    const n=site.get('N'),ca=site.get('CA'),c=site.get('C'),prev=peptide(ri-1),next=peptide(ri)
    const phi=prev?angle([sites[ri-1].get('C'),n,ca,c]):null
    const psi=next?angle([n,ca,c,sites[ri+1].get('N')]):null
    const omega=name==='PRO'&&prev?angle([sites[ri-1].get('CA'),sites[ri-1].get('C'),n,ca]):null
    const reference=!standard?null:name==='GLY'?'Glycine':name==='PRO'?
      (omega==null?null:Math.abs(omega)<30?'cis-Pro':'trans-Pro'):
      next&&residues[ri+1].name==='PRO'?'Pre-Pro':['ILE','VAL'].includes(name)?'Ile/Val':'General'
    const quality=ramaClass(reference,phi,psi),missing=[]
    if(!standard)missing.push('Nonstandard polymer')
    if(phi==null)missing.push('φ unavailable')
    if(psi==null)missing.push('ψ unavailable')
    if(name==='PRO'&&omega==null)missing.push('Proline ω unavailable')
    const absent=standard?['N','CA','C','O',...sidechains.get(name)].filter(k=>!site.has(k)):[]
    if(absent.length)missing.push('Missing '+absent.join(' '))
    if(linked.has(ri))missing.push('Side-chain crosslink')
    const complete=standard&&!absent.length,charges=[...site.values()].filter(i=>charged(atoms[i]))
    const chargeSource=(charges.length?'Explicit formal charges on '+charges.map(i=>atoms[i].name+' '+atoms[i].charge).join(', '):'No explicit formal charges')+'. No partial charges inferred.'
    const rotatable=complete&&!linked.has(ri)?rotors[name]:null
    const row={ri,name,chain,number,icode,segment,order:rows.length+1,phi,psi,reference,quality,complete,chargeSource,
      exposed:null,polar:null,nonpolar:null,hydropathy:standard?kd[name]:null,rotatable,missing:missing.join(' · ')}
    rows.push(row)
    if(!chains.has(chain))chains.set(chain,{chain,total:0,Outlier:0,Missing:0,Favored:0,Allowed:0})
    const stats=chains.get(chain)
    stats.total++
    stats[quality]++
  }
  const areaNote=exposure(model,rows)
  const report={rows,chains:[...chains.values()],areaNote,byIndex:new Map(rows.map(r=>[r.ri,r]))}
  cache.set(model,report)
  return report
}

// Plot history is local to this window. Remember molecular identity, never tab,
// residue or atom offsets. A later revision may have shifted all three.
export const plotModelId=d=>String(d.model.cif?.model??d.original?.model?.cif?.model??d.model.modelId??1)
export function plotTarget(d,ri,metric,atom){
  if(!d||d.preview||!Object.hasOwn(metrics,metric))throw Error('Choose a point on the current revision.')
  const r=d.model.residues[ri]
  if(!r||r.hetero)throw Error('Choose a polymer residue.')
  const atoms=d.model.atoms
  if(atom==null){
    const sites=representative(atoms,r.atoms)
    atom=sites.get('CA')??sites.get('P')??sites.values().next().value??r.atoms[0]
  }
  const a=atoms[atom]
  if(!a||a.ri!==ri||!r.atoms.includes(atom))throw Error('Choose an atom in this residue.')
  const {chain,name,number,icode,segment}=r
  return {entryId:d.entryId,title:d.name,revision:d.cursor,model:plotModelId(d),metric,
    site:{chain,name,number,icode,segment},
    atom:{name:a.name,altloc:a.altloc,element:a.element,serial:a.serial},
    coordinates:[a.x,a.y,a.z]}
}

export function locatePlotTarget(entries,target){
  const matches=entries.filter(d=>d.entryId===target.entryId)
  if(matches.length!==1)throw Error('The original entry is closed or ambiguous. Reopen the correct entry first.')
  const d=matches[0]
  if(d.preview||plotModelId(d)!==target.model)throw Error('The original model is unavailable. Check the model or close the preview.')
  const same=(row,keys)=>Object.entries(keys).every(([k,v])=>row[k]===v)
  const sites=d.model.residues.filter(r=>!r.hetero&&same(r,target.site))
  if(sites.length!==1)throw Error('Residue identity changed or is ambiguous. Pick a fresh point.')
  const ri=d.model.residues.indexOf(sites[0])
  const atoms=sites[0].atoms.filter(i=>d.model.atoms[i]?.ri===ri&&same(d.model.atoms[i],target.atom))
  if(atoms.length!==1)throw Error('The original atom, serial or alternate location changed. Pick a fresh point.')
  const a=d.model.atoms[atoms[0]]
  return {doc:d,tab:entries.indexOf(d),ri,atom:atoms[0],
    changed:d.cursor!==target.revision||[a.x,a.y,a.z].some((x,i)=>x!==target.coordinates[i])}
}

export function residueCSV(doc){
  const {rows,areaNote}=residueReport(doc.model),selection=new Set(selectedSites(doc.options))
  const a=doc.model.atoms[doc.options.atom]
  const atom=r=>a&&a.ri===r.ri&&doc.options.selected===r.ri?[a.name,a.serial,a.altloc]:['','','']
  return csv([['entry_id','revision','selected','active','residue_index','polymer_order','chain','number','insertion','segment','name',
    'phi_deg','psi_deg','reference','quality_2deg','exposure_A2','polar_A2','nonpolar_A2','hydropathy_KD','side_chain_rotors',
    'missing','charge_source','area_note','scope','sampling','reference_source','model_id','selected_atom_name','selected_atom_serial','selected_atom_altloc'],
    ...rows.map(r=>[doc.entryId,doc.cursor,selection.has(r.ri),doc.options.selected===r.ri,r.ri,r.order,r.chain,r.number,r.icode,r.segment,r.name,
      r.phi,r.psi,r.reference,r.quality,r.exposed,r.polar,r.nonpolar,r.hydropathy,r.rotatable,r.missing,r.chargeSource,areaNote,scope,methods.exposed,methods.rama,
      plotModelId(doc),...atom(r)])])
}

export async function residuePin(doc,metric){
  const {model,cursor:revision,entryId}=doc,{options}=doc,{areaNote,byIndex}=residueReport(model)
  const r=byIndex.get(options.selected)
  if(!r||doc.preview||!Object.hasOwn(metrics,metric))throw Error('Select a polymer residue on the current revision.')
  const {ri,chain,number,icode,segment,name,quality,chargeSource,reference,missing}=r
  const {phi,psi,exposed,polar,nonpolar,hydropathy,rotatable}=r
  const values={phi,psi,exposed,polar,nonpolar,hydropathy,rotatable}
  const atom=options.atom,a=model.atoms[atom]
  const target=a?.ri===ri?plotTarget(doc,ri,metric,atom):null
  const siteAtom=a?.ri===ri?'Selected atom '+a.name+' #'+a.serial+(a.altloc?' alt '+a.altloc:''):''
  const context=[selectedSites(options).length+' selected','Model '+plotModelId(doc),siteAtom,scope,areaNote].filter(Boolean).join(' · ')
  const [lineage,structureHash]=await Promise.all([revisionLineage(doc),hashText(inspectionPDB(model))])
  if(doc.entryId!==entryId||doc.model!==model||doc.cursor!==revision||doc.preview||doc.options.selected!==ri||doc.options.atom!==atom)
    throw Error('Selection or revision changed. Pick the point again.')
  const method=(['polar','nonpolar'].includes(metric)?methods.exposed+' ':'')+methods[metric]
  return {format:'peptide-studio-residue/1',entryId,revision,structureHash,lineage,modelId:plotModelId(doc),target,site:{ri,chain,number,icode,segment,name},
    metric,value:metric==='rama'?null:values[metric],units:metrics[metric][1],values,quality,chargeSource,context,method,reference,missing}
}
