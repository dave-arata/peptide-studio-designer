/**
 * Read a common coordinate subset of PDBx/mmCIF (CIF 1.x text).
 * References: https://mmcif.wwpdb.org/docs/user-guide/guide.html
 *             https://www.iucr.org/resources/cif/spec/version1.1/cifsyntax
 *
 * One data block, first coordinate model by default. The editor may opt in to
 * deterministic chain aliases. Match links against original IDs in either
 * namespace. Keep deposited coordinates and metadata in the project source.
 * See cif-io.js for the mmCIF export and assembly handling. PDB CONECT
 * stores endpoints and, by convention,
 * integer ligand multiplicities. It cannot preserve all chemical metadata.
 */
import {AA,parsePDB,toPDB} from './model.js'
import {cifChainNames} from './deposited-chains.js'
const standard=new Set(Object.values(AA))

function* tokens(text) {
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
  for (let i=0;i<lines.length;i++) {
    const line=lines[i]
    let j=0
    if (line.startsWith(';')) {
      const start=i
      while (++i<lines.length && !lines[i].startsWith(';')) {}
      if (i===lines.length || !/^;(?:\s|$)/.test(lines[i])) throw Error('Invalid mmCIF text field on line '+(start+1)+'.')
      yield {value:lines.slice(start,i).join('\n').slice(1)}
      if (lines[i].slice(1).trim().replace(/^#.*/,''))
        throw Error('Unexpected text after mmCIF field terminator.')
      continue
    }
    while (j<line.length) {
      if (/\s/.test(line[j])) { j++; continue }
      if (line[j]==='#') break
      const quote=line[j], start=j++
      if (quote==="'" || quote==='"') {
        while (j<line.length && !(line[j]===quote && (j+1===line.length || /\s/.test(line[j+1])))) j++
        if (j===line.length) throw Error('Unterminated mmCIF quote on line '+(i+1)+'.')
        yield {value:line.slice(start+1,j++)}
      } else {
        while (j<line.length && !/\s/.test(line[j])) j++
        const word=line.slice(start,j)
        if (/^(?:_|data_|save_|loop_$|stop_$|global_$)/i.test(word)) yield {key:word.toLowerCase()}
        else yield {value:word==='.' || word==='?' ? null : word}
      }
    }
  }
}

const wanted=new Set(['_atom_site','_struct','_struct_conn','_struct_conf','_struct_sheet_range',
  '_entry','_chem_comp_bond','_pdbx_struct_mod_residue','_entity','_entity_poly','_struct_asym'])
export function readRows(text,consume,categories=wanted) {
  const it=tokens(text), scalars=new Map(), used=new Set()
  const next=()=>it.next().value
  let token=next()
  if (!token?.key?.startsWith('data_')) throw Error('Expected an mmCIF data_ block.')
  const block=token.key.slice(5)
  token=next()
  while (token) {
    if (token.key?.startsWith('data_')) throw Error('Open one mmCIF data block at a time.')
    const loop=token.key==='loop_'
    if (loop) token=next()
    const tags=[]
    while (token?.key?.startsWith('_')) {
      const tag=token.key
      if (!/^_[^.]+\.[^.]+$/.test(tag) || used.has(tag)) throw Error('Invalid or duplicate mmCIF tag '+tag+'.')
      used.add(tag)
      tags.push(tag)
      token=next()
      if (!loop) break
    }
    if (!tags.length || !token || token.key) throw Error('Unsupported or incomplete mmCIF record.')
    const category=tags[0].split('.')[0]
    if (tags.some(t=>!t.startsWith(category+'.'))) throw Error('Mixed categories in an mmCIF loop.')
    const columns=tags.map(t=>t.slice(category.length+1))
    const capture=categories.has(category)
    if (!loop && capture && !scalars.has(category)) scalars.set(category,Object.create(null))
    do {
      const row=loop ? (capture?Object.create(null):null) : scalars.get(category)
      for (const key of columns) {
        if (!token || token.key) throw Error('Incomplete mmCIF row in '+category+'.')
        if (row) row[key]=token.value
        token=next()
      }
      if (loop && row) consume(category,row)
    } while (loop && token && !token.key)
    if (loop && token?.key==='stop_') token=next()
  }
  for (const [category,row] of scalars) consume(category,row)
  return block
}

function field(value,size,key) {
  if (!value || value.length>size || /[^\x21-\x7e]/.test(value))
    throw Error('Missing or unsupported mmCIF '+key+'. Use a PDB-compatible identifier of up to '+size+' characters.')
  return value
}
function integer(value,key) {
  if (!/^(0|-?[1-9]\d*)$/.test(value) || !Number.isSafeInteger(+value))
    throw Error('Expected a whole number for mmCIF '+key+'.')
  return +value
}
function numeric(value,key) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(+value))
    throw Error('Missing or invalid mmCIF '+key+'.')
  return +value
}
function charge(value) {
  if (value==null || value==='0') return ''
  if (!/^[+-]?[1-9]$/.test(value)) throw Error('Unsupported mmCIF formal charge.')
  return Math.abs(+value)+(+value<0?'-':'+')
}
function key(...items) { return JSON.stringify(items) }
function collect(map,id,item) {
  if (!map.has(id)) map.set(id,[])
  map.get(id).push(item)
}

