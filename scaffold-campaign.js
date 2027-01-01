import {AA,toPDB} from './model.js'
import {parseScaffold,serializeScaffold,identity} from './scaffold-model.js'
import {normalizeProperties} from './entry-properties.js'
import {makeProject} from './project.js'

// Only geometry and defined layout fields travel with a campaign input.
// Investigator observations, model headers and arbitrary project notes stay local.
const marker='REMARK 950 PSK1 '
const keys=['Scaffold reference SHA256','Scaffold reference revision','Scaffold layout','Scaffold grid (Å)','Scaffold seed',
  'Required regions met','Optional regions met','Unmatched regions','Route cells in reference','Draft sequence','Layout RMS (Å)']
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const encode=s=>btoa(Array.from(new TextEncoder().encode(s),b=>String.fromCharCode(b)).join(''))
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('')
function fields(source){
  const p=normalizeProperties(Object.fromEntries(keys.filter(k=>Object.hasOwn(source,k)).map(k=>[k,source[k]])))
  check(hex(p['Scaffold reference SHA256'])&&/^[ACDEFGHIKLMNPQRSTVWY]{1,500}$/.test(p['Draft sequence']||''),'Missing scaffold identity or source sequence.')
  for(const k of ['Scaffold reference revision','Scaffold layout','Scaffold seed','Route cells in reference'])
    if(k in p)check(Number.isSafeInteger(p[k])&&p[k]>=0,'Invalid layout field '+k)
  for(const k of ['Scaffold grid (Å)','Layout RMS (Å)'])if(k in p)check(Number.isFinite(p[k])&&p[k]>=0,'Invalid geometric value.')
  for(const k of ['Required regions met','Optional regions met','Unmatched regions'])
    if(k in p)check(/^(?:None|[\d ,/]{1,500})$/.test(p[k]),'Invalid region counts.')
  p['Scaffold evidence']='Original layout only. No folding, binding or sampling results.'
  return p
}
function verifySequence(model,sequence){
  check(model.residues.length===sequence.length&&model.residues.every((r,i)=>!r.hetero&&AA[sequence[i]]===r.name),
    'Original peptide sequence and stored draft disagree.')
}
export function isSketchInput(text){return text.startsWith(marker)}
export async function inspectionInput(doc){
  const model=doc.model,cursor=doc.cursor,p=fields(doc.properties||{}),key=p['Scaffold reference SHA256']
  const source=doc.sketch?.[key]
  check(source&&doc.original?.model&&!doc.preview,'Review the scaffold draft first.')
  const original=await identity(doc.original.model)
  check(!doc.properties['Scaffold peptide SHA256']||doc.properties['Scaffold peptide SHA256']===original,'The saved peptide identity changed.')
  check(await identity(model)===original,'This inspection uses the original draft. Return to its initial geometry before adding it to Campaigns.')
  verifySequence(model,p['Draft sequence'])
  const sketch=parseScaffold(serializeScaffold(source,key),key)
  const pdb=toPDB(model).split('\n').filter(s=>/^(?:ATOM  |TER$|END$|CONECT)/.test(s)).join('\n')+'\n'
  check(await identity(makeProject({kind:'pdb',text:pdb}).model)===original,'PDB conversion changed the geometry. Inspect the original PDB draft.')
  const body=encode(JSON.stringify({properties:p,sketch,original,revision:cursor}))
  const sum=await digest(body+'\n'+pdb)
  check(doc.model===model&&cursor===doc.cursor&&!doc.preview&&doc.sketch?.[key]===source,'The draft changed. Review it again.')
  const text=[sum,...body.match(/.{1,60}/g)].map(s=>marker+s+'\n').join('')+pdb
  check(text.length<=1000000,'Sketch exceeds the local campaign input limit.')
  return {pdb:text,positions:[...new Set(model.residues.map(r=>r.number))].slice(0,32).join(','),revision:cursor}
}
export async function reopenInspection(text,name='Scaffold inspection'){
  check(isSketchInput(text)&&text.length<=1000000,'Invalid scaffold input.')
  const lines=text.replace(/\r\n/g,'\n').split('\n'),n=lines.findIndex(s=>!s.startsWith(marker))
  check(n>=2&&n<=2000,'Missing sketch records.')
  const [sum,...chunks]=lines.slice(0,n).map(s=>s.slice(marker.length).trim())
  const body=chunks.join(''),pdb=lines.slice(n).join('\n')
  check(hex(sum)&&await digest(body+'\n'+pdb)===sum,'Sketch or coordinate checksum failed. Reopen the original campaign input.')
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(body),x=>x.charCodeAt(0))))
  const properties=fields(data.properties),key=properties['Scaffold reference SHA256']
  const sketch=parseScaffold(serializeScaffold(data.sketch,key),key)
  const doc=makeProject({kind:'pdb',text:pdb},{name,properties,source:'Easy-Scaffold · inspection input'})
  verifySequence(doc.model,properties['Draft sequence'])
  check(await identity(doc.model)===data.original,'Peptide coordinates differ from the recorded draft.')
  doc.properties['Scaffold peptide SHA256']=data.original
  doc.sketch={[key]:sketch}
  doc.options.style='sticks'
  return doc
}
