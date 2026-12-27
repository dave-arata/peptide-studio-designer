import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {projectTerms,localExamples,coordinateTrace,relatedTerms} from './pdb-context.js'

test('project-based discovery uses public identifiers and never project notes or sequences',()=>{
  const input={kind:'pdb',text:readFileSync(new URL('./examples/1N8Z.pdb',import.meta.url),'utf8')}
  const doc=makeProject(input,{name:'Private example',description:'Confidential'})
  const terms=projectTerms(doc)
  assert.equal(terms[0].query,'1N8Z')
  assert.ok(terms.some(t=>t.field==='accession'&&t.query==='P04626'))
  assert.ok(terms.some(t=>t.field==='component'&&t.query==='NAG'))
  assert.doesNotMatch(JSON.stringify(terms),/Private|Confidential|HOH|SO4|SEQRES/)
  assert.deepEqual(projectTerms(null),[])
  assert.deepEqual(relatedTerms({genes:['GENE'],accessions:['ABC123'],ligands:['ATP']}).map(t=>t.label),['UniProt ABC123','Gene GENE','Component ATP'])
})
test('local archive fallback supports offline filtering, inspection and chain breaks',()=>{
  assert.equal(localExamples().total,4)
  const {hits}=localExamples({filters:{method:'nmr',chains:'single'}})
  assert.equal(hits.length,1)
  assert.equal(hits[0].code,'1L2Y')
  assert.equal(localExamples({query:'antibody',filters:{resolution:'2.5'}}).hits[0].code,'1FDL')
  const model=makeProject({kind:'pdb',text:readFileSync(new URL('./examples/1UBQ.pdb',import.meta.url),'utf8')}).model
  const {points,legend}=coordinateTrace(model)
  assert.equal(points.length,76)
  assert.deepEqual(legend,['A'])
  assert.equal(points[0][4],false)
  assert.equal(points[1][4],true)
})
