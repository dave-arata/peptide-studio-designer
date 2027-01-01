// Same receptor preparation and geometry as Designer. The reference center is never provided.
import {parsePDB} from './model.js'
import {detectPockets} from './pockets.js'
import {readFileSync} from 'node:fs'
const x=JSON.parse(readFileSync(0,'utf8'))
const result={}
for(const [id,text] of Object.entries(x)){
  const model=parsePDB(text)
  result[id]=detectPockets(model).slice(0,5).map(({center,volume,occlusion})=>({center,volume,occlusion}))
}
console.log(JSON.stringify(result))
