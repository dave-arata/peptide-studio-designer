/**
 * Read a common coordinate subset of PDBx/mmCIF (CIF 1.x text).
 * References: https://mmcif.wwpdb.org/docs/user-guide/guide.html
 *             https://www.iucr.org/resources/cif/spec/version1.1/cifsyntax
 *
 * One data block, first coordinate model, author identifiers preferred.
 * The document and exporter currently require PDB-compatible IDs and ranges.
 * Reject overflows and ambiguous atom identities rather than aliasing them.
 * Retain the full original input in the project. This is not a lossless
 * CIF writer, dictionary validator or assembly generator. Secondary ranges
 * annotate the document only. Bond orders and crystal mates are out of scope.
 */
import {parsePDB,toPDB} from './model.js'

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

const wanted=new Set(['_atom_site','_struct','_struct_conn','_struct_conf','_struct_sheet_range'])
function readRows(text,consume) {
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
    const capture=wanted.has(category)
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

function coordinateReader(warnings) {
  const m={atoms:[],residues:[],header:[],conect:[]}
  const models=new Set(), seen=new Set(), atomNames=new Set(), labels=new Set()
  const atomLookup=new Map(), residueLookup=new Map()
  let last='', segment=0, lastChain, lastLabel, firstModel, lastSequence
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
    const chain=field(a.auth_asym_id??a.label_asym_id,1,'chain ID')
    const number=integer(a.auth_seq_id??a.label_seq_id,'residue number')
    const resName=field(a.auth_comp_id??a.label_comp_id,3,'residue name')
    const icode=a.pdbx_pdb_ins_code==null?'':field(a.pdbx_pdb_ins_code,1,'insertion code')
    const name=field(a.auth_atom_id??a.label_atom_id,4,'atom name')
    const altloc=a.label_alt_id==null?'':field(a.label_alt_id,1,'alternate location')
    const serial=integer(a.id,'atom ID')
    if (serial<1 || serial>99999 || number< -999 || number>9999)
      throw Error('Atom or residue number is outside the PDB range supported by this build.')
    const identity=key(chain,number,icode,resName)
    const label=a.label_asym_id??chain
    if (identity!==last) {
      if (seen.has(identity)) throw Error('Non-contiguous or ambiguous residues in mmCIF.')
      seen.add(identity)
      if (last && (chain!==lastChain || label!==lastLabel)) segment++
      const residue={chain,number,icode,name:resName,hetero:group==='HETATM',segment}
      const ri=m.residues.push(residue)-1
      residueLookup.set(identity,ri)
      atomNames.clear()
      labels.clear()
      last=identity; lastChain=chain; lastLabel=label; lastSequence=a.label_seq_id
    } else if (label!==lastLabel || a.label_seq_id!==lastSequence || (group==='HETATM')!==m.residues.at(-1).hetero) {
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
      charge:charge(a.pdbx_formal_charge)}
    m.atoms.push(atom)
    // Connections can mix label atom names with author chain and sequence IDs.
    // Retain both namespaces until all connection endpoints have been checked.
    const ref={serial,icode,auth_asym_id:chain,auth_seq_id:String(number),auth_comp_id:resName,
      auth_atom_id:name,label_asym_id:label,label_seq_id:a.label_seq_id,
      label_comp_id:a.label_comp_id??resName,label_atom_id:a.label_atom_id??name}
    const labelKey=key(ref.label_atom_id,altloc)
    if (labels.has(labelKey)) throw Error('Ambiguous mmCIF atom label.')
    labels.add(labelKey)
    for (const atomName of new Set([ref.label_atom_id,name])) {
      const alias=key(atomName,altloc)
      if (!atomLookup.has(alias)) atomLookup.set(alias,[])
      atomLookup.get(alias).push(ref)
    }
  }
  return {m,atomLookup,residueLookup,models,add}
}

function reference(row,prefix) {
  const chain=row[prefix+'_auth_asym_id']??row[prefix+'_label_asym_id']
  const name=row[prefix+'_auth_comp_id']??row[prefix+'_label_comp_id']
  const num=row[prefix+'_auth_seq_id']??row[prefix+'_label_seq_id']
  const ins=row['pdbx_'+prefix+'_pdb_ins_code']??''
  return key(chain,Number(num),ins,name)
}
const partnerFields=['auth_asym_id','auth_seq_id','auth_comp_id','auth_atom_id',
  'label_asym_id','label_seq_id','label_comp_id','label_atom_id']
