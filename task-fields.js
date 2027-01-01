// Pure helpers shared by the form, placement picker and tests. Scheduler
// validates the final request. The catalog owns all target-specific defaults.
const pdb = value=>/\.pdb$/i.test(value)
const setup = 'Use a Studio preparation'
const extension = 'Extend a Studio dynamics job'

export function groupOf(id) {
  if (/^(inspect$|prepare_conformers$|md_prepare$|dock_prep|dock_receptors$|dock_ligands$)/.test(id)) return 'Preparation'
  if (id.startsWith('md_')) return 'Simulation'
  if (/^(design_|library_search$|library_build$|dock_library$)/.test(id)) return 'Design'
  if (id.startsWith('dock_')) return 'Docking'
  if (/^(visual_|analysis_(viewer|movie|compare)$)/.test(id)) return 'Visualization'
  return 'Analysis'
}

export function valuesFor(spec, patch={}) {
  return Object.fromEntries(spec.fields.map(f=>[f.key,patch[f.key]??f.default]))
}

// Resolve visibility independently of field order. An unchecked parent condition
// cannot leave a stale child value in the submitted request.
export function visibleValues(spec,values) {
  const fields=new Map(spec.fields.map(f=>[f.key,f]))
  const seen=new Map()
  function visible(key) {
    if(seen.has(key))return seen.get(key)
    if(!fields.has(key))return false
    seen.set(key,false)
    const enabled=Object.entries(fields.get(key).when||{}).every(([other,condition])=>{
      if(!visible(other))return false
      const value=values[other]
      if(condition==='__pdb__')return pdb(value)
      return Array.isArray(condition)?condition.includes(value):value===condition
    })
    seen.set(key,enabled)
    return enabled
  }
  return Object.fromEntries(spec.fields.filter(f=>visible(f.key)).map(f=>[f.key,values[f.key]]))
}

export function eligibleOutputs(outputs,field) {
  const allowed=field==='library'?o=>o.library:
    field==='previous'?o=>['md_prepare','md_dynamics'].includes(o.kind):
    ['folder','second_folder'].includes(field)?o=>o.kind==='md_dynamics':()=>false
  return outputs.filter(allowed).slice(0,20).map(o=>({
    label:o.name+' · '+o.stamp,value:field==='library'?o.library:o.folder
  }))
}

export function structureOptions(data,spec,field,current) {
  const models=field.models?data.models||[]:[]
  const structures=data.structures||{}
  const extra=field.allowPdb&&!field.models&&!spec.id.startsWith('md_')&&spec.id!=='inspect'
    ?Object.keys(structures):[]
  const allowed=[...field.options,...models,...extra]
  const recent=(data.recent||[]).filter(v=>allowed.includes(v)||(field.allowPdb&&pdb(v)))
  const options=new Set([...(current?[]:['']),...recent,...allowed,current])
  return [...options].map(value=>{
    const name=String(value).split(/[/\\]/).pop().replace(/(-[0-9a-f]{12})?\.pdb$/i,'')
    return {value,label:structures[value]||(pdb(value)?name+' · PDB structure':value||'Select a peptide or protein…')}
  })
}

export function repairModel(data,spec,value) {
  if(!spec.id.startsWith('md_')||!pdb(value))return null
  const digest=/-([0-9a-f]{12})\.pdb$/i.exec(value)?.[1]
  return digest&&data.repairedModels?.[digest.toLowerCase()]||null
}

export function routes(data,spec,p) {
  const gpu=spec.resource==='gpu'&&p.platform==='CUDA'
  const lane=gpu?'GPU':'CPU'
  const devices=data.devices||[]
  const local=String(p.source).startsWith('Continue archived')||
    (spec.id==='dock_assay'&&p.mode!=='Repeat docking')
  const candidates=devices.filter(d=>d.types.includes(spec.id)&&(!local||d.id==='local'))
  const choices=candidates.map(d=>({
    id:d.id,name:d.name+' · '+(gpu?d.gpu:'CPU')+(gpu&&d.reserved?' · Reserved':'')+(d.idleOnly?' · Idle only':''),
    info:gpu&&d.reserved?d.reserved:d.info
  }))
  if(candidates.some(d=>d.auto)&&(candidates.length>1||p.source===extension))
    choices.unshift({id:'auto',name:'Automatic · Next available '+lane})
  const cloud=data.canColab&&gpu&&spec.id==='md_dynamics'&&(
    (p.source===setup&&pdb(p.peptide))||
    (p.source==='Project models or imported PDB'&&data.models?.includes(p.peptide)))
  if(cloud)choices.push({id:'colab',name:'Free Colab T4 · Standalone notebook'})
  return {choices,gpu,preferred:gpu?'auto':'local'}
}

// A user-selected device may no longer be available after changing the input,
// platform, or source. Require an explicit replacement before submitting.
export function destinationFor(route,preferred) {
  return preferred?route.choices.find(d=>d.id===preferred):
    route.choices.find(d=>d.id===route.preferred)||route.choices[0]
}

export function supportsFastest(spec,p,target) {
  return spec.id==='md_dynamics'&&p.platform==='CUDA'&&p.portable===true&&
    ['auto','colab'].includes(target)&&
    [setup,'Build a new system','Project models or imported PDB','Imported PDB'].includes(p.source)
}

export function submission(spec,p,{target,name,edit,hold,fastest}) {
  if(!target)throw Error('Select a computer to run this task.')
  if(spec.id==='analysis_boltz'&&p.study==='Predict complex'){
    if(!/^[ACDEFGHIKLMNPQRSTVWY]{4,5000}$/i.test(String(p.sequence||'').replace(/\s/g,'')))
      throw Error('Use 4 to 5000 standard amino acids in one-letter notation.')
    if([p.smiles,p.ligandFile,p.molBlock].filter(v=>v?.trim()).length!==1)
      throw Error('Provide one ligand as SMILES, a file or a molecule from Designer.')
    if(!!p.referenceProtein?.trim()!==!!p.referenceLigand?.trim())
      throw Error('Choose both reference files or clear both for a prediction without comparison.')
  }
  const cloud=target==='colab'
  if(cloud&&(Number(p.replicas)!==1||Number(p.interval)!==20||Number(p.production_ns)>25))
    throw Error('For a free T4, choose one run, 20 ps checkpoints and at most 25 ns of production.')
  return {action:'submit',kind:spec.id,name:name.trim()||spec.title,target,edit:edit||'',
    hold:cloud||hold,fastest:!!fastest&&supportsFastest(spec,p,target),
    params:visibleValues(spec,cloud?{...p,portable:true}:p)}
}
