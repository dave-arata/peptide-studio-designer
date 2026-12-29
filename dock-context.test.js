import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB,toPDB} from './model.js'
import {makeProject} from './project.js'
import {assemblySource,assembliesAt,assemblyPDB} from './dock-assembly.js'
import {compareSites,contextCSV,nearBox,flexByDistance,pocketContext} from './dock-context.js'
import {receptorReport,receptorPDB,flexSites} from './dock-model.js'

const sample=code=>readFileSync(new URL('./examples/'+code+'.pdb',import.meta.url),'utf8')
const from=text=>makeProject({kind:'pdb',text})
const around=(a,size=16)=>({center:[a.x,a.y,a.z],size:[size,size,size]})
const at=(m,r,name)=>r.atoms.map(i=>m.atoms[i]).find(a=>a.name===name)
const cube={center:[0,0,0],size:[8,8,8]}

test('matching water oxygens require all checked aligned tabs and preserve source positions',()=>{
  const m=parsePDB(sample('1UBQ')),other=structuredClone(m),third=structuredClone(m)
  const oxygen=model=>model.atoms.find(a=>a.serial===604),g=around(oxygen(m),24)
  const match=(...others)=>compareSites(m,['A'],g,others).waters.find(w=>w.site==='A:77 HOH')
  assert.equal(match(),undefined)
  oxygen(other).x+=1
  assert.equal(match(other,third).matches[0].distance,1)
  oxygen(third).x+=1.01
  assert.equal(match(other,third),undefined)
  oxygen(third).x=oxygen(m).x
  oxygen(third).element='N'
  assert.equal(match(other,third),undefined)
  oxygen(other).occupancy=.2
  assert.equal(match(other),undefined)
  for(const a of other.atoms)a.x+=4
  assert.throws(()=>match(other),/Align/)
})

test('explicit monatomic zinc reports contacts only for selected chains and stays excluded',()=>{
  const m=buildPeptide('LGD'),o=at(m,m.residues[1],'O'),g=around(o)
  const ri=m.residues.length
  m.residues.push({name:'ZN',chain:'A',number:10,icode:'',hetero:true,atoms:[m.atoms.length]})
  m.atoms.push({ri,serial:700,name:'ZN',element:'ZN',x:o.x+2.2,y:o.y,z:o.z,occupancy:1})
  const review=chains=>contextCSV(pocketContext(m,chains,g),g,chains)
  assert.match(review(['A']),/A:2 GLY O 2.20 Å/)
  assert.doesNotMatch(review([]),/2.20 Å/)
  assert.doesNotMatch(receptorPDB(m,['A']),/ZN/)
  m.atoms.at(-1).element='C'
  assert.doesNotMatch(review(['A']),/Protein N\/O\/S/)
  m.residues[2].number=6
  for(const i of m.residues[2].atoms)m.atoms[i].x+=9
  assert.match(review(['A']),/Possible missing loop/)
})

test('Euclidean box margin, omitted waters, metals, cofactors and a local incomplete site are distinguished',()=>{
  assert.ok(nearBox({x:8,y:0,z:4},cube))
  assert.ok(!nearBox({x:7,y:7,z:4},cube))
  const ub=parsePDB(sample('1UBQ'))
  const shell=pocketContext(ub,['A'],around(ub.atoms.find(a=>a.serial===604)))
  assert.ok(shell.excluded.some(r=>r.site==='A:77 HOH'&&r.role==='Water'))
  const m=buildPeptide('FAG')
  for(const [name,element,x] of [['ZN','ZN',0],['FAD','N',1],['HEM','FE',2],['UNK','C',2],['SOL','O',15]]){
    const ri=m.residues.length
    m.residues.push({name,chain:'A',number:ri+1,icode:'',hetero:true,atoms:[m.atoms.length]})
    m.atoms.push({ri,name:element,element,x,y:0,z:0,occupancy:1})
  }
  m.residues[0].atoms=m.residues[0].atoms.filter(i=>m.atoms[i].name!=='CZ')
  const info=pocketContext(m,['A'],cube)
  assert.deepEqual(info.excluded.map(row=>row.role),['Metal','Possible cofactor','Possible cofactor','Other component'])
  assert.match(info.summary,/2 metal-bearing components/)
  assert.match(info.summary,/2 possible cofactors/)
  assert.deepEqual(info.breaks.map(b=>b.issues),[['Missing CZ']])
  assert.match(contextCSV(info,cube,['A']),/Missing CZ/)
  assert.equal(flexSites(m,['A'],cube).length,0)
})

test('protein recommendations are local and do not depend on a ligand or author numbering gap',()=>{
  const m=buildPeptide('KAFGCPD')
  const grid=around(at(m,m.residues[0],'NZ'),36)
  m.residues.at(-1).number=101
  const sites=flexByDistance(m,['A'],grid)
  assert.equal(sites[0].key,'A:1')
  assert.equal(sites[0].nearest,0)
  assert.ok(sites[0].suggested)
  assert.ok(sites.every(s=>['LYS','PHE','ASP'].includes(s.name)))
  assert.deepEqual(flexByDistance(m,['B'],grid),[])
  assert.equal(pocketContext(m,['A'],grid).breaks.length,0)
  at(m,m.residues[0],'NZ').occupancy=0
  assert.ok(!flexSites(m,['A'],grid).some(s=>s.key==='A:1'))
  at(m,m.residues[1],'N').x+=10
  assert.ok(pocketContext(m,['A'],grid).breaks.some(r=>r.issues[0].includes('C–N link')))
  assert.ok(receptorReport(m,['A'],grid).issues.length)
})

