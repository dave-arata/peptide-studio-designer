const path=require('node:path')
const fs=require('node:fs/promises')
const {spawn}=require('node:child_process')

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

async function openInvestigator(receipt) {
  let exe
  for(const version of receipt?['0.7.0','0.6.0','0.5.0','0.4.0']:['0.7.0','0.6.0','0.5.0','0.4.0','0.3.0','0.2.0']){
    const candidate=path.join(process.env.LOCALAPPDATA,'Programs','Peptide Studio Investigator',version,'Peptide Studio - Investigator.exe')
    if(await fs.access(candidate).then(()=>true,()=>false)){exe=candidate;break}
  }
  if(!exe)throw Error('Install Peptide Studio Investigator on this computer first.')
  const launch=arg=>new Promise((resolve,reject)=>{
    const child=spawn(exe,arg?[arg]:[],{cwd:path.dirname(exe),detached:true,stdio:'ignore',windowsHide:true})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref();resolve()})
  })
  if(receipt)return require('./observation.cjs').send(receipt.base,'receipt',receipt.value,launch)
  await launch()
}
module.exports={readDraft,openInvestigator}
