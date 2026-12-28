import {reviewGrid,replayGrid,maxReportBytes} from './grid-review-model.js'

self.onmessage=async({data:{input,replay}})=>{
  try{
    const progress=grid=>self.postMessage({grid})
    const report=replay?await replayGrid(input,JSON.parse(replay),progress):await reviewGrid(input,progress)
    const text=JSON.stringify(report)
    if(new TextEncoder().encode(text).length>maxReportBytes)throw Error('Use fewer regions to keep the report under 6 MB.')
    self.postMessage({report,text})
  }catch(e){
    self.postMessage({error:e instanceof SyntaxError?'Choose an Easy-Scaffold JSON report.':e.message})
  }
}
