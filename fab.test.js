import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB,mutate} from './model.js'
import {fabDomains,compareFab,fabCSV} from './fab.js'
import {makeProject,change} from './project.js'
import {mapNumbering} from './engineering.js'

const example=file=>readFileSync(new URL('./examples/'+file,import.meta.url),'utf8')
const cache=JSON.parse(example('fab-domains.json'))
const references=Object.fromEntries(['1FDL','3HFM','1N8Z'].map(id=>{
  const model=parsePDB(example(id+'.pdb'))
  return [id,fabDomains({model},cache)]
}))
const heavy=references['1FDL'].find(d=>d.id==='H')
const hyhel=references['3HFM'].find(d=>d.id==='H')
const light=references['1FDL'].find(d=>d.id==='L')
const trastuzumab=references['1N8Z'].find(d=>d.id==='A')
const loop=(result,name)=>result.regions.find(region=>region.name===name)
const near=(n,m,tol=1e-8)=>assert.ok(Math.abs(n-m)<tol,'Expected '+n+' ≈ '+m)

test('only exact full observed sequences reuse numbering, regardless of local chain ID',()=>{
  for(const [code,domains] of Object.entries(references)) {
    assert.equal(domains.length,2)
    assert.deepEqual(domains.map(d=>d.role).sort(),['Heavy','Light'])
    assert.ok(domains.every(d=>d.source===code))
  }
  const {model}=heavy
  const residues=model.residues.map(r=>r.chain==='H'?{...r,chain:'Z'}:r)
  const remapped=fabDomains({model:{...model,residues}},cache).find(d=>d.id==='Z')
  assert.equal(remapped.source,'1FDL')
  const fc=residues.findLast(r=>r.chain==='Z'&&!r.hetero)
  fc.letter=fc.letter==='A'?'L':'A'
  assert.deepEqual(fabDomains({model:{...model,residues}},cache).map(d=>d.id),['L'])
  assert.throws(()=>compareFab(heavy,trastuzumab),/heavy chains/)
})

test('project numbering works without a cache and rejects stale or mismatched assignments',()=>{
  const doc=makeProject({kind:'pdb',text:example('1FDL.pdb')},{example:'antibody'})
  const rows=mapNumbering(doc.model,cache['1FDL']).filter(r=>r.ok)
  change(doc,{action:'number',rows})
  assert.equal(fabDomains(doc).find(d=>d.id==='H').source,'Project')
  const ri=heavy.positions.find(p=>p.author==='27').ri
  change(doc,{action:'mutate',ri,letter:'D',rotamer:0})
  assert.deepEqual(fabDomains(doc,cache).map(d=>d.id),['L'])
  const stale={...doc,roles:{H:rows.find(r=>r.id==='H')}}
  assert.equal(fabDomains(stale,cache).some(d=>d.id==='H'),false)
})

test('framework fit reproduces observed reference comparisons and preserves the source coordinates',()=>{
  const original=JSON.stringify(hyhel.model.atoms)
  const result=compareFab(heavy,hyhel)
  assert.equal(result.framework.measured,91)
  assert.equal(result.framework.identical,54)
  near(result.framework.identity,54/91)
  near(result.framework.rmsd,.89624148)
  near(loop(result,'CDR1').rmsd,1.7092005,1e-6)
  assert.ok(loop(result,'CDR1').canGraft)
  assert.equal(loop(result,'CDR3').canGraft,false)
  assert.match(loop(result,'CDR3').reason,/10 vs 7/)
  assert.equal(loop(result,'CDR3').gaps,3)
  assert.equal(result.rows.filter(r=>r.donorRi==null).length,3)
  assert.equal(JSON.stringify(hyhel.model.atoms),original)
  assert.ok(result.lines.every(line=>Object.values(line.a).every(Number.isFinite)))
  const reverse=compareFab(hyhel,heavy)
  near(reverse.framework.rmsd,result.framework.rmsd)
  assert.equal(reverse.rows.filter(r=>r.ri==null).length,3)
  const report=fabCSV(result)
  assert.match(report,/"1FDL","H","3HFM","H","Heavy"/)
  assert.match(report,/Different observed lengths/)
})

