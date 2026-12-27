// Local regression test for the Designer editor. Does not contact any service.
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {parsePDB} from '../model.js'
import {chi1Angle, setChi1, packSideChain} from '../packing.js'

const file=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const sha=data=>createHash('sha256').update(data).digest('hex')
const panel=read('panel.json')
const digest=sha(panel)
assert.equal(digest,'e57a2641b5bd6286fbef5be71e76780de92409343e056708ee4baa9d3d23853b')
const spec=JSON.parse(panel)
const snapshot=JSON.parse(gunzipSync(readFileSync(file('atoms.json.gz'))))
const [option,folder]=process.argv.slice(2)
if(option && !['--originals','--record'].includes(option))throw Error('Use --originals DIRECTORY or no arguments.')
const circle=d=>((d+180)%360+360)%360-180
const difference=(a,b)=>Math.abs(circle(a-b))
const mean=a=>a.reduce((v,s)=>v+s,0)/a.length
const round=x=>Number(x.toFixed(6))

// Independent implementation. Project onto the plane perpendicular to CA–CB
// instead of taking the angle between two plane normals as in model.js.
function projected(model,index){
  const residue=model.residues[index]
  const fourth=({ILE:'CG1',VAL:'CG1',THR:'OG1',SER:'OG'})[residue.name]||'CG'
  const [n,a,b,g]=['N','CA','CB',fourth].map(name=>{
    const sites=residue.atoms.map(i=>model.atoms[i]).filter(x=>x.name===name)
    if(sites.length!==1||sites[0].altloc)throw Error('Missing or ambiguous '+name)
    const [{x,y,z}]=sites
    return [x,y,z]
  })
  const dot=(v,w)=>v.reduce((s,x,i)=>s+x*w[i],0)
  const minus=(v,w)=>v.map((x,i)=>x-w[i])
  const axis=minus(b,a), unit=axis.map(x=>x/Math.hypot(...axis))
  const project=v=>minus(v,unit.map(x=>x*dot(v,unit)))
  const u=project(minus(n,a)), v=project(minus(g,b))
  const cross=u.map((_,i)=>u[(i+1)%3]*v[(i+2)%3]-u[(i+2)%3]*v[(i+1)%3])
  const angle=Math.atan2(dot(unit,cross),dot(u,v))*180/Math.PI
  if(!Number.isFinite(angle)||Math.hypot(...u)<1e-8||Math.hypot(...v)<1e-8)throw Error('Invalid geometry.')
  return angle
}
function score(model,index){
  const target=projected(model,index)
  const shown=chi1Angle(model,index)
  if(!Number.isFinite(shown))throw Error('Editor cannot measure this site.')
  const start=setChi1(model,index,circle(target+spec.perturbation))
  const packed=packSideChain(start,index,{minimize:true})
  const recovered=projected(packed.model,index)
  const displayDelta=Math.max(difference(target,shown),difference(recovered,packed.chi1))
  const editDelta=difference(projected(start,index),target+spec.perturbation)
  if(!Number.isFinite(displayDelta+editDelta)||Math.max(displayDelta,editDelta)>spec.angleTolerance)
    throw Error('Editor or display disagrees with the projected angle.')
  const error=difference(recovered,target)
  return {target:round(target),observed:round(recovered),error:round(error),passed:error<=spec.maxError}
}

const rows=[],summary=[],groups=new Map()
const csv=['case,group,source,split,probability,outcome']
assert.equal(mean(spec.baseline.map(x=>+x.passed)),spec.forecast)
for(const site of spec.baseline)csv.push([site.id,site.id.slice(0,4),'synthetic','train',spec.forecast,+site.passed].join(','))
for(const {code,group,chain,partition,sites,sha256,atomSha256} of spec.entries){
  const pdb=snapshot[code]
  assert.equal(sha(pdb),atomSha256,code)
  if(option==='--originals'){
    const raw=readFileSync(join(folder,code+'.pdb'))
    assert.equal(sha(raw),sha256,code)
    const lines=raw.toString('ascii').split(/\r?\n/).filter(l=>l.startsWith('ATOM  ')&&!['H','D','T'].includes(l.slice(76,78).trim()))
    assert.equal(sha(lines.join('\n')+'\nEND\n'),atomSha256,code)
  }
  const model=parsePDB(pdb)
  const ids=model.residues.map((r,i)=>({r,i})).filter(({r})=>r.chain===chain&&!r.icode&&!['CYS','GLY','ALA','PRO'].includes(r.name))
  const choices=sites.map((_,i)=>ids[Math.floor((2*i+1)*ids.length/(2*sites.length))])
  assert.deepEqual(choices.map(({r})=>r.name+r.number),sites,code)
  let hits=0,failed=0
  for(const [i,site] of sites.entries()){
    let result
    try { result=score(model,choices[i].i) }
    catch (e) { result={passed:false,reason:e.message};failed++ }
    hits+=+result.passed
    rows.push({code,chain,site,...result})
    if(partition==='test')csv.push([code+'-'+chain+site,group,'synthetic','test',spec.forecast,+result.passed].join(','))
  }
  summary.push({code,group,partition,hits,misses:sites.length-hits-failed,failed})
  if(partition==='test'){
    if(!groups.has(group))groups.set(group,[])
    groups.get(group).push(hits/sites.length)
  }
}

const fractions=[...groups.values()].map(mean)
const leaveOut=fractions.map((_,i)=>mean(fractions.filter((_,j)=>i!==j)))
const report={digest,summary,byGroup:Object.fromEntries([...groups].map(([k,v])=>[k,round(mean(v))])),
  average:round(mean(fractions)),leaveOneGroupOut:[round(Math.min(...leaveOut)),round(Math.max(...leaveOut))],rows}
const table=csv.join('\n')+'\n'
if(option==='--record'){
  writeFileSync(file('results.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  writeFileSync(file('calibration.csv'),table,{flag:'wx'})
}else{
  assert.deepEqual(report,JSON.parse(read('results.json')))
  assert.equal(table,read('calibration.csv'))
}
console.table(summary)
console.log({cases:rows.length,groups:groups.size,average:report.average,leaveOneGroupOut:report.leaveOneGroupOut})
