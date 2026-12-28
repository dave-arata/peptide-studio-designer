import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB} from './model.js'
import {fabDomains} from './fab.js'
import {compareAntibodies,clusterLoops,comparisonCSV} from './antibody-comparison.js'

const example=name=>readFileSync(new URL('./examples/'+name,import.meta.url),'utf8')
const panel=JSON.parse(example('germline-panel.json'))
const cache=JSON.parse(example('fab-domains.json'))
const records=['1FDL','3HFM','1N8Z'].map(id=>{
  const domains=fabDomains({model:parsePDB(example(id+'.pdb'))},cache)
  return {id,name:id,heavy:domains.find(d=>d.role==='Heavy'),light:domains.find(d=>d.role==='Light')}
})
const [a,b,c]=records
const input={version:'v1',parent:a.id,donor:b.id,scheme:'imgt'}
const compare=(override={},p=a,d=b,data=panel)=>compareAntibodies({...input,...override},p,d,data)
const pair={heavy:a.heavy.sequence,light:a.light.sequence}
const variable={heavy:a.heavy.positions.map(p=>p.letter).join(''),light:a.light.positions.map(p=>p.letter).join('')}

test('Kabat insertion columns retain both chain labels and distinct author/IMGT coordinates after replay',()=>{
  const report=compare({scheme:'kabat'})
  const saved=JSON.parse(JSON.stringify(report))
  assert.deepEqual(saved,report)
  assert.deepEqual(compare(saved),report)
  const {heavy:h}=report.chains
  assert.deepEqual(h.sites.filter(s=>s.label?.startsWith('82')).map(s=>[s.author,s.imgt,s.label,s.donorLabel]),
    [['82','91','82','82'],['83','92','82A','82A'],['84','93','82B','82B'],['85','94','82C','82C']])
  const h3=h.regions.find(r=>r.name==='CDR3')
  assert.deepEqual([h3.start,h3.end,h3.parent,h3.donor,h3.matched,h3.measured,h3.identical],['95','102',8,5,5,5,2])
  assert.match(h3.reason,/length/)
  assert.ok(Math.abs(h3.rmsd-3.00996639354)<1e-6)
  assert.equal(report.donor,'3HFM')
})

test('region definitions vary independently from the fixed IMGT framework panel',()=>{
  const results=['imgt','kabat','chothia'].map(scheme=>compare({scheme}))
  assert.deepEqual(results.map(r=>r.chains.heavy.regions[1].start),['27','31','26'])
  assert.deepEqual(results.map(r=>r.chains.light.regions[1].start),['27','24','24'])
  const original=results[0]
  assert.equal(original.chains.heavy.choices.length,194)
  assert.equal(original.chains.light.choices.length,160)
  for(const report of results.slice(1)){
    assert.deepEqual(report.references,original.references)
    for(const role of ['heavy','light']){
      const sites=r=>r.chains[role].changes.map(s=>[s.imgt,s.from,s.letters])
      assert.deepEqual(sites(report),sites(original))
      assert.deepEqual(report.chains[role].choices,original.chains[role].choices)
    }
  }
})

test('selected alleles preserve order, reference gaps and all pairwise discrepancy counts',()=>{
  const initial=compare({parent:c.id},c)
  const heavy=initial.chains.heavy.choices
  assert.deepEqual([heavy[0].allele,heavy[0].same,heavy[0].shared],['IGHV3-23*04',72,80])
  const references={heavy:[heavy[42].key,heavy[6].key,heavy[0].key],light:initial.references.light.slice().reverse()}
  const report=compare({parent:c.id,references},c)
  assert.deepEqual(report.references,references)
  for(const role of ['heavy','light']){
    const {choices,changes}=report.chains[role]
    for(const [i,key] of references[role].entries()){
      const ref=choices.find(r=>r.key===key)
      const differing=changes.filter(r=>r.letters[i]!=null&&r.letters[i]!==r.from)
      assert.equal(differing.length,ref.shared-ref.same)
    }
  }
  const alternate=structuredClone(panel)
  const row=alternate.sets[0].rows.find(r=>references.heavy[0].endsWith('/'+r.id))
  const disagreement=report.chains.heavy.changes.find(s=>s.letters[1]&&s.letters[1]!==s.from&&s.letters[0])
  const indices=panel.ranges.flatMap(([u,v])=>Array.from({length:v-u+1},(_,i)=>String(i+u)))
  const index=indices.indexOf(disagreement.imgt)
  row.framework=row.framework.slice(0,index)+'.'+row.framework.slice(index+1)
  const missing=compare({parent:c.id,references},c,b,alternate).chains.heavy.changes.find(s=>s.imgt===disagreement.imgt)
  assert.equal(missing.letters[0],null)
  assert.match(missing.uncertain,/gap/)
})

test('never substitute a missing, wrong-locus or outdated release when restoring saved keys',()=>{
  const {references}=compare()
  const old=structuredClone(panel)
  old.sets[0].release='example release'
  assert.throws(()=>compare({references},a,b,old),/unavailable/)
  assert.throws(()=>compare({references:{...references,heavy:references.light}}),/unavailable/)
  assert.throws(()=>compare({references:{...references,heavy:[]}}),/one to four/)
  assert.throws(()=>compare({references:{heavy:references.heavy}}),/both/)
  assert.throws(()=>compare({scheme:'author'}),/numbering/)
  assert.throws(()=>compare({},a,{...b,light:b.heavy}),/distinct/)
  assert.throws(()=>compare({},a,{...b,heavy:{...b.heavy,numberingStale:true}}),/outdated/)
})

