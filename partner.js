import {Viewport} from './viewport.js'
import {rolesForDocking,coordinates,siteID,siteList,partnerPDB,combinePartners,partnerCSV,trialCSV,clusters,checkCyclic,cdrSites,cyclicCopies} from './partner-model.js'
import {selectedSites} from './bookmarks.js'
import {csv} from './reports.js'

const el=(tag,text,cls='')=>{const b=document.createElement(tag);b.className=cls;b.textContent=text;return b}
const fmt=(n,digits=2)=>Number.isFinite(n)?n.toFixed(digits):'—'
const pct=n=>Number.isFinite(n)?fmt(n*100,1)+'%':'—'
const chainID=c=>c||'-'
export function partner({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel,preset}) {
  const original=doc.model,io=window.studio,defaults=rolesForDocking(doc)
  const fixture=globalThis.location?.search==='?proof=1'&&globalThis.proof?.partnerFixture
  const request=fixture?async op=>{
    if(op==='list')return {jobs:[fixture],devices:[{id:'local',name:'Local CPU · test'}]}
    if(op==='result')return fixture
    throw Error('The preview cannot submit a task.')
  }:api.partner
  const choices=api.references().filter(ref=>ref.label.startsWith('Tab '))
  body.innerHTML='<section class="dkStage">'+
    '<div class="dkViewport" id="ptCanvas"></div>'+
    '<div class="dkViewBar"><select id="ptStyle" aria-label="Representation"><option value="cartoon">Cartoon</option><option value="backbone">Backbone</option><option value="sticks">Sticks</option></select>'+
    '<button id="ptFit">Fit</button><label id="ptRef" hidden><input id="ptGhost" type="checkbox" checked> Overlay input</label><button id="ptPNG">Save PNG</button></div>'+
    '<div id="ptInfo" role="status"></div></section>'+
    '<section class="dkForms"><div id="ptTabs"><button id="ptSetup">Partners</button><button id="ptHistory">Poses</button></div>'+
    '<div id="ptScroll"><div id="ptForm">'+
    '<div class="dkRow"><label>Partner type<select id="ptKind"><option value="antibody">Antibody–antigen</option><option value="protein">Protein–protein</option><option value="peptide">Peptide–protein</option></select></label>'+
    '<label>Search<select id="ptMode"><option value="local">Local refinement</option><option value="guided">Site-guided docking</option><option value="global">Global search</option><option value="c2">C2 · symmetric dimer</option><option value="c3">C3 · symmetric trimer</option><option value="recovery">Perturbation recovery</option></select></label></div>'+
    '<p id="ptMethod" class="dkHint"></p>'+
    '<div id="ptCycle" hidden><div class="dkRow"><label>Template chain<select id="ptTemplate"></select></label><button class="outline" id="ptCopies">Create copies in new tab</button></div>'+
    '<p class="dkHint">Use matching chains below or make separate copies of one template. Copy spacing is arbitrary. Only protein heavy atoms are included.</p></div>'+
    '<details id="ptMerge"><summary>Combine two open tabs</summary><p class="dkHint">Create a new heavy-atom protein model in the original coordinate frames. Duplicate chain letters are reassigned. Heterogens and annotations are omitted. Search globally or select two patches when inputs are unaligned.</p>'+
    '<div class="dkRow"><select id="ptOther" aria-label="Moving tab"></select><button id="ptJoin" class="outline">Combine</button></div></details>'+
    '<div id="ptGroups"></div>'+
    '<div id="ptMaskBlock"><div class="dkRow"><label>Fixed surface<select id="ptMask"><option value="none">All residues</option><option value="cdr">CDR sites only</option></select></label>'+
    '<button id="ptLoadCdr" class="outline">Use annotated CDRs</button></div><p id="ptMaskNote" class="dkHint"></p></div>'+
    '<div class="dkRow">'+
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
    '<div id="ptResults" hidden><div id="ptTable"></div>'+
    '<section id="ptMembers" hidden><div class="ptStat"><b id="ptRep"></b><span id="ptPop"></span></div>'+
    '<div class="dkRow"><select id="ptTrial" aria-label="Preview a trial in the 3D view"></select><button id="ptTrials">Trials CSV</button></div>'+
    '<p class="dkHint" id="ptMembership"></p></section><div id="ptViolations"></div><p id="ptCaution" class="dkWarn"></p>'+
    '<p class="dkHint">Fit measures contact geometry in arbitrary units. A higher score favors this geometry. Cα RMSD measures movement of the moving partner in the fixed frame. Retained is the fraction of input contacts recovered. Clashes count heavy-atom pairs under 2.2 Å.</p>'+
    '<div class="dkRow"><button class="outline" id="ptScores">Scores CSV</button><button id="ptContacts">Contacts CSV</button><button id="ptPDB">Pose PDB</button></div>'+
    '<div id="ptPairs"></div></div></div></div></section>'
  actions.innerHTML='<button id="ptBenchmark" class="outline">Independent recovery…</button><button id="ptConnect">Connect Scheduler…</button><button id="ptSubmit" class="primary" disabled>Queue held search</button><button id="ptOpen" class="primary" hidden>Open pose in new tab</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#pt'+id)
  let view,result=null,current=null,poses=false,seq=0,timer,jobs=[],shown=original,lineage=null,trial=null
  const guarded=fn=>async(...args)=>{try{clearError();await fn(...args)}catch(e){if(dialog.open)fail(e.message)}}
  const on=(id,fn,event='onclick')=>get(id)[event]=guarded(fn)
  const pair=preset?.fixedPair
  if(pair&&(!Array.isArray(pair)||pair.length!==2||new Set(pair).size!==2||
    !pair.every(id=>defaults.groups.some(c=>c.chain===id))))throw Error('The selected antibody pair changed. Reopen the pair review.')
  get('Kind').value=pair?'antibody':defaults.kind
  const source=pair?null:doc.partnerGroups
  if(pair){
    const note=el('p','Fixed antibody pair '+pair.map(chainID).join(' / ')+'. Verify the moving antigen before submitting. Assign any unlabelled chain explicitly.')
    note.className='dkHint'
    get('Groups').before(note)
  }
  if(source)get('Mode').value=['c2','c3'].includes(preset?.mode)?preset.mode:'guided'
  const chains=defaults.groups.map(({chain,role,group})=>{
    get('Template').add(new Option(chainID(chain),chain))
    const row=el('label','Chain '+(chain||'–')+' · '+role)
    const select=el('select','')
    select.add(new Option('Fixed','fixed'));select.add(new Option('Moving','mobile'));select.add(new Option('Exclude','omit'))
    select.value=pair?(pair.includes(chain)?'fixed':role==='Antigen'?'mobile':'omit'):
      source?source[0].includes(chain)?'fixed':'mobile':group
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
    mask:get('Kind').value==='antibody'?get('Mask').value:'none',restraints:get('Restraints').value})
  function draw(fit=false){
    const s=poses&&result?result.settings:both()
    const ids=new Set([...s.fixed,...s.mobile])
    const isolate=original.residues.flatMap((r,i)=>!r.hetero&&ids.has(r.chain)?[i]:[])
    const marked=new Set(poses?result?.settings?.mask==='cdr'?result.settings.fixedSites:[]:siteList(get('Fixed').value+' '+get('Mobile').value))
    const highlight=original.residues.flatMap((r,i)=>!r.hetero&&marked.has(siteID(r))?[i]:[])
    const opts={selected:-1,highlight,isolate,style:get('Style').value,color:'chain',water:false,ligands:false,
      trajectory:true,ghost:poses&&current&&get('Ghost').checked?original:null}
    if(view.model!==shown){
      const camera=view.model&&!fit?view.getCamera():null
      view.setModel(shown,opts)
      if(camera)view.setCamera(camera)
    }else view.update(opts)
    if(fit)view.fit()
    const collisions=current&&current.clashes+(current.interMobileClashes||0)
    const moving=trial&&trial.id!==current?.representative
    get('Info').textContent='Fixed '+groupText(s.fixed)+'   /   Moving '+groupText(s.mobile)+
      (moving?'   /   Trial '+trial.id+' · fit '+fmt(trial.score,1)+' · preview only':current?'   /   '+(current.rank?'Pose '+current.rank:'Start')+' · '+current.contacts+' contacts · '+collisions+(collisions===1?' clash':' clashes'):'')
    if(poses)return
    const mode=get('Mode').value,cyclic=['c2','c3'].includes(mode)
    const antibody=get('Kind').value==='antibody',mask=antibody&&get('Mask').value==='cdr'
    get('MaskBlock').hidden=!antibody
    get('Cycle').hidden=!cyclic
    get('MaskNote').textContent=mask?'Only the listed fixed sites receive contact rewards. Check the CDR assignments. Other residues still count toward clashes.':''
    get('Method').textContent={local:'Refine the submitted orientation with small rotations and translations.',guided:'Select one patch on each partner to guide the search.',global:'Sample orientations around the entire fixed partner. Use this for unaligned structures.',c2:'Place one matching copy at 180° around a shared axis.',c3:'Place two matching copies at 120° and 240° around a shared axis.',recovery:'Perturb a known pose, then measure recovery on the same complex.'}[mode]
    let problem=''
    if(cyclic){try{checkCyclic(original,{...s,mode})}catch(e){problem=e.message}}
    if(!s.fixed.length||!s.mobile.length)problem||='Assign at least one chain to each side or combine two tabs.'
    if(mask&&!get('Fixed').value.trim())problem||='Enter fixed CDR sites or use the annotated CDRs.'
    if(mode==='guided'&&(!get('Fixed').value.trim()||!get('Mobile').value.trim()))problem||='Select fixed and moving sites.'
    get('Scope').textContent=problem||'This search uses rigid protein heavy atoms. A pause restarts the same seeded search.'
    get('Scope').className=problem?'dkWarn':'dkHint'
    get('Submit').disabled=!!problem||!get('Device').value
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
  on('Benchmark',()=>{dialog.close();setTimeout(()=>api.showTool('recoveryReview'),0)})
  on('Copies',()=>apply('Preparing matching chains…',()=>{
    const mode=get('Mode').value
    const {pdb,groups}=cyclicCopies(original,get('Template').value,mode)
    api.openComplex(pdb,doc.name+' · '+mode.toUpperCase()+' copies','Cyclic input · arbitrary spacing',groups)
    setTimeout(()=>api.showTool('partner',{mode}),0)
  }))
  on('LoadCdr',()=>{
    get('Fixed').value=cdrSites(doc,group('fixed')).join(', ')
    get('Mask').value='cdr'
    draw()
  })
  on('Join',()=>apply('Combining proteins…',()=>{
    const {pdb,groups}=combinePartners(original,choices[+get('Other').value].model)
    api.openComplex(pdb,doc.name+' · partners','Docking input · heavy atoms',groups)
    setTimeout(()=>api.showTool('partner'),0)
  }))
  on('Selection',()=>{selectedSites(doc.options).forEach(i=>pick(i,false));draw()})
  on('Clear',()=>{get('Fixed').value=get('Mobile').value='';draw()})
  for(const id of ['Fixed','Mobile','Kind','Mode','Style','Ghost','Mask'])on(id,()=>draw(),'onchange')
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
    trial=null
    const clashes=p=>p.clashes+(p.interMobileClashes||0)
    const h=['Pose','Fit','Cα Å','Retained','Clashes']
    if(lineage)h.splice(1,0,'Trials')
    table('Table',h,rows.map((p,i)=>[i?String(p.rank):'Start',...lineage?[p.population??'—']:[],fmt(p.score,1),fmt(p.rmsd),pct(p.fnat),clashes(p)]),index,i=>{
      show(i,true)
      get('Table').querySelectorAll('button')[i].focus({preventScroll:true})
    })
    get('Members').hidden=!lineage||!index
    if(index&&lineage){
      const {cutoff,assigned,sampled}=r.clustering,menu=get('Trial')
      get('Rep').textContent='Representative · trial '+pose.representative
      get('Pop').textContent=pose.population+' / '+sampled+' trials'
      const group=(name,records)=>{
        const section=el('optgroup','')
        section.label=name
        for(const t of records)section.append(new Option('Trial '+t.id+(t.id===pose.representative?' · representative':t.refined?' · refined':'')+' · fit '+fmt(t.score,1),t.id))
        return section
      }
      menu.replaceChildren(group('Cluster '+index,lineage.groups[index-1]))
      if(lineage.unassigned.length)menu.append(group('Unassigned · preview',lineage.unassigned))
      menu.value=pose.representative
      get('Membership').textContent=assigned+' of '+sampled+' trials assigned at '+cutoff+' Å mobile Cα RMSD · '+lineage.unassigned.length+' unassigned.'+
        (pose.symmetry?' C'+pose.symmetry.order+' axis ['+pose.symmetry.axis.map(n=>fmt(n)).join(', ')+'].':'')
      on('Trial',()=>{
        const next=r.trials.find(t=>String(t.id)===menu.value)
        if(next.id===pose.representative)return show(index,true)
        shown=coordinates(original,result.settings,next)
        trial=next
        get('Membership').textContent=(next.rank?'Member · '+fmt(next.rmsdToRepresentative)+' Å from representative.':'Outside retained clusters.')+' Preview only. Select the representative to inspect contacts and export its pose.'
        for(const k of ['Pairs','Violations','Caution'])get(k).hidden=true
        get('Open').disabled=get('PDB').disabled=get('Contacts').disabled=true
        draw(true)
      },'onchange')
    }
    function focusPair(p){
      const indices=shown.residues.flatMap((r,j)=>!r.hetero&&[p.fixed,p.mobile].includes(siteID(r))?[j]:[])
      view.update({highlight:indices});if(indices.length)view.focus(indices[0])
    }
    get('Contacts').disabled=false
    get('Pairs').hidden=false
    table('Pairs',['Fixed','Moving','Closest Å'],pose.pairs.map(p=>[p.fixed,p.mobile,fmt(p.distance)]),-1,i=>focusPair(pose.pairs[i]))
    const rules=pose.restraints||[]
    get('Violations').hidden=!rules.length
    if(rules.length){
      table('Violations',['Fixed','Moving','Limit Å','Actual Å','Excess Å'],rules.map(p=>[p.fixed,p.mobile,fmt(p.limit),fmt(p.distance),p.violated?'+'+fmt(p.distance-p.limit):'Within']),-1,i=>focusPair(rules[i]))
      rules.forEach((p,i)=>{if(p.violated)get('Violations').querySelector('table').rows[i+1].cells[4].className='dkClash'})
    }
    const warnings=[...r.warnings.filter(w=>!w.startsWith('The top placement')&&!w.startsWith('The two moving chains clash in the top placement'))]
    if(pose.maskContacts)warnings.unshift(pose.maskContacts+(pose.maskContacts===1?' contact':' contacts')+' outside the CDR mask.')
    if(pose.interMobileClashes)warnings.unshift(pose.interMobileClashes+(pose.interMobileClashes===1?' clash':' clashes')+' between moving chains.')
    if(pose.clashes)warnings.unshift(pose.clashes+(pose.clashes===1?' fixed–moving clash':' fixed–moving clashes')+' under 2.2 Å.')
    if(pose.violations)warnings.unshift(pose.violations+(pose.violations===1?' restraint violation.':' restraint violations.'))
    get('Caution').textContent=warnings.join(' ')
    get('Caution').hidden=!warnings.length
    get('Open').disabled=get('PDB').disabled=!index
    draw(fit)
  }
  const selected=()=>jobs.find(j=>j.id===get('Jobs').value)
  function clearResult() {
    trial=lineage=current=result=null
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
    const data=await request('list')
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
    else if(id&&id===preset?.jobId)throw Error('This partner search is no longer available on the active revision.')
    const job=selected()
    if(!job){get('State').textContent='No partner searches on this revision.';return}
    get('Queue').disabled=get('Reuse').disabled=false
    get('State').textContent=job.state==='Held'?'Release the held job in Scheduler to start.':job.message||job.state
    if(job.state!=='Complete'){
      if(['Held','Running','Pausing','Queued','Starting'].includes(job.state))
        timer=setTimeout(guarded(()=>refresh(job.id)),12000)
      return
    }
    const dataRow=await request('result',{job:job.id})
    if(ticket!==seq||!dialog.open)return
    lineage=clusters(dataRow.result,dataRow.settings.samples)
    result=dataRow
    get('State').textContent=result.settings.samples+' samples · seed '+result.settings.seed+' · '+result.result.referenceContacts+' input contacts'
    const position=job.id===preset?.jobId?preset.poseRank??1:1
    if(!Number.isInteger(position)||position<1||position>result.result.poses.length)throw Error('This cluster is unavailable. Choose a current pose.')
    show(position,true)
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
    get('Mask').value=s.mask||'none'
    get('Fixed').value=s.fixedSites.join(', ')
    get('Mobile').value=s.mobileSites.join(', ')
    get('Restraints').value=s.restraints.map(r=>[r.fixed,r.mobile,r.distance].join(' ')).join(', ')
    return tab(false)
  })
  on('Submit',()=>run('Saving a held task…',()=>request('submit',{settings:settings(),target:get('Device').value}),
    guarded(job=>tab(true,job.id)),true))
  on('Trials',()=>save('csv','partner trials',trialCSV(result)))
  on('Scores',()=>save('csv','partner scores',partnerCSV(result)))
  on('Contacts',()=>save('csv','partner contacts',csv([['fixed','moving','closest_A'],...current.pairs.map(p=>[p.fixed,p.mobile,p.distance])])))
  const pdb=()=>partnerPDB(shown,result.settings,result.id,current.rank)
  on('PDB',()=>save('pdb','pose '+current.rank,pdb()))
  on('Open',()=>apply('Opening pose…',()=>api.openComplex(pdb(),doc.name+' · pose '+current.rank,'Partner docking · '+result.id.slice(0,8))))
  cancel.textContent='Close'
  dialog.addEventListener('close',()=>{seq++;clearTimeout(timer);view?.dispose()},{once:true})
  return ()=>{
    view=new Viewport(get('Canvas'),{pick:i=>{pick(shown.atoms[i].ri);if(!poses)draw()}})
    guarded(()=>tab(!!preset?.jobId,preset?.jobId))()
  }
}
