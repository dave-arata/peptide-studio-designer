import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parsePDB } from './model.js'
import { interfaceContacts, interfaceCSV } from './interface.js'

function example() {
  const m = {atoms:[],residues:[]}
  function add(chain,number,icode,hetero,atoms) {
    const ri=m.residues.length
    const r={name:'ALA',chain,number,icode,hetero,atoms:[]}
    m.residues.push(r)
    for (const [x,element='C',altloc='',occupancy=1] of atoms) {
      r.atoms.push(m.atoms.length)
      m.atoms.push({x,y:0,z:0,ri,serial:m.atoms.length+1,element,altloc,occupancy,name:element})
    }
  }
  add('H',26,'',false,[[-7],[-6]])
  add('H',26,'A',false,[[-2,'O','A',0.2],[-3,'O','B',0.8],[-1,'H'],[0,'C','',0]])
  add('H',27,'',false,[[-8]])
  add('Y',1,'',false,[[2],[1],[-1,'D']])
  add('Y',2,'',true,[[-1]])
  return m
}

test('only occupied heavy atoms of major alternate locations across chains contribute',()=>{
  const m = example()
  assert.deepEqual(interfaceContacts(m),[{ri:1,rj:3,distance:4,atomA:3,atomB:8}])
  assert.equal(interfaceContacts(m,3.99).length,0)
  assert.equal(interfaceContacts(m,9).length,3)
  assert.throws(()=>interfaceContacts(m,-1))
  m.atoms[2].occupancy=0.8
  assert.equal(interfaceContacts(m)[0].atomA,2)
})

test('CSV preserves CDR boundaries and insertion codes, including endpoints',()=>{
  const m = example()
  const roles={H:{role:'Heavy',cdrs:[{name:'CDR1',start:'26A',end:'27'}]}}
  const rows=interfaceCSV(m,roles,interfaceContacts(m,9)).trim().split('\r\n')
  assert.equal(rows.length,4)
  assert.equal(rows[1],'H,Heavy,CDR1,ALA,26A,O,4,Y,Other,,ALA,1,C,9,4.000')
  assert.match(rows[2],/^H,Heavy,,ALA,26,/)
  assert.match(rows[3],/^H,Heavy,CDR1,ALA,27,/)
})

test('CSV escapes quotes and neutralizes formula-like input',()=>{
  const m=example()
  m.atoms[3].name='@fo"o'
  m.residues[1].name='\t+danger'
  m.residues[3].chain='='
  const csv=interfaceCSV(m,{H:{role:'=cmd(1,2)'}},interfaceContacts(m))
  assert.ok(csv.includes('"'+"'=cmd(1,2)"+'"'))
  assert.ok(csv.includes('"'+"'@fo"+'""o"'))
  assert.ok(csv.includes("' +danger"))
  assert.ok(csv.includes(",'=,Other,"))
  assert.equal(csv.trim().split('\n').length,2)
})

test('1FDL interchain contacts agree with direct exhaustive distance evaluation',()=>{
  const m=parsePDB(readFileSync(new URL('./examples/1FDL.pdb',import.meta.url),'utf8'))
  const result=interfaceContacts(m)
  const expect=[]
  for (let ri=0;ri<m.residues.length;ri++) {
    const a=m.residues[ri]
    if (a.hetero) continue
    for (let rj=ri+1;rj<m.residues.length;rj++) {
      const b=m.residues[rj]
      if (b.hetero || b.chain===a.chain) continue
      let min=Infinity
      for (const i of a.atoms) for (const j of b.atoms) {
        const u=m.atoms[i],v=m.atoms[j]
        min=Math.min(min,(u.x-v.x)**2+(u.y-v.y)**2+(u.z-v.z)**2)
      }
      if (min<=16) expect.push({ri,rj,distance:Math.sqrt(min)})
    }
  }
  expect.sort((a,b)=>a.distance-b.distance)
  assert.deepEqual(result.map(({ri,rj,distance})=>({ri,rj,distance})),expect)
  const hy=result.filter(c=>m.residues[c.ri].chain==='H' && m.residues[c.rj].chain==='Y')
  assert.equal(hy.length,18)
  assert.equal(hy[0].distance.toFixed(3),'2.631')
})

