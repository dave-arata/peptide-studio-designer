const {contextBridge,ipcRenderer} = require('electron')
const call=channel=>(...args)=>ipcRenderer.invoke(channel,...args)
contextBridge.exposeInMainWorld('studio',{
  scheduler:call('scheduler'),connect:call('connect-scheduler'),
  example:call('example'),fetchID:call('fetch-id'),open:call('open'),write:call('write'),
  confirmClose:call('confirm-close'),restore:call('restore'),recover:call('recover'),
  onExit:fn=>ipcRenderer.once('leaving',()=>Promise.resolve().then(fn)
    .then(()=>ipcRenderer.invoke('done',true)).catch(()=>ipcRenderer.invoke('done',false)))
})
