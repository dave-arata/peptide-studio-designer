import {proteinReview} from './protein-panel-model.js'

self.onmessage=({data})=>{
  try{
    const {docs,id,cache,scheme}=data
    self.postMessage({report:proteinReview(docs,id,cache,scheme)})
  }catch(e){self.postMessage({error:e.message})}
}
