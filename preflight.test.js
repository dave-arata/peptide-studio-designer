import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPeptide,parsePDB,toPDB} from './model.js'
import {modifyPeptide} from './peptide.js'
import {toolAPI} from './tool-api.js'
import {preflight,inspectionTargets,dynamicsPreview,preflightCSV,complexPreview} from './preflight.js'

const fixture=id=>parsePDB(readFileSync(new URL('./examples/'+id+'.pdb',import.meta.url),'utf8'))
function empty() {
  return {header:[],atoms:[],residues:[],conect:[],bonds:[]}
}
function add(m,chain,number,name,records,{icode='',segment=0,hetero=false}={}) {
  const ri=m.residues.length
  const r={chain,number,name,icode,segment,hetero,atoms:[]}
  m.residues.push(r)
  for (const [atom,element,altloc='',occupancy=1] of records) {
    const i=m.atoms.length
    r.atoms.push(i)
    m.atoms.push({ri,serial:i+1,x:i,y:0,z:1,name:atom,element,altloc,occupancy})
  }
}
const ca=[['CA','C']]

test('complex review flags missing charges, covalent links, unknown ions and cofactors',()=>{
  const m=empty()
  add(m,'A',1,'ALA',ca)
  add(m,'B',1,'SER',ca)
  add(m,'I',2,'NA',[['NA','NA']],{hetero:true})
  add(m,'I',3,'CL',[['CL','CL']],{hetero:true})
  add(m,'I',4,'HOH',[['O','O']],{hetero:true})
  const review=()=>complexPreview(preflight(m))
  assert.equal(review().issues.length,2)
  m.atoms[2].charge='1+'
  m.atoms[3].charge='1-'
  assert.deepEqual(review(),{issues:[],ions:['I:2 NA (1+)','I:3 CL (1-)'],waters:1,chains:2})
  m.conect=[[2,3]]
  assert.equal(review().issues.length,1)
  m.conect=[]
  add(m,'I',5,'ZN',[['ZN','ZN']],{hetero:true})
  add(m,'I',6,'HEM',[['FE','FE'],['O1','O']],{hetero:true})
  assert.equal(review().issues.length,2)
})

test('exact Scheduler ATOM filter includes zero occupancies and all insertion codes across chains',()=>{
  const m=empty()
  add(m,'A',10,'ALA',[['CA','C'],['O','O','A',0.004],['O','O','B',1],['H','H'],['D1','D'],['T1','T']])
  add(m,'A',10,'VAL',ca,{icode:'A'})
  add(m,'A',10,'VAL',[['CA','C','C']],{icode:'B'})
  add(m,'A',10,'LIG',[['C1','C','A',0]],{hetero:true})
  add(m,'B',10,'SER',ca)
  add(m,'B',-3,'MSE',ca)
  const original=structuredClone(m)
  const report=preflight(m),ins=report.inspection
  assert.equal(report.atoms,11)
  assert.equal(report.zero,2) // 0.004 rounds to 0.00 in the exported PDB
  assert.equal(ins.zero,1)
  assert.equal(ins.atoms,6)
  assert.equal(ins.excludedAlt,2)
  assert.equal(ins.excludedHD,2)
  assert.equal(ins.hetero,1)
  assert.equal(ins.numbers.get('A').size,1)
  assert.equal(ins.numbers.get('B').size,2)
  assert.deepEqual([...report.altlocs],[['A',2],['B',1],['C',1]])
  const targets=inspectionTargets(report,'10, -3, 999')
  assert.deepEqual(targets.matches.map(r=>r.chain+r.site),['A10','A10A','B10','B-3'])
  assert.deepEqual(targets.missing,[999])
  assert.equal(inspectionTargets(report,'').matches.length,0)
  assert.throws(()=>inspectionTargets(report,'10A'),/integer/)
  assert.throws(()=>inspectionTargets(report,'1,'.repeat(33)),/32/)
  assert.deepEqual(m,original)
})

test('TER separates topology segments but inspection groups matching author residue keys',()=>{
  const m=empty()
  add(m,'A',1,'ALA',ca)
  add(m,'A',1,'ALA',ca,{segment:1})
  add(m,'A',2,'GLY',ca,{segment:1})
  add(m,'B',1,'LYS',ca)
  const report=preflight(m)
  assert.equal(report.inspection.residues.length,3)
  assert.equal(report.inspection.atoms,4)
  assert.equal(report.segments.length,3)
  assert.deepEqual(dynamicsPreview(report,'A').rows.map(r=>r.action),['Retain','Drop','Drop','Drop'])
  assert.deepEqual(dynamicsPreview(report,'B').rows.map(r=>r.action),['Drop','Drop','Drop','Retain'])
  assert.equal(dynamicsPreview(report,'Z').totals.Unavailable,4)
})

