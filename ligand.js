// V2000 records are the source of the chemical graph. PDB display bonds
// cannot carry all bond orders, stereo flags, isotopes or SD properties.
import {annotatedSites,toPDB} from './model.js'

const elements=new Map(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn '+
  'Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy '+
  'Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr '+
  'Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og D T').split(' ').map(s=>[s.toUpperCase(),s]))
const axes=['x','y','z']
const isHeavy=a=>!['H','D','T'].includes(a.element)
const chargeCodes=[0,3,2,1,null,-1,-2,-3]
const estimated='Peptide Studio (approximate PDB graph)'
const limit=24*1024*1024

function integer(value,description,min,max) {
  if(!/^[+-]?\d+$/.test(value.trim())||Number(value)<min||Number(value)>max)
    throw Error('Invalid '+description+'.')
  return Number(value)
}
function coord(field) {
  const value=Number(field)
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(field.trim())||!Number.isFinite(value))
    throw Error('Invalid V2000 coordinate.')
  return value
}
function valueField(n) {
  if(!Number.isFinite(n)||n.toFixed(4).length>10)throw Error('Coordinate outside the V2000 range.')
  return n.toFixed(4).padStart(10)
}
const point=a=>axes.map(k=>valueField(a[k])).join('')
const column=n=>String(n).padStart(3)

function parseAtom(line) {
  const element=line.slice(31,34).trim().toUpperCase()
  if(!elements.has(element))throw Error('Unsupported element or query atom. Use an explicit element symbol.')
  const xyz=axes.map((_,i)=>coord(line.slice(i*10,i*10+10)))
  integer(line.slice(34,36).trim()||'0','atom mass difference',-3,4)
  const code=integer(line.slice(36,39).trim()||'0','atom charge code',0,7)
  integer(line.slice(39,42).trim()||'0','atom parity',0,3)
  if(code===4)throw Error('Radical atoms are unsupported.')
  return {element,x:xyz[0],y:xyz[1],z:xyz[2],charge:chargeCodes[code]}
}

function properties(lines,atoms) {
  const charged=new Map(),isotopes=new Map()
  for(const line of lines) {
    const words=line.trim().split(/\s+/)
    const [prefix,kind,n,...pairs]=words
    if(prefix!=='M'||!['CHG','ISO'].includes(kind))
      throw Error('Only V2000 charge and isotope properties are supported. Check for radicals, query features or groups.')
    const count=integer(n||'','property count',1,8)
    if(pairs.length!==count*2)throw Error('Incomplete V2000 atom property.')
    const lookup=kind==='CHG'?charged:isotopes
    for(let j=0;j<pairs.length;j+=2) {
      const i=integer(pairs[j],'property atom number',1,atoms.length)-1
      if(lookup.has(i))throw Error('Repeated '+kind+' assignment on one atom.')
      lookup.set(i,kind==='CHG'?integer(pairs[j+1],'formal charge',-9,9):integer(pairs[j+1],'isotope',1,999))
    }
  }
  // If M  CHG is supplied, it replaces the complete atom-block charge list.
  if(charged.size)atoms.forEach((a,i)=>a.charge=charged.get(i)??0)
  for(const [i,mass] of isotopes)atoms[i].isotope=mass
}

function fieldsText(text) {
  if(typeof text!=='string'||text.length>limit||text.includes('\0'))throw Error('Invalid SD property data.')
  const fields=text.replace(/\r\n?/g,'\n').replace(/\n+$/,'')
  if(!fields.trim())return ''
  if(!/^>/.test(fields.trimStart())||/^\$\$\$\$\s*$/m.test(fields))
    throw Error('Expected SD fields after M  END or a record separator.')
  return fields+'\n\n'
}

