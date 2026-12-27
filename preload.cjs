const {contextBridge,ipcRenderer} = require('electron')
const call=channel=>(...args)=>ipcRenderer.invoke(channel,...args)
const shared={
  pdbArchive:call('pdb-archive'),
  campaignFile:call('campaign-file'),compute:call('compute'),pane:call('pane'),connect:call('connect-scheduler'),
  onPane:fn=>ipcRenderer.on('pane-change',(_,data)=>fn(data))
}
contextBridge.exposeInMainWorld('studio',location.pathname.endsWith('/pane.html')?shared:{
  ...shared,
  takeHitman:call('take-hitman'),assistant:call('assistant'),takeCampaigns:call('take-campaigns'),cachedProtein:call('cached-protein'),
  takeReference:call('take-reference'),returnReceipt:call('return-receipt'),
  roadmap:call('suite-roadmap'),openInvestigator:call('open-investigator'),takeDraft:call('take-draft'),
  onDraft:fn=>ipcRenderer.on('draft-ready',()=>fn()),
  scheduler:call('scheduler'),
  readScaffold:call('read-scaffold'),evidenceOpen:call('evidence-open'),example:call('example'),fetchID:call('fetch-id'),open:call('open'),write:call('write'),
  confirmClose:call('confirm-close'),restore:call('restore'),recover:call('recover'),
  onExit:fn=>ipcRenderer.once('leaving',()=>Promise.resolve().then(fn)
    .then(()=>ipcRenderer.invoke('done',true)).catch(()=>ipcRenderer.invoke('done',false)))
})
