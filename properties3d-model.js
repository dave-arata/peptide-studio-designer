import {csv} from './reports.js'

const lengths={RDF:210,MORSE:224,WHIM:114,GETAWAY:273,AUTOCORR3D:80}
const methods=['gasteiger','mmff94','mmff94s']
const check=(ok,message)=>{if(!ok)throw Error(message)}
const text=v=>typeof v==='string'
const finite=Number.isFinite
const optional=v=>v===null||finite(v)
const areaValue=v=>v===null||finite(v)&&v>=0
const count=v=>Number.isSafeInteger(v)&&v>=0
const agrees=(a,b)=>Math.abs(a-b)<=1e-6

// A missing calculation is a complete column of nulls, never zeros or a
// partially colored molecule. Only the site charges include bonded hydrogens.
function column(atoms,key,total){
  check(optional(total)&&atoms.every(a=>total===null?a[key]===null:finite(a[key])),
    'Incomplete '+key+' atom values.')
  if(total!==null)check(agrees(atoms.reduce((sum,a)=>sum+a[key],0),total),
    'The '+key+' atom values disagree with their reported total.')
}

export function checkedProperties(model,result,probeRadius=1.4){
  check(result?.version==='ps-properties3d/1'&&text(result.rdkit)&&result.rdkit.length>0&&
    text(result.sha256)&&/^[a-f0-9]{64}$/.test(result.sha256),'Check the 3D properties engine and report version.')
  const {atoms,sasa,charges,families,scalars,formalCharge,hydrogenCount,warnings}=result
  check(finite(probeRadius)&&probeRadius>=.1&&probeRadius<=5&&
    result.probeRadius===probeRadius&&sasa?.probeRadius===probeRadius,'The solvent probe changed. Recalculate the properties.')
  check(model?.is3D&&!model.approximate&&Array.isArray(atoms)&&atoms.length===model.atoms?.length&&
    atoms.length===model.heavyAtoms&&atoms.length>=2&&atoms.length<=96,'Use the original heavy-atom 3D conformer.')
  check(Number.isSafeInteger(formalCharge)&&formalCharge===model.charge,'The formal charge changed.')
  for(const [i,a] of atoms.entries()){
    check(a?.id===i+1&&text(a.element)&&a.element.toUpperCase()===model.atoms[i].element,
      'Atom '+(i+1)+' does not match this conformer.')
    check(finite(a.radius)&&a.radius>0&&count(a.hydrogens)&&areaValue(a.area),
      'Check the radius, area and hydrogen count on atom '+a.id+'.')
  }
  check(count(hydrogenCount)&&atoms.reduce((n,a)=>n+a.hydrogens,0)===hydrogenCount,'The hydrogen count changed.')
  check(text(sasa.method)&&text(sasa.radii)&&areaValue(sasa.area),
    'Missing surface method, radii or total.')
  column(atoms,'area',sasa.area)
  for(const method of methods){
    const entry=charges?.[method]
    check(entry&&text(entry.warning)&&optional(entry.total)&&(entry.total===null||agrees(entry.total,formalCharge)),
      'Check the '+method+' total charge.')
    column(atoms,method,entry.total)
    const bare=method+'Atom'
    if(atoms.some(a=>Object.hasOwn(a,bare)))check(atoms.every(a=>entry.total===null?a[bare]===null:finite(a[bare])),
      'Incomplete '+method+' charges without hydrogens.')
  }
  check(Array.isArray(warnings)&&warnings.every(text),'Unreadable property warnings.')
  const labels=row=>text(row?.id)&&row.id.length&&text(row.label)&&text(row.unit)
  check(Array.isArray(scalars)&&scalars.length>0&&scalars.every(s=>labels(s)&&optional(s.value)&&
    (s.warning===undefined||text(s.warning)))&&new Set(scalars.map(s=>s.id)).size===scalars.length,
    'Check the scalar descriptor names and values.')
  const area=scalars.find(s=>s.id==='SASA')
  check(!area||area.value===sasa.area,'The solvent-accessible area differs between the two summaries.')
  check(Array.isArray(families)&&families.length===Object.keys(lengths).length&&families.every(f=>
    labels(f)&&Object.hasOwn(lengths,f.id)&&Array.isArray(f.values)&&text(f.warning)&&
    (f.length===undefined||f.length===lengths[f.id])&&
    (f.values.length===0?f.warning.length>0:f.values.length===lengths[f.id]&&f.values.every(finite)))&&
    new Set(families.map(f=>f.id)).size===families.length,'A descriptor family is missing, duplicated or incomplete.')
  return result
}