test('1FDL restored chain set and identity operation preserve all nine disulfides and do not duplicate coordinates',()=>{
  const doc=from(sample('1FDL')),m=doc.model
  const grid=around(at(m,m.residues.find(r=>r.chain==='H'&&r.number===100),'CA'))
  const check=pocketContext(m,['L','H'],grid)
  assert.deepEqual(check.restore,['Y'])
  assert.equal(pocketContext(m,['L','H',...check.restore],grid).restore.length,0)
  const plans=assembliesAt(m,assemblySource(doc),['L','H'],grid)
  assert.equal(plans.units.length,1)
  assert.deepEqual(plans.units[0].nearby,[])
  const {text,chains}=assemblyPDB(m,plans.units[0])
  const copy=parsePDB(text)
  assert.equal(copy.atoms.length,m.atoms.length)
  assert.equal(copy.header.filter(s=>s.startsWith('SSBOND')).length,9)
  assert.ok(receptorPDB(copy,chains).includes('SSBOND'))
  assert.deepEqual(m.atoms.map(a=>a.x),copy.atoms.map(a=>a.x))
})

test('side-chain shifts use a local fit, coupled ring equivalence and only matching positions',()=>{
  const m=buildPeptide('FKD')
  const other=structuredClone(m)
  const grid={center:[0,0,0],size:[32,32,32]}
  for(const a of other.atoms){
    const {x,y}=a
    a.x=-y+1;a.y=x-2
  }
  const site=(key,...tabs)=>flexByDistance(m,['A'],grid,tabs).find(s=>s.key===key)
  const phe=other.residues[0]
  for(const prefix of ['CD','CE']){
    const first=at(other,phe,prefix+'1'),second=at(other,phe,prefix+'2')
    ;[first.name,second.name]=[second.name,first.name]
  }
  assert.ok(site('A:1',other).shift<1e-8)
  const shifted=structuredClone(other)
  at(shifted,shifted.residues[0],'CZ').x+=3
  const choice=site('A:1',other,shifted)
  assert.ok(choice.supported&&choice.suggested&&choice.shift>1)
  const mutant=buildPeptide('LKD')
  assert.equal(site('A:1',mutant).shift,null)
  assert.equal(site('A:1',mutant).suggested,false)
  assert.equal(site('A:1',buildPeptide('AKD')).supported,false)
})

const header=[
  'REMARK 350 BIOMOLECULE: 1',
  'REMARK 350 APPLY THE FOLLOWING TO CHAINS: A',
  'REMARK 350   BIOMT1   1  1 0 0 0',
  'REMARK 350   BIOMT2   1  0 1 0 0',
  'REMARK 350   BIOMT3   1  0 0 1 0',
  'REMARK 350   BIOMT1   2  0 -1 0 7',
  'REMARK 350   BIOMT2   2  1 0 0 0',
  'REMARK 350   BIOMT3   2  0 0 1 0'
]
const pdb=toPDB(buildPeptide('LDA'))
const example=lines=>from([...lines,pdb].join('\n'))
test('rotation and translation are applied once, while copy and source have separate chain and serial identities',()=>{
  const doc=example(header),m=doc.model
  const before=toPDB(m),units=assembliesAt(m,assemblySource(doc),['A'],cube).units
  assert.deepEqual(units[0].nearby,['A × 2'])
  const {text,chains}=assemblyPDB(m,units[0])
  const copy=parsePDB(text)
  assert.deepEqual(chains,['A','B'])
  assert.equal(copy.atoms.length,m.atoms.length*2)
  assert.deepEqual(receptorReport(copy,chains,cube).issues,[])
  for(let i=0;i<m.atoms.length;i++){
    const a=m.atoms[i],b=copy.atoms[i+m.atoms.length]
    assert.ok(Math.abs(b.x-(7-a.y))<1e-6)
    assert.equal(b.y,a.x)
    assert.notEqual(a.serial,b.serial)
  }
  assert.equal(toPDB(m),before)
  assert.ok(!assemblySource(from(text)).units.length)
  assert.deepEqual(assembliesAt(m,assemblySource(doc),['A'],{...cube,center:[300,0,0]}).units[0].nearby,[])
})

test('no assembly inferred from malformed, mirrored, stale, missing, unmapped or unsupported records',()=>{
  for(const lines of [[],header.slice(0,-1),header.concat(header.slice(-1)),
    header.map(s=>s.replace('2  0 0 1 0','2  0 0 -1 0')),
    header.map(s=>s.replace('CHAINS: A','CHAINS: B'))]){
    const info=assemblySource(example(lines))
    assert.equal(info.units.length,0)
    assert.ok(info.reason)
  }
  const doc=example(header),m=doc.model,ops=assemblySource(doc)
  assert.ok(assembliesAt(m,ops,['B'],cube).reason)
  m.edited=true
  assert.ok(assemblySource(doc).reason)
  m.edited=false
  m.header.push('LINK  ')
  assert.throws(()=>assemblyPDB(m,ops.units[0]),/curated assembly/)
  assert.ok(assemblySource({input:{kind:'cif'}}).reason)
})
