// The local form snapshot is for planning only. No worker, queue, path probes,
// executable actions, device discovery or launch tokens in this module.
import forms from './campaign-catalog.js'
import {safeImport} from './campaign-drafts.js'
import {references,totals} from './campaign-plan.js'

export const offlineRoot='peptide-studio:plan-only'
export function offlineCatalog(){
  const {types,artifacts}=structuredClone(forms)
  return {types,artifacts,planOnly:true,canColab:false,models:[],recent:[],outputs:[],
    structures:{},repairedModels:{},boltzPreflight:{},
    devices:[{id:'local',name:'Local plan',types:types.map(item=>item.id),gpu:'GPU unverified',auto:false}]}
}

// Run the same dependency/shape checks as a template import. Files, platform,
// available resources and actual task parameters must be checked again at launch.
export function previewOffline(value){
  const plan=safeImport(value,forms.types)
  if(!plan.stages.length)throw Error('Add at least one stage to review.')
  if(plan.reuseRun)throw Error('Reusing a run needs its original Scheduler. Choose Run everything instead to make an independent draft.')
  const [computeHours,storageMB]=totals(plan)
  if(computeHours>plan.computeHours||storageMB>plan.storageMB)throw Error('The stage estimates exceed the campaign budget. Adjust the hours or storage before review.')
  const stages=plan.stages.map(stage=>{
    const spec=forms.types.find(s=>s.id===stage.kind)
    if(!plan.targets.includes(stage.target))throw Error(stage.name+' · Choose an allowed destination.')
    if(stage.target!=='local')throw Error(stage.name+' · Connect Scheduler to check another destination, or edit this stage to use the local computer.')
    for(const id of references(stage,spec)){
      if(!stage.depends.includes(id))throw Error(stage.name+' · Add '+id+' under Wait for before using its output.')
    }
    return {...stage,skipped:stage.condition==='skip'}
  })
  return {computeHours,storageMB,stages,planOnly:true,warnings:[
    'Checked stage order, dependencies, destinations and estimates. Connect Scheduler to verify inputs, software and available hardware before submitting.'
  ]}
}
