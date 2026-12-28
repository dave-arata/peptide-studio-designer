import {correspondence,reopenCorrespondence} from './correspondence-model.js'

self.onmessage=async({data:{docs,referenceId,options,saved}})=>{
  try{
    const result=saved?await reopenCorrespondence(docs,saved):await correspondence(docs,referenceId,options)
    self.postMessage({result})
  }catch(error){self.postMessage({error:error.message})}
}
