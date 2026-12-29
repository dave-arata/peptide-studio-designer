import data from './context-positions.json' with {type:'json'}
import {verifyContext,canOverlay} from './context-api.js'
import {makeProject} from './project.js'
import {addresses,readLayers} from './scene-layers.js'

function ligand(record,xyz,code,first){
  const serial=i=>String(first+i).padStart(5)
  const lines=xyz.map((pt,i)=>{
    const name=record.names[i].padEnd(4)
    return 'HETATM'+serial(i)+' '+name+' '+code+' Z   1    '+
      pt.map(x=>x.toFixed(3).padStart(8)).join('')+'  1.00  0.00          '+record.elements[i].toUpperCase().padStart(2)
  })
  for(const [i,j] of record.bonds)lines.push('CONECT'+serial(i)+serial(j))
  return lines.join('\n')+'\nEND\n'
}

// The answer is a separate ligand-only scene entry. Never add overlapping atoms
// to the receptor, a docking selection, a measurement or the original document.
export function overlayProjects(report,code,seed,key){
  verifyContext(report)
  if(!canOverlay(report)||data.trialHash!==report.trialHash)throw Error('No matching coordinate archive for this replay.')
  const row=report.rows.find(r=>r.code===code)
  const attempt=row?.attempts.find(t=>t.seed===seed)
  const pose=attempt&&Object.values(attempt.searches).flatMap(s=>s.poses).find(x=>x.key===key)
  if(!pose)throw Error('Select an available pose in this report.')
  const record=data.coords[code],positions=record.poses[seed][key]
  let pdb=pose.origin==='alternate'?record.alt:record.pdb
  if(pose.origin==='single')pdb=pdb.split('\n').filter(l=>l[21]==='A').join('\n')+'\n'
  const [apo,ccd,alt]=row.inputs,receptor=pose.origin==='alternate'?alt:apo
  const first=1+Math.max(...pdb.trimEnd().split('\n').map(l=>+l.slice(6,11)))
  const strain=Math.sqrt(positions.reduce((s,p,i)=>s+p.reduce((a,v,j)=>a+(v-record.truth[i][j])**2,0),0)/row.atoms)
  if(Math.abs(strain-pose.named)>.00001)throw Error('The pose coordinates do not match this result.')
  const reference=makeProject({kind:'pdb',text:ligand(record,record.truth,ccd,1)},{
    name:code+' · '+ccd+' experimental',source:code+' ligand aligned by receptor Cα to '+apo,
    description:'Experimental heavy atom coordinates in the receptor frame. Display bonds only.'})
  const project=makeProject({kind:'pdb',text:pdb+ligand(record,positions,ccd,first)},{
    name:receptor+' · '+ccd+' · '+seed+' · '+key,
    source:'Receptor study · '+code+' · '+pose.symmetry.toFixed(3)+' Å symmetry RMSD',
    description:'Predicted ligand in orange. Experimental ligand in blue on its own layer. Display only.'})
  const ri=project.model.residues.length-1
  const site=project.model.residues[ri]
  if(!site.hetero||site.atoms.length!==row.atoms||reference.model.atoms.length!==row.atoms)
    throw Error('Incomplete comparison coordinates.')
  project.options.selected=ri
  project.options.style='cartoon'
  project.layers=readLayers({version:1,
    entries:[{entryId:reference.entryId,name:reference.name,style:'sticks',color:'#176ccb'}],
    sets:[{id:'prediction',name:'Predicted '+ccd,atoms:addresses(project.model,site.atoms),style:'sticks',color:'#dc7912'}]})
  return {project,reference}
}