export async function verifiedProperties(model,result,probeRadius=1.4){
  checkedProperties(model,result,probeRadius)
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(model.mol))
  const expected=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
  check(expected===result.sha256,'These measurements belong to another conformer. Recalculate the properties.')
  return result
}

const difference=a=>finite(a.gasteiger)&&finite(a.mmff94)?a.gasteiger-a.mmff94:null
export function overlay(result,key){
  check(methods.includes(key)||key==='area'||key==='difference','Choose a charge or solvent area overlay.')
  const area=key==='area'
  const values=result.atoms.map(a=>key==='difference'?difference(a):a[key])
  check(values.every(optional),'A display value is not finite.')
  const limit=Math.max(0,...values.filter(finite).map(Math.abs))||1
  return {values,kind:area?'area':'charge',limit,unit:area?'Å²':'e'}
}

export function propertyCSV(model,result){
  checkedProperties(model,result,result.probeRadius)
  const {sasa,charges,probeRadius}=result
  const header=['section','id','label','index','value','unit','warning','atom','source_atom','element',
    'x_A','y_A','z_A','radius_A','area_A2','attached_H','gasteiger_site_e','mmff94_site_e','mmff94s_site_e',
    'gasteiger_minus_mmff94_site_e','gasteiger_atom_e','mmff94_atom_e','mmff94s_atom_e']
  const rows=[header]
  function row(...fields){
    while(fields.length<header.length)fields.push(null)
    rows.push(fields)
  }
  const info=(id,value,unit='')=>row('input',id,'','',value,unit)
  info('name',model.name)
  info('source',model.source)
  info('version',result.version)
  info('rdkit',result.rdkit)
  info('sha256',result.sha256)
  if(model.sourceHash)info('original_sha256',model.sourceHash)
  info('formal_charge',result.formalCharge,'e')
  info('hydrogens',result.hydrogenCount)
  if(result.coordinateRank!=null)info('coordinate_rank',result.coordinateRank)
  info('charge_convention','Site charges include attached hydrogens. Atom charges exclude them.')
  info('sasa_method',sasa.method)
  info('sasa_radii',sasa.radii)
  info('probe_radius',probeRadius,'Å')
  row('surface','sasa','Solvent-accessible area of heavy atoms','',sasa.area,'Å²',sasa.warning)
  for(const method of methods)row('charge',method,'Sum of site charges','',charges[method].total,'e',charges[method].warning)
  for(const item of result.scalars)row('scalar',item.id,item.label,'',item.value,item.unit,item.warning)
  for(const f of result.families){
    if(!f.values.length)row('family',f.id,f.label,'',null,f.unit,f.warning)
    f.values.forEach((v,i)=>row('family',f.id,f.label,i+1,v,f.unit,f.warning))
  }
  for(const [i,a] of result.atoms.entries()){
    const {x,y,z}=model.atoms[i]
    row('atom','','','','','','',a.id,model.sourceAtoms?.[i]??a.id,a.element,
      x,y,z,a.radius,a.area,a.hydrogens,a.gasteiger,a.mmff94,a.mmff94s,difference(a),
      a.gasteigerAtom,a.mmff94Atom,a.mmff94sAtom)
  }
  for(const warning of result.warnings)row('warning','','','','','',warning)
  return csv(rows)
}
