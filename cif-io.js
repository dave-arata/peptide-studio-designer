import {parseCIF,readRows} from './cif.js'
import {sourceMetadata,neighborCopies} from './inspection-model.js'
import {Matrix3,Vector3} from './node_modules/three/build/three.module.js'

const atomFields=['serial','ri','name','element','x','y','z','altloc','occupancy','bfactor','charge']
const residueFields=['name','number','icode','chain','hetero']
const same=(a,b,keys)=>a.length===b.length&&a.every((v,i)=>keys.every(k=>(v[k]??'')===(b[i][k]??'')))
function original(m,text){
  if(!text||m.edited||!m.cif)return false
  const src=parseCIF(text,{mapChains:true})
  return src.title===m.title&&src.cif.model===m.cif.model&&same(src.atoms,m.atoms,atomFields)&&
    same(src.residues,m.residues,residueFields)&&JSON.stringify(src.conect)===JSON.stringify(m.conect)&&
    JSON.stringify(src.header)===JSON.stringify(m.header)
}

export function cifLosses(model,text=''){
  const pdb=[],cif=[],exact=original(model,text)
  if(text){
    pdb.push('PDB exports one model with working chain IDs. Database labels, entity IDs, assembly operators and other mmCIF categories are omitted.')
    if(model.cif?.aliases?.length)pdb.push('Chain substitutions · '+model.cif.aliases.map(([a,b])=>a+' → '+b).join(', '))
    if(!exact)cif.push('Rebuilt from the active model only. Other models, assembly instructions, source annotations, anisotropic data and component dictionaries are omitted.')
  }else cif.push('Coordinates and explicit connections only. PDB headers, secondary ranges and experimental metadata are omitted.')
  if(!exact)cif.push('Only resolved MODRES parents and mapped connections are retained. Inferred bonds and unsupported bond orders are excluded.')
  if(model.residues.some(r=>!r.chain))cif.push('Blank chain IDs will receive an explicit alias.')
  if(!exact&&model.atoms.some(a=>a.occupancy==null||a.bfactor==null))cif.push('Missing occupancy and B factors will use the working defaults.')
  if(model.atoms.some(a=>['x','y','z','occupancy','bfactor'].some((k,i)=>Number.isFinite(a[k])&&Number(a[k].toFixed(i<3?3:2))!==a[k])))
    pdb.push('Coordinates round to 0.001 Å. Occupancy and B factors round to two decimal places.')
  if(model.conect?.length)pdb.push('CONECT retains endpoints and integer multiplicities. Chemical link types, stereo and aromatic flags are omitted.')
  return {pdb,cif,exact}
}

