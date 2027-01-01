import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject,change,restore,serialize} from './project.js'
import {proteinEntry,proteinReview,antibodyPair,panelCSV,compareEntries} from './protein-panel-model.js'
const file=name=>readFileSync(new URL('./examples/'+name,import.meta.url),'utf8')
const cache=JSON.parse(file('fab-domains.json'))
const sample=(kind='antibody')=>makeProject({kind:'pdb',text:file(kind==='antibody'?'1FDL.pdb':'1UBQ.pdb')},{example:kind})
const peptide=sequence=>makeProject({kind:'sequence',sequence,shape:'extended'},{name:sequence})

test('Paired real Fab review maps the exact observed chains to six loops and exports positions',()=>{
  const doc=sample()
  const report=proteinReview([doc],doc.entryId,cache)
  const e=report.entries[0],pair=antibodyPair(e)
  assert.equal(pair.heavy,'H');assert.equal(pair.light,'L')
  assert.equal(pair.scheme,'imgt')
  assert.equal(pair.complete,true)
  assert.equal(pair.contacts,81)
  assert.equal(pair.cdrs.length,6)
  const h3=pair.cdrs.find(c=>c.name==='CDR3'&&c.chain==='H')
  assert.equal(h3.sites.length,10)
  assert.ok(h3.sites.every(i=>doc.model.residues[i].chain==='H'))
  assert.ok(e.chains.find(x=>x.role==='Heavy').items.some(x=>x.region==='FR1'))
  assert.ok(e.findings.some(f=>f.type==='Disulfide link'))
  assert.equal(report.rows[0].identity,1)
  assert.match(panelCSV(report),/CDR3/)
  assert.ok(!JSON.stringify(report).includes('NaN'))
  const reloaded=restore(JSON.parse(JSON.stringify(serialize(doc))))
  assert.deepEqual(antibodyPair(proteinEntry(reloaded,cache)).cdrs,pair.cdrs)
})
test('Ambiguous heavy assignments require a choice. Stale assignments do not silently recover',()=>{
  const e=proteinEntry(sample(),cache)
  e.chains.push({...e.chains.find(c=>c.role==='Heavy'),chain:'Q'})
  assert.equal(antibodyPair(e).valid,false)
  assert.equal(antibodyPair(e,{heavy:'H'}).valid,true)
  assert.equal(antibodyPair(e,{heavy:'L'}).valid,false)
  const d=sample()
  d.roles.H.numberingStale=true
  const p=antibodyPair(proteinEntry(d,cache))
  assert.equal(p.complete,false)
  assert.equal(p.cdrs.filter(c=>c.chain==='H').length,0)
})
test('Missing and alternate Cα coordinates keep sequence but decline the loop observation',()=>{
  for(const edit of [{occupancy:0},{altloc:'B'}]){
    const d=sample()
    const r=d.model.residues.find(r=>r.chain==='H'&&r.number===100)
    const a=d.model.atoms[r.atoms.find(i=>d.model.atoms[i].name==='CA')]
    Object.assign(a,edit)
    const p=antibodyPair(proteinEntry(d,cache))
    assert.equal(p.complete,false)
    const h3=p.cdrs.find(c=>c.chain==='H'&&c.name==='CDR3')
    assert.equal(h3.complete,false);assert.equal(h3.sites.length,10)
    assert.match(h3.reason,/Missing/)
  }
})
test('Real protein variant and combination retain exact revision, source, properties, coordinates and consensus uncertainty',()=>{
  const d=sample('protein'),v=sample('protein')
  change(v,{action:'mutate',ri:47,letter:'A',rotamer:0})
  v.properties={ExampleValue:1.2}
  const report=proteinReview([d,v],d.entryId)
  const diff=report.rows[1]
  assert.equal(diff.changes,1)
  assert.equal(diff.revision,1)
  assert.equal(diff.gaps,0)
  assert.equal(diff.coverage,1)
  assert.equal(diff.mapped[0].columns[47].kind,'Change')
  assert.equal(report.consensus[47].letter,'?')
  assert.equal(report.consensus[47].support,2)
  const site=report.entries[1].chains[0].items[47]
  assert.ok(Number.isFinite(site.exposed))
  assert.equal(site.letter,'A')
  assert.equal(report.entries[1].properties.ExampleValue,1.2)
  assert.equal(report.entries[1].edits[0].action,'mutate')
  assert.match(panelCSV(report),/ALA 48/)
  change(v,{action:'mutate',ri:5,letter:'G',rotamer:0})
  assert.equal(proteinReview([d,v],d.entryId).rows[1].changes,2)
  assert.equal(d.cursor,0)
})
test('Insertion alignment, chain aliases, ambiguous chain ties and missing matches stay distinct',()=>{
  const d=proteinEntry(peptide('ACDEFGHIK')),v=proteinEntry(peptide('ACDLEFGHIK'))
  v.chains[0].chain='Q'
  const a=compareEntries([d,v],d.entryId)
  assert.equal(a.rows[1].gaps,1)
  assert.equal(a.rows[1].mapped[0].moving,'Q')
  assert.equal(a.rows[1].mapped[0].columns[3].kind,'Insertion')
  v.chains.push({...v.chains[0],chain:'R'})
  const b=compareEntries([d,v],d.entryId).rows[1]
  assert.equal(b.changes,null)
  assert.equal(b.identity,null)
  assert.match(b.excluded[0].reason,/Ambiguous/)
})
test('Motifs respect peptide continuity and missing values are preserved',()=>{
  const a=peptide('NATNPTNGDG')
  const f=proteinEntry(a).findings
  assert.equal(f.filter(x=>x.type==='N-linked sequon').length,1)
  assert.equal(f.filter(x=>x.type==='NG context').length,1)
  assert.equal(f.filter(x=>x.type==='DG context').length,1)
  const b=peptide('NATNPTNGDG')
  b.model.residues[1].segment=3
  assert.ok(!proteinEntry(b).findings.some(x=>x.type==='N-linked sequon'))
})
test('Entry review is bounded, versioned and rejects missing references',()=>{
  const d=peptide('AGL')
  assert.throws(()=>proteinReview([],d.entryId),/1–16/)
  assert.throws(()=>proteinReview(Array(17).fill(d),d.entryId),/1–16/)
  assert.throws(()=>proteinReview([d],'stale'),/reference/)
  assert.equal(proteinReview([d],d.entryId).format,'ps-protein-panel/1')
})