function partnerSerial(row,prefix,lookup) {
  const atom=row[prefix+'_label_atom_id']??row[prefix+'_auth_atom_id']
  const alt=row['pdbx_'+prefix+'_label_alt_id']??''
  const ins=row['pdbx_'+prefix+'_pdb_ins_code']
  if (!atom || !(row[prefix+'_auth_asym_id'] || row[prefix+'_label_asym_id'])) return
  const supplied=partnerFields.filter(f=>row[prefix+'_'+f]!=null)
  const matches=lookup.get(key(atom,alt))?.filter(ref=>
    (ins==null || ins===ref.icode) && supplied.every(f=>ref[f]===row[prefix+'_'+f]))
  if (matches?.length===1) return matches[0].serial
}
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
    const ids=['ptnr1','ptnr2'].map(prefix=>partnerSerial(row,prefix,atomLookup))
    if (!ids[0] || !ids[1] || ids[0]===ids[1])
      throw Error('Unresolved mmCIF '+kind+' link. Check chain, residue and alternate-location IDs.')
    const pair=key(Math.min(...ids),Math.max(...ids))
    if (seen.has(pair)) continue
    seen.add(pair)
    m.conect.push(ids,[ids[1],ids[0]])
    if (row.pdbx_value_order && !/^sing$/i.test(row.pdbx_value_order))
      warnings.add('mmCIF link endpoints retained. Link bond orders are omitted in PDB export.')
  }
}
function secondary(m,lookup,rows,warnings) {
  for (const [row,kind] of rows) {
    const start=lookup.get(reference(row,'beg')), end=lookup.get(reference(row,'end'))
    if (start==null || end==null || end<start || m.residues[start].segment!==m.residues[end].segment) {
      warnings.add('Some mmCIF secondary structure endpoints were unavailable.')
      continue
    }
    for (let ri=start;ri<=end;ri++) if (!m.residues[ri].hetero) m.residues[ri].ss=kind
  }
}

export function parseCIF(text) {
  if (typeof text!=='string') throw Error('Expected mmCIF text.')
  const links=[],ranges=[],warnings=new Set()
  const {m,atomLookup,residueLookup,models,add}=coordinateReader(warnings)
  let title
  const block=readRows(text,(category,row)=>{
    if (category==='_atom_site') add(row)
    if (category==='_struct') title=row.title
    if (category==='_struct_conn') links.push(row)
    if (category==='_struct_conf' && /^helx/i.test(row.conf_type_id)) ranges.push([row,'helix'])
    if (category==='_struct_conf' && /^strn/i.test(row.conf_type_id)) ranges.push([row,'sheet'])
    if (category==='_struct_sheet_range') ranges.push([row,'sheet'])
  })
  if (!m.atoms.length) throw Error('No _atom_site coordinates found in mmCIF.')
  if (models.size>1) warnings.add('Imported the first of '+models.size+' models.')
  connections(m,atomLookup,links,warnings)
  // Reuse the same PDB-compatible field validation and topology builder.
  // Restore the original numeric values to keep extra CIF precision in projects.
  const model=parsePDB(toPDB(m))
  if (m.atoms.some((a,i)=>['x','y','z','occupancy','bfactor'].some(k=>model.atoms[i][k]!==a[k])))
    warnings.add('PDB export rounds coordinates to 0.001 Å and occupancy and B factors to two decimals. The project keeps the imported precision.')
  for (let i=0;i<m.atoms.length;i++) Object.assign(model.atoms[i],m.atoms[i])
  model.title=title?.replace(/\s+/g,' ').trim() || block.toUpperCase() || 'Imported mmCIF'
  secondary(model,residueLookup,ranges,warnings)
  if (m.residues.some(r=>r.hetero && !['HOH','WAT'].includes(r.name)))
    warnings.add('Ligand bonds are estimated for display. Chemical component bond orders were omitted.')
  warnings.add('mmCIF coordinate subset. Assemblies, anisotropic factors and other source metadata are omitted. Secondary ranges stay in the project only.')
  model.warnings.push(...warnings)
  return model
}

