// Pre-specified validation panel for the 0.25 assignment and closure kernels.
// Only anonymized sequences go into assignment. The closure function receives
// anchors, target letters and the remaining environment, never held-out atoms.
import {parsePDB} from './model.js'
import {pairChains} from './chain-matching.js'
import {closeLoop} from './loop.js'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const manifest={
  '1HHO':'f2d60a04ac027f55f20295790197fa31b290fe8ddaca6c1287ce373fcb040ed1',
  '2HHB':'d04b447c1177616e37d39e5af23b44d6aa85b5de74ed7ead84e1f0f5ff1fd40d',
  '1MSO':'a5314bb7eff2b1ec85465eb049fab61b0314849c561049d5972c182c679064a9',
  '1TRZ':'cac675a9117f65874c7136b105eec2f8b41394f3308bf59be39ee4285e09c78b'
}
const data={}
for(const [id,expected] of Object.entries(manifest)){
  const raw=readFileSync(new URL('./'+id+'.pdb',import.meta.url))
  if(createHash('sha256').update(raw).digest('hex')!==expected)throw Error('Changed input '+id)
  data[id]=parsePDB(raw.toString('ascii'))
}
const groups=(id,keys,labels)=>Array.from(keys,(key,i)=>({chain:labels[i],items:data[id].residues
  .filter(r=>!r.hetero&&r.chain===key).map((r,k)=>({letter:r.letter,site:k+1}))}))
const assignment=[]
for(const [reference,moving] of [['1HHO','2HHB'],['1MSO','1TRZ']]){
  for(const duplicate of [false,true]){
    const seq=duplicate?'DBCA':'BA',anonymous=duplicate?'WXYZ':'XY'
    const {pairs,excluded}=pairChains(groups(reference,'AB','AB'),groups(moving,seq,anonymous),{cells:16000000})
    const matched=pairs.map(({x,y})=>[x.chain,y.chain]).sort()
    const expected=duplicate?[]:[['A','Y'],['B','X']]
    assignment.push({reference,moving,duplicate,matched,expected,ambiguous:excluded.filter(e=>e.reason.includes('Ambiguous')).length,
      pass:JSON.stringify(matched)===JSON.stringify(expected)&&(!duplicate||excluded.length===6&&excluded.every(e=>e.reason.includes('Ambiguous')))})
  }
}
const masks=[
  ['1HHO','A',43,6],['1HHO','A',74,4],['1HHO','B',43,5],
  ['2HHB','A',43,6],['2HHB','A',74,4],['2HHB','B',43,5],
  ['1MSO','A',8,3],['1MSO','B',20,4],['1TRZ','A',8,3],['1TRZ','B',20,4]
]
const xyz=({x,y,z})=>[x,y,z]
function mask(model,chain,start,n){
  const center=model.residues.findIndex(r=>!r.hetero&&r.chain===chain&&r.number===start)
  const ids=Array.from({length:n},(_,k)=>center+k)
  const l=center-1,r=center+n
  if(![l,...ids,r].every(i=>{const a=model.residues[i];return a&&a.chain===chain&&!a.hetero&&a.number===start+i-center}))
    throw Error('Not a continuous interval.')
  const main=i=>Object.fromEntries(['N','CA','C','O'].map(name=>{
    const atoms=model.residues[i].atoms.map(k=>model.atoms[k]).filter(a=>a.name===name&&a.occupancy>0)
    if(!atoms.length)throw Error('Missing anchor or target atom.')
    return [name,xyz(atoms.sort((a,b)=>b.occupancy-a.occupancy||a.serial-b.serial)[0])]
  }))
  const map=new Map()
  for(const a of model.atoms){
    if(ids.includes(a.ri)||a.occupancy<=0||['H','D','T'].includes(a.element)||['HOH','DOD','WAT'].includes(model.residues[a.ri].name))continue
    const key=a.ri+'|'+a.name
    if(!map.has(key)||map.get(key).occupancy<a.occupancy)map.set(key,a)
  }
  const environment=[...map.values()].map(a=>({point:xyz(a),adjacent:a.ri===l?0:a.ri===r?n-1:-1,side:!['N','CA','C','O'].includes(a.name)}))
  const letters=ids.map(i=>model.residues[i].letter).join('')
  const trials=closeLoop({letters,left:main(l),right:main(r),environment,starting:[]})
  const ref=ids.map(i=>main(i).CA)
  const rmsds=trials.map(t=>Math.sqrt(t.backbone.reduce((sum,b,i)=>sum+b.CA.reduce((s,v,k)=>s+(v-ref[i][k])**2,0),0)/n))
  return {letters,retained:trials.length,first:rmsds[0],closest:Math.min(...rmsds),anchorError:trials[0].error}
}
const loops=masks.map(([id,chain,start,length])=>{
  const site={id,chain,start,length}
  try{return {...site,...mask(data[id],chain,start,length)}}
  catch(e){return {...site,retained:0,first:null,closest:null,reason:e.message}}
})
const selected=loops.map(x=>x.first).filter(Number.isFinite).sort((a,b)=>a-b)
const m=selected.length
const summary={assignments:assignment.filter(x=>x.pass).length,panels:assignment.length,attempted:loops.length,closed:m,
  firstWithin2A:selected.filter(x=>x<=2).length,medianFirstA:m?(selected[Math.floor((m-1)/2)]+selected[Math.floor(m/2)])/2:null}
console.log(JSON.stringify({version:1,manifest,assignment,loops,summary}))