function coordinateReader(warnings,aliases,modelId) {
  const m={atoms:[],residues:[],header:[],conect:[]}
  const models=new Set(), seen=new Set(), atomNames=new Set(), labels=new Set()
  const atomLookup=new Map(), residueLookup=new Map(), components=new Map()
  let last='', segment=0, lastChain, lastLabel, firstModel=modelId, lastSequence, lastComp
  function add(a) {
    const model=a.pdbx_pdb_model_num??'1'
    integer(model,'model number')
    models.add(model)
    if (firstModel===undefined) firstModel=model
    if (model!==firstModel) return
    if (m.atoms.length>=99999) throw Error('This build supports up to 99,999 atoms per mmCIF model.')
    const group=a.group_pdb?.toUpperCase() || 'ATOM'
    if (group!=='ATOM' && group!=='HETATM') throw Error('Unsupported mmCIF atom group.')
    if (!a.group_pdb) warnings.add('Missing group_PDB values were interpreted as ATOM records.')
    if (!a.auth_seq_id || !a.auth_asym_id) warnings.add('Missing author IDs were replaced with label IDs.')
    const author=a.auth_asym_id??a.label_asym_id
    const chain=field(aliases.get(author)??author,1,'chain ID')
    const number=integer(a.auth_seq_id??a.label_seq_id,'residue number')
    const resName=field(a.auth_comp_id??a.label_comp_id,3,'residue name')
    const icode=a.pdbx_pdb_ins_code==null?'':field(a.pdbx_pdb_ins_code,1,'insertion code')
    const name=field(a.auth_atom_id??a.label_atom_id,4,'atom name')
    const altloc=a.label_alt_id==null?'':field(a.label_alt_id,1,'alternate location')
    const serial=integer(a.id,'atom ID')
    if (serial<1 || serial>99999 || number< -999 || number>9999)
      throw Error('Atom or residue number is outside the PDB range supported by this build.')
    const identity=key(chain,number,icode,resName)
    const label=a.label_asym_id??author
    const comp=a.label_comp_id??resName
    if (identity!==last) {
      if (seen.has(identity)) throw Error('Non-contiguous or ambiguous residues in mmCIF.')
      seen.add(identity)
      if (last && (chain!==lastChain || label!==lastLabel)) segment++
      const residue={chain,number,icode,name:resName,hetero:group==='HETATM',segment,
        cif:{chain,author,label,sequence:a.label_seq_id,comp,name:resName,entity:a.label_entity_id}}
      m.residues.push(residue)
      atomNames.clear()
      labels.clear()
      last=identity; lastChain=chain; lastLabel=label; lastSequence=a.label_seq_id; lastComp=comp
    } else if (label!==lastLabel || a.label_seq_id!==lastSequence || comp!==lastComp ||
        (group==='HETATM')!==m.residues.at(-1).hetero) {
      throw Error('Overlapping mmCIF residues share the same author identifiers.')
    }
    const unique=key(name,altloc)
    if (atomNames.has(unique)) throw Error('Repeated mmCIF atom without distinct alternate location.')
    atomNames.add(unique)
    const element=field(a.type_symbol,2,'element').toUpperCase()
    if (!/^[A-Z]{1,2}$/.test(element)) throw Error('Invalid mmCIF element symbol.')
    if (a.occupancy==null || a.b_iso_or_equiv==null)
      warnings.add('Missing occupancy defaults to 1 and missing B factors to 0.')
    const atom={name,element,serial,altloc,ri:m.residues.length-1,
      x:numeric(a.cartn_x,'Cartn_x'),y:numeric(a.cartn_y,'Cartn_y'),z:numeric(a.cartn_z,'Cartn_z'),
      occupancy:numeric(a.occupancy??'1','occupancy'),bfactor:numeric(a.b_iso_or_equiv??'0','B factor'),
      charge:charge(a.pdbx_formal_charge),cifLabel:a.label_atom_id??name,cifName:name}
    m.atoms.push(atom)
    // Connections can mix label atom names with author chain and sequence IDs.
    // Retain both namespaces until all connection endpoints have been checked.
    const ref={serial,icode,altloc,ri:atom.ri,auth_asym_id:author,auth_seq_id:String(number),auth_comp_id:resName,
      auth_atom_id:name,label_asym_id:label,label_seq_id:a.label_seq_id,
      label_comp_id:comp,label_atom_id:a.label_atom_id??name}
    if (atomNames.size===1) {
      collect(residueLookup,key('auth',author,ref.auth_seq_id),ref)
      if (a.label_seq_id!=null) collect(residueLookup,key('label',label,a.label_seq_id),ref)
    }
    const labelKey=key(ref.label_atom_id,altloc)
    if (labels.has(labelKey)) throw Error('Ambiguous mmCIF atom label.')
    labels.add(labelKey)
    for (const atomName of new Set([ref.label_atom_id,name])) collect(atomLookup,key(atomName,altloc),ref)
    // Standard ATOM residues use the editor's editable amino acid templates.
    // An individual ligand copy must never borrow atoms from another copy.
    if (group==='HETATM' || !standard.has(resName)) {
      if (!components.has(atom.ri)) components.set(atom.ri,{comp,sites:new Map()})
      collect(components.get(atom.ri).sites,ref.label_atom_id,ref)
    }
  }
  return {m,atomLookup,residueLookup,components,models,add}
}

