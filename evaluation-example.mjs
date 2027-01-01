import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {entry,freezePlan,keyFor,paired,audit} from './evaluation-plan.js'
import {saveAudit} from './evaluation-replay.js'

// No real model, assay, Scheduler database or network. Exercise the production
// plan and first-attempt scorer, including its untrusted error messages.
export const sha=text=>createHash('sha256').update(text,'utf8').digest('hex')
export const job=n=>sha('job'+n).slice(0,32)
const privateNote='worker exception at C:\\private-fixture\\input-42.sdf'
export async function synthetic(){
  const rows=['dev','border','absentArm','badArm','missing','changed','retry'].map((code,i)=>
    entry({code,role:i?'Held out':'Development',family:'F'+i,series:'S'+i,
      training:i===2?'Possible':'Unknown',reason:i===2?'Synthetic training overlap check':''},
    {input:sha('i'+i),sequence:sha('s'+i),ligand:sha('l'+i),scaffold:sha('c'+i),
      proteinRef:sha('p'+i),ligandRef:sha('r'+i),release:'1.0',weights:sha('w'),runner:sha('run'),rdkit:'1.2.3'}))
  rows.push(entry({code:'excluded',role:'Excluded',reason:'Invalid ligand'}))
  const plan=await freezePlan({scope:'Synthetic examples only · Cutoff, missing measurements and retry handling',rows,seed:149,platform:'CPU'},1750000000000)
  const attempt=(n,id=n,state='Complete')=>({key:keyFor(plan,plan.protocol.rows[n]),id:job(id),state,
    created:plan.protocol.created/1000+id,message:privateNote})
  // The later completion arrives first in the array. Its successful geometry
  // must never replace the earlier failed attempt, even in a reopened file.
  const jobs=[attempt(6,7),attempt(3),attempt(1),attempt(2),attempt(5),attempt(6,6,'Failed')]
  const reads=[]
  const report=await audit(plan,async({id})=>{
    if(!id)return {jobs}
    reads.push(id)
    if(id===job(5))throw Error(privateNote)
    const {key}=jobs.find(j=>j.id===id)
    const k=plan.protocol.rows.find(row=>row.key?.input===key.split('.')[2]).key
    const referenceInputs={proteinSha256:k.proteinRef,ligandSha256:k.ligandRef}
    const model=(tag,rmsd)=>({tag,sha256:sha(id+tag),units:'angstrom',clashes:1,
      reference:{alignment:'All receptor Cα',cutoff:2,rmsd,recovered:rmsd<=2,
        fit:0.4,contacts:9,retained:5,transferClashes:0}})
    const models={plain:model('complex_plain',id===job(1)?2.00001:1.8),potentials:model('complex_potentials',2)}
    if(id===job(2))delete models.potentials
    if(id===job(3))models.plain.reference.retained=90
    return {id,sha256:sha(id+'report'),report:{study:'Predict complex',engine:'Boltz-2',platform:'CPU',
      seed:149,samples:1,arms:['plain','potentials'],physics:paired,planKey:key,elapsedSeconds:33.75,
      resources:{potentials:{seconds:15.25,peakRSSBytes:1024}},alignment:'Single sequence, no MSA or templates',
      release:k.release,expectedWeightsSha256:k.weights,runnerSha256:k.runner,referenceInputs,
      issues:{complex_potentials:privateNote},records:{complex_plain:sha(id+'complex_plain'),complex_potentials:sha(id+'complex_potentials')},
      direct:{sequence:'PRIVATESEQUENCE',smiles:'CCO',rdkit:k.rdkit,sequenceSha256:k.sequence,
        smilesSha256:k.ligand,scaffoldSha256:k.scaffold,referenceInputs,models}}}
  })
  assert.deepEqual(reads,[1,2,3,5].map(job))
  return {plan,report,text:await saveAudit(plan,report)}
}

if(process.argv.includes('--write-example')){
  const {text}=await synthetic()
  await writeFile(new URL('./examples/paired-review.psaudit',import.meta.url),text,'utf8')
}
