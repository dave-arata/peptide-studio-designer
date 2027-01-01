// A display name is source metadata. Never use it as a coordinate identifier.
const clean=value=>{
  const text=String(value??'').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim()
  return !text||/^(?:[.?]|NULL)$/i.test(text)?'':text.slice(0,180).replace(/[\ud800-\udbff]$/,'')
}

// Keep conflicting assignments unresolved, rather than trusting the last row.
function assign(map,key,value){
  if(key==null||value==null||value==='')return
  map.set(key,map.has(key)&&map.get(key)!==value?null:value)
}
const named=map=>Object.fromEntries([...map].filter(([,name])=>name))

function pdbNames(model){
  const records=(model.header||[]).filter(line=>line.startsWith('COMPND'))
  if(!records.length)return {}
  const chains=new Set(model.residues.filter(r=>!r.hetero).map(r=>r.chain))
  const names=new Map()
  // Columns 8–10 contain continuation numbers. A field, including a list of
  // chain IDs, can span several records. Escaped semicolons belong to the name.
  const fields=records.map(line=>line.slice(10).trim()).join(' ').split(/(?<!\\);/)
  const molecules=[]
  let current
  for(const field of fields){
    const match=field.trim().match(/^(MOL_ID|MOLECULE|CHAIN)\s*:\s*(.*)$/i)
    if(!match)continue
    const key=match[1].toUpperCase(),value=match[2]
    if(!current||key==='MOL_ID'||(key==='MOLECULE'&&current.name)){
      current={ids:[]}
      molecules.push(current)
    }
    if(key==='MOLECULE')current.name=clean(value.replace(/\\([;:\\])/g,'$1'))
    if(key==='CHAIN')current.ids.push(...value.split(',').map(s=>s.trim()).filter(Boolean))
  }
  for(const {name,ids} of molecules){
    if(!ids.length&&molecules.length===1&&chains.size===1)ids.push(...chains)
    for(const raw of ids){
      const id=/^NULL$/i.test(raw)?'':raw
      if(chains.has(id))assign(names,id,name)
    }
  }
  return named(names)
}

// The categories can occur after the coordinates. Resolve them once the
// requested model and its short working chain IDs are known.
export function cifChainNames(){
  const names=new Map(),types=new Map(),byLabel=new Map(),byAuthor=new Map()
  function add(category,row){
    if(category==='_entity'){
      assign(names,row.id,clean(row.pdbx_description))
      assign(types,row.id,row.type?.toLowerCase())
    }else if(category==='_struct_asym')assign(byLabel,row.id,row.entity_id)
    else if(category==='_entity_poly'){
      assign(types,row.entity_id,'polymer')
      for(const author of (row.pdbx_strand_id||'').split(',')){
        if(author.trim())assign(byAuthor,author.trim(),row.entity_id)
      }
    }
  }
  function resolve(residues){
    if(!names.size)return {}
    const ids=new Map(),other=new Map()
    for(const {chain,hetero,cif,name} of residues){
      if(hetero&&['HOH','DOD','WAT','H2O'].includes(name))continue
      const label=byLabel.get(cif.label)
      const entity=cif.entity??label??(!hetero?byAuthor.get(cif.author):undefined)
      const type=types.get(entity)
      if(type==='water')continue
      // A ligand and a polymer often share an author chain. Give the polymer
      // priority, including modified polymer residues encoded as HETATM.
      const target=hetero&&type!=='polymer'?other:ids
      if(label===null||(label&&cif.entity&&label!==cif.entity))target.set(chain,null)
      else assign(target,chain,entity)
      if(!target.has(chain))target.set(chain,null)
    }
    const result=new Map()
    for(const [id,entity] of [...other,...ids])result.set(id,names.get(entity))
    return named(result)
  }
  return {add,resolve}
}

export function depositedChains(model){
  if(model?.cif)return {...model.cif.chainNames}
  return model?pdbNames(model):{}
}