test('an observed rigid displacement fits back and an isolated loop excursion leaves the framework fixed',()=>{
  const ri=heavy.positions.find(p=>p.author==='27').ri
  const atoms=heavy.model.atoms.map(a=>({...a,x:-a.y+10,y:a.x+12,z:a.z-5+(a.ri===ri&&a.name==='CA'?2:0)}))
  const result=compareFab(heavy,{...heavy,model:{...heavy.model,atoms}})
  near(result.framework.rmsd,0)
  near(loop(result,'CDR1').rmsd,2/Math.sqrt(8))
  const firstAtom=heavy.model.atoms.find(a=>a.ri===heavy.positions[0].ri&&a.name==='N')
  for(const key of ['x','y','z'])near(result.lines[0].a[key],firstAtom[key])
})

test('humanized reference suggests only paired framework differences, with optional parental reversions',()=>{
  const result=compareFab(light,trastuzumab)
  const edits=result.rows.filter(r=>r.region?.startsWith('FR')&&r.changed&&!r.blocked)
  assert.equal(edits.length,21)
  assert.ok(edits.every(r=>r.region===r.donorRegion))
  near(result.framework.identity,68/89)
  let model=light.model
  const [retained,...selected]=edits
  const plan=fabCSV(result,{parentName:'D1.3',donorName:'Trastuzumab',
    considered:new Set(edits.map(r=>r.ri)),selected:new Set(selected.map(r=>r.ri))})
  assert.equal(plan.match(/"Take donor"/g).length,20)
  assert.equal(plan.match(/"Retain parent"/g).length,1)
  assert.match(plan,/"D1.3","Trastuzumab","Unreviewed"/)
  assert.doesNotMatch(fabCSV(result),/review_decision/)
  for(const {ri,letter} of selected.slice(0,2))model=mutate(model,ri,letter)
  assert.equal(model.residues[retained.ri].letter,retained.from)
  assert.equal(model.residues[selected[0].ri].letter,selected[0].letter)
  assert.equal(light.model.residues[selected[0].ri].letter,selected[0].from)
  for(const r of result.rows.filter(r=>r.region?.startsWith('CDR')))
    assert.equal(model.residues[r.ri].letter,r.from)
})

test('definition changes the mask independently of labels, including manual boundaries',()=>{
  const kabat=compareFab(heavy,hyhel,'kabat','chothia')
  const relabelled=compareFab(heavy,hyhel,'kabat','author')
  const chothia=compareFab(heavy,hyhel,'chothia','author')
  assert.equal(kabat.framework.measured,87)
  assert.equal(chothia.framework.measured,96)
  assert.deepEqual(relabelled.framework,kabat.framework)
  const cdrs=structuredClone(heavy.cdrs)
  cdrs[0].start='27'
  const manual=compareFab({...heavy,cdrs},hyhel,'manual','imgt')
  const boundary=manual.rows.find(p=>p.author==='26')
  assert.equal(boundary.label,'27')
  assert.equal(boundary.region,'FR1')
  assert.equal(boundary.donorRegion,'CDR1')
  assert.match(boundary.blocked,/assignments differ/)
  assert.equal(loop(manual,'CDR1').canGraft,false)
})

test('equal observed lengths do not excuse alignment gaps or discontinuities',()=>{
  const positions=hyhel.positions.map(p=>p.imgt==='30'?{...p,imgt:'30A'}:p)
  const gapped=compareFab(heavy,{...hyhel,positions})
  assert.equal(loop(gapped,'CDR1').gaps,2)
  assert.match(loop(gapped,'CDR1').reason,/Gaps/)
  const ri=hyhel.positions.find(p=>p.author==='27').ri
  const atoms=hyhel.model.atoms.map(a=>a.ri===ri&&a.name==='CA'?{...a,altloc:'A'}:a)
  const broken=compareFab(heavy,{...hyhel,model:{...hyhel.model,atoms}})
  assert.equal(loop(broken,'CDR1').measured,7)
  assert.equal(loop(broken,'CDR1').canGraft,false)
  assert.equal(broken.rows.find(p=>p.donorRi===ri).distance,null)
  const missing=hyhel.model.atoms.map(a=>a.name==='CA'?{...a,occupancy:0}:a)
  assert.throws(()=>compareFab(heavy,{...hyhel,model:{...hyhel.model,atoms:missing}}),/at least 20/)
})