test('full and variable-domain queries recover original numbering without carrying local identifiers',()=>{
  const base=compare()
  for(const x of [pair,variable]){
    const report=compare({pair:{...x,specimen:'PRIVATE-FIELD',header:'PRIVATE-FIELD'}})
    assert.deepEqual(report.pair,x)
    assert.doesNotMatch(JSON.stringify(report),/PRIVATE-FIELD/)
    for(const key of ['heavy','light']){
      assert.deepEqual(report.chains[key].regions,base.chains[key].regions)
      assert.deepEqual(report.chains[key].choices,base.chains[key].choices)
      for(const s of report.chains[key].sites)if(s.query)assert.equal(s.query,x[key][s.queryIndex-1])
    }
  }
  for(const heavy of ['X'.repeat(19),'X'.repeat(801),'A'.repeat(20)+'*','a'.repeat(20)])
    assert.throws(()=>compare({pair:{...pair,heavy}}),/uppercase/)
})

test('external letters affect the sequence comparison without changing archived coordinate measurements',()=>{
  const base=compare().chains.heavy
  const query={...pair,heavy:'X'+pair.heavy.slice(1)}
  const chain=compare({pair:query}).chains.heavy
  assert.equal(chain.sites[0].query,null)
  assert.equal(chain.changes.some(s=>s.author==='1'),false)
  assert.equal(chain.regions[0].queryMatched,base.regions[0].matched-1)
  assert.deepEqual(chain.regions.map(r=>r.rmsd),base.regions.map(r=>r.rmsd))
  assert.equal(chain.regions.at(-1).queryMatched,base.regions.at(-1).queryMatched)
  assert.match(chain.warnings.join(' '),/non-identical/)
})

test('repeated letters with two optimal mappings are omitted. Weak mappings have no human comparisons',()=>{
  const missing={...variable,heavy:variable.heavy.slice(0,39)+variable.heavy.slice(40)}
  const chain=compare({pair:missing}).chains.heavy
  const uncertain=chain.sites.filter(s=>s.uncertain.includes('Ambiguous'))
  assert.deepEqual(uncertain.map(s=>s.author),['40','41'])
  assert.ok(uncertain.every(s=>s.query==null&&s.queryIndex==null))
  const low=compare({pair:{...variable,heavy:variable.heavy.slice(0,20)}})
  assert.match(low.chains.heavy.warnings.join(' '),/withheld/)
  assert.deepEqual(low.chains.heavy.changes,[])
  assert.ok(low.chains.heavy.choices.every(c=>c.identity===null&&c.shared===0))
  assert.ok(low.chains.light.changes.length)
})

test('missing donor Cα keeps the sequence comparison and reduces measured support',()=>{
  const donor=structuredClone(b)
  const {positions,model}=donor.heavy
  const {ri}=positions[0]
  const ca=model.residues[ri].atoms.map(i=>model.atoms[i]).find(a=>a.name==='CA')
  ca.occupancy=0
  const result=compare({},a,donor).chains.heavy
  const region=result.regions[0]
  assert.equal(region.measured,region.matched-1)
  assert.match(region.reason,/coverage/)
  assert.equal(result.sites[0].distance,null)
})

test('loop memberships are independent of record order and require pairwise similarity',()=>{
  const custom=(id,letters)=>{
    let j=0
    const positions=a.heavy.positions.map(p=>p.region==='CDR1'?{...p,letter:letters[j++]}:p)
    return {...a,id,heavy:{...a.heavy,positions}}
  }
  const fragment=[custom('a','AAAAAAAA'),custom('b','ACAAAAAA'),custom('c','ACCAAAAA')]
  const groups=clusterLoops(fragment,'imgt')
  assert.deepEqual(groups,clusterLoops(fragment.slice().reverse(),'imgt'))
  const h1=groups.filter(g=>g.region==='CDR1'&&g.role==='Heavy')
  assert.deepEqual(h1.map(g=>g.members.map(m=>m.id)),[['a','b'],['c']])
  assert.equal(groups.flatMap(g=>g.members).length,18)
  assert.equal(clusterLoops(records,'kabat').find(g=>g.role==='Heavy'&&g.region==='CDR1').members[0].start,'31')
  assert.throws(()=>clusterLoops([a,a],'imgt'),/distinct/)
})

test('CSV includes exact release, chain, numbering and uncertainty with text cells safely escaped',()=>{
  const report=compare({version:'=unsafe',scheme:'kabat'})
  const text=comparisonCSV(report)
  const [fields,...rows]=text.trim().split('\r\n').map(s=>s.slice(1,-1).split('","'))
  assert.ok(rows.every(r=>r.length===fields.length&&r[1]==="'=unsafe"))
  assert.ok(rows.some(r=>r[0]==='site'&&r[fields.indexOf('label')]==='82A'&&r[fields.indexOf('imgt')]==='92'))
  assert.equal(rows.filter(r=>r[0]==='reference').length,6)
  assert.match(text,/OGRDB:IGH_VDJ\.10/)
  assert.match(text,/Different observed lengths/)
})
