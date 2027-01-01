import {parseSDF,toSDF} from './ligand.js'
import {csv} from './reports.js'

export const methods={
  fixed:['Original coordinates','Measure displacement without moving any atoms. Both ligands need the same atom order and coordinate frame.'],
  fit:['Least squares','Rotate and translate the probe to fit matching atom numbers. Compare the two RMSDs to see how much the fit hides.'],
  symmetry:['Symmetry-aware fit','Try equivalent atom assignments. The best fit and the smallest original-frame error can use different maps.'],
  map:['Choose atom pairs','Use at least three non-collinear pairs. A partial fit describes only the chosen atoms.'],
  tfd:['Torsion fingerprint (TFD)','Compare internal torsions in the same atom order. Lower values mean closer torsions. TFD has no units.'],
  o3a:['MMFF O3A overlay','Match similar local environments. The score and atom distances apply only to the matched sites.']
}
export const strategies={current:'Original',shape:'Shape only',feature:'Shape + features'}
export const metrics=[
  ['tanimoto','Shape Tanimoto',3],['overlap','Overlap · Å³',1],['matched','Matched features',0],
  ['probeProtrusion','Probe outside',1,true],['referenceProtrusion','Reference outside',1,true],
  ['referenceVolume','Reference · Å³',1],['probeVolume','Probe · Å³',1],
  ['usr','USR',3],['usrcat','USRCAT',3]
]
export const short=n=>String(n||'').replace(/[\u0000-\u001f\u007f]/g,' ').replaceAll('$$$$','').trim().slice(0,170)
export function readRecords(inputs,{allowHydrogens=false}={}){
  const records=[],errors=[]
  for(const row of inputs){
    const text=row.text||row.mol||row.sdf
    try{
      const items=parseSDF(text)
      for(const [i,m] of items.entries()){
        const name=short(items.length===1&&row.name||m.name)||'Molecule '+(i+1)
        let issue=''
        if(m.approximate)issue='Verify the PDB-derived bonds in a chemical record first.'
        else if(!m.is3D)issue='Use a 3D conformer.'
        else if(m.atoms.length>256)issue='Use at most 256 atoms in all.'
        else if(!allowHydrogens&&m.atoms.length!==m.heavyAtoms)issue='Use a heavy-atom copy. Conformer lab can prepare one.'
        else if(m.heavyAtoms<2||m.heavyAtoms>96)issue='Use 2–96 heavy atoms.'
        if(issue){errors.push(name+' · '+issue);continue}
        records.push({...m,name,source:short(row.source),group:row.group,origin:row.origin})
      }
    }catch(e){errors.push(short(row.name||'Record')+' · '+e.message)}
  }
  return {records,errors}
}
export function heavyCopy(original,result){
  const rows=parseSDF(result.mol),m=rows[0],ids=result.sourceAtoms
  if(rows.length!==1||!m.is3D||m.heavyAtoms!==m.atoms.length||m.heavyAtoms!==original.heavyAtoms||
     !Array.isArray(ids)||ids.length!==m.heavyAtoms||!ids.every((n,i)=>{
       const a=original.atoms[n-1],b=m.atoms[i]
       return Number.isInteger(n)&&n>(ids[i-1]||0)&&a?.element===b.element&&a.charge===b.charge&&a.isotope===b.isotope&&
         a.x===b.x&&a.y===b.y&&a.z===b.z
     }))throw Error('The heavy-atom copy changed the correspondence or coordinates.')
  return {...m,name:original.name+' · heavy copy',source:original.source,origin:original.origin,
    sourceAtoms:ids.slice(),sourceHash:result.sourceSha256}
}
export function manualPairs(text,probe,reference){
  const chunks=text.trim().split(/[,;\s]+/)
  if(chunks.length<3||chunks.length>96)throw Error('Enter 3–96 pairs, for example 1:1 2:2 3:3.')
  const seen=new Set(),taken=new Set()
  return chunks.map(pair=>{
    if(!/^\d+:\d+$/.test(pair))throw Error('Use probe:reference numbers separated by spaces.')
    const [i,j]=pair.split(':').map(Number)
    const p=probe.atoms[i-1],r=reference.atoms[j-1]
    if(!p||!r)throw Error('Pair '+pair+' is outside the selected records.')
    if(seen.has(i)||taken.has(j))throw Error('Use each atom only once.')
    if(p.element!==r.element)throw Error('Pair '+pair+' has different elements.')
    seen.add(i);taken.add(j)
    return [i,j]
  })
}
export function comparisonRequest({probe,reference,method,map,tolerance,shape}){
  if(!probe||!reference||probe===reference)throw Error('Choose two different records.')
  if([reference,probe].some(m=>m.heavyAtoms!==m.atoms.length))throw Error('Make heavy-atom copies before comparing.')
  const both={reference:reference.mol,probe:probe.mol}
  if(shape){
    if(!Number.isFinite(tolerance)||tolerance<.1||tolerance>5)throw Error('Choose a feature tolerance from 0.1 to 5 Å.')
    return {op:'shapeCompare',params:{...both,tolerance}}
  }
  if(!Object.hasOwn(methods,method))throw Error('Choose a comparison method.')
  return {op:'poseCompare',params:{...both,method,atomMap:method==='map'?manualPairs(map,probe,reference):[]}}
}
export function fitCopy(probe,result){
  if(!result?.alignedMol)return null
  const items=parseSDF(result.alignedMol),model=items[0]
  if(items.length!==1||!model.is3D||model.atoms.length!==probe.atoms.length||
    model.atoms.some((a,i)=>a.element!==probe.atoms[i].element||a.charge!==probe.atoms[i].charge||a.isotope!==probe.atoms[i].isotope))
    throw Error('The fitted atom list changed. Recheck the source structures.')
  // Keep the original graph and atom order. Only the coordinate columns may change.
  return parseSDF(toSDF({mol:probe.mol,atoms:model.atoms,name:short(probe.name+' · fitted')}))[0]
}
const metadata=(reference,probe,data)=>({
  reference:reference.name,probe:probe.name,reference_source:reference.source,probe_source:probe.source,
  reference_original_atoms:reference.sourceAtoms?.join(' '),probe_original_atoms:probe.sourceAtoms?.join(' '),
  reference_original_sha256:reference.sourceHash,probe_original_sha256:probe.sourceHash,
  reference_sha256:data.sha256.reference,probe_sha256:data.sha256.probe,rdkit:data.rdkit,version:data.version
})
export function fittedSDF({reference,probe,data},result){
  const fitted=fitCopy(probe,result)
  if(!fitted)throw Error('Select a fitted copy before saving it.')
  const info={...metadata(reference,probe,data),method:result.method,frame:'Fitted copy in reference coordinates. Do not use for pose recovery.',
    pairs_probe_reference:result.pairs?.map(p=>p.probe+':'+p.reference).join(' '),tolerance_A:result.tolerance}
  const fields=Object.entries(info).filter(([,v])=>v!=null&&v!=='')
    .map(([k,v])=>'>  <PS_'+k.toUpperCase()+'>\n'+(k==='pairs_probe_reference'||k.endsWith('_original_atoms')?v:short(v))+'\n\n').join('')
  return toSDF({...fitted,fields})
}
export function featureRows(ref,probe,matches){
  const paired=new Map(matches.map(m=>[m.reference,m]))
  const mapped=new Set(matches.map(m=>m.probe))
  const sites=new Map(probe.map(f=>[f.id,f]))
  return [...ref.map(r=>{
    const m=paired.get(r.id)
    return {type:r.type,reference:r,probe:m&&sites.get(m.probe),distance:m?.distance,angle:m?.angle}
  }),...probe.filter(f=>!mapped.has(f.id)).map(p=>({type:p.type,probe:p}))]
}
export function poseCSV({reference,probe,data}){
  const meta=metadata(reference,probe,data),rows=[]
  const base=Object.values(meta),head=Object.keys(meta)
  if(data.method==='shapes'){
    rows.push([...head,'alignment','tolerance_A',...metrics.map(([k])=>k),'feature','probe_atoms','reference_atoms','distance_A','direction_deg','warnings'])
    for(const key of Object.keys(strategies)){
      const result=data.variants[key]
      const summary=[...base,key,data.tolerance,...metrics.map(([k])=>result?.after[k])]
      const features=result?featureRows(result.referenceFeatures,result.probeFeatures,result.matches):[]
      for(const x of features.length?features:[{}]){
        rows.push([...summary,x.type,x.probe?.atoms.join(' '),x.reference?.atoms.join(' '),x.distance,x.angle,
          data.unavailable[key]||result?.warnings.join(' | ')])
      }
    }
  }else{
    rows.push([...head,'method','mapping','probe_atom','reference_atom','original_A','fitted_A','original_rmsd_A','fitted_rmsd_A',
      'min_fixed_rmsd_A','min_fixed_probe_ref_map','tfd','o3a','transform','warnings'])
    for(const p of data.pairs.length?data.pairs:[{}]){
      rows.push([...base,data.method,data.mapping,p.probe,p.reference,p.before,p.after,data.originalRmsd,data.alignedRmsd,
        data.bestFixedRmsd,JSON.stringify(data.bestFixedMap),data.tfd,data.o3a,JSON.stringify(data.transform),data.warnings.join(' | ')])
    }
  }
  return csv(rows)
}
export function reviewJSON({reference,probe,data}){
  return JSON.stringify({metadata:metadata(reference,probe,data),reference:reference.mol,probe:probe.mol,result:data},null,2)
}
