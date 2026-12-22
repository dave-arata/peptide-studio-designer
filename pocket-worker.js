import {detectPockets,analyzeBox} from './pockets.js'
self.onmessage=({data:{model,center,size,chains}})=>{
  try {
    const result=center?analyzeBox(model,center,size,{chains}):detectPockets(model,{chains})
    self.postMessage({result})
  } catch(e) {self.postMessage({error:e.message})}
}
