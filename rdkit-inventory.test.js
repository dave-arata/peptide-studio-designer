import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const here=fileURLToPath(new URL('.',import.meta.url))
const file=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(file(name),'utf8')
const inventory=JSON.parse(read('rdkit-inventory.json'))
const publicFolder=file('../scheduler-public/')

test('The chemistry reference includes recorded runtime, native APIs, descriptor registry, data and license texts',()=>{
  assert.equal(inventory.schema,'rdkit-inventory-1')
  assert.equal(inventory.runtime.rdkit,'2026.9.3')
  assert.equal(inventory.build.license,'BSD-3-Clause')
  for(const [module,key] of [['rdmolfiles','MolFromSmiles'],['rdFingerprintGenerator','GetMorganGenerator'],
    ['rdChemReactions','ReactionFromSmarts'],['rdMolDescriptors','CalcPMI1']]){
    const name='rdkit.Chem.'+module
    assert.equal(inventory.native[name],'loaded')
    assert.ok(inventory.modules[name][key])
  }
  assert.ok(inventory.descriptors.MolWt)
  for(const name of ['rdkit/license.txt','rdkit/Data/BaseFeatures.fdef','rdkit/Data/Crippen.txt'])
    assert.match(inventory.files[name],/^[0-9a-f]{64}$/)
  for(const name of Object.keys(inventory.files))assert.doesNotMatch(name,/\\|:|^\/|\.\.\/|__pycache__/)
  assert.deepEqual(inventory.issues,{})
})

function checkSource(root){
  for(const [name,expected] of Object.entries(inventory.workers)){
    const data=read(root+name).replaceAll('\r\n','\n')
    assert.equal(createHash('sha256').update(data).digest('hex'),expected,root+name)
  }
  for(const name of readdirSync(file(root)).filter(f=>/^studio_.*\.py$/.test(f))){
    if(/^\s*(?:from|import)\s+rdkit\b/m.test(read(root+name)))assert.ok(inventory.workers[name],name)
  }
  const protocol=read(root+'studio_protocols.py').match(/^PUBLIC=\(([^)]+)\)/m)
  assert.deepEqual([...protocol[1].matchAll(/['"]([^'"]+)['"]/g)].map(m=>m[1]),inventory.tasks)
}
test('Bundled chemistry sources and task registration match the reference',()=>checkSource('compute-engine/'))
test('Public Scheduler chemistry sources and task registration match the same reference',
  {skip:!existsSync(publicFolder)},()=>checkSource('../scheduler-public/'))

test('Every support matrix action resolves to an actual menu command, worker and test where listed',()=>{
  const tools=read('workspace-tools.js')
  const rows=read('RDKIT-SUPPORT.md').split('\n').filter(s=>/^\| (?:Optional|Built-in|Experimental|Superseded) \|/.test(s))
  assert.ok(rows.length>=16)
  for(const row of rows){
    const [,status,label,scope,worker,testName]=row.split('|').map(s=>s.trim().replaceAll('`',''))
    const [,menu,id]=label.match(/^(.+?) → .+ \((\w+)\)$/)
    const commands=tools.split('\n').find(s=>s.includes("['"+menu+"','")).split("'")[3].split(" ")
    assert.ok(commands.includes(id),label)
    if(status!=='Built-in')assert.ok(inventory.workers[worker],worker)
    assert.ok(scope&&existsSync(file(testName)),testName)
  }
})

test('Offline API comparison detects missing operations, changed defaults and stale data without importing a worker',t=>{
  const python=process.platform==='win32'?'python.exe':'python3'
  const script=String.raw`
import runpy
api=runpy.run_path('rdkit-inventory.py')
surface=api['python_surface']
old=surface(b'def match(radius=2): pass\ndef removed(): pass\n')
new=surface(b'def match(radius=3): pass\ndef added(): pass\n')
def snapshot(api,d):
    return dict(schema='test',modules={'mod':api},files={'features.fdef':d})
changes=list(api['differences'](snapshot(old,'first'),snapshot(new,'second')))
assert sorted(changes)==sorted(['API mod changed match','API mod removed removed','API mod added added','files changed features.fdef']),changes
`
  const result=spawnSync(python,['-I','-B','-c',script],{cwd:here,encoding:'utf8',windowsHide:true,timeout:10000})
  if(result.error?.code==='ENOENT')return t.skip('No local Python')
  assert.equal(result.status,0,result.stderr||result.error?.message)
})