test('calcium is not a Cα, blank chains can be chosen automatically, and unrecognized residues warrant review',()=>{
  const m=empty()
  add(m,'Z',1,'CA',[['CA','CA']],{hetero:true})
  assert.equal(preflight(m).inspection.atoms,0)
  assert.equal(dynamicsPreview(preflight(m)).segment,undefined)
  add(m,'',1,'ALA',ca)
  add(m,'',2,'UNK',ca)
  add(m,'',3,'MSE',ca,{hetero:true})
  add(m,'',4,'HOH',[['O','O']],{hetero:true})
  add(m,'',5,'ZN',[['ZN','ZN']],{hetero:true})
  add(m,'',6,'LIG',[['X1','C'],['Y2','O']],{hetero:true})
  add(m,'',7,'ALA',ca,{hetero:true})
  add(m,'',8,'DA',[['P','P']])
  const report=preflight(m)
  const preview=dynamicsPreview(report)
  assert.equal(preview.segment.chain,'')
  assert.equal(report.counts.Ion,2)
  assert.equal(report.counts['Ligand / other'],1)
  assert.equal(report.counts.Water,1)
  assert.equal(report.inspection.atoms,3)
  assert.deepEqual(preview.rows.map(r=>r.action),['Drop','Retain','Check','Replace','Drop','Drop','Drop','Retain','Check'])
  assert.match(preview.rows[3].reason,/MET/)
})

test('generated caps are ignored by inspection and D substitutions are highlighted for preparation',()=>{
  let m=buildPeptide('AKLLS')
  m=modifyPeptide(m,{kind:'invert',ri:1})
  m=modifyPeptide(m,{kind:'acetyl',ri:0})
  m=modifyPeptide(m,{kind:'amide',ri:4})
  const report=preflight(m)
  assert.equal(report.counts.Cap,2)
  assert.equal(report.counts['D residue'],1)
  assert.ok(report.rows.filter(r=>r.kind==='Cap').every(r=>!r.included))
  assert.ok(report.inspection.residues.some(r=>r.name==='DLY'))
  const preview=dynamicsPreview(report)
  assert.equal(preview.totals.Drop,2)
  assert.equal(preview.totals.Replace,1)
  assert.equal(preview.totals.Retain,4)
  assert.ok(preview.rows.some(r=>r.component.name==='DLY' && r.reason.includes('LYS')))
})

test('nondecimal ATOM identifiers are flagged without blocking inspection of decimal records',()=>{
  const m=empty()
  m.openmmIndices=true
  add(m,'A',9999,'VAL',ca)
  add(m,'A',10000,'VAL',ca)
  add(m,'A',10001,'HOH',[['O','O']],{hetero:true})
  const report=preflight(m)
  assert.equal(report.inspection.invalidNumbers,1)
  assert.equal(report.inspection.atoms,1)
  assert.match(preflightCSV(report),/Nondecimal ATOM residue number/)
  assert.throws(()=>preflight(empty()),/No coordinates/)
})

test('CSV records exact retained author labels, modification hints and actual preview segment',async()=>{
  const m=empty()
  m.header.push('MODRES TEST ABC A   18B MET  MODIFIED')
  add(m,'A',1,'GLY',ca)
  add(m,'A',18,'ABC',ca,{icode:'B'})
  add(m,'B',12,'GLU',ca)
  const report=preflight(m)
  assert.equal(report.rows[1].parent,'MET')
  const lines=preflightCSV(report,'A','18').trim().split('\r\n')
  assert.equal(lines.length,4)
  assert.match(lines[2],/"18","B","ABC","ATOM"/)
  assert.match(lines[2],/"yes".+"Replace","Possible replacement by MET"/)
  assert.match(lines[3],/"Drop"/)
  const doc={name:'local',cursor:1,model:m,options:{selected:1}}
  const calls=[]
  const api=toolAPI(doc,{write:(...args)=>calls.push(args)},()=>doc,()=>{})
  await api.exportPreflight(report,'A','18')
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'csv')
  assert.equal(calls[0][2],preflightCSV(report,'A','18'))
  assert.equal(toPDB(m).split('\n').filter(s=>s.startsWith('ATOM')).length,3)
})

test('shared fixtures separate exported records, eligible ATOM records and prospective chain retention',()=>{
  const fab=preflight(fixture('1FDL'))
  assert.equal(fab.atoms,4309)
  assert.equal(fab.inspection.atoms,4309)
  assert.equal(dynamicsPreview(fab).totals.Retain,214)
  assert.equal(dynamicsPreview(fab,'H').totals.Retain,218)
  assert.equal(dynamicsPreview(fab,'H').totals.Drop,343)
  const ubiquitin=preflight(fixture('1UBQ'))
  assert.equal(ubiquitin.counts.Water,58)
  assert.equal(ubiquitin.atoms,660)
  assert.equal(ubiquitin.inspection.atoms,602)
  assert.equal(dynamicsPreview(ubiquitin).totals.Drop,58)
  const peptide=preflight(fixture('1L2Y'))
  assert.equal(peptide.atoms,304)
  assert.equal(peptide.inspection.excludedHD,150)
  assert.equal(peptide.inspection.atoms,154)
})
