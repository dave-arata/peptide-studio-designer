import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {checkedProperties,verifiedProperties,overlay,propertyCSV} from './properties3d-model.js'
import {parseSDF} from './ligand.js'

// The geometry is read through the actual file parser. The property numbers
// below are fixtures for checking the display contract and column semantics.
const model=parseSDF('Test\n     RDKit          3D\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n'+
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '    2.0000    1.1000    0.3200 O   0  0  0  0  0  0  0  0  0  0  0  0\n'+
  '  1  2  1  0\n  2  3  1  0\nM  END\n')[0]
const methods=['gasteiger','mmff94','mmff94s']
function fixture(){
  const counts={RDF:210,MORSE:224,WHIM:114,GETAWAY:273,AUTOCORR3D:80}
  return {
    version:'ps-properties3d/1',rdkit:'offline',probeRadius:1.4,
    sha256:createHash('sha256').update(model.mol).digest('hex'),
    scalars:[{id:'pbf',label:'PBF',unit:'Å',value:0,warning:''}],
    families:Object.entries(counts).map(([id,n])=>({id,label:id,unit:'RDKit index',
      values:Array.from({length:n},(_,i)=>i/100),warning:''})),
    atoms:model.atoms.map(({element},i)=>({element,id:i+1,radius:1.7,area:[40,30,20][i],hydrogens:3-i,
      gasteiger:[.125,.25,-.375][i],mmff94:[.25,.25,-.5][i],mmff94s:[.25,.25,-.5][i],
      gasteigerAtom:-.1,mmff94Atom:-.15,mmff94sAtom:-.16})),
    sasa:{area:90,method:'test method',radii:'test radii',probeRadius:1.4},
    charges:Object.fromEntries(methods.map(key=>[key,{total:0,warning:''}])),
    formalCharge:0,hydrogenCount:6,warnings:[]}
}

test('Exact MOL digest disambiguates conformers with matching elements and source numbers',async()=>{
  const input=fixture()
  assert.equal(await verifiedProperties(model,input,1.4),input)
  const moved=parseSDF(model.mol.replace('1.1000','1.5000'))[0]
  await assert.rejects(()=>verifiedProperties(moved,input,1.4),/another conformer/)
  assert.throws(()=>checkedProperties(model,input,1.5),/probe/)
})

test('Reject stale atom indices, incomplete descriptors, charge and area mismatches',()=>{
  for(const corrupt of [
    d=>d.atoms.reverse(),d=>d.atoms[1].element='N',d=>d.atoms[2].area=-1,d=>d.atoms[1].radius=0,
    d=>d.sasa.area++,d=>d.hydrogenCount++,d=>d.formalCharge++,d=>d.charges.gasteiger.total=.1,
    d=>d.atoms[1].gasteiger=NaN,d=>d.atoms[0].mmff94sAtom=undefined,d=>d.atoms[0].mmff94=null,
    d=>d.atoms[1].mmff94s+=.1,d=>d.sasa.probeRadius=2,d=>d.scalars[0].value=Infinity,
    d=>d.families[0].values.splice(0,1),d=>d.families[0].values[0]=null,d=>d.families.splice(1,1),
    d=>d.families[0]=d.families[1],d=>d.sha256='bad',d=>d.families[0].length=99,
    d=>d.scalars.push({id:'SASA',value:91,unit:'Å²',label:'Area'})
  ]){
    const result=fixture()
    corrupt(result)
    assert.throws(()=>checkedProperties(model,result,1.4),Error,String(corrupt))
  }
})

test('Charge and difference overlays use site totals and signed Gasteiger minus MMFF94',()=>{
  const d=fixture()
  assert.deepEqual(overlay(d,'area'),{kind:'area',unit:'Å²',values:[40,30,20],limit:40})
  assert.deepEqual(overlay(d,'difference'),{kind:'charge',unit:'e',values:[-.125,0,.125],limit:.125})
  for(const key of methods)assert.deepEqual(overlay(d,key).values,d.atoms.map(a=>a[key]))
  assert.throws(()=>overlay(d,'unrecognized'))
})

test('Unavailable metrics retain nulls, warnings and blank CSV cells without a fallback',()=>{
  const d=fixture()
  d.charges.mmff94={total:null,warning:'No MMFF parameters'}
  d.sasa.area=null
  for(const a of d.atoms)a.mmff94=a.mmff94Atom=a.area=null
  d.families[0].values=[]
  d.families[0].warning='Descriptor unavailable'
  d.scalars[0].value=null
  d.scalars[0].warning='No fit'
  d.warnings=['Unavailable area']
  checkedProperties(model,d)
  for(const key of ['difference','area','mmff94']){
    const layer=overlay(d,key)
    assert.deepEqual(layer.values,[null,null,null])
    assert.ok(layer.limit>0)
  }
  const text=propertyCSV(model,d)
  for(const warning of ['No MMFF parameters','No fit','Descriptor unavailable','Unavailable area'])assert.ok(text.includes(warning))
  assert.doesNotMatch(text,/undefined|NaN|"null"/)
  assert.match(text,/"family","RDF","RDF","",""/)
})

test('CSV preserves every descriptor, source atom correspondence, coordinates, method and unit',()=>{
  const data=fixture()
  const text=propertyCSV({...model,name:'=1+2',sourceAtoms:[1,5,8],sourceHash:'a'.repeat(64)},data)
  assert.match(text,/"'=1\+2"/)
  const [head,...rows]=text.trim().split('\r\n').map(line=>line.slice(1,-1).split('","'))
  assert.ok(rows.every(row=>row.length===head.length))
  assert.equal(rows.filter(row=>row[0]==='family').length,901)
  assert.equal(rows.filter(row=>row[0]==='charge').length,3)
  const atoms=rows.filter(row=>row[0]==='atom')
  const field=name=>atoms.map(row=>row[head.indexOf(name)])
  assert.deepEqual(field('source_atom'),['1','5','8'])
  assert.deepEqual(field('gasteiger_minus_mmff94_site_e'),['-0.125','0','0.125'])
  assert.deepEqual(field('z_A'),['0','0','0.32'])
  assert.ok(text.includes(data.sha256)&&text.includes('test radii')&&text.includes('test method'))
})
