import {analyzeVariants} from './variant-review-model.js'
self.onmessage=({data})=>{
  try{self.postMessage({report:analyzeVariants(data)})}
  catch(e){self.postMessage({error:e.message})}
}