function encode(value){
  if(value==null||value==='')return '.'
  const s=String(value)
  if(/[\x00-\x1f\x7f]/.test(s))throw Error('Invalid control character in mmCIF field.')
  if(!/[\s]/.test(s)&&!/^(_|#|;|\$|'|"|\[|\]|data_|save_|global_|stop_|loop_|[.?]$)/i.test(s))return s
  if(!s.includes("'"))return "'"+s+"'"
  if(!s.includes('"'))return '"'+s+'"'
  return '\n;'+s+'\n;\n'
}
function loop(tag,keys,rows){
  if(!rows.length)return ''
  return 'loop_\n'+keys.split(' ').map(k=>'_'+tag+'.'+k+'\n').join('')+
    rows.map(r=>r.map(encode).join(' ')).join('\n')+'\n#\n'
}
const charge=a=>a.charge?Number(a.charge[0])*(a.charge[1]==='-'?-1:1):null
function edges(m){
  const pairs=new Map()
  for(const [a,b] of m.conect||[]){
    const x=Math.min(a,b),y=Math.max(a,b),key=x+':'+y
    if(x===y)throw Error('A link cannot refer to itself.')
    if(!pairs.has(key))pairs.set(key,{x,y,a:0,b:0})
    pairs.get(key)[a===x?'a':'b']++
  }
  return pairs
}

function write(m){
  if(!m.atoms.length)throw Error('No atoms to export.')
  const title=(m.title||'Peptide Studio').replace(/\s+/g,' ').trim()
  const id=String(m.archive?.['entry.id']?.[0]||'STUDIO').replace(/[^a-z0-9_-]/gi,'').slice(0,64)||'STUDIO'
  let out='data_'+id+'\n'+(m.cif?.entry?'_entry.id '+encode(m.cif.entry)+'\n':'')+'_struct.title '+encode(title)+'\n#\n'
  const atoms=[],lookup=new Map(),mods=[],links=[]
  const sequence=new Map(),segments=new Map()
  const sites=m.residues.map(r=>{
    const c=r.cif,chain=r.chain||'BlankChain'
    const auth=c?.chain===r.chain?c.author:chain
    const key=JSON.stringify([chain,r.segment,r.hetero])
    if(!segments.has(key))segments.set(key,'S'+(segments.size+1))
    const label=c?.chain===r.chain?c.label:segments.get(key)
    const n=(sequence.get(label)||0)+1
    sequence.set(label,n)
    return {auth,label,comp:c?.name===r.name?c.comp:r.name,seq:c?c.sequence:r.hetero?null:n,
      entity:c?.entity,name:r.name,num:r.number,ins:r.icode}
  })
  for(const a of m.atoms){
    const s=sites[a.ri],alt=a.altloc||null
    const atom=a.cifName===a.name?a.cifLabel:a.name
    if(lookup.has(a.serial))throw Error('Duplicate atom serial. Resolve the conflicting sites before export.')
    lookup.set(a.serial,{s,a,atom,alt})
    atoms.push([m.residues[a.ri].hetero?'HETATM':'ATOM',a.serial,a.element,atom,alt,s.comp,s.label,s.entity,s.seq,s.ins,
      a.x,a.y,a.z,a.occupancy??1,a.bfactor??0,charge(a),s.num,s.name,s.auth,a.name,m.cif?.model||1])
  }
  out+=loop('atom_site','group_PDB id type_symbol label_atom_id label_alt_id label_comp_id label_asym_id label_entity_id label_seq_id pdbx_PDB_ins_code Cartn_x Cartn_y Cartn_z occupancy B_iso_or_equiv pdbx_formal_charge auth_seq_id auth_comp_id auth_asym_id auth_atom_id pdbx_PDB_model_num',atoms)
  const parentBySite=new Map()
  for(const line of m.header||[])if(line.startsWith('MODRES ')){
    const key=JSON.stringify([line.slice(16,17).trim(),+line.slice(18,22),line.slice(22,23).trim(),line.slice(12,15).trim()])
    parentBySite.set(key,[line.slice(24,27).trim(),line.slice(29).trim()])
  }
  for(const [i,r] of m.residues.entries()){
    const parent=parentBySite.get(JSON.stringify([r.chain,r.number,r.icode||'',r.name]))
    if(parent){
      const s=sites[i]
      mods.push([mods.length+1,s.label,s.seq,s.comp,s.auth,s.num,s.name,s.ins,...parent])
    }
  }
  out+=loop('pdbx_struct_mod_residue','id label_asym_id label_seq_id label_comp_id auth_asym_id auth_seq_id auth_comp_id PDB_ins_code parent_comp_id details',mods)
  const kinds=new Map((m.cif?.links||[]).map(({a,b,kind})=>[Math.min(a,b)+':'+Math.max(a,b),kind]))
  const endpoint=({s,a,atom,alt})=>[s.label,s.seq,s.comp,atom,s.auth,s.num,s.name,a.name,s.ins,alt]
  for(const [key,{x,y,a,b}] of edges(m)){
    const first=lookup.get(x),second=lookup.get(y)
    if(!first||!second)throw Error('Missing atom in an explicit connection. Review connectivity before export.')
    const kind=kinds.get(key)||'covale'
    const order=['','sing','doub','trip'][Math.max(a,b)]
    if(!order)throw Error('Connection multiplicity exceeds three. Check bond orders before export.')
    links.push(['link'+(links.length+1),kind,...endpoint(first),...endpoint(second),order])
  }
  const fields=n=>'ptnrN_label_asym_id ptnrN_label_seq_id ptnrN_label_comp_id ptnrN_label_atom_id ptnrN_auth_asym_id ptnrN_auth_seq_id ptnrN_auth_comp_id ptnrN_auth_atom_id pdbx_ptnrN_PDB_ins_code pdbx_ptnrN_label_alt_id'.replaceAll('N',n)
  out+=loop('struct_conn','id conn_type_id '+fields(1)+' '+fields(2)+' pdbx_value_order',links)
  const back=parseCIF(out,{mapChains:true})
  if(back.atoms.length!==m.atoms.length||back.residues.length!==m.residues.length||edges(back).size!==edges(m).size)
    throw Error('The new file would change site or link counts. Export stopped.')
  return out
}

export function toCIF(model,text=''){
  return original(model,text)?text:write(model)
}
// Read only deposited operators. No space-group or assembly inference.
export function assemblyCatalog(text){
  const defs=new Map(),groups=new Map(),ops=new Map()
  if(text)readRows(text,(cat,r)=>{
    if(cat==='_pdbx_struct_assembly')defs.set(r.id,r.details||'')
    else if(cat==='_pdbx_struct_assembly_gen'){
      if(!groups.has(r.assembly_id))groups.set(r.assembly_id,[])
      groups.get(r.assembly_id).push(r)
    }else{
      if(ops.has(r.id))throw Error('Duplicate assembly operation '+r.id+'.')
      ops.set(r.id,r)
    }
  },new Set(['_pdbx_struct_assembly','_pdbx_struct_assembly_gen','_pdbx_struct_oper_list']))
  return [...groups].map(([id,rows])=>({id,details:defs.get(id)||'',rows,ops}))
}

function operation(source){
  if(!source)throw Error('Missing assembly operation.')
  const n=k=>{
    const v=source[k]
    if(v==null||!Number.isFinite(+v)||Math.abs(+v)>100000)throw Error('Invalid assembly transformation.')
    return +v
  }
  const ids=[1,2,3]
  const matrix=new Matrix3().set(...ids.flatMap(i=>ids.map(j=>n('matrix['+i+']['+j+']'))))
  const t=new Vector3(...ids.map(i=>n('vector['+i+']')))
  const test=matrix.clone().transpose().multiply(matrix)
  if(test.elements.some((x,i)=>Math.abs(x-Number(i%4===0))>0.002))throw Error('Assembly transform is not rigid.')
  return {matrix,t}
}

function expand(raw){
  let expr=String(raw??'').replace(/\s+/g,'')
  if(!expr.includes('('))expr='('+expr+')'
  if(!/^(\([A-Za-z0-9_.,-]+\))+$/.test(expr)||expr.length>4096)throw Error('Unsupported assembly expression.')
  let products=[[]]
  for(const group of expr.slice(1,-1).split(')(')){
    const ids=[]
    for(const item of group.split(',')){
      const range=item.match(/^(\d+)-(\d+)$/)
      if(!range)ids.push(item)
      else{
        const a=+range[1],b=+range[2]
        if(a>b||b-a>383||!Number.isSafeInteger(b))throw Error('Invalid or excessive operation range.')
        for(let i=a;i<=b;i++)ids.push(String(i))
      }
    }
    if(products.length*ids.length>384)throw Error('Assembly exceeds 384 transformations.')
    products=products.flatMap(prev=>ids.map(id=>[...prev,id]))
  }
  return products
}

function transforms(group){
  const entries=new Map()
  for(const row of group.rows){
    const labels=String(row.asym_id_list??'').split(',').map(s=>s.trim())
    for(const product of expand(row.oper_expression)){
      const key=product.join('*')
      if(!entries.has(key)){
        if(entries.size>=384)throw Error('This assembly exceeds the operator limit.')
        const matrix=new Matrix3(),offset=new Vector3()
        for(const id of [...product].reverse()){
          const op=operation(group.ops.get(id))
          offset.applyMatrix3(op.matrix).add(op.t)
          matrix.premultiply(op.matrix)
        }
        entries.set(key,{key,matrix,offset,labels:new Set()})
      }
      for(const label of labels)entries.get(key).labels.add(label)
    }
  }
  return [...entries.values()]
}

// A copy contains only atoms and connections from its own deposited transform.
function compose(model,ops,name){
  if(model.atoms.length*ops.length>6e6)throw Error('Assembly exceeds the local review budget. Select a smaller unit.')
  const out={title:name,atoms:[],residues:[],conect:[],header:(model.header||[]).filter(s=>s.startsWith('MODRES ')),cif:{links:[],model:model.cif?.model||'1'}}
  const p=new Vector3()
  for(const [j,op] of ops.entries()){
    const serial=new Map(),indices=new Map(),found=new Set()
    for(const atom of model.atoms){
      const r=model.residues[atom.ri],c=r.cif
      const label=c?.label||r.chain
      if(op.labels&&!op.labels.has(label)||op.sites&&!op.sites.has(atom.ri))continue
      if(out.atoms.length>=99999)throw Error('Assembly exceeds 99,999 atoms. Select a smaller unit.')
      found.add(label)
      if(!indices.has(atom.ri)){
        indices.set(atom.ri,out.residues.length)
        const suffix=op.base?'':'_'+(j+1)
        const auth=(c?.author||r.chain||'BlankChain')+suffix
        out.residues.push({...r,atoms:[],cif:{...c,chain:r.chain,author:auth,label:label+suffix}})
      }
      const n=out.atoms.length+1
      serial.set(atom.serial,n)
      p.set(atom.x,atom.y,atom.z).applyMatrix3(op.matrix).add(op.offset)
      out.atoms.push({...atom,x:p.x,y:p.y,z:p.z,ri:indices.get(atom.ri),serial:n})
    }
    if(op.labels&&found.size!==op.labels.size)throw Error('An assembly chain is missing in this model. No partial assembly was created.')
    for(const [a,b] of model.conect)if(serial.has(a)&&serial.has(b))out.conect.push([serial.get(a),serial.get(b)])
    for(const {a,b,kind} of model.cif?.links||[])if(serial.has(a)&&serial.has(b))
      out.cif.links.push({a:serial.get(a),b:serial.get(b),kind})
  }
  return write(out)
}

export function materializeCif({model,text='',modelId=model.cif?.model,assembly='asu',site=0,radius=5}){
  const m=text?parseCIF(text,{mapChains:true,modelId}):model
  if(assembly==='asu')return write(m)
  if(assembly==='crystal'){
    if(!m.residues[site])throw Error('Choose an occupied residue.')
    const metadata=sourceMetadata({model:m,original:{model:m},input:{kind:'cif',text}})
    const result=neighborCopies(m,metadata,site,'crystal',radius)
    if(!result.rows.length)throw Error(result.warnings.join(' ')||'No neighboring crystal sites inside the cutoff.')
    if(result.warnings.length)throw Error(result.warnings.join(' '))
    const copies=new Map()
    for(const row of result.rows){
      if(!copies.has(row.label))copies.set(row.label,{matrix:row.matrix,offset:row.offset,sites:new Set()})
      copies.get(row.label).sites.add(row.ri)
    }
    return compose(m,[{base:true,matrix:new Matrix3(),offset:new Vector3()},...copies.values()],m.title+' · crystal contacts')
  }
  const group=assemblyCatalog(text).find(g=>g.id===assembly)
  if(!group)throw Error('Choose a deposited assembly.')
  return compose(m,transforms(group),m.title+' · assembly '+group.id)
}