// Match all supplied identifiers, including both naming systems when present.
// Label sequence numbers and author residue numbers need not coincide.
const residueFields=['auth_asym_id','auth_seq_id','auth_comp_id','label_asym_id','label_seq_id','label_comp_id']
function residueIndex(lookup,row,side='') {
  const prefix=side?side+'_':''
  const ins=side?row['pdbx_'+side+'_pdb_ins_code']:row.pdb_ins_code
  const ns=['auth','label'].find(n=>row[prefix+n+'_asym_id'] && row[prefix+n+'_seq_id'])
  if (!ns || !(row[prefix+'auth_comp_id'] || row[prefix+'label_comp_id'])) return
  const id=key(ns,row[prefix+ns+'_asym_id'],row[prefix+ns+'_seq_id'])
  const matches=lookup.get(id)?.filter(ref=>(ins==null || ref.icode===ins) &&
    residueFields.every(f=>row[prefix+f]==null || ref[f]===row[prefix+f]))
  if (matches?.length===1) return matches[0].ri
}
const partnerFields=[...residueFields,'auth_atom_id','label_atom_id']
function partner(row,prefix,lookup) {
  const atom=row[prefix+'_label_atom_id']??row[prefix+'_auth_atom_id']
  const alt=row['pdbx_'+prefix+'_label_alt_id']??''
  const ins=row['pdbx_'+prefix+'_pdb_ins_code']
  if (!atom || !(row[prefix+'_auth_asym_id'] || row[prefix+'_label_asym_id'])) return
  const supplied=partnerFields.filter(f=>row[prefix+'_'+f]!=null)
  const matches=lookup.get(key(atom,alt))?.filter(ref=>
    (ins==null || ins===ref.icode) && supplied.every(f=>ref[f]===row[prefix+'_'+f]))
  if (matches?.length===1) return matches[0]
}
const compatible=(a,b)=>!a.altloc || !b.altloc || a.altloc===b.altloc
const pairKey=(a,b)=>a<b?key(a,b):key(b,a)
function connections(m,atomLookup,rows,warnings) {
  const seen=new Set()
  for (const row of rows) {
    const kind=(row.conn_type_id??'').toLowerCase()
    if (!/^(?:disulf|covale\w*|metalc)$/.test(kind)) {
      warnings.add('Only disulfide, covalent and metal-coordinate links were imported.')
      continue
    }
    if (['ptnr1_symmetry','ptnr2_symmetry'].some(k=>row[k] && row[k]!=='1_555')) {
      warnings.add('Links to crystallographic symmetry mates were omitted.')
      continue
    }
    const [a,b]=['ptnr1','ptnr2'].map(prefix=>partner(row,prefix,atomLookup))
    if (!a || !b || a.serial===b.serial || !compatible(a,b))
      throw Error('Unresolved mmCIF '+kind+' link. Check chain, residue and alternate-location IDs.')
    const order=['sing','doub','trip'].indexOf((row.pdbx_value_order??'sing').toLowerCase())+1
    if (!order) warnings.add('Only integer mmCIF link orders can be exported to PDB.')
    const pair=pairKey(a.serial,b.serial)
    if (seen.has(pair)) continue
    seen.add(pair)
    for(let i=0;i<(order||1);i++)m.conect.push([a.serial,b.serial],[b.serial,a.serial])
    ;(m.cifLinks??=[]).push({a:a.serial,b:b.serial,kind})
  }
  return seen
}

