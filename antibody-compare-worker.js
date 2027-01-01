import {compareAntibodies} from './antibody-comparison.js'
self.onmessage=({data})=>{
  try{self.postMessage({report:compareAntibodies(...data)})}
  catch(e){self.postMessage({error:e.message||'Could not read these antibody references.'})}
}