function readRecord(lines,index) {
  const counts=lines[3]||''
  if(!/V2000\s*$/.test(counts))
    throw Error('Use an MDL V2000 MOL or SDF with three header lines. V3000 is unsupported.')
  const n=integer(counts.slice(0,3),'atom count',1,999)
  const m=integer(counts.slice(3,6),'bond count',0,999)
  if(lines.length<5+n+m)throw Error('Incomplete V2000 atom or bond block.')
  const atoms=lines.slice(4,4+n).map(parseAtom)
  const bonds=[],seen=new Set()
  const components=Array.from({length:n},(_,i)=>i)
  function root(i) {
    while(components[i]!==i)i=components[i]
    return i
  }
  for(const line of lines.slice(4+n,4+n+m)) {
    const a=integer(line.slice(0,3),'bond atom number',1,n)-1
    const b=integer(line.slice(3,6),'bond atom number',1,n)-1
    const order=integer(line.slice(6,9),'bond order',1,4)
    const stereo=integer(line.slice(9,12).trim()||'0','bond stereo code',0,6)
    if(![0,1,3,4,6].includes(stereo))throw Error('Invalid V2000 bond stereo code.')
    const tag=Math.min(a,b)*n+Math.max(a,b)
    if(a===b||seen.has(tag))throw Error('Self-bond or repeated V2000 bond.')
    seen.add(tag)
    bonds.push([a,b,order])
    components[root(a)]=root(b)
  }
  const end=lines.findIndex((line,i)=>i>=4+n+m&&/^M  END\s*$/.test(line))
  if(end<0)throw Error('Missing M  END after the V2000 bond block.')
  properties(lines.slice(4+n+m,end),atoms)
  const fields=fieldsText(lines.slice(end+1).join('\n'))
  const approximate=lines[2].startsWith(estimated)
  const dimension=lines[1].slice(20,22).toUpperCase()
  const declared=/^[23]D$/.test(dimension)?dimension:lines[1].toUpperCase().match(/\b[23]D\b/)?.[0]
  const depth=atoms.some(a=>Math.abs(a.z-atoms[0].z)>1e-5)
  // Rotating a 2D drawing out of the XY plane cannot create a conformer.
  const is3D=declared==='3D'||(!declared&&depth)
  const heavyAtoms=atoms.filter(isHeavy).length
  const warnings=[]
  if(approximate)warnings.push('PDB-derived graph. Verify connectivity, bond orders, stereochemistry, charge and protonation against a chemical record.')
  if(!is3D)warnings.push('2D or unspecified coordinates. Generate a 3D conformer before use.')
  if(depth&&declared==='2D')warnings.push('The header says 2D but the coordinates include depth.')
  if(components.some(i=>root(i)!==root(0)))warnings.push('Disconnected components. Choose a single chemical species before docking.')
  if(bonds.some(b=>b[2]===4))warnings.push('Aromatic bonds are preserved in MOL and SDF. PDB export retains only their connectivity.')
  if(!heavyAtoms)warnings.push('No heavy atoms.')
  return {name:lines[0].trim()||'Ligand '+index,mol:lines.slice(0,end+1).join('\n')+'\n',
    atoms,bonds,fields,approximate,is3D,heavyAtoms,charge:atoms.reduce((sum,a)=>sum+a.charge,0),warnings}
}

export function parseSDF(text) {
  if(typeof text!=='string'||text.length>limit||text.includes('\0'))
    throw Error('Use a text MOL or SDF file up to 24 MiB.')
  const records=[]
  let lines=[],total=0
  function finish() {
    if(records.length>=2000)throw Error('Open at most 2,000 ligand records.')
    try {
      const record=readRecord(lines,records.length+1)
      total+=record.atoms.length
      if(total>100000)throw Error('Use a smaller library (100,000 atoms maximum).')
      records.push(record)
    } catch(error) {throw Error('Record '+(records.length+1)+' · '+error.message)}
    lines=[]
  }
  // A blank title is a valid first line and must not be trimmed.
  const source=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/,500001)
  if(source.length>500000)throw Error('Use a smaller ligand file (500,000 lines maximum).')
  for(const line of source) {
    if(/^\$\$\$\$\s*$/.test(line))finish()
    else lines.push(line)
  }
  if(lines.some(l=>l.trim()))finish()
  if(!records.length)throw Error('No ligand records in this file.')
  return records
}

function single(text) {
  const records=parseSDF(text)
  if(records.length!==1)throw Error('Choose one ligand record.')
  return records[0]
}

function withPositions(record,atoms,title) {
  const lines=record.mol.split('\n')
  if(typeof title!=='string'||/[\x00-\x1f\x7f]/.test(title)||/^\$\$\$\$\s*$/.test(title))
    throw Error('Invalid ligand name.')
  lines[0]=title.trim().slice(0,180)||record.name
  if(!record.is3D&&!/2D/i.test(lines[1])&&atoms.some(a=>Math.abs(a.z-atoms[0].z)>1e-5))
    lines[1]=lines[1].padEnd(20).slice(0,20)+'2D'+lines[1].slice(22)
  if(atoms.length!==record.atoms.length)throw Error('Changed ligand atom count. Check the original chemical record.')
  atoms.forEach((a,i)=>{
    if(a.element!==record.atoms[i].element)throw Error('Changed ligand element. Check the original chemical record.')
    lines[4+i]=point(a)+lines[4+i].slice(30)
  })
  return lines.join('\n')
}

export function toSDF(input) {
  const records=Array.isArray(input)?input:[input]
  if(!records.length)throw Error('Choose at least one ligand to export.')
  return records.map(item=>{
    const record=single(item.mol)
    const mol=withPositions(record,item.atoms??record.atoms,item.name??record.name)
    return mol+fieldsText(item.fields??record.fields)+'$$$$\n'
  }).join('')
}