// _chem_comp_bond is a dictionary for each component, not a list of atom
// serials. Match by label within a residue and only use observed endpoints.
// Missing hydrogens and terminal atoms are common in coordinate files.
// https://mmcif.wwpdb.org/dictionaries/mmcif_pdbx_v50.dic/Categories/chem_comp_bond.html
function componentBonds(m,components,rows,links,warnings) {
  const templates=new Map(), counts=new Map([['sing',1],['doub',2],['trip',3]])
  for (const row of rows) {
    const {comp_id:id,atom_id_1:a,atom_id_2:b}=row
    if (!id || !a || !b || a===b) throw Error('Invalid mmCIF component bond. Check component and atom IDs.')
    if (!templates.has(id)) templates.set(id,new Map())
    const bonds=templates.get(id), pair=pairKey(a,b), order=row.value_order?.toLowerCase()
    const old=bonds.get(pair)
    if (old && old.order!==order) throw Error('Conflicting mmCIF component bond orders for '+id+'.')
    bonds.set(pair,{a,b,order,aromatic:old?.aromatic || /^y$/i.test(row.pdbx_aromatic_flag),
      stereo:old?.stereo || /^[ez]$/i.test(row.pdbx_stereo_config)})
  }
  let skipped=0, work=0
  for (const {comp,sites} of components.values()) {
    const bonds=templates.get(comp)
    const connected=new Set()
    if (bonds) for (const {a,b,order,aromatic,stereo} of bonds.values()) {
      const left=sites.get(a), right=sites.get(b)
      // Guard against a large template repeated across many small copies.
      work+=(left?.length||1)*(right?.length||1)
      if (work>3000000) throw Error('Too many mmCIF component bond combinations for this build.')
      if (!left || !right) { skipped++; continue }
      let found=false
      for (const x of left) for (const y of right) {
        if (!compatible(x,y)) continue
        found=true
        connected.add(x.serial); connected.add(y.serial)
        if (links.has(pairKey(x.serial,y.serial))) {
          warnings.add('Explicit mmCIF links take precedence over duplicate component bonds.')
          continue
        }
        if (!counts.has(order) || aromatic || stereo)
          warnings.add('PDB export keeps component bond endpoints. Only single, double and triple orders are encoded. Aromatic and stereo flags stay in the source.')
        for (let n=counts.get(order)??1;n>0;n--)
          m.conect.push([x.serial,y.serial],[y.serial,x.serial])
      }
      if (!found) warnings.add('Component bonds between incompatible alternate locations were omitted.')
    }
    if (sites.size>1 && !connected.size)
      warnings.add('Some components lack matching internal bonds. Distance-based display estimates are excluded from PDB export.')
    else if (connected.size && [...sites.values()].some(group=>group.some(a=>!connected.has(a.serial))))
      warnings.add('Some observed component atoms lack a matching dictionary bond. Check missing sites and alternate locations.')
  }
  if (skipped) warnings.add(skipped+' component bond definitions skipped across copies with missing atoms. No coordinates were added.')
}

