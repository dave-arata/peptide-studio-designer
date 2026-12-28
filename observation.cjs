// Legacy reference imports and portable receipts share the same allowlisted fields.
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomBytes}=require('node:crypto')

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const label=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/
const digest=/^[a-f0-9]{64}$/
const common=['projectId','observationId','referenceId']
function validate(type,value) {
  const fail=()=>{throw Error('Invalid '+type+' link. Review the saved observation and try again.')}
  const match=(field,pattern)=>typeof value[field]==='string'&&pattern.test(value[field])
  const int=(field,min,max)=>Number.isSafeInteger(value[field])&&value[field]>=min&&value[field]<=max
  if(!['reference','receipt'].includes(type)||value?.version!==1||!common.every(key=>match(key,uuid))||
     new Set(common.map(key=>value[key])).size!==3)fail()
  if(type==='reference'){
    if(Object.keys(value).length!==9||!match('accession',label)||!match('isoform',label)||
       !match('sequence',/^[ACDEFGHIKLMNPQRSTVWY]{2,9999}$/)||!int('position',1,value.sequence.length)||
       value.sequence[value.position-1]!==value.residue)fail()
  }else if(Object.keys(value).length!==11||!match('sequenceHash',digest)||!match('structureHash',digest)||
     !int('revision',0,5000)||!match('chain',/^[A-Za-z0-9]?$/)||!match('icode',/^[A-Za-z0-9]?$/)||
     !int('number',-999,9999)||!match('taskId',/^(?:[a-f0-9]{32})?$/))fail()
  return value
}
const folder=(base,type)=>path.join(base,'Peptide Studio '+(type==='reference'?'Investigator':'Designer'),'links')
async function expire(base,type,now=Date.now()){
  const dir=folder(base,type)
  for(const name of await fs.readdir(dir).catch(()=>[])){
    if(!/^[a-f0-9]{32}\.json$/.test(name))continue
    const file=path.join(dir,name)
    const stat=await fs.lstat(file).catch(()=>null)
    if(stat?.isFile() && now-stat.mtimeMs>300000)await fs.unlink(file).catch(()=>{})
  }
}
async function send(base,type,value,launch,now=Date.now()){
  validate(type,value)
  const id=randomBytes(16).toString('hex')
  const dir=folder(base,type)
  await fs.mkdir(dir,{recursive:true})
  const file=path.join(dir,id+'.json')
  await fs.writeFile(file,JSON.stringify({created:now,value}),{flag:'wx',mode:0o600})
  try{ await launch('--studio-'+type+'='+id) }
  catch(e){ await fs.unlink(file).catch(()=>{});throw e }
}
async function receive(base,type,args,now=Date.now()){
  const key='--studio-'+type+'='
  const id=args.find(arg=>arg.startsWith(key))?.slice(key.length)
  if(!id)return null
  if(!/^[a-f0-9]{32}$/.test(id))throw Error('Invalid transfer identifier.')
  const file=path.join(folder(base,type),id+'.json')
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>12000)throw Error('Invalid transfer file.')
  const data=await fs.readFile(file,'utf8')
  await fs.unlink(file)
  const {created,value}=JSON.parse(data)
  if(!Number.isSafeInteger(created)||Math.abs(now-created)>300000)throw Error('Expired transfer. Send the link again.')
  return validate(type,value)
}
async function saveReceipt(value,choose,write){
  const text=JSON.stringify(validate('receipt',value),null,2)+'\n'
  const choice=await choose({title:'Save observation receipt',defaultPath:'Observation-receipt.json',
    filters:[{name:'Observation receipt (JSON)',extensions:['json']}]})
  if(choice.canceled)return null
  if(path.extname(choice.filePath).toLowerCase()!=='.json')throw Error('Save the receipt as a .json file.')
  await write(choice.filePath,text)
  return {name:path.basename(choice.filePath)}
}
module.exports={send,receive,validate,expire,saveReceipt}