function component(model,ri) {
  const residue=Number.isInteger(ri)&&model.residues[ri]
  if(!residue?.hetero||!residue.atoms.length)throw Error('Choose a non-protein HETATM component.')
  if(residue.atoms.some(i=>model.atoms[i].altloc))
    throw Error('Resolve alternate ligand locations before using this component.')
  return residue
}

function pdbCharge(charge) {
  const text=String(charge??'').trim()
  if(!text||text==='0')return 0
  if(/^[1-9][+-]$/.test(text))return Number(text[1]+text[0])
  if(/^[+-]?[1-9]$/.test(text))return Number(text)
  throw Error('Unrecognized PDB formal charge. Check the source component.')
}

function pdbRecord(model,residue,atoms) {
  if(atoms.length>999)throw Error('V2000 supports at most 999 ligand atoms.')
  const serial=new Map(atoms.map((a,i)=>[a.serial,i]))
  const local=new Map(residue.atoms.map((id,i)=>[id,i]))
  const edges=new Map(),n=atoms.length
  for(const [x,y] of model.conect) {
    const i=serial.get(x),j=serial.get(y)
    if(i==null||j==null)continue
    const a=Math.min(i,j),b=Math.max(i,j),key=a*n+b
    if(!edges.has(key))edges.set(key,[a,b,0,0])
    edges.get(key)[a===i?2:3]++
  }
  const explicit=edges.size
  for(const [x,y] of model.bonds) {
    const i=local.get(x),j=local.get(y)
    if(i==null||j==null)continue
    const a=Math.min(i,j),b=Math.max(i,j),key=a*n+b
    if(!edges.has(key))edges.set(key,[a,b,0,0])
  }
  if(edges.size>999)throw Error('V2000 supports at most 999 ligand bonds.')
  const lines=[residue.name,'  Peptide Studio    3D',estimated,
    column(n)+column(edges.size)+'  0  0  0  0  0  0  0  0999 V2000']
  const charges=[]
  for(const [i,a] of atoms.entries()) {
    const symbol=elements.get(a.element)
    if(!symbol)throw Error('Unknown PDB element at '+a.name+'. Supply an explicit chemical record.')
    const charge=pdbCharge(a.charge)
    if(charge)charges.push(' '+column(i+1)+' '+column(charge))
    lines.push(point(a)+' '+symbol.padEnd(3)+' 0  0  0  0  0  0  0  0  0  0  0  0')
  }
  for(const [a,b,forward,backward] of edges.values()) {
    if(Math.max(forward,backward)>3||(forward&&backward&&forward!==backward))
      throw Error('Conflicting or unsupported PDB bond multiplicity. Supply a verified MOL or SDF.')
    lines.push(column(a+1)+column(b+1)+column(Math.max(forward,backward,1))+'  0')
  }
  for(let i=0;i<charges.length;i+=8) {
    const batch=charges.slice(i,i+8)
    lines.push('M  CHG'+column(batch.length)+batch.join(''))
  }
  const record=single([...lines,'M  END',''].join('\n'))
  if(!edges.size)record.warnings.push('No internal bonds are available for this component.')
  else if(explicit<edges.size)record.warnings.push('Some bonds come from the display geometry. Their orders are unknown.')
  else record.warnings.push('CONECT multiplicities are retained. Single entries cannot confirm a bond order.')
  return record
}

// Export uses the current coordinates, even after a rigid-body edit or a
// protein mutation which changed the global atom indices.
export function ligandAt(model,ri) {
  const residue=component(model,ri),atoms=residue.atoms.map(i=>model.atoms[i])
  if(!residue.ligand)return pdbRecord(model,residue,atoms)
  const original=single(residue.ligand.mol)
  const mol=withPositions(original,atoms,residue.ligand.name)
  const record=single(mol)
  record.fields=residue.ligand.fields
  return record
}

function newAddress(model) {
  const byChain=new Map()
  let segment=0
  for(const r of model.residues) {
    if(!byChain.has(r.chain))byChain.set(r.chain,new Set())
    byChain.get(r.chain).add(r.number)
    segment=Math.max(segment,r.segment+1)
  }
  const previous=model.residues.at(-1)
  const ids=[...new Set('LXYZABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz')]
  const chain=previous?.ligand?previous.chain:ids.find(id=>!byChain.has(id))||'L'
  let number=1
  const occupied=byChain.get(chain)
  while(occupied?.has(number))number++
  if(number>9999)throw Error('No unused author position on the ligand chain.')
  return {chain,number,icode:'',segment:previous?.ligand?previous.segment:segment}
}

