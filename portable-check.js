import {buildPackage,verifyPackage} from './portable-model.js'
import {identity} from './scaffold-model.js'
import {solve} from './layout-engine.js'
import {toolAPI} from './tool-api.js'

const option=(key,title,detail)=>'<label><input type="checkbox" disabled id="portable'+key+'"><span><b>'+title+'</b><small id="portable'+key+'Hint">'+detail+'</small></span></label>'
const content=[
  '<header><h2 id="portableTitle">Portable project</h2><button id="portableDone">Done</button></header>',
  '<div id="portableInfo"><div><strong id="portableName"></strong><small id="portableDetail"></small></div>',
  '<button id="portableOpen" class="outline" aria-keyshortcuts="Alt+O" title="Open and verify a .pscheck file (Alt+O)">Open check…</button></div>',
  '<div id="portableMain"><section id="portableChoices"><h4>Include in .pscheck</h4><fieldset id="portableOptions" disabled>',
  option('Source','Source project','Coordinates and edits through the current revision. Required for a new computer without the original file.'),
  option('Sketch','Easy-Scaffold sketch','Looking for a sketch at this revision…'),
  option('Site','Investigator site','Select a protein residue to link it.'),
  option('Observation','Observation link','Available on a linked revision. Includes IDs, accession, isoform and sequence.'),
  option('Archive','Scheduler archive','Include an inspection, surface, antibody numbering or side-chain relaxation report.'),
  '<select id="portableJob" aria-label="Completed Scheduler measurement" hidden></select></fieldset>',
  '<p id="portablePrivacy">Every file includes the revision and structure fingerprints. Other tabs, chart notes, account details and queue controls stay on this computer.</p></section>',
  '<section id="portableReview" aria-label="Package review" tabindex="0"><h4>Offline verification</h4><div id="portableDetails"></div></section></div>',
  '<div id="portableActions"><p id="portableStatus" role="status"></p><button id="portableRestore" class="outline" hidden>Open verified copy</button>',
  '<button id="portableSave" disabled class="primary" aria-keyshortcuts="Alt+S" title="Save the selected parts (Alt+S)">Save check…</button></div>'
].join('')
const line=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
export async function openPortable({io,current,add}){
  if(document.getElementById('portableCheck'))return
  const style='portableStyles'
  if(!document.getElementById(style)){
    const sheet=document.createElement('link')
    sheet.rel='stylesheet';sheet.href='./portable-check.css';sheet.id=style
    document.head.append(sheet)
  }
  const doc=current(),model=doc?.model,cursor=doc?.cursor,index=doc?.options.selected
  const dialog=document.createElement('dialog')
  dialog.id='portableCheck'
  dialog.setAttribute('aria-labelledby','portableTitle')
  dialog.innerHTML=content
  const $=id=>dialog.querySelector('#portable'+id)
  const state=$('Status'),details=$('Details')
  let available=false,busy=false,controller,verified,jobs=[]
  const status=(msg,error=false)=>{state.textContent=msg;state.classList.toggle('portableError',error)}
  const validSource=()=>{
    if(!doc||current()!==doc||doc.model!==model||doc.cursor!==cursor||doc.options.selected!==index||doc.preview)
      throw Error('The selection or project changed. Reopen Portable project to continue.')
  }
  function controls(){
    $('Options').disabled=!available||busy
    $('Save').disabled=!available||busy||($('Archive').checked&&!jobs.length)
    $('Open').disabled=busy
    $('Restore').disabled=busy
    $('Done').textContent=busy?'Cancel':'Done'
  }
  function clear(){
    verified=null
    $('Restore').hidden=true
    details.replaceChildren()
  }
  function explain(){
    clear()
    details.append(line('h3',$('Source').checked?'Ready for another computer':'Use with the original project'),
      line('p',$('Source').checked?'The recipient can open a separate tab with the original revision number. Source titles and private labels are removed. Some edits require the original file.':
        'Without the source, verification requires the same structure, edit history and revision in the active tab.'))
    if($('Sketch').checked)details.append(line('p','The receiving computer reruns the CPU layout search and checks the seed, grid and every score.'))
    if($('Source').checked&&doc?.history.slice(0,cursor).some(r=>r.action==='ligand'))
      details.append(line('p','The ligand record includes atom positions, bonds and charges. Earlier ligand placements in this history also travel with the source. Names, SD fields and docking job details are removed.'))
    if($('Archive').checked){
      const kind=jobs[+$('Job').value]?.kind
      if(kind==='numbering')details.append(line('p','Antibody assignments include the observed sequence positions, letters and CDR boundaries. Failed chains are listed without their error text.'))
      if(kind==='relax')details.append(line('p','The archive includes the selected side-chain coordinates and the reported OpenMM potential energies. Select its original residue before saving.'))
      details.append(line('p','The archive stores the task ID, settings, numeric results and report fingerprint. It cannot launch jobs or restore the queue.'))
    }
    if($('Observation').checked)details.append(line('p','The reference sequence and residue mapping are checked offline. Live task access still requires the original queue.'))
    details.append(line('small','Only share files with authorized recipients. Checksums detect changes but cannot authenticate the sender.'))
  }
  function show(data,result){
    clear()
    const {witness:w,report,archive,observation}=data
    const row=(key,text)=>{const r=document.createElement('div');r.append(line('b',key),line('span',text));details.append(r)}
    details.append(line('h3','Verified · revision '+w.revision))
    row('Source',data.project?'Replayed '+w.revision+(w.revision===1?' edit':' edits'):'Matched open project')
    if(w.site)row('Site',(w.site.chain||'–')+' · '+w.site.name+' '+w.site.number+w.site.icode+' verified')
    if(observation)row('Reference',observation.reference.accession+' · '+observation.reference.isoform+' · '+observation.reference.residue+observation.reference.position+' verified')
    if(report){
      row('Layouts',report.results.length+' reproduced · '+report.settings.grid+' Å · seed '+report.settings.seed)
      const list=document.createElement('details')
      list.append(line('summary','Layout scores'))
      for(const r of report.results)list.append(line('p',r.index+' · '+r.blocks+' blocks · '+r.overlap+' overlap · score '+r.score))
      details.append(list)
    }
    if(archive?.kind==='relax'){
      const r=archive.result,s=r.site
      row('Side chain',(s.chain||'–')+' · '+s.name+' '+s.number+s.icode)
      row('Potential',r.before.toFixed(2)+' → '+r.after.toFixed(2)+' kJ/mol')
      row('Displacement','Up to '+Math.max(...r.shifts.map(x=>x.distance)).toFixed(3)+' Å')
      details.append(line('p','OpenMM '+r.version+' · atom identities, bond geometry and displacement checked. Stored energies describe this model only. No energy calculation was rerun.'))
      const list=document.createElement('details')
      list.append(line('summary','Archived atom shifts'),line('p','Task '+archive.id))
      for(const x of r.shifts)list.append(line('p',x.atom+' · '+x.distance.toFixed(3)+' Å'))
      details.append(list)
    }else if(archive?.kind==='numbering'){
      const chains=archive.result
      row('Numbering',chains.filter(c=>c.ok).length+' of '+chains.length+' chains assigned')
      details.append(line('p','Task '+archive.id+' · author positions, sequence and IMGT regions checked. ANARCII was not rerun.'))
      for(const c of chains){
        const name='Chain '+(c.id||'–')
        if(!c.ok){row(name,'No assignment');continue}
        row(name,c.role+' · '+c.positions.length+' positions · ANARCII '+c.version)
        const list=document.createElement('details')
        list.append(line('summary',name+' · IMGT regions and author sites'))
        for(const x of c.cdrs)list.append(line('p',x.name+' · '+x.start+'–'+x.end))
        list.ontoggle=()=>{
          if(!list.open||list.children.length>4)return
          for(const p of c.positions)list.append(line('p',p.letter+p.author+' · IMGT '+p.imgt+' · '+p.region))
        }
        details.append(list)
      }
    }else if(archive?.kind==='surface'){
      const r=archive.result
      row('Surface',r.area_A2.toFixed(2)+' Å² · '+r.rows.length+' residues')
      row('Protocol',archive.settings.probe+' Å · '+archive.settings.points+' samples per atom')
      const list=document.createElement('details')
      list.append(line('summary','Archived residue areas'),line('p','Task '+archive.id+' · identifiers and totals checked. Areas were not recomputed.'))
      list.ontoggle=()=>{
        if(!list.open||list.children.length>2)return
        for(const x of r.rows.slice(0,500))list.append(line('p',(x.chain||'–')+' · '+x.name+' '+x.number+x.icode+' · '+x.area_A2.toFixed(2)+' Å²'))
        if(r.rows.length>500)list.append(line('p','Showing the first 500 residues. The full table is included in the check.'))
      }
      details.append(list)
    }else if(archive){
      row('Inspection',archive.result.coverage.length+' chains'+(archive.settings.site?' · '+archive.result.contacts.length+' contacts':''))
      const list=document.createElement('details')
      list.append(line('summary','Archived measurements'),line('p','Task '+archive.id+' · radius '+archive.settings.radius+' Å'))
      for(const c of archive.result.coverage)list.append(line('p','Chain '+(c.chain||'–')+' · '+c.count+' positions · '+c.first+'–'+c.last))
      for(const p of archive.result.positions)list.append(line('p',p.n+' · '+(p.matches.flat().join(' ')||'absent')))
      for(const c of archive.result.contacts)list.append(line('p',c.key+' · '+c.name+' · '+c.distance+' Å'))
      details.append(list)
    }
    const hashes=document.createElement('details')
    hashes.append(line('summary','SHA-256 fingerprints'))
    for(const [name,key] of [['Package',data.sha256],['Coordinates',w.coordinates],['Original revision',w.lineage],
      ['CPU report',report?.sha256],['Scheduler report',archive?.reportSha256]])if(key)hashes.append(line('p',name),line('code',key))
    details.append(hashes)
    if(result.remapped)details.append(line('small','Private metadata was removed. The restored project has a new history fingerprint. Original queue links stay separate.'))
    verified=result
    $('Restore').hidden=!result.canRestore
    $('Review').scrollTop=0
  }
  async function work(message,fn,focus=null){
    if(busy)return
    busy=true;controls();status(message)
    controller=new AbortController()
    try{await fn()}catch(e){if(dialog.open)status(e.message,true)}
    finally{
      busy=false;controls()
      if(dialog.open){
        if(focus)focus().focus()
        else if(verified?.canRestore)$('Restore').focus()
        else if(!dialog.contains(document.activeElement))$('Open').focus()
      }
    }
  }
  const run=input=>solve(input,{signal:controller.signal,onProgress:p=>status('Checking layouts · '+Math.round(p*100)+'%')})
  const api=()=>toolAPI(doc,io,current,()=>{})
  async function history(){
    validSource()
    const history=await api().history(true)
    jobs=history.filter(j=>['inspect','surface','numbering','relax'].includes(j.kind)&&j.state==='Complete'&&j.revision===cursor&&
      (j.kind!=='relax'||j.settings.ri===index))
    if(!jobs.length)throw Error('No completed report matches this revision. For relaxation, select the original residue first.')
    function label(job){
      const s=job.settings
      if(job.kind==='surface')return 'Surface · '+s.probe+' Å · '+s.points+' samples'
      if(job.kind==='numbering')return 'Antibody numbering · IMGT'
      if(job.kind==='relax'){
        const r=model.residues[index]
        return 'OpenMM · '+(r.chain||'–')+' · '+r.name+' '+r.number+r.icode
      }
      return 'Inspect · '+(s.site||s.positions||'All chains')+' · '+s.radius+' Å'
    }
    $('Job').replaceChildren(...jobs.map((job,i)=>new Option(label(job)+' · '+job.id.slice(0,8),String(i))))
    $('Job').hidden=false
    explain()
    status('The original task and settings will be verified at export.')
  }
  $('Options').onchange=e=>{
    explain()
    status('Choose what to send. The active tab stays unchanged.')
    if(e.target===$('Archive')){
      jobs=[];$('Job').hidden=true
      if(e.target.checked)void work('Looking up completed reports…',async()=>{
        try{await history()}catch(err){$('Archive').checked=false;explain();throw err}
      },()=>$(jobs.length?'Job':'Archive'))
    }
  }
  $('Save').onclick=()=>work('Building check…',async()=>{
    clear()
    validSource()
    let job
    if($('Archive').checked){
      const entry=jobs[+$('Job').value]
      job=await api().job(entry.kind,'status',entry.settings,entry.id)
    }
    validSource()
    const data=await buildPackage(doc,{source:$('Source').checked,site:$('Site').checked,sketch:$('Sketch').checked,
      observation:$('Observation').checked,job},run)
    validSource()
    if(!dialog.open)return
    const out=await io.write('pscheck','Project check r'+cursor,JSON.stringify(data))
    explain()
    status(out?'Saved. Open the file to verify it offline.':'Save canceled.')
  })
  $('Open').onclick=()=>work('Select a check package…',async()=>{
    clear()
    const file=await io.open('pscheck')
    if(!file){explain();status('Open canceled.');return}
    let data
    try{data=JSON.parse(file.text)}catch{throw Error('Choose an intact .pscheck file.')}
    status('Replaying the project…')
    const result=await verifyPackage(data,current(),run)
    if(!dialog.open)return
    show(data,result)
    status(result.canRestore?'Verified offline. A new tab leaves your originals unchanged.':'The active tab matches. No source copy was included.')
    if(!result.canRestore)$('Review').focus()
  })
  $('Restore').onclick=()=>{
    if(!verified?.canRestore||busy)return
    const copy=verified.doc
    dialog.close()
    add(copy)
  }
  $('Done').onclick=()=>dialog.close()
  dialog.onclose=()=>{controller?.abort();dialog.remove()}
  dialog.onkeydown=e=>{
    if(!e.altKey||e.ctrlKey||e.metaKey)return
    const key=e.key.toLowerCase()
    if(['o','s'].includes(key)){
      e.preventDefault();e.stopPropagation()
      $(key==='o'?'Open':'Save').click()
    }
  }
  $('Name').textContent=doc?.name||'No active project'
  $('Detail').textContent=doc?'Revision '+cursor+' · '+model.residues.length.toLocaleString()+' residues · '+model.atoms.length.toLocaleString()+' atoms':'Open a check that includes its source project.'
  document.body.append(dialog)
  explain()
  dialog.showModal()
  $('Open').focus()
  if(!doc||doc.preview){status('You can open a self-contained check. Finish any preview before exporting.');return}
  const key=await identity(model)
  if(!dialog.open)return
  available=true
  const selected=model.residues[index],sketch=doc.sketch?.[key]
  $('Source').disabled=$('Archive').disabled=false
  $('Site').disabled=!selected||selected.hetero
  if(!$('Site').disabled)$('SiteHint').textContent='Link '+(selected.chain||'–')+' · '+selected.name+' '+selected.number+selected.icode+' to this exact revision.'
  $('Sketch').disabled=!sketch?.regions.some(r=>r.kind!=='avoid'&&r.priority!=='excluded')
  $('SketchHint').textContent=$('Sketch').disabled?'Add a target in Easy-Scaffold at this revision.':
    sketch.regions.length+' targets · '+sketch.grid+' Å · seed '+sketch.seed+' · include layout scores'
  $('Observation').disabled=!doc.observation
  controls()
  status('Save a check or open an existing one to verify it.')
}
