import test from 'node:test'
import assert from 'node:assert/strict'
import {planCount,reviewedRecords} from './conformer-lab.js'
import {importSeries} from './series-model.js'

test('batch import passes source structures without app or CSV metadata',()=>{
  const rows=importSeries({text:'Name,SMILES,Comment\none,CCCO,Private\ntwo,CCN,test',name:'file.csv'})
  assert.deepEqual(reviewedRecords(rows),[{name:'one',text:'CCCO'},{name:'two',text:'CCN'}])
  assert.throws(()=>reviewedRecords(Array(17).fill(rows[0])))
  assert.throws(()=>reviewedRecords([{text:' '.repeat(100)}]))
  assert.equal(reviewedRecords([{name:'Source',text:'\n V2000',smiles:'CCN'}])[0].text,'\n V2000')
})
test('planned counts respect selection, source geometry and hard bounds',()=>{
  const one={kind:'input',has3D:true,id:'1.1',record:1,selected:true}
  const two={...one,id:'1.2',kind:'tautomer'}
  const s={mode:'Generate',count:8,force:'MMFF94s',fixed:'',restraints:''}
  assert.equal(planCount([one,two],s).n,16)
  assert.match(planCount([one,two],{...s,fixed:'2'}).error,/3D/)
  assert.match(planCount(Array(5).fill(one),{...s,count:32}).error,/128/)
  assert.match(planCount([one,{...two,record:2}],{...s,restraints:'position 1 0 100'}).error,/one source/)
  const t={...s,mode:'Minimize supplied'}
  assert.deepEqual(planCount([one,{...two,selected:false}],t),{n:1,selected:['1.1']})
  assert.match(planCount([one],{...t,force:'None'}).error,/force field/)
  assert.match(planCount([{...one,has3D:false}],t).error,/3D/)
})
