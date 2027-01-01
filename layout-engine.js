import {normalize} from './layout-core.js'
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify(data)))),v=>v.toString(16).padStart(2,'0')).join('')
export async function exportCheck(input,candidates,revision,designer='1.0.0'){
  if(!['0.20.0','0.21.0','0.22.0','0.23.0','0.24.0','0.25.0','0.26.0','0.27.0','0.28.0','0.29.0','0.30.0','0.31.0','0.32.0','0.33.0','0.34.0','0.35.0','0.36.0','0.37.0','0.38.0','0.39.0','0.40.0','0.41.0','0.42.0','1.0.0'].includes(designer))throw Error('Unsupported Designer check version.')
  const data=normalize(input)
  if(!Number.isSafeInteger(revision)||revision<0||!Array.isArray(candidates)||candidates.length<1||candidates.length>12)
    throw Error('Choose a valid revision and generate layouts first.')
  const results=candidates.map(({index,blocks,overlap,score},i)=>{
    if(index!==i+1||!Number.isSafeInteger(blocks)||blocks<1||!Number.isSafeInteger(overlap)||overlap<0||
      !Number.isFinite(score)||score<0||score>1)throw Error('Invalid layout report.')
    return {index,blocks,overlap,score}
  })
  const payload={format:'peptide-studio/design-check/1',designer,revision,inputSha256:await digest(data),
    settings:{grid:data.grid,seed:data.seed},results}
  return {...payload,sha256:await digest(payload)}
}
export async function solve(input,{signal,onProgress}={}){
  const data=normalize(input)
  return new Promise((resolve,reject)=>{
    const aborted=()=>new DOMException('Layout search stopped.','AbortError')
    if(signal?.aborted)return reject(aborted())
    const worker=new Worker(new URL('./layout-worker.js',import.meta.url),{type:'module'})
    const finish=(fn,value)=>{
      signal?.removeEventListener('abort',cancel)
      worker.terminate()
      fn(value)
    }
    const cancel=()=>finish(reject,aborted())
    signal?.addEventListener('abort',cancel,{once:true})
    worker.onerror=()=>finish(reject,new Error('Unable to load the layout worker. Reopen the sketch and try again.'))
    worker.onmessage=({data})=>{
      if(data.error)finish(reject,new Error(data.error))
      else if(data.rows)finish(resolve,data.rows)
      else onProgress?.(data.progress)
    }
    try{worker.postMessage(data)}catch(e){finish(reject,e)}
  })
}
