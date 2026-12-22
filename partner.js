import {Viewport} from './viewport.js'
import {rolesForDocking,coordinates,siteID,siteList,partnerPDB,combinePartners,partnerCSV} from './partner-model.js'
import {selectedSites} from './bookmarks.js'
import {csv} from './reports.js'

const el=(tag,text,cls='')=>{const b=document.createElement(tag);b.className=cls;b.textContent=text;return b}
const fmt=(n,digits=2)=>Number.isFinite(n)?n.toFixed(digits):'—'
const pct=n=>Number.isFinite(n)?fmt(n*100,1)+'%':'—'
const chainID=c=>c||'-'
export function partner({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel}) {
  const original=doc.model,io=window.studio,defaults=rolesForDocking(doc)
  const choices=api.references().filter(ref=>ref.label.startsWith('Tab '))
  body.innerHTML='<section class="dkStage">'+
    '<div class="dkViewport" id="ptCanvas"></div>'+
    '<div class="dkViewBar"><select id="ptStyle" aria-label="Representation"><option value="cartoon">Cartoon</option><option value="backbone">Backbone</option><option value="sticks">Sticks</option></select>'+
    '<button id="ptFit">Fit</button><label id="ptRef" hidden><input id="ptGhost" type="checkbox" checked> Overlay input</label><button id="ptPNG">Save PNG</button></div>'+
    '<div id="ptInfo" role="status"></div></section>'+
    '<section class="dkForms"><div id="ptTabs"><button id="ptSetup">Partners</button><button id="ptHistory">Poses</button></div>'+
    '<div id="ptScroll"><div id="ptForm">'+
    '<div class="dkRow"><label>Partner type<select id="ptKind"><option value="antibody">Antibody–antigen</option><option value="protein">Protein–protein</option><option value="peptide">Peptide–protein</option></select></label>'+
    '<label>Search<select id="ptMode"><option value="local">Local refinement</option><option value="guided">Site-guided docking</option><option value="recovery">Perturbation recovery</option></select></label></div>'+
    '<p id="ptMethod" class="dkHint"></p>'+
    '<details id="ptMerge"><summary>Combine two open tabs</summary><p class="dkHint">Create a new heavy-atom protein model in the original coordinate frames. Duplicate chain letters are reassigned. Heterogens and annotations are omitted. Use site-guided docking if the inputs are unaligned.</p>'+
    '<div class="dkRow"><select id="ptOther" aria-label="Moving tab"></select><button id="ptJoin" class="outline">Combine</button></div></details>'+
    '<div id="ptGroups"></div><div class="dkRow">'+
    '<label>Fixed sites<input id="ptFixed" placeholder="Chain:position"></label><label>Moving sites<input id="ptMobile" placeholder="Chain:position"></label></div>'+
    '<div class="dkRow"><button id="ptSelection" class="outline">Use selection</button><button id="ptClear">Clear sites</button></div>'+
    '<p class="dkHint">Click a residue in the model to toggle it. Enter multiple sites separated by commas.</p>'+
    '<details><summary>Distance restraints</summary><label>Fixed site, moving site and upper bound in Å<input id="ptRestraints" placeholder="H:100 Y:24 6, L:32 Y:22 8"></label>'+
    '<p class="dkHint">Soft limits on nearest heavy-atom distances. Check violations in Poses.</p></details>'+
    '<div class="dkRow"><label>Samples<input id="ptSamples" type="number" min="16" max="4096" value="128"></label>'+
    '<label>Keep poses<input id="ptModes" type="number" min="1" max="20" value="5"></label>'+
    '<label>Seed<input id="ptSeed" type="number" min="1" max="2147483647" value="123"></label></div>'+
    '<label>Compute source<select id="ptDevice"></select></label>'+
    '<p class="dkHint" id="ptScope"></p></div>'+
    '<div id="ptReview" hidden><div class="dkRow"><select id="ptJobs" aria-label="Search history"></select><button id="ptRefresh">Refresh</button></div>'+
    '<p id="ptState" role="status" class="dkHint"></p><div class="dkRow"><button id="ptQueue">Show in Scheduler</button><button id="ptReuse">Reuse settings</button></div>'+
    '<div id="ptResults" hidden><div id="ptTable"></div><p id="ptCaution" class="dkWarn"></p>'+
    '<p class="dkHint">Higher fit scores favor the modeled contact geometry. Cα RMSD measures movement of the moving partner in the fixed frame. Retained is the fraction of input contacts recovered. Clashes count heavy-atom pairs under 2.2 Å.</p>'+
    '<div class="dkRow"><button class="outline" id="ptScores">Scores CSV</button><button id="ptContacts">Contacts CSV</button><button id="ptPDB">Pose PDB</button></div>'+
    '<div id="ptPairs"></div></div></div></div></section>'
  actions.innerHTML='<button id="ptConnect">Connect Scheduler…</button><button id="ptSubmit" class="primary" disabled>Queue held search</button><button id="ptOpen" class="primary" hidden>Open pose in new tab</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#pt'+id)
  let view,result=null,current=null,poses=false,seq=0,timer,jobs=[],shown=original
  const guarded=fn=>async(...args)=>{try{clearError();await fn(...args)}catch(e){if(dialog.open)fail(e.message)}}
  const on=(id,fn,event='onclick')=>get(id)[event]=guarded(fn)
  get('Kind').value=defaults.kind
  const source=doc.partnerGroups
  if(source)get('Mode').value='guided'
  const chains=defaults.groups.map(({chain,role,group})=>{
    const row=el('label','Chain '+(chain||'–')+' · '+role)
    const select=el('select','')
    select.add(new Option('Fixed','fixed'));select.add(new Option('Moving','mobile'));select.add(new Option('Exclude','omit'))
    select.value=source?source[0].includes(chain)?'fixed':'mobile':group
    select.onchange=guarded(()=>draw(true))
    row.append(select);get('Groups').append(row)
    return {chain,select}
  })
  const group=name=>chains.filter(c=>c.select.value===name).map(c=>c.chain)
  const both=()=>({fixed:group('fixed'),mobile:group('mobile')})
  const groupText=a=>a.map(chainID).join(', ')||'none'
  const settings=()=>({kind:get('Kind').value,mode:get('Mode').value,fixed:group('fixed').map(chainID).join(','),
    mobile:group('mobile').map(chainID).join(','),fixedSites:get('Fixed').value,mobileSites:get('Mobile').value,
    samples:get('Samples').valueAsNumber,modes:get('Modes').valueAsNumber,seed:get('Seed').valueAsNumber,
    restraints:get('Restraints').value})
  function draw(fit=false){
    const s=poses&&result?result.settings:both()
    const ids=new Set([...s.fixed,...s.mobile])
    const isolate=original.residues.flatMap((r,i)=>!r.hetero&&ids.has(r.chain)?[i]:[])
    const marked=new Set(poses?[]:siteList(get('Fixed').value+' '+get('Mobile').value))
    const highlight=original.residues.flatMap((r,i)=>!r.hetero&&marked.has(siteID(r))?[i]:[])
    const opts={selected:-1,highlight,isolate,style:get('Style').value,color:'chain',water:false,ligands:false,
      trajectory:true,ghost:poses&&current&&get('Ghost').checked?original:null}
    if(view.model!==shown){
      const camera=view.model&&!fit?view.getCamera():null
      view.setModel(shown,opts)
      if(camera)view.setCamera(camera)
    }else view.update(opts)
    if(fit)view.fit()
    get('Info').textContent='Fixed '+groupText(s.fixed)+'   /   Moving '+groupText(s.mobile)+
      (current?'   /   '+(current.rank?'Pose '+current.rank:'Start')+' · '+current.contacts+' contacts · '+current.clashes+(current.clashes===1?' clash':' clashes'):'')
    const valid=s.fixed.length>0&&s.mobile.length>0
    get('Scope').textContent=valid?'Only selected protein chains and heavy atoms are used. Each group stays rigid. Pausing restarts the same seeded search.':'Choose at least one fixed and one moving chain. For separate structures, combine two tabs first.'
    get('Submit').disabled=!valid||!get('Device').value
    get('Method').textContent={local:'Refine the input orientation with small rotations and translations.',guided:'Select a surface patch on each partner to guide the search. This can start from separate models.',recovery:'Test a known complex by perturbing the input pose and measuring how closely it is recovered.'}[get('Mode').value]
  }
  function pick(i,toggle=true) {
    const r=original.residues[i]
    if(!r||r.hetero)return
    if(poses){view.update({selected:i});return}
    const field=group('fixed').includes(r.chain)?get('Fixed'):group('mobile').includes(r.chain)?get('Mobile'):null
    if(!field)return
    const sites=new Set(siteList(field.value)),key=siteID(r)
    if(toggle&&sites.has(key))sites.delete(key)
    else sites.add(key)
    field.value=[...sites].join(', ')
  }
  choices.forEach((c,i)=>get('Other').add(new Option(c.label,String(i))))
  get('Merge').open=chains.length<2
  if(!choices.length){get('Other').add(new Option('Open a second tab first',''));get('Join').disabled=true}
  on('Join',()=>apply('Combining proteins…',()=>{
    const {pdb,groups}=combinePartners(original,choices[+get('Other').value].model)
    api.openComplex(pdb,doc.name+' · partners','Docking input · heavy atoms',groups)
    setTimeout(()=>api.showTool('partner'),0)
  }))
  on('Selection',()=>{selectedSites(doc.options).forEach(i=>pick(i,false));draw()})
  on('Clear',()=>{get('Fixed').value=get('Mobile').value='';draw()})
  for(const id of ['Fixed','Mobile','Kind','Mode','Style','Ghost'])on(id,()=>draw(),'onchange')
  on('Fit',()=>view.fit())
  const save=(type,label,data)=>io.write(type,doc.name+' '+label,data,null)
  on('PNG',()=>save('png','partners',view.snapshot()))

  function table(id,header,rows,active=-1,fn=null) {
    const sheet=el('table',''),head=el('tr','')
    for(const label of header)head.append(el('th',label))
    sheet.append(head)
    rows.forEach((items,i)=>{
      const tr=el('tr','',i===active?'chosen':'')
      for(const [j,value] of items.entries()){
        const td=el('td','')
        if(j===0&&fn){
          const b=el('button',value);b.onclick=guarded(()=>fn(i));td.append(b)
          tr.onclick=e=>{if(!e.target.closest('button'))b.click()}
        }else td.textContent=value
        tr.append(td)
      }
      sheet.append(tr)
    })
    get(id).replaceChildren(sheet)
  }
  function show(index,fit=false){
    const r=result.result,rows=[r.start,...r.poses]
    const pose=rows[index]
    shown=coordinates(original,result.settings,pose)
    current=pose
    table('Table',['Pose','Fit','Cα Å','Retained','Clashes'],rows.map((p,i)=>[i?String(p.rank):'Start',fmt(p.score,1),fmt(p.rmsd),pct(p.fnat),p.clashes]),index,i=>show(i))
    table('Pairs',['Fixed','Moving','Closest Å'],pose.pairs.map(p=>[p.fixed,p.mobile,fmt(p.distance)]),-1,i=>{
      const p=pose.pairs[i],indices=shown.residues.flatMap((r,j)=>!r.hetero&&[p.fixed,p.mobile].includes(siteID(r))?[j]:[])
      view.update({highlight:indices});if(indices.length)view.focus(indices[0])
    })
    const warnings=[...r.warnings.filter(w=>!w.startsWith('The top placement'))]
    if(pose.clashes)warnings.unshift(pose.clashes+(pose.clashes===1?' close atom pair.':' close atom pairs.')+' Review this interface before using it.')
    if(pose.violations)warnings.unshift(pose.violations+(pose.violations===1?' restraint violation.':' restraint violations.'))
    get('Caution').textContent=warnings.join(' ')
    get('Caution').hidden=!warnings.length
    get('Open').disabled=get('PDB').disabled=!index
    draw(fit)
  }
  const selected=()=>jobs.find(j=>j.id===get('Jobs').value)
  function clearResult() {
    current=result=null
    shown=original
    get('Results').hidden=get('Ref').hidden=get('Open').hidden=true
  }
  async function refresh(id) {
    const ticket=++seq
    clearTimeout(timer)
    clearResult();draw()
    get('Queue').disabled=get('Reuse').disabled=true
    get('State').textContent='Checking Scheduler…'
    get('Submit').disabled=true
    const data=await api.partner('list')
    if(ticket!==seq||!dialog.open)return
    jobs=data.jobs
    const device=get('Device'),old=device.value||'local'
    device.replaceChildren(...data.devices.map(d=>new Option(d.name+(d.available===false?' · offline':''),d.id)))
    if(data.devices.some(d=>d.id===old))device.value=old
    get('Connect').hidden=device.options.length>0
    draw()
    if(!poses)return
    const menu=get('Jobs')
    menu.replaceChildren(...jobs.map(j=>new Option(j.state+' · '+j.settings.kind+' · '+j.settings.mode+' · '+j.id.slice(0,8),j.id)))
    if(jobs.some(j=>j.id===id))menu.value=id
    const job=selected()
    if(!job){get('State').textContent='No partner searches on this revision.';return}
    get('Queue').disabled=get('Reuse').disabled=false
    get('State').textContent=job.state==='Held'?'Release the held job in Scheduler to start.':job.message||job.state
    if(job.state!=='Complete'){
      if(['Held','Running','Pausing','Queued','Starting'].includes(job.state))
        timer=setTimeout(guarded(()=>refresh(job.id)),12000)
      return
    }
    const dataRow=await api.partner('result',{job:job.id})
    if(ticket!==seq||!dialog.open)return
    result=dataRow
    get('State').textContent=result.settings.samples+' samples · seed '+result.settings.seed+' · '+result.result.referenceContacts+' input contacts'
    show(1,true)
    get('Results').hidden=get('Ref').hidden=get('Open').hidden=false
  }
  function tab(history,id){
    poses=history
    get('Form').hidden=get('Submit').hidden=poses
    get('Review').hidden=!poses
    get('Setup').setAttribute('aria-pressed',!poses)
    get('History').setAttribute('aria-pressed',poses)
    get('Scroll').scrollTop=0
    return refresh(id)
  }
  on('History',()=>tab(true))
  on('Setup',()=>tab(false))
  on('Refresh',()=>refresh(get('Jobs').value))
  on('Jobs',()=>refresh(get('Jobs').value),'onchange')
  on('Connect',async()=>{if(await api.connect())await refresh()})
  on('Queue',async()=>{await io.pane('show',{id:selected().id});dialog.close()})
  on('Reuse',()=>{
    const s=selected().settings
    for(const c of chains)c.select.value=s.fixed.includes(c.chain)?'fixed':s.mobile.includes(c.chain)?'mobile':'omit'
    for(const key of ['kind','mode','samples','modes','seed'])get(key[0].toUpperCase()+key.slice(1)).value=s[key]
    get('Fixed').value=s.fixedSites.join(', ')
    get('Mobile').value=s.mobileSites.join(', ')
    get('Restraints').value=s.restraints.map(r=>[r.fixed,r.mobile,r.distance].join(' ')).join(', ')
    return tab(false)
  })
  on('Submit',()=>run('Saving a held task…',()=>api.partner('submit',{settings:settings(),target:get('Device').value}),
    guarded(job=>tab(true,job.id)),true))
  on('Scores',()=>save('csv','partner scores',partnerCSV(result)))
  on('Contacts',()=>save('csv','partner contacts',csv([['fixed','moving','closest_A'],...current.pairs.map(p=>[p.fixed,p.mobile,p.distance])])))
  const pdb=()=>partnerPDB(shown,result.settings,result.id,current.rank)
  on('PDB',()=>save('pdb','pose '+current.rank,pdb()))
  on('Open',()=>apply('Opening pose…',()=>api.openComplex(pdb(),doc.name+' · pose '+current.rank,'Partner docking · '+result.id.slice(0,8))))
  cancel.textContent='Close'
  dialog.addEventListener('close',()=>{seq++;clearTimeout(timer);view?.dispose()},{once:true})
  return ()=>{
    view=new Viewport(get('Canvas'),{pick:i=>{pick(shown.atoms[i].ri);if(!poses)draw()}})
    guarded(()=>tab(false))()
  }
}
