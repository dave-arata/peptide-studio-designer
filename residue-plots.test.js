import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB} from './model.js'
import {makeProject,restore,serialize} from './project.js'
import {contours} from './residue-plots-contours.js'
import {residueReport,ramaClass,residueCSV,residuePin,plotTarget,locatePlotTarget} from './residue-plots-model.js'
import {plotFixture} from './residue-plots-fixture.js'

test('plot history follows stable entry, model, segment, insertion and atom despite reordered tabs and atoms',()=>{
  const a=makeProject({kind:'pdb',text:plotFixture()}),b=makeProject({kind:'pdb',text:plotFixture()})
  const original=plotTarget(a,8,'rama')
  assert.equal(original.site.chain,'B')
  assert.equal(original.site.icode,'A')
  assert.equal(original.atom.name,'CA')
  const first=locatePlotTarget([a,b],original)
  assert.equal(first.ri,8)
  assert.equal(first.changed,false)
  const model=structuredClone(a.model)
  const n=model.atoms.length
  model.atoms.reverse()
  for(const r of model.residues)r.atoms=r.atoms.map(i=>n-1-i)
  model.residues.reverse()
  for(const atom of model.atoms)atom.ri=model.residues.length-1-atom.ri
  a.model=model
  a.cursor++
  const live=locatePlotTarget([b,a],original)
  assert.equal(live.doc,a)
  assert.equal(live.tab,1)
  assert.equal(live.atom,n-1-first.atom)
  assert.equal(live.ri,model.residues.length-9)
  assert.equal(live.changed,true)
  assert.equal(a.model.atoms[live.atom].serial,original.atom.serial)
})

test('plot history refuses changed identities, missing entries, ambiguous matches and previews',()=>{
  const d=makeProject({kind:'pdb',text:plotFixture()})
  d.model.cif={model:'7'}
  const ai=d.model.residues[8].atoms[0]
  d.model.atoms[ai].altloc='A'
  const target=plotTarget(d,8,'polar',ai)
  assert.equal(target.atom.altloc,'A')
  assert.equal(target.model,'7')
  assert.throws(()=>plotTarget(d,3,'polar',ai),/atom/)
  assert.throws(()=>locatePlotTarget([],target),/closed/)
  assert.throws(()=>locatePlotTarget([d,d],target),/ambiguous/)
  d.model.cif.model='8'
  assert.throws(()=>locatePlotTarget([d],target),/model/)
  d.model.cif.model='7'
  d.model.atoms[ai].altloc='B'
  assert.throws(()=>locatePlotTarget([d],target),/alternate/)
  d.model.atoms[ai].altloc='A'
  d.model.residues[8].name='LYS'
  assert.throws(()=>locatePlotTarget([d],target),/identity/)
  d.preview={}
  assert.throws(()=>locatePlotTarget([d],target),/preview/)
})