// Only site-specific declarations may become MODRES records. A component
// can have several parents, which a single PDBFixer replacement cannot express.
// https://mmcif.wwpdb.org/dictionaries/mmcif_pdbx_v50.dic/Categories/pdbx_struct_mod_residue.html
function modifications(m,lookup,rows,entry,warnings) {
  const sites=new Map()
  for (const row of rows) {
    const ri=residueIndex(lookup,row)
    if (ri==null) {
      warnings.add('Unresolved mmCIF modified residue omitted from MODRES. Check sequence numbers, insertion codes and component IDs.')
      continue
    }
    collect(sites,ri,row)
  }
  const id=/^[a-z0-9]{4}$/i.test(entry??'')?entry.toUpperCase():'    '
  for (const [ri,records] of sites) {
    const parents=new Set(records.map(row=>row.parent_comp_id))
    const [parent]=parents
    if (parents.size!==1 || !parent || !/^[A-Za-z0-9]{1,3}$/.test(parent)) {
      warnings.add('Modified residues without a single PDB-compatible parent were omitted from MODRES. No parent was inferred.')
      continue
    }
    const r=m.residues[ri]
    const description=[...new Set(records.map(row=>row.details).filter(Boolean))].join(' / ').replace(/\s+/g,' ').trim()
    const comment=description.replace(/[^\x20-\x7e]/g,' ').slice(0,41).trim()
    if (comment!==description) warnings.add('Some MODRES comments were shortened or converted to ASCII for PDB export.')
    m.header.push('MODRES '+id+' '+r.name.padStart(3)+' '+r.chain+' '+String(r.number).padStart(4)+
      (r.icode||' ')+' '+parent.padStart(3)+(comment?'  '+comment:''))
  }
}

function secondary(m,lookup,rows,warnings) {
  for (const [row,kind] of rows) {
    const start=residueIndex(lookup,row,'beg'), end=residueIndex(lookup,row,'end')
    if (start==null || end==null || end<start || m.residues[start].segment!==m.residues[end].segment) {
      warnings.add('Some mmCIF secondary structure endpoints were unavailable.')
      continue
    }
    for (let ri=start;ri<=end;ri++) if (!m.residues[ri].hetero) m.residues[ri].ss=kind
  }
}

// Reserve every ordinary chain first so a later ID can never shadow an alias.
function chainMapping(text,chosen) {
  const all=new Set(),mapping=new Map()
  readRows(text,(_,row)=>{
    const model=row.pdbx_pdb_model_num??'1'
    chosen??=model
    if(model===chosen)all.add(row.auth_asym_id??row.label_asym_id)
  },new Set(['_atom_site']))
  const free=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'].filter(id=>!all.has(id))
  for(const author of all)if(author?.length>1){
    if(!free.length)throw Error('Insufficient single-character chain IDs. Choose a smaller assembly.')
    field(author,128,'author chain ID')
    mapping.set(author,free.shift())
  }
  return mapping
}

