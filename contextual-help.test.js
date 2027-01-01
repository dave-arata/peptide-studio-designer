import test from 'node:test'
import assert from 'node:assert/strict'
import {guideForSurface} from './contextual-help.js'
import {helpForCommand} from './menu-help.js'

test('Workspace, chart, Agent and Scheduler guides describe concrete options',()=>{
  for(const id of [
    'structure','sequence','scene','suiteHeader','playContext','residuePlots','wsCommands','hmPane','hmConfig',
    'queuePane','computeSettings','taskDatabase','taskEditor','taskRepair','campaignEditor','cpPortable',
    'patientDesk','patientDialog','pcImport','pcComplex','pcAntibody','pcTime','recordReview'
  ]){
    const guide=guideForSurface(id)
    assert.ok(guide?.title&&guide.when.length>15,id)
    assert.ok(guide.options.length>=1&&guide.options.every(([option,help])=>option&&help.length>10),id)
  }
  assert.match(JSON.stringify(guideForSurface('structure')),/F2/)
  assert.match(JSON.stringify(guideForSurface('preferencesDialog')),/chain names/i)
  const agent=guideForSurface('hmConfig').options
  assert.ok(agent.some(([,text])=>text.includes('Claude')&&text.includes('Kimi')))
  assert.ok(agent.some(([label,text])=>label==='Reasoning'&&text.includes('default')))
  assert.match(JSON.stringify(helpForCommand('annotate')),/pencil/)
  assert.equal(guideForSurface('constructor'),undefined)
})
test('Review and editing dialogs resolve to the same guides as their menu items',()=>{
  for(const id of [
    'antibodyLibrary','assaySeries','boltzReview','chemAlerts','chemEditor','cifReview','cofoldPilot',
    'combinationReview','comparisonStudio','conformerLab','contextReview','corDialog','dockingAudit',
    'ensemble','evalPlan','pairedReview','featureTrack','fragmentReview','geometryReview','gridReview',
    'evidenceReview','flexReview','inspectionDialog','loopAnalysis','motionStudio','obsDialog',
    'peptideFormats','peptideReview','pharmacophoreBuilder','portableCheck','preferencesDialog','proteinPanel',
    'poseCompare','projectTable','properties3D','reactionReview','recoveryReview','reviewDialog','seriesBrowser',
    'stateReview','suiteRoadmap','templateStudio','variantReview','variationReview'
  ])assert.ok(guideForSurface(id)?.options.length,id)
  assert.equal(guideForSurface('conformerLab'),helpForCommand('conformers'))
  assert.equal(guideForSurface('properties3D'),helpForCommand('properties3d'))
  assert.equal(guideForSurface('preferencesDialog'),helpForCommand('preferences'))
})
