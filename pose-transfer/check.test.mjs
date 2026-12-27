// Retrospective overlay regression using Designer's production parser and rotation.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import test from 'node:test'
import {parsePDB} from '../model.js'
import {pointTransform} from '../comparison.js'

const file=name=>new URL(name,import.meta.url)
const sha=s=>createHash('sha256').update(s).digest('hex')
const panel=readFileSync(file('panel.json'),'utf8').replaceAll('\r\n','\n')
const panelSha256=sha(panel)
assert.equal(panelSha256,'a574e11c403a8f77f0e9a606235b285dc71f1210493c34cf2e3bd6b9a776e7c9')
const spec=JSON.parse(panel)
const structures=JSON.parse(gunzipSync(readFileSync(file('../external-study/atoms.json.gz'))))
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const round=x=>+x.toFixed(6)
const rms=values=>Math.sqrt(values.reduce((n,x)=>n+x*x,0)/values.length)

function sites(code,chain,hash){
  const pdb=structures[code]
  assert.equal(sha(pdb),hash)
  const m=parsePDB(pdb),sites=new Map()
  for(const r of m.residues){
    if(r.chain!==chain||r.hetero)continue
    const id=chain+':'+r.number+(r.icode||'')
    assert.ok(!sites.has(id),'Nonunique author position in '+code)
    const atoms=r.atoms.map(i=>m.atoms[i])
    const ca=atoms.filter(a=>a.name==='CA')
    const valid=ca.length===1&&!ca[0].altloc?.trim()&&(ca[0].occupancy??1)>0
    sites.set(id,{id,name:r.name,atoms,ca:valid?ca[0]:null})
  }
  return sites
}

function compare({unbound,bound,chain,unboundSHA256,boundSHA256,ligand,ligandAtoms}){
  const a=sites(unbound,chain,unboundSHA256),b=sites(bound,chain,boundSHA256)
  const markers=ligandAtoms.map(line=>({x:+line.slice(30,38),y:+line.slice(38,46),z:+line.slice(46,54)}))
  const fit=[],held=[],missing=[],excluded=[]
  for(const [id,reference] of b){
    const current=a.get(id)
    const near=reference.atoms.some(atom=>markers.some(m=>distance(atom,m)<=spec.distance))
    if(!current?.ca||!reference.ca||current.name!==reference.name){
      if(near)missing.push(id)
      else excluded.push(id)
      continue
    }
    const list=near?held:fit
    list.push({current,reference})
  }
  assert.ok(held.length&&fit.length>=spec.folds*3)
  const forward=pointTransform(fit)
  const inverse=pointTransform(fit.map(({current,reference})=>({reference:current,current:reference})))
  const roundTrip=Math.max(...markers.map(p=>distance(p,forward(inverse(p)))))
  assert.ok(roundTrip<=spec.roundTripTolerance,'Transform did not preserve reference coordinates')
  const errors=transform=>held.map(({current,reference})=>distance(transform(current.ca),reference.ca))
  const all=errors(forward)
  const folds=Array.from({length:spec.folds},(_,k)=>{
    const training=fit.filter((p,i)=>Math.floor(i*spec.folds/fit.length)!==k)
    return rms(errors(pointTransform(training)))
  })
  const misses=held.filter((p,i)=>all[i]>spec.threshold).map(p=>p.reference.id)
  return {unbound,bound,ligand,fit:fit.length,excluded,heldOut:held.length+missing.length,scored:held.length,
    missing,rmsd:round(rms(all)),range:[round(Math.min(...folds)),round(Math.max(...folds))],
    withinThreshold:held.length-misses.length,misses,roundTrip:roundTrip<=1e-8?'<1e-8 Å':'≤1e-7 Å'}
}

test('Unbound overlays preserve frozen ligand frames and reproduce site errors',()=>{
  const actual={panelSha256,pairs:spec.pairs.map(compare)}
  if(process.argv.includes('--record'))writeFileSync(file('results.json'),JSON.stringify(actual,null,2)+'\n',{flag:'wx'})
  const expected=JSON.parse(readFileSync(file('results.json')))
  assert.deepEqual(actual,expected)
})
