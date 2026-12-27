// Apply the production χ1 editor and torsion packer to each site independently.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parsePDB} from './model.js'
import {chi1Angle,setChi1,packSideChain} from './packing.js'

const sha=data=>createHash('sha256').update(data).digest('hex')
const read=name=>readFileSync(new URL('./independent-study/'+name,import.meta.url))
const raw=read('panel.json')
if(sha(raw)!=='e6c9e150e5e5bb27c114cc88827e14b45d1bebc63de3dc93718321fa1ebea185')
  throw Error('The frozen panel changed.')
const data=JSON.parse(raw)
const entry=data.entries.find(e=>e.code===process.argv[2]&&e.code!==data.ligand.code)
if(!entry)throw Error('Choose a panel structure.')
const pdb=read(entry.code+'.pdb')
if(sha(pdb)!==entry.sha256)throw Error('The reference changed.')
const {chain,sites,perturb_deg}=data.packing
const original=parsePDB(pdb.toString('ascii').split(/\r?\n/)
  .filter(l=>l.startsWith('ATOM  ')&&'ABC'.includes(l[21])).join('\n')+'\nEND\n')
const circle=degrees=>((degrees+180)%360+360)%360-180
const measurements={}
for(const site of sites) {
  try {
    const hits=original.residues.map((r,i)=>[r,i])
      .filter(([r])=>r.chain===chain&&r.number===site&&!r.icode&&!r.hetero)
    if(hits.length!==1)throw Error('Site missing or ambiguous.')
    const [[residue,i]]=hits
    const reference=chi1Angle(original,i)
    if(!Number.isFinite(reference))throw Error('Missing reference χ1.')
    const start=setChi1(original,i,circle(reference+perturb_deg))
    const coarse=packSideChain(start,i,{minimize:false})
    const packed=packSideChain(start,i,{minimize:true})
    if(![packed.chi1,packed.previousChi1,coarse.chi1].every(Number.isFinite))throw Error('Invalid χ1.')
    measurements[site]={residue:residue.name,initial:Math.abs(circle(packed.previousChi1-reference)),
      observed:Math.abs(circle(packed.chi1-reference)),withoutRefinement:Math.abs(circle(coarse.chi1-reference)),
      overlapBefore:packed.before,overlapAfter:packed.after}
  }catch(e){measurements[site]={error:e.message}}
}
process.stdout.write(JSON.stringify({node:process.version,measurements}))