function prepare(record,edit) {
  if(!record.heavyAtoms)throw Error('A ligand must include a heavy atom.')
  if(record.atoms.length>1&&!record.bonds.length)
    throw Error('Supply a connected MOL or SDF before placing this ligand.')
  const name=edit.name??record.name
  let positions=record.atoms
  if(edit.center!=null) {
    const target=edit.center
    if(!Array.isArray(target)||target.length!==3||!axes.every((_,i)=>Number.isFinite(target[i])))
      throw Error('Provide a finite X, Y, Z ligand center.')
    const heavy=positions.filter(isHeavy)
    const shift=axes.map((k,i)=>target[i]-heavy.reduce((sum,a)=>sum+a[k],0)/heavy.length)
    positions=positions.map(a=>({...a,x:a.x+shift[0],y:a.y+shift[1],z:a.z+shift[2]}))
  }
  const updated=single(withPositions(record,positions,name))
  updated.fields=fieldsText(edit.fields??record.fields)
  return updated
}

function newAtoms(model,record,ri) {
  const used=new Set(model.atoms.map(a=>a.serial))
  const counts=new Map()
  const max=model.openmmIndices?99999+6*16**4:99999
  let serial=0
  return record.atoms.map(({x,y,z,charge,element})=>{
    while(used.has(++serial))continue
    if(serial>max)throw Error('No available PDB atom serials.')
    const n=(counts.get(element)||0)+1
    counts.set(element,n)
    const suffix=element.length===2&&n>99?(n+260).toString(36).toUpperCase():String(n)
    return {serial,name:element+suffix,element,x,y,z,ri,occupancy:1,bfactor:0,altloc:'',segid:'',
      charge:charge?Math.abs(charge)+(charge>0?'+':'-'):''}
  })
}

// One replayable operation. Untouched serials, explicit links, alternate
// positions and author labels never depend on the new ligand's atom count.
export function applyLigand(model,edit) {
  const remove=edit.remove!=null
  if(remove&&(edit.replace!=null||edit.mol!=null))throw Error('Choose either removal or placement.')
  const id=remove?edit.remove:edit.replace
  const old=id==null?null:component(model,id)
  const gone=new Set(old?.atoms.map(i=>model.atoms[i].serial))
  if(old&&(annotatedSites(model).has(id)||
    model.bonds.some(([i,j])=>(model.atoms[i].ri===id)!==(model.atoms[j].ri===id))||
    model.conect.some(([a,b])=>gone.has(a)!==gone.has(b))))
    throw Error('Resolve external links and modified-residue annotations before replacing or removing a ligand.')
  if(remove&&model.residues.length===1)throw Error('Cannot remove the last component in the project.')
  const record=remove?null:prepare(single(edit.mol),edit)
  if(model.atoms.length-gone.size+(record?.atoms.length||0)>100000)
    throw Error('Ligand placement exceeds the project limit of 100,000 atoms.')
  const out={...model,edited:true,atoms:[],residues:[],bonds:[],warnings:[...model.warnings],
    conect:model.conect.filter(([a,b])=>!gone.has(a)&&!gone.has(b))}
  const map=new Map()
  function add() {
    const ri=out.residues.length
    const {chain,number,icode,segment}=old||newAddress(model)
    const {name,mol,fields}=record
    const atoms=newAtoms(model,record,ri)
    const start=out.atoms.length
    out.residues.push({chain,number,icode,segment,name:'LIG',letter:'X',ss:'coil',hetero:true,
      atoms:atoms.map((_,i)=>start+i),ligand:{name,mol,fields}})
    out.atoms.push(...atoms)
    for(const [i,j,order] of record.bonds) {
      out.bonds.push([start+i,start+j])
      const a=atoms[i].serial,b=atoms[j].serial
      // Repeated destinations represent double and triple bonds. Aromatic
      // order is only present in the retained MOL, never four CONECT entries.
      for(let n=0;n<(order===4?1:order);n++)out.conect.push([a,b],[b,a])
    }
  }
  model.residues.forEach((r,i)=>{
    if(i===id) {
      if(!remove)add()
      return
    }
    const ri=out.residues.length,atoms=[]
    for(const j of r.atoms) {
      const atom=model.atoms[j]
      map.set(j,out.atoms.length)
      atoms.push(out.atoms.length)
      out.atoms.push(atom.ri===ri?atom:{...atom,ri})
    }
    out.residues.push({...r,atoms})
  })
  if(!old)add()
  for(const [i,j] of model.bonds)if(map.has(i)&&map.has(j))out.bonds.push([map.get(i),map.get(j)])
  toPDB(out)
  return {model:out,focus:remove?Math.min(id,out.residues.length-1):id??out.residues.length-1}
}
