const path=require('node:path')
const fs=require('node:fs/promises')

// Only accept a random transfer ID. Case metadata and file paths never enter a project.
async function readDraft(base,args,now=Date.now()) {
  const id=args.find(a=>/^--investigator-draft=[0-9a-f]{32}$/.test(a))?.split('=')[1]
  if (!id)return null
  const file=path.join(base,'Peptide Studio Investigator','outbox',id+'.json')
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.size>512||stat.isSymbolicLink())throw Error('Invalid Investigator draft.')
  const record=JSON.parse(await fs.readFile(file,'utf8'))
  if(record?.version!==1||typeof record.sequence!=='string'||!/^[ACDEFGHIKLMNPQRSTVWY]{2,200}$/.test(record.sequence)||
     !Number.isSafeInteger(record.created)||Math.abs(now-record.created)>300000)
    throw Error('Invalid or expired Investigator draft. Send it again.')
  await fs.unlink(file)
  return record.sequence
}

module.exports={readDraft}