export function parseCIF(text,{mapChains=false,modelId}={}) {
  if (typeof text!=='string') throw Error('Expected mmCIF text.')
  if(modelId!=null)modelId=String(modelId)
  const aliases=mapChains?chainMapping(text,modelId):new Map()
  const links=[],ranges=[],bonds=[],modified=[],warnings=new Set()
  const {m,atomLookup,residueLookup,components,models,add}=coordinateReader(warnings,aliases,modelId)
  let title,entry
  const annotations={}
  const chainNames=cifChainNames()
  const fields={_entity:'pdbx_description',_entity_src_gen:'pdbx_gene_src_scientific_name',
    _entity_src_nat:'pdbx_organism_scientific',_exptl:'method',_refine:'ls_d_res_high',
    _em_3d_reconstruction:'resolution'}
  const block=readRows(text,(category,row)=>{
    if(category!=='_atom_site')chainNames.add(category,row)
    if(Object.hasOwn(fields,category)){
      const field=fields[category],value=row[field]
      if(value){
        const group=annotations[category.slice(1)+'.'+field]??=[]
        if(group.length<30&&!group.includes(value))group.push(value)
      }
    }
    if (category==='_atom_site') add(row)
    if (category==='_struct') title=row.title
    if (category==='_entry') entry=row.id
    if (category==='_chem_comp_bond') bonds.push(row)
    if (category==='_pdbx_struct_mod_residue') modified.push(row)
    if (category==='_struct_conn') links.push(row)
    if (category==='_struct_conf' && /^helx/i.test(row.conf_type_id)) ranges.push([row,'helix'])
    if (category==='_struct_conf' && /^strn/i.test(row.conf_type_id)) ranges.push([row,'sheet'])
    if (category==='_struct_sheet_range') ranges.push([row,'sheet'])
  })
  if (!m.atoms.length) throw Error('No _atom_site coordinates found in mmCIF.')
  if (models.size>1) warnings.add(modelId==null?'Imported the first of '+models.size+' models.':'Imported model '+modelId+' from '+models.size+' models.')
  if(aliases.size)warnings.add('Chain aliases in Designer and PDB export · '+[...aliases].map(([id,alias])=>id+' → '+alias).join(', '))
  const pairs=connections(m,atomLookup,links,warnings)
  componentBonds(m,components,bonds,pairs,warnings)
  modifications(m,residueLookup,modified,entry,warnings)
  // Reuse the same PDB-compatible field validation and topology builder.
  // Restore the original numeric values to keep extra CIF precision in projects.
  const model=parsePDB(toPDB(m))
  if (m.atoms.some((a,i)=>['x','y','z','occupancy','bfactor'].some(k=>model.atoms[i][k]!==a[k])))
    warnings.add('PDB export rounds coordinates to 0.001 Å and occupancy and B factors to two decimals. The project keeps the imported precision.')
  for (let i=0;i<m.atoms.length;i++) Object.assign(model.atoms[i],m.atoms[i])
  if(model.residues.length!==m.residues.length)throw Error('Ambiguous mmCIF residue boundaries.')
  model.residues.forEach((r,i)=>{r.cif=m.residues[i].cif})
  model.cif={entry:entry||null,models:[...models],model:modelId??models.values().next().value,aliases:[...aliases],links:m.cifLinks??[]}
  model.cif.chainNames=chainNames.resolve(m.residues)
  model.title=title?.replace(/\s+/g,' ').trim() || block.toUpperCase() || 'Imported mmCIF'
  model.archive={...annotations,'entry.id':[entry||block]}
  secondary(model,residueLookup,ranges,warnings)
  if (bonds.length && m.residues.some(r=>!r.hetero && standard.has(r.name)))
    warnings.add('Standard amino acids in ATOM records use editable protein templates. Component bond orders for those residues are omitted.')
  warnings.add('The working model contains a coordinate subset. Use mmCIF review to inspect assemblies and export options.')
  model.warnings.push(...warnings)
  return model
}

