import data from './state-positions.json' with {type:'json'}
import {verifyState,canOverlay} from './state-api.js'
import {comparisonLayers} from './pose-overlay.js'

export function overlayProjects(report,code,seed,key){
  verifyState(report)
  if(!canOverlay(report)||data.trialHash!==report.trialHash)throw Error('No matching coordinate archive for this replay.')
  return comparisonLayers(data,report,code,seed,key,'Ligand states')
}
