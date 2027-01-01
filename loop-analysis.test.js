import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {panels,panelRows,summarize,h3Sites,panelCSV,interfaceGroups} from './loop-analysis-model.js'
import {parsePDB} from './model.js'
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
const data=p=>JSON.parse(read('examples/'+p+'.json'))
const panel=(i,d=data(panels[i][0]))=>panelRows(i,d.results,data(panels[i][0].split('-')[0]+'-panel/domains'),data('germline-panel'))
test('The five H3 views preserve repeated structures and exact experimental coordinates',()=>{
  const seen=new Map()
  for(let i=0;i<panels.length;i++){
    const rows=panel(i)
    assert.equal(rows.length,9)
    assert.equal(summarize(rows,2).verified,9)
    for(const r of rows){
      assert.ok(r.shared>=50)
      if(seen.has(r.code)){assert.equal(seen.get(r.code),r.sha256);continue}
      const pdb=read('examples/'+r.source.replace('-','-panel/')+'.pdb')
      assert.equal(createHash('sha256').update(pdb).digest('hex'),r.sha256)
      const model=parsePDB(pdb)
      assert.equal(h3Sites(model,r).length,r.length)
      assert.throws(()=>h3Sites(model,{...r,sequence:r.sequence+'Q'}))
      seen.set(r.code,r.sha256)
    }
  }
  assert.equal(seen.size,18)
})
test('Recovery at threshold is distinct from retention, corrupt selection is unscored',()=>{
  const d=data('rank-validation')
  d.results[0].selection.seed=-1
  const rows=panel(0,d)
  assert.equal(summarize(rows,2).verified,8)
  const s=summarize([{best:1,chosen:2},{best:2,chosen:2.05},{best:2.05,chosen:3}],2)
  assert.equal(s.found,2)
  assert.equal(s.chosen,1)
  assert.equal(s.table[1].outcome,'Ranking miss')
  assert.throws(()=>summarize(rows,NaN))
  const out=panelCSV(summarize(rows,2).table)
  assert.ok(out.includes('Unavailable')&&out.includes(rows[1].sha256))
})
test('Cluster contact navigation rejects ambiguous addresses and inconsistent trials',()=>{
  const j=JSON.parse(read('test-fixtures/partner-global.json'))
  const sites=[...new Set(j.result.poses.flatMap(p=>p.pairs.flatMap(x=>[x.fixed,x.mobile])))]
  const model={residues:sites.map(id=>({chain:id.split(':')[0],number:id.split(':')[1]}))}
  const a=interfaceGroups(j,model).poses[0]
  assert.ok(a.mobile.length&&a.fixed.length)
  model.residues.push(model.residues[a.fixed[0]])
  assert.deepEqual(interfaceGroups(j,model).poses[0].fixed,[])
  const older=structuredClone(j)
  delete older.result.trials
  delete older.result.clustering
  for(const p of older.result.poses)delete p.members
  older.result.poses[0].interMobileClashes=3
  const old=interfaceGroups(older,model)
  assert.equal(old.unassigned,null)
  assert.equal(old.poses[0].totalClashes,a.clashes+3)
  j.result.poses[0].population++
  assert.throws(()=>interfaceGroups(j,model))
})
