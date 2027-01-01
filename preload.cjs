const {contextBridge,ipcRenderer} = require('electron')
const call=channel=>(...args)=>ipcRenderer.invoke(channel,...args)
const background=location.search==='?agent=1'
const shared={
  pdbArchive:call('pdb-archive'),explorerAdvice:call('explorer-advice'),
  campaignFile:call('campaign-file'),compute:call('compute'),pane:call('pane'),connect:call('connect-scheduler'),
  onPane:fn=>ipcRenderer.on('pane-change',(_,data)=>fn(data))
}
contextBridge.exposeInMainWorld('studio',location.pathname.endsWith('/pane.html')?shared:{
  ...shared,
  ...(background?{
    pane:async action=>action==='status'?'hidden':undefined,
    agentCopy:call('agent-copy'),agentReply:call('agent-reply'),
    onStop:fn=>ipcRenderer.once('agent-stop',fn)
  }:{
    boltzFile:call('boltz-file'),motionFile:call('motion-file'),takePick:call('take-pick'),finishPick:call('finish-pick'),patientCharts:call('patient-charts'),antibodyVault:call('antibody-vault'),takeChart:call('take-chart'),
    campaignPortable:call('campaign-portable'),campaignDashboard:call('campaign-dashboard'),
    agentStart:call('agent-start'),agentStop:call('agent-stop'),
    onProgress:fn=>ipcRenderer.on('agent-progress',(_,msg)=>fn(msg))
  }),
  takeScheduler:call('take-scheduler'),takeHitman:call('take-hitman'),assistant:call('assistant'),takeCampaigns:call('take-campaigns'),cachedProtein:call('cached-protein'),
  takeReference:call('take-reference'),saveReceipt:call('save-receipt'),
  roadmap:call('suite-roadmap'),tour:call('suite-tour'),assayExample:call('assay-example'),takeDraft:call('take-draft'),
  onDraft:fn=>ipcRenderer.on('draft-ready',()=>fn()),
  scheduler:call('scheduler'),
  readScaffold:call('read-scaffold'),evidenceOpen:call('evidence-open'),example:call('example'),fetchID:call('fetch-id'),open:call('open'),write:call('write'),
  confirmClose:call('confirm-close'),restore:call('restore'),recover:call('recover'),
  onExit:fn=>ipcRenderer.once('leaving',()=>Promise.resolve().then(fn)
    .then(()=>ipcRenderer.invoke('done',true)).catch(()=>ipcRenderer.invoke('done',false)))
})
