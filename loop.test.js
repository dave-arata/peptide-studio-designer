import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB,toPDB,backboneAngles,measure} from './model.js'
import {makeProject,change,goTo,restore,serialize} from './project.js'
import {analyzeStructure} from './quality.js'
import {editModel} from './editing.js'

const sequence='AAENGKALNAIG'
const insert={action:'workbench',mode:'loop',chain:'A',start:5,count:0,letters:'G',flank:2}
const seq=m=>m.residues.map(r=>r.letter).join('')
const listed=(m,ri)=>m.residues[ri].atoms.map(i=>m.atoms[i])
const nameIndex=(m,ri,name)=>m.residues[ri].atoms.find(i=>m.atoms[i].name===name)

function fixed(before,after,keep) {
  const lookup=new Map(after.atoms.map(a=>[a.serial,a]))
  for(const a of before.atoms)if(keep(before.residues[a.ri])){
    const b=lookup.get(a.serial)
    assert.ok(b)
    assert.deepEqual({...b,ri:a.ri},a)
    const {number,icode,chain,segment}=after.residues[b.ri]
    const old=before.residues[a.ri]
    assert.deepEqual([number,icode,chain,segment],[old.number,old.icode,old.chain,old.segment])
  }
}

function checkLinks(m,left,right){
  for(let i=left;i<right;i++){
    const d=measure(m,[nameIndex(m,i,'C'),nameIndex(m,i+1,'N')])
    assert.ok(Math.abs(d-1.329)<.065)
    assert.ok(Math.abs(backboneAngles(m,i).omega)>165)
  }
  assert.equal(new Set(m.atoms.map(a=>a.serial)).size,m.atoms.length)
  assert.equal(m.atoms.filter(a=>a.name==='OXT').length,1)
}

test('an internal insert preserves exact atoms beyond the movable buffer and survives project replay',()=>{
  const doc=makeProject({kind:'sequence',shape:'helix',sequence})
  const original=doc.model,text=toPDB(original)
  change(doc,{...insert,locked:[0,11]})
  const m=doc.model
  assert.equal(seq(m),'AAENGGKALNAIG')
  assert.equal(m.residues[5].number,5)
  assert.equal(m.residues[5].icode,'A')
  fixed(original,m,r=>r.number<=3||r.number>=8)
  checkLinks(m,2,8)
  assert.equal(toPDB(original),text)
  const saved=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.equal(toPDB(saved.model),toPDB(m))
  goTo(saved,0)
  assert.equal(toPDB(saved.model),text)
  goTo(saved,1)
  assert.equal(toPDB(saved.model),toPDB(m))
})

test('internal deletion closes both junctions and preserves the author numbers on each side',()=>{
  const m=buildPeptide(sequence)
  const out=editModel(m,{...insert,count:2,letters:''})
  assert.equal(seq(out.model),'AAENG LNAIG'.replace(' ',''))
  assert.deepEqual(out.model.residues.map(r=>r.number),[1,2,3,4,5,8,9,10,11,12])
  assert.deepEqual(out.closure.anchors,[2,9])
  assert.ok(out.closure.error<.08)
  fixed(m,out.model,r=>r.number<=3||r.number>=10)
  checkLinks(out.model,2,7)
})

test('unsupported internal edits fail without rebuilding the chain',()=>{
  const m=buildPeptide(sequence),text=toPDB(m)
  for(const patch of [{start:1},{flank:-1},{flank:1.5},{flank:5},{letters:'G'.repeat(9)},
      {count:2,letters:'',flank:0},{locked:[3]},{count:0,letters:''}])
    assert.throws(()=>editModel(m,{...insert,...patch}))
  const bonded={...m,conect:[[listed(m,4)[0].serial,listed(m,10)[0].serial]]}
  assert.throws(()=>editModel(bonded,insert),/links/)
  assert.throws(()=>editModel(buildPeptide(sequence,'extended'),{...insert,count:3,letters:''}),/far apart/)
  assert.equal(toPDB(m),text)
})

// Remove each interval entirely before rebuilding from its letters. No
// coordinate headers, solvent, other chains or reference atoms enter the fit.
function masked(id,chain,ranges) {
  const source=readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8')
  const atoms=source.split(/\r?\n/).filter(line=>line.startsWith('ATOM  ')&&line[21]===chain)
  const native=parsePDB(atoms.join('\n')+'\nEND\n')
  const key=(m,a)=>m.residues[a.ri].number+'@'+a.name
  const reference=new Map(native.atoms.map(a=>[key(native,a),a]))
  for(const [first,last] of ranges){
    const outside=n=>n<first||n>last
    const partial=parsePDB(atoms.filter(s=>outside(+s.slice(22,26))).join('\n')+'\nEND\n')
    const letters=native.residues.filter(r=>!outside(r.number)).map(r=>r.letter).join('')
    const {model,closure}=editModel(partial,{mode:'loop',chain,start:first-1,count:0,letters,flank:0})
    assert.equal(seq(model),seq(native))
    fixed(partial,model,()=>true)
    checkLinks(model,first-2,last)
    assert.ok(closure.error<.08)
    const rmsd=names=>{
      const chosen=model.atoms.filter(a=>!outside(model.residues[a.ri].number)&&names.includes(a.name))
      assert.equal(chosen.length,names.length*letters.length)
      return Math.sqrt(chosen.reduce((total,a)=>{
        const b=reference.get(key(model,a))
        return total+(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
      },0)/chosen.length)
    }
    const ca=rmsd(['CA']),backbone=rmsd(['N','CA','C','O'])
    assert.ok(Number.isFinite(ca)&&Number.isFinite(backbone))
    const flags=analyzeStructure(model).issues.filter(i=>
      [i.ri,i.rj].some(ri=>model.residues[ri]&&!outside(model.residues[ri].number)))
    assert.equal(flags.some(f=>f.code==='chainBreak'||f.level==='error'),false)
    console.log(id,chain+':'+first+'–'+last,letters,'Cα RMSD',ca.toFixed(3),'Å, backbone RMSD',
      backbone.toFixed(3),'Å, junctions',closure.bonds.map(v=>v.toFixed(3)).join('/'),'Å, flags',
      flags.map(f=>f.code).join(', ')||'none')
  }
}

test('development windows · 1UBQ chain A',()=>masked('1UBQ','A',[[8,11],[22,26],[45,50]]))
test('held-out coordinate windows · 1FDL chain Y',()=>masked('1FDL','Y',[[22,25],[46,50],[88,93]]))
