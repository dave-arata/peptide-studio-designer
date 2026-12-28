// Recompute a summary without opening the desktop UI. This never writes a project.
import {readFileSync,statSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {pathToFileURL} from 'node:url'
import {identity,parseScaffold,voxels} from './scaffold-model.js'
import {layouts} from './layout-core.js'
import {exportCheck} from './layout-engine.js'
import {restore} from './project.js'

export async function fromSketch(project,sketch){
  const doc=restore(project)
  const {regions,grid,seed}=parseScaffold(sketch,await identity(doc.model))
  const occupied=Array.from(voxels(doc.model,grid).sites.values(),s=>s.cell)
  return {input:{grid,regions,seed,occupied},revision:doc.cursor}
}
export async function verify({input,revision},expected){
  const actual=await exportCheck(input,layouts(input),revision,expected.designer)
  if(!isDeepStrictEqual(actual,expected))
    throw Error('Mismatch in the input, revision, settings, report or result. Keep the original files together.')
  return actual
}
function read(file,limit){
  if(statSync(file).size>limit)throw Error('File too large for this check.')
  return readFileSync(file,'utf8')
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    let config,expected
    if(!args.length){
      const load=id=>JSON.parse(read(new URL('./examples/scaffold-'+id+'.json',import.meta.url),500000))
      config={input:load('input'),revision:3}
      expected=load('check')
    }else if(args.length===3){
      config=await fromSketch(JSON.parse(read(args[0],96000000)),read(args[1],2000000))
      expected=JSON.parse(read(args[2],500000))
    }else throw Error('Usage: node check-layout.mjs [project.psdesign sketch.psscaffold check.json]')
    const actual=await verify(config,expected)
    console.log('Reproduced '+actual.results.length+' layouts at revision '+actual.revision+' · SHA-256 '+actual.sha256)
  }catch(e){
    console.error('Could not verify layout check. '+e.message)
    process.exitCode=1
  }
}
