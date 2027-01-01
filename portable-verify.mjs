// Offline reproduction. These entry points never open a chart, connect to a
// Scheduler, or overwrite an existing file.
import {readFile,stat,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {change,makeProject,restore} from './project.js'
import {identity,voxels,exampleRegions} from './scaffold-model.js'
import {createLink} from './observation-link.js'
import {candidates} from './reference-map.js'
import {buildPackage,verifyPackage} from './portable-model.js'

export async function syntheticDoc(){
  const doc=makeProject({kind:'sequence',sequence:'ACDEFGH',shape:'helix'})
  change(doc,{action:'mutate',ri:3,letter:'K',rotamer:0})
  doc.options.selected=1
  const ref={version:1,projectId:'00000000-0000-4000-8000-000000000001',observationId:'00000000-0000-4000-8000-000000000002',
    referenceId:'00000000-0000-4000-8000-000000000003',accession:'SYN-1',isoform:'synthetic',sequence:'ACDKFGH',position:2,residue:'C'}
  doc.observation=await createLink(doc,ref,candidates(doc.model,ref)[0])
  doc.sketch={[await identity(doc.model)]:{grid:1,regions:exampleRegions(voxels(doc.model,1)),seed:17}}
  return doc
}
export async function syntheticCheck(){
  return buildPackage(await syntheticDoc(),{source:true,site:true,sketch:true,observation:true})
}
async function load(path){
  if((await stat(path)).size>96000000)throw Error('Checks and projects are limited to 96 MB.')
  return JSON.parse(await readFile(path,'utf8'))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [input,source,extra]=process.argv.slice(2)
    if(!input||extra||input==='--example'&&!source)throw Error('Usage: node portable-verify.mjs --example file.pscheck | file.pscheck [matching.psdesign]')
    const example=input==='--example'
    if(example)await writeFile(source,JSON.stringify(await syntheticCheck()),{flag:'wx'})
    const data=await load(example?source:input)
    const {doc,remapped}=await verifyPackage(data,!example&&source?restore(await load(source)):null)
    console.log(JSON.stringify({verified:true,revision:doc.cursor,atoms:doc.model.atoms.length,coordinates:data.witness.coordinates,
      siteVerified:!!data.witness.site,observationVerified:!!data.observation,remapped,
      archive:data.archive?.reportSha256||null,comparison:data.comparison?.map(a=>a.reportSha256),layouts:data.report?.results.length||0,report:data.report?.sha256||null,package:data.sha256}))
  }catch(error){
    console.error('Check unsuccessful. '+error.message)
    process.exitCode=1
  }
}