test('CSV and linked pins identify the selected atom and guard concurrent picks',async()=>{
  const d=makeProject({kind:'pdb',text:plotFixture()})
  const {ri,atom}=locatePlotTarget([d],plotTarget(d,8,'rama'))
  Object.assign(d.options,{selected:ri,atom})
  const pin=await residuePin(d,'rama')
  assert.match(pin.context,/Model 1 · Selected atom CA #/)
  const csv=residueCSV(d).split('\r\n')
  assert.ok(csv[9].endsWith('"1","CA","'+d.model.atoms[atom].serial+'",""'))
  assert.ok(csv[4].endsWith('"1","","",""'))
  const stale=residuePin(d,'rama')
  d.options.atom=-1
  await assert.rejects(stale,/changed/)
})

test('Top8000 grids preserve sorted, nonoverlapping phi runs and periodic boundaries',()=>{
  const areas=[]
  for(const [name,grid] of Object.entries(contours)){
    assert.equal(grid.length,180)
    let count=0
    for(const row of grid){
      assert.equal(row.length%3,0)
      let end=0
      for(let i=0;i<row.length;i+=3){
        assert.ok(row[i]>=end&&row[i+1]>row[i]&&row[i+1]<=180)
        assert.ok(row[i+2]===1||row[i+2]===2)
        end=row[i+1]
        count+=end-row[i]
      }
    }
    areas.push(count)
    assert.equal(ramaClass(name,-180,180),ramaClass(name,180,-180))
  }
  assert.deepEqual(areas,[12593,20346,3231,3414,7198,7530])
  assert.equal(ramaClass('General',null,0),'Missing')
  assert.equal(ramaClass('General',-57,-47),'Favored')
  assert.equal(ramaClass('General',95,-111),'Outlier')
})
test('per-chain coverage separates termini, outliers, proline and glycine',()=>{
  const m=parsePDB(plotFixture())
  const {rows,chains}=residueReport(m)
  assert.equal(rows.length,10)
  assert.deepEqual(chains.map(c=>[c.chain,c.total,c.Missing,c.Outlier]),[['A',5,2,0],['B',5,2,1]])
  assert.deepEqual(rows.slice(0,3).map(r=>r.reference),['Glycine','Pre-Pro','trans-Pro'])
  assert.equal(rows[0].phi,null)
  assert.ok(Math.abs(rows[0].psi+47)<.1)
  assert.equal(rows.at(-1).psi,null)
  assert.ok(Math.abs(rows[8].phi-95)<.1&&Math.abs(rows[8].psi+111)<.1)
  assert.equal(rows[8].icode,'A')
  assert.equal(rows[8].quality,'Outlier')
  assert.match(rows[8].missing,/NH2/)
  assert.equal(rows[8].hydropathy,-4.5)
  for(const field of ['exposed','polar','nonpolar','rotatable'])assert.equal(rows[8][field],null)
  assert.equal(rows[3].rotatable,4)
  assert.equal(rows[2].rotatable,0)
  assert.equal(rows[0].nonpolar+rows[0].polar,rows[0].exposed)
  assert.equal(rows[3].exposed,rows[3].nonpolar+rows[3].polar)
  assert.equal(residueReport(m).rows,rows)
})
test('absent backbone, zero occupancy, chain gaps and nonstandard sites leave data missing',()=>{
  const m=buildPeptide('AVISGLR','helix')
  m.atoms.find(a=>a.ri===1&&a.name==='CA').occupancy=0
  m.residues[3].segment=9
  m.residues[5].name='UNK'
  const {rows}=residueReport(m)
  assert.equal(rows[1].phi,null)
  assert.equal(rows[1].psi,null)
  assert.equal(rows[1].rotatable,null)
  assert.equal(rows[1].exposed,null)
  assert.equal(rows[1].hydropathy,4.2)
  assert.equal(rows[2].reference,'Ile/Val')
  assert.equal(rows[2].psi,null)
  assert.equal(rows[3].phi,null)
  assert.equal(rows[4].phi,null)
  assert.equal(rows[5].hydropathy,null)
  assert.equal(rows[5].quality,'Missing')
})
test('exposure partitions heavy atoms by element and explicit charge, with water excluded',()=>{
  const m=buildPeptide('V','helix')
  const baseline=residueReport(m).rows[0]
  assert.ok(baseline.exposed>0&&baseline.polar>0&&baseline.nonpolar>0)
  const changed=structuredClone(m)
  changed.atoms.find(a=>a.name==='CG1').charge='1+'
  const r=residueReport(changed).rows[0]
  assert.ok(r.polar>baseline.polar&&r.nonpolar<baseline.nonpolar)
  assert.ok(Math.abs(r.exposed-baseline.exposed)<1e-8)
  assert.match(r.chargeSource,/CG1 1\+/)
  const withLigand=structuredClone(m)
  withLigand.residues.push({hetero:true,name:'LIG',chain:'B',atoms:[m.atoms.length]})
  const side=m.atoms.find(a=>a.name==='CG1')
  withLigand.atoms.push({...side,x:side.x+2,ri:1})
  const withWater=structuredClone(withLigand)
  withWater.residues[1].name='HOH'
  assert.equal(residueReport(withWater).rows[0].exposed,baseline.exposed)
  assert.ok(residueReport(withLigand).rows[0].exposed<baseline.exposed)
})
test('the bundled example has full accounting with missing and measured residues kept separate',()=>{
  const m=parsePDB(readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8'))
  const {rows,chains,areaNote}=residueReport(m)
  assert.equal(rows.length,76)
  assert.equal(chains[0].Missing,2)
  assert.equal(chains[0].Allowed+chains[0].Favored+chains[0].Outlier,74)
  assert.equal(areaNote,'')
  assert.ok(rows.every(r=>r.exposed==null||r.exposed===r.polar+r.nonpolar))
})
test('pins and CSV preserve chain, insertion, revision, nulls, selection and provenance after reopening',async()=>{
  const doc=makeProject({kind:'pdb',text:plotFixture()})
  doc.options.selected=8
  doc.options.marked=[3,8]
  const pin=JSON.parse(JSON.stringify(await residuePin(doc,'exposed')))
  assert.equal(pin.entryId,doc.entryId)
  assert.equal(pin.value,null)
  assert.equal(pin.units,'Å²')
  assert.equal(pin.values.polar,null)
  assert.equal(pin.values.hydropathy,-4.5)
  assert.equal(pin.quality,'Outlier')
  assert.equal(pin.site.number,42)
  assert.equal(pin.site.icode,'A')
  assert.equal(pin.site.chain,'B')
  assert.match(pin.context,/2 selected/)
  assert.match(pin.structureHash,/^[a-f0-9]{64}$/)
  assert.deepEqual(await residuePin(restore(serialize(doc)),'exposed'),pin)
  const rows=residueCSV(doc).split('\r\n')
  assert.ok(rows[9].startsWith('"'+doc.entryId+'","0","true","true","8","9","B","42","A"'))
  assert.match(rows[9],/"Outlier","","","","-4.5",""/)
  assert.match(rows[4],/"true","false","3","4","A","42","A"/)
  const stale=residuePin(doc,'hydropathy')
  doc.options.selected=3
  await assert.rejects(stale,/changed/)
  doc.preview={}
  await assert.rejects(residuePin(doc,'rama'),/current revision/)
})
