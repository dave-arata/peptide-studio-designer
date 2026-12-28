module.exports=async({win,run,action,waitFor,deliver,capture,wait,assert})=>{
  win.setContentSize(1410,902)
  await action('tab',1)
  await action('select',0)
  await deliver(['--investigator'])
  await waitFor("!!document.querySelector('#pcMap .pm-model .pm-tag')")
  const count=selector=>run('document.querySelectorAll('+JSON.stringify('#pcMap '+selector)+').length')
  assert.equal(await count('.pm-model .pm-dot'),0)
  assert.equal(await count('.pm-model .pm-tag'),4)
  assert.equal(await count('.pm-film .pm-dot'),1)
  await capture('patient-depth')
  const model="document.querySelector('#pcMap .pm-model .pm-image')"
  const click=selector=>run('document.querySelector('+JSON.stringify('#pcMap '+selector)+').click()')
  await click('.pm-through input')
  assert.equal(await count('.pm-model .pm-tag'),0)
  assert.equal(await count('.pm-film .pm-dot'),1)
  await click('.pm-through input')
  const key=code=>run(model+'.dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(code)+',cancelable:true}))')
  const before=await run(model+'.toDataURL()')
  await key('ArrowRight')
  await key('+')
  await wait(250)
  assert.ok(await run(model+'.toDataURL()')!==before)
  await run("(()=>{const depth=document.querySelector('#pcMap .pm-depth input');depth.value=31;depth.dispatchEvent(new Event('input'))})()")
  assert.equal(await count('.pm-film .pm-dot'),0)
  assert.equal(await count('.pm-model .pm-tag'),4)
  await capture('patient-depth-offset')
  await click('.pm-reset')
  win.setContentSize(956,638)
  await capture('patient-depth-small')
  assert.equal(await count('.pm-model .pm-tag'),4)
  // Isolate callback handling from the surrounding chart to stay offline.
  const center=await run(`(async()=>{
    const {createPatientMap}=await import(new URL('./patient-map.js',location.href))
    const el=document.createElement('div')
    el.style='position:fixed;inset:20px auto auto 20px;width:805px;height:451px;z-index:999'
    document.body.append(el)
    const map=createPatientMap(el,{select:id=>el.dataset.picked=id})
    const sites=['First','Second'].map((label,i)=>({id:String(i),label,gene:label,x:.5,y:.5,z:.5}))
    const patient={id:'demo',demo:true,sites}
    map.show(patient,'1')
    const canvas=el.querySelector('.pm-model .pm-image')
    const rect=canvas.getBoundingClientRect()
    window.mapFixture={el,map,patient}
    return {x:Math.round(rect.left+rect.width/2),y:Math.round(rect.top+rect.height/2)}
  })()`)
  assert.match(await run("mapFixture.el.querySelector('.pm-model .pm-tag').textContent"),/Second ×2/)
  for(const type of ['mouseMove','mouseDown','mouseUp']){
    win.webContents.sendInputEvent({type,...center,button:'left',clickCount:1})
    await wait(50)
  }
  assert.equal(await run('mapFixture.el.dataset.picked'),'1')
  const check=await run(`(()=>{
    const {el,map,patient}=mapFixture
    const depth=el.querySelector('.pm-depth input')
    const slice=depth.value
    depth.value=1
    depth.dispatchEvent(new Event('input'))
    map.show(patient,'1',{locate:true})
    const located=slice===depth.value
    el.style.width='396px'
    el.style.height='602px'
    const stacked=el.querySelector('.pm-model').offsetTop>el.querySelector('.pm-film').offsetTop
    map.show({...patient,sites:[]})
    const empty=!el.querySelector('.pm-markers button')&&el.querySelector('.pm-through').hidden
    return {located,stacked,empty}
  })()`)
  assert.deepEqual(check,{located:true,stacked:true,empty:true})
  await run('mapFixture.map.destroy();mapFixture.el.remove();delete window.mapFixture')
  console.log('MAP_DEPTH_OK')
}
