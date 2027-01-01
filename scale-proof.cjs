// Run only with --proof, PEPTIDE_STUDIO_OFFLINE=1, and a fresh profile per size.
// A hidden desktop benchmark of the same PDB open and orbit renderer as the app.
const {app}=require('electron')
const os=require('node:os')
async function input(size){
  const {buildPeptide,toPDB}=await import('./model.js')
  const helix=buildPeptide('A'.repeat(199)+'G'),short=buildPeptide('A'.repeat(198)+'GG')
  const m={atoms:[],residues:[],header:[],conect:[],title:'Synthetic scale fixture'}
  const width=size===10000?5:10,count=size===10000?10:100
  for(let i=0;i<count;i++){
    const chain=String.fromCharCode(65+Math.floor(i/5))
    const block=i===99?short:helix
    const base=m.residues.length
    for(const r of block.residues)m.residues.push({...r,chain,segment:i,number:r.number+(i%5)*200})
    for(const a of block.atoms)m.atoms.push({...a,serial:m.atoms.length+1,ri:base+a.ri,
      x:a.x+24*(i%width),y:a.y+24*Math.floor(i/width)})
  }
  if(m.atoms.length!==size)throw Error('Wrong fixture size')
  return toPDB(m)
}
module.exports=async ({win,run,wait,assert})=>{
  assert.equal(process.env.PEPTIDE_STUDIO_OFFLINE,'1')
  win.webContents.session.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*','ws://*/*','wss://*/*']},(_,cb)=>cb({cancel:true}))
  const size=process.argv.includes('--scale37-10k')?10000:99999
  win.setContentSize(1366,768)
  await wait(450)
  const pid=win.webContents.getOSProcessId()
  const memory=()=>{
    const m=app.getAppMetrics().find(p=>p.pid===pid).memory
    return {rendererMiB:m.workingSetSize/1024,peakRendererMiB:m.peakWorkingSetSize/1024}
  }
  const baseline=memory()
  const text=await input(size)
  await run('window.scaleInput='+JSON.stringify({text,name:'Test '+size,ext:'.pdb'})+';true')
  const prepared=memory()
  const result=await run(`(async()=>{
    const v=proof.view,gl=v.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    // Hidden windows can throttle requestAnimationFrame to 1 Hz. Drive each
    // orbit step directly, then wait for a resolved GPU pixel before continuing.
    const pixel=new Uint8Array(4)
    const flush=()=>gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    const channel=new MessageChannel()
    const frame=()=>new Promise(resolve=>{
      channel.port1.onmessage=()=>resolve()
      channel.port2.postMessage(1)
    })
    const renderer=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)
    const start=performance.now()
    await proof.opened(window.scaleInput)
    const loaded=performance.now()
    await frame()
    v.render()
    flush()
    const ready=performance.now()
    const turn=async()=>{
      await frame()
      v.yaw+=0.012
      v.reposition()
      v.render()
      flush()
    }
    for(let i=0;i<12;i++)await turn()
    gl.finish()
    const begin=performance.now()
    let frames=0
    do{
      await turn()
      frames++
    }while(performance.now()-begin<5000)
    gl.finish()
    const duration=performance.now()-begin
    channel.port1.close()
    channel.port2.close()
    // Verify that rotation produced a real image outside the timed section.
    v.render()
    const rgba=new Uint8Array(4*v.canvas.width*v.canvas.height)
    gl.readPixels(0,0,v.canvas.width,v.canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
    const error=gl.getError()
    let contrasting=0
    for(let i=0;i<rgba.length;i+=4){
      if(Math.abs(rgba[i]-rgba[0])+Math.abs(rgba[i+1]-rgba[1])+Math.abs(rgba[i+2]-rgba[2])>45)contrasting++
    }
    const {atoms,residues}=proof.current().model
    return {renderer,error,contrasting,atoms:atoms.length,residues:residues.length,style:v.options.style,
      canvas:[v.canvas.width,v.canvas.height],deviceScale:window.devicePixelRatio,
      openMs:loaded-start,firstRenderedMs:ready-start,
      frames,duration,fps:1000*frames/duration,triangles:v.renderer.info.render.triangles,
      calls:v.renderer.info.render.calls,lost:gl.isContextLost()}
  })()`)
  assert.equal(result.atoms,size)
  assert.equal(result.style,'cartoon')
  assert.equal(result.error,0)
  assert.ok(result.contrasting>1000,'Visible geometry expected on the final frame')
  assert.ok(result.frames>0&&result.triangles>0&&!result.lost)
  console.log('SCALE37 '+JSON.stringify({platform:os.version(),build:os.release(),cpu:os.cpus()[0].model,
    memoryGiB:os.totalmem()/2**30,electron:process.versions.electron,studio:app.getVersion(),
    baseline,prepared,...result,...memory()}))
}
