import data from './context-positions.json' with {type:'json'}
import {verifyContext,canOverlay} from './context-api.js'
import {comparisonLayers} from './pose-overlay.js'

export function overlayProjects(report,code,seed,key){
  verifyContext(report)
  if(!canOverlay(report)||data.trialHash!==report.trialHash)throw Error('No matching coordinate archive for this replay.')
  return comparisonLayers(data,report,code,seed,key,'Receptor study')
}
