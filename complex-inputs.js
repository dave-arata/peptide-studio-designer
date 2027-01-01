// Snapshot only the inputs needed for sequence + ligand prediction. Never
// copy the chart, arbitrary SD fields or an inferred PDB bond graph into a job.
import {AA} from './model.js'
import {parseSDF} from './ligand.js'

export const directStudy='Predict complex'
export const rankStudy='Rank saved Vina poses'
export const recommendedPhysics='With potentials'
export function proteinSequence(value){
  const lines=String(value??'').trim().split(/\r?\n/)
  if(lines[0].startsWith('>'))lines.shift()
  if(lines.some(line=>line.trim().startsWith('>')))throw Error('Paste one protein sequence at a time.')
  const sequence=lines.join('').replace(/\s/g,'').toUpperCase()
  if(!/^[ACDEFGHIKLMNPQRSTVWY]{4,5000}$/.test(sequence))
    throw Error('Enter 4–5,000 standard amino acids using one-letter codes.')
  return sequence
}

function inputChain(chain,sites){
  const sequence=sites.map(r=>r.letter||'?').join('')
  const label=(chain?'Chain '+chain:'Blank chain')+' · '+sites.length+' residues'
  let error='',warning=''
  if(sites.some(r=>AA[r.letter]!==r.name||r.stereo==='D'))error='This chain includes unsupported or modified residues. Supply a standard sequence.'
  else if(sites.some(r=>r.segment!==sites[0].segment))error='This chain contains separate segments. Paste the intended sequence.'
  else if(!/^[A-Za-z0-9]?$/.test(chain))error='This chain identifier is unsupported. Paste the sequence.'
  else{
    try{proteinSequence(sequence)}catch(e){error=e.message}
    if(sites.some((r,i)=>i&&r.number-sites[i-1].number>1))
      warning='Residue numbering has gaps. Only observed residues are included. Supply the full sequence if needed.'
  }
  return {chain,sequence,label,error,warning}
}

export function workspaceInputs(project){
  const model=project?.model,groups=new Map(),ligands=[]
  const selected=project?.options?.selected
  const picked=model?.residues[selected]
  let preferredLigand=null,unverified=0
  function offer(mol,label,isSelected){
    try{
      const records=parseSDF(mol),record=records[0]
      if(records.length!==1||record.approximate||record.heavyAtoms<2||record.heavyAtoms>256)return false
      if(isSelected)preferredLigand=ligands.length
      ligands.push({molBlock:record.mol,label:label+' · '+record.heavyAtoms+' heavy atoms'})
      return true
    }catch{return false}
  }
  if(!project?.preview){
    model?.residues.forEach((r,i)=>{
      if(!r.hetero){
        if(!groups.has(r.chain))groups.set(r.chain,[])
        groups.get(r.chain).push(r)
      }else if(r.ligand?.mol){
        if(!offer(r.ligand.mol,(r.ligand.name||r.name)+' · '+(r.chain||'–')+' '+r.number+(r.icode||''),i===selected))unverified++
      }else if(!['HOH','WAT','DOD'].includes(r.name)&&r.atoms?.length>=2)unverified++
    })
    for(const r of project?.docking?.library||[]){
      const label=r.mol?.split(/\r?\n/,1)[0]?.trim()||'Ligand'
      if(!offer(r.mol,'Library · '+label.slice(0,70),false))unverified++
    }
  }
  const chains=Array.from(groups,([c,sites])=>inputChain(c,sites))
  let preferredChain=chains.findIndex(c=>!picked?.hetero&&c.chain===picked?.chain)
  if(preferredChain<0)preferredChain=chains.findIndex(c=>!c.error)
  if(preferredChain<0)preferredChain=chains.length?0:null
  if(preferredLigand==null&&!unverified&&ligands.length===1)preferredLigand=0
  return {chains,ligands,preferredChain,preferredLigand,unverified}
}
export function defaultDirectTask(project){
  const {chains,ligands,preferredChain,preferredLigand}=workspaceInputs(project)
  const protein=chains[preferredChain],ligand=ligands[preferredLigand]
  const p={study:directStudy,platform:'CPU',physics:recommendedPhysics,seed:149,samples:1}
  if(protein&&!protein.error)Object.assign(p,{sequence:protein.sequence,chain:protein.chain})
  if(ligand)p.molBlock=ligand.molBlock
  return p
}
