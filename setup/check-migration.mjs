// Run with Node 24 and two local, trusted app folders from a developer build.
// No profile is opened. All data passes through the version-specific public readers.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const [oldDir,newDir]=process.argv.slice(2)
async function suite(dir,version){
  const read=name=>fs.readFile(path.resolve(dir,name),'utf8')
  const load=name=>import(pathToFileURL(path.resolve(dir,name)))
  assert.equal(JSON.parse(await read('package.json')).version,version)
  const {default:db}=await load('patient-store.cjs')
  const {default:bundle}=await load('campaign-portable.cjs')
  return {read,...db,...bundle,...await load('workspace.js'),...await load('patient-model.js'),
    ...await load('project.js'),...await load('residue-plots-model.js'),...await load('preferences.js'),
    ...await load('portable-verify.mjs'),...await load('portable-model.js')}
}
const from=process.argv[4]??'0.42.0'
assert.ok(['0.41.0','0.42.0'].includes(from))
const old=await suite(oldDir,from),current=await suite(newDir,'1.0.0')
const root=await fs.mkdtemp(path.join(os.tmpdir(),'ps-migration-'))
const hash=buf=>createHash('sha256').update(buf).digest('hex')
try{
  const profile=path.join(root,'fixture')
  const backup=path.join(root,'before')
  await fs.mkdir(profile)
  const left=await old.syntheticDoc(),right=old.makeProject({kind:'sequence',sequence:'GAKLSDW',shape:'helix'},{name:'Control'})
  right.options.selected=4
  right.options.marked=[1,2,4]
  const chart=old.blank('Synthetic preview')
  chart.pins.push(await old.residuePin(right,'rama'))
  const scan={dims:[2,2,2],spacing:[1,2,3],data:Uint8Array.of(9,8,7,6,5,4,3,2)}
  const writer=old.patientStore(profile,profile,profile)
  try{
    assert.equal(writer.request('save',{id:chart.id,record:chart,rev:0,scan}),1)
  } finally {writer.close()}
  const prefs={}
  const expected=old.writePreferences({mode:'fly',speed:1.5,style:'sticks',gridOpen:false,water:true},{setItem:(k,v)=>prefs[k]=v})
  const plan=JSON.parse(await old.read('examples/cpu-validation.pscampaign'))
  const content={prefs,workspace:old.packWorkspace([left,right],1),check:await old.syntheticCheck(),
    campaign:JSON.parse(await old.encode({plan,slots:[]}))}
  await fs.writeFile(path.join(profile,'project.json'),JSON.stringify(content))
  // The backup is created and checked while the SQLite handle is closed.
  await fs.cp(profile,backup,{recursive:true})
  async function hashes(dir){
    const out={}
    for(const file of (await fs.readdir(dir,{withFileTypes:true,recursive:true})).filter(f=>f.isFile())){
      const full=path.join(file.parentPath,file.name)
      out[path.relative(dir,full)]=hash(await fs.readFile(full))
    }
    return out
  }
  const baseline=await hashes(profile)
  assert.deepEqual(await hashes(backup),baseline)
  async function check(app,dir){
    const saved=JSON.parse(await fs.readFile(path.join(dir,'project.json'),'utf8'))
    const {docs,active}=app.unpackWorkspace(saved.workspace)
    assert.equal(active,1)
    assert.equal(docs.length,2)
    assert.equal(docs[0].cursor,left.cursor)
    assert.deepEqual(docs[0].observation,left.observation)
    assert.deepEqual(docs[0].sketch,left.sketch)
    assert.deepEqual(docs[1].options.marked,[1,2,4])
    assert.equal(docs[1].options.selected,4)
    assert.deepEqual(app.readPreferences({getItem:k=>saved.prefs[k]}),expected)
    const replay=await app.verifyPackage(saved.check)
    assert.equal(replay.doc.cursor,1)
    assert.deepEqual(replay.doc.model.atoms,left.model.atoms)
    assert.ok(app.decode(saved.campaign))
    assert.deepEqual(saved.campaign.manifest.plan,plan)
    assert.deepEqual(plan.stages[1].depends,[plan.stages[0].id])
    const reader=app.patientStore(dir,dir,dir)
    try{
      const row=reader.request('read',{id:chart.id})
      assert.deepEqual([...row.scan.data],[...scan.data])
      assert.deepEqual(row.scan.spacing,scan.spacing)
      assert.ok(await app.verifyPoint(docs[1],row.record.pins[0]))
    }finally{reader.close()}
  }
  await check(current,profile)
  await check(old,profile)
  assert.deepEqual(await hashes(backup),baseline)
  await check(old,backup)
  console.log(`PASS · ${from} → 1.0.0 → ${from} and offline backup · two-tab workspace, coordinate replay, chart scan, residue pin, preferences and campaign dependencies`)
}finally{
  if(path.dirname(root)===os.tmpdir() && path.basename(root).startsWith('ps-migration-') && (await fs.realpath(root))===root)
    await fs.rm(root,{recursive:true,force:true})
}
