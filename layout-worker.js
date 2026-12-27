import {layouts} from './layout-core.js'
self.onmessage=({data})=>{
  try{
    const rows=layouts(data,progress=>self.postMessage({progress}))
    self.postMessage({rows})
  }catch(e){self.postMessage({error:e.message})}
}
