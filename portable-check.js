import {buildPackage,verifyPackage,combinePoseChecks} from './portable-model.js'
import {identity} from './scaffold-model.js'
import {solve} from './layout-engine.js'
import {toolAPI} from './tool-api.js'
import {openPoseCopy,previewPoseDistance} from './portable-pose.js'
import {seedReviews} from './pose-review.js'
import {checkedPoses,poseId,comparePoses,renderComparison,comparisonCSV,maxPoses} from './portable-comparison.js'
import {hashText,inspectionPDB,revisionLineage} from './observation-link.js'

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
  '<select id="portableJob" aria-label="Completed Scheduler measurement" hidden></select>',
  option('Docking','Docking poses','Review one pose or compare up to four at the same site.'),
  '<select id="portableDockJob" aria-label="Completed docking task" hidden></select>',
  '<select id="portableRank" aria-label="Docking seed and pose rank" hidden></select>',
  '<button id="portableAddPose" class="outline" hidden>Add to comparison</button><small id="portableAddHint" hidden></small></fieldset>',
  '<div id="portableTray" hidden><h4>Selected poses</h4><div id="portableSelections"></div><button class="outline" id="portableReset">Clear comparison</button></div>',
  '<p id="portablePrivacy">Every file includes the revision and structure fingerprints. Other tabs, chart notes, account details and queue controls stay on this computer.</p></section>',
  '<section id="portableReview" aria-label="Package review" tabindex="0"><h4>Offline verification</h4><div id="portableDetails"></div></section></div>',
  '<div id="portableActions"><p id="portableStatus" role="status"></p><button class="outline" id="portableAnother" hidden>Compare with file…</button><button class="outline" id="portableCSV" hidden>Save CSV</button><button id="portableView" class="outline" hidden>Open pose in 3D</button><button id="portableRestore" class="outline" hidden>Open verified copy</button>',
  '<button id="portableSave" disabled class="primary" aria-keyshortcuts="Alt+S" title="Save the selected parts (Alt+S)">Save check…</button></div>'
].join('')
const line=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n}
const siteDistance=d=>{
  const [chain,n,code]=d.site.split(':')
  return (chain||'–')+' '+n+code+' · '+d.minimum_A.toFixed(3)+' Å to the nearest ligand atom'
}
export async function openPortable({io,current,add,poseSelection}){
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
  let available=false,busy=false,controller,verified,jobs=[],dockJobs=[],poses=[],posed,reviewedJob
  let group=null,comparison=null,opened=null,sketchAvailable=false
  const status=(msg,error=false)=>{state.textContent=msg;state.classList.toggle('portableError',error)}
  const validSource=()=>{
    if(!doc||current()!==doc||doc.model!==model||doc.cursor!==cursor||doc.options.selected!==index||doc.preview)
      throw Error('The selection or project changed. Reopen Portable project to continue.')
  }
  function controls(){
    const count=group?checkedPoses(group.data).length:0
    const live=group?.live
    const canAdd=$('Docking').checked&&poses.length&&(!group||live)&&!opened
    const showAdd=canAdd&&($('Site').checked||$('Observation').checked)
    $('Options').disabled=!available||busy||!!(group&&!live)
    if(available){
      $('Source').disabled=$('Docking').disabled=$('Archive').disabled=!!group
      $('Site').disabled=!!group||!model.residues[index]||model.residues[index].hetero
      $('Observation').disabled=!!group||!doc.observation
      $('Sketch').disabled=!!group||!sketchAvailable
    }
    $('AddPose').hidden=$('AddHint').hidden=!canAdd
    const active=poses[+$('Rank').value]
    const held=live&&active&&checkedPoses(group.data).some(a=>poseId(a)===[active.id,active.seed,active.rank].join('/'))
    $('AddPose').disabled=!showAdd||count>=maxPoses||!!held
    $('AddHint').textContent=!showAdd?'Check Investigator site or Observation link to compare.':
      count>=maxPoses?'Remove a pose to change the set.':held?'Choose another seed, rank or task to add a pose.':
      'Compare positions on this revision. The sketch stays out of the comparison.'
    $('Save').disabled=busy||!group&&(!available||($('Archive').checked&&!jobs.length)||($('Docking').checked&&!poses.length))
    $('Save').textContent=group?'Save selected ('+count+')…':'Save check…'
    $('Open').disabled=busy||!!group
    $('Another').hidden=group?live||count>=maxPoses:!(opened?.archive?.kind==='docking'&&(opened.observation||opened.witness.site))
    $('CSV').hidden=!comparison
    $('Tray').hidden=!group
    $('Options').hidden=!!group&&!live
    $('Another').disabled=$('CSV').disabled=$('Reset').disabled=busy
    $('Restore').disabled=busy
    $('View').disabled=busy
    $('Done').textContent=busy?'Cancel':'Done'
    dialog.classList.toggle('pcWide',!!comparison)
  }
  function clear(){
    opened=null
    verified=null
    posed=null
    $('View').hidden=true
    $('Restore').hidden=true
    details.replaceChildren()
  }
  function explain(){
    if(group)return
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
    if($('Docking').checked){
      details.append(line('p','Only the selected ligand pose, moving side chains, scoring method, task ID and search settings travel with this report. Other results and the ligand library stay here.'))
      details.append(line('p',$('Site').checked||$('Observation').checked?'The file also records the nearest ligand distance at each included site.':'Select an Investigator site or observation link above to measure its distance from this pose.'))
      if(poses.length){
        details.append(line('small','Selected · '+$('Rank').selectedOptions[0].text))
        if($('Site').checked){
          try{
            validSource()
            const d=previewPoseDistance(model,reviewedJob,poses[+$('Rank').value],model.residues[index])
            details.append(line('strong',siteDistance(d)))
          }catch(error){details.append(line('p',error.message))}
        }
      }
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
    if(archive?.kind==='docking'){
      const {settings:s,result:r}=archive,e=r.engine
      const method=s.scoring==='vina'?'Vina':'Vinardo'
      row('Pose','Seed '+r.seed+' · rank '+r.rank)
      row(method,r.score.toFixed(3)+' kcal/mol · reported score')
      if(s.rescore)row('Vinardo',r.vinardoScore.toFixed(3)+' kcal/mol · fixed pose · rank '+r.vinardoRank+' within this seed')
      const p=s.preparation
      if(p){
        row('Ligand state',p.kind+' · state '+p.state+' · formal charge '+p.charge)
        row('Conformer',p.conformer+' · seed '+p.seed+' · RDKit '+p.rdkit)
        if(s.geometry==='generate')details.append(line('p','This state was the input to a new conformer generation step.'))
      }
      row('Receptor',s.chains.map(c=>c||'blank').join(', ')+' · '+(s.flex.length?'moving '+s.flex.join(', '):'rigid'))
      row('Clashes',r.clashPairs+' heavy-atom pairs under 2 Å')
      for(const d of r.distances)row('Site distance',siteDistance(d))
      if(s.reference)row('RMSD',r.rmsd.toFixed(3)+' Å ordered · '+(r.symmetryRmsd==null?'symmetry unavailable':r.symmetryRmsd.toFixed(3)+' Å symmetry'))
      if(r.clashPairs)details.append(line('strong','Check the overlaps before using this pose.'))
      details.append(line('p','Atom mapping, site distances and clashes checked offline. The score'+(s.reference?' and reference RMSD are archived values.':' is an archived value.')+' Docking was not rerun. A docking score alone does not establish binding affinity.'))
      const list=document.createElement('details')
      list.append(line('summary','Scoring and search provenance'),line('p','Task '+archive.id),
        line('p','Meeko '+e.meeko+' · RDKit '+e.rdkit+' · '+(s.geometry==='keep'?'supplied geometry':'generated conformer, seed '+e.conformer_seed)),
        line('p','Box center '+s.center.join(', ')+' Å · sides '+s.size.join(' × ')+' Å'),
        line('p','Exhaustiveness '+s.exhaustiveness+' · up to '+s.modes+' poses · range '+s.energy_range+' kcal/mol'),
        line('p','Vina executable SHA-256'),line('code',e.vina_sha256),line('p','Input ligand SHA-256'),line('code',s.ligandSha256))
      if(s.rescore)list.append(line('p',s.rescore+' · saved PDBQT SHA-256'),line('code',r.pdbqtSha256))
      details.append(list)
      posed=archive
      $('View').hidden=false
    }else if(archive?.kind==='relax'){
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
  async function dockResult(id){
    validSource()
    const result=await api().dock('result',{job:id})
    validSource()
    if(result.id!==id||result.state!=='Complete')throw Error('This docking job is unavailable on the current revision.')
    return result
  }
  async function chooseRank(selected,reviewed){
    if(!group)clear()
    poses=[]
    $('Rank').hidden=true
    const job=reviewed??await dockResult(dockJobs[+$('DockJob').value].id)
    const choices=seedReviews(job).flatMap(run=>run.list.map(({seed,rank,score})=>({id:job.id,seed,rank,score})))
    const match=selected?.id?choices.findIndex(p=>p.id===selected.id&&p.seed===selected.seed&&p.rank===selected.rank):0
    if(match<0)throw Error('The reviewed seed and rank are missing. Reopen the original docking result.')
    reviewedJob=job
    poses=choices
    $('Rank').replaceChildren(...choices.map((p,i)=>new Option('Seed '+p.seed+' · pose '+p.rank+' · '+p.score.toFixed(3)+' kcal/mol',String(i))))
    $('Rank').selectedIndex=match
    $('DockJob').title=$('DockJob').selectedOptions[0]?.text??''
    $('Rank').hidden=false
    explain()
    status(group?'Add the chosen pose to include it. Only the selected columns will be exported.':'The Scheduler will verify this pose again when you save.')
  }
  function dockingJobs(selected){
    $('Docking').checked=true
    $('Archive').checked=false
    $('DockJob').hidden=$('Rank').hidden=$('Job').hidden=true
    poses=[]
    explain()
    return work('Checking docked poses on this revision…',async()=>{
      validSource()
      const reviewed=selected?.id?await dockResult(selected.id):null
      let available=[]
      try{available=(await api().dock('list')).jobs.filter(j=>j.state==='Complete')}
      catch(error){if(!reviewed)throw error}
      dockJobs=reviewed?[reviewed,...available.filter(j=>j.id!==reviewed.id)]:available
      if(!dockJobs.length)throw Error('No completed ligand docking on this revision. Return to the receptor tab that submitted the search.')
      $('DockJob').replaceChildren(...dockJobs.map((j,i)=>new Option((j.settings.scoring==='vinardo'?'Vinardo':'Vina')+
        ' · '+j.settings.name+' · '+j.id.slice(0,8),String(i))))
      $('DockJob').hidden=false
      await chooseRank(selected,reviewed)
    },()=>$(poses.length?'Rank':'Docking'))
  }
  $('Options').onchange=e=>{
    status(group?'Add the chosen pose to include it. Only the selected columns will be exported.':'Choose what to send. The active tab stays unchanged.')
    if(e.target===$('Docking')){
      if(e.target.checked){void dockingJobs();return}
      $('DockJob').hidden=$('Rank').hidden=true
      poses=[]
    }
    if(e.target===$('DockJob')){
      void work('Verifying docking result…',()=>chooseRank(),()=>$('DockJob'))
      return
    }
    if(e.target===$('Archive')){
      $('Docking').checked=false
      $('DockJob').hidden=$('Rank').hidden=true
      jobs=[];$('Job').hidden=true
      if(e.target.checked)void work('Looking up completed reports…',async()=>{
        try{await history()}catch(err){$('Archive').checked=false;explain();throw err}
      },()=>$(jobs.length?'Job':'Archive'))
    }
    explain()
    controls()
  }
  const poseJob=async(selection,reviewed)=>{
    const result=await dockResult(selection.id)
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
    const selected=job=>job.poses.find(p=>p.seed===selection.seed&&p.rank===selection.rank)
    if(reviewed&&(!same(result.settings,reviewed.settings)||!same(result.engine,reviewed.engine)||
      !same(selected(result),selected(reviewed))))
      throw Error('The docking result changed. Review it again before saving.')
    return {...result,kind:'docking',selection,revision:cursor,lineage:await revisionLineage(doc),
      digest:await hashText(inspectionPDB(model))}
  }
  function endComparison(){
    group=comparison=null
    $('Selections').replaceChildren()
    explain()
    controls()
  }
  function displayGroup(data,result,live,orientation=null){
    const archives=checkedPoses(data)
    $('Sketch').checked=false
    const review=archives.length>1?comparePoses(result.doc,data):null
    if(!dialog.open)return
    clear()
    group={data,result,live}
    comparison=review
    const selected=$('Selections')
    selected.replaceChildren()
    for(const [i,a] of archives.entries()){
      const item=line('div','')
      const title='ABCD'[i]+' · '+a.result.seed+' · rank '+a.result.rank
      const showCopy=line('button','3D')
      showCopy.type='button'
      showCopy.setAttribute('aria-label','Open pose '+title+' in 3D')
      showCopy.onclick=()=>viewAt(i)
      const remove=line('button','Remove')
      remove.type='button'
      remove.setAttribute('aria-label','Remove '+title)
      remove.onclick=()=>removeAt(i)
      item.append(line('b',title),showCopy,remove)
      selected.append(item)
    }
    selected.append(line('small',(data.project?'Includes source revision. ':'Source omitted. ')+
      (data.observation?'Includes the mapped observation and reference sequence.':'Selected site only.')))
    if(review)renderComparison(details,review,{remove:removeAt,view:viewAt,reference:referenceAt,orientation})
    else {
      show(data,result)
      verified=posed=opened=null
      $('Restore').hidden=$('View').hidden=true
      details.prepend(line('p',live?'Choose another pose and click Add to comparison.':'Compare with another .pscheck or save just this pose.'))
    }
    controls()
  }
  function referenceAt(i,orientation){
    if(busy||!comparison)return
    return work('Verifying the new reference…',async()=>{
      if(!group.result.canRestore||group.live)validSource()
      const ref=checkedPoses(group.data)[i].reportSha256
      const next=await combinePoseChecks([group.data],current(),null,true,run,ref)
      const result=await verifyPackage(next,current(),run)
      if(!dialog.open)return
      if(!group.result.canRestore||group.live)validSource()
      displayGroup(next,result,group.live,orientation)
      status('Reference '+('ABCD'[i])+' · same '+(next.observation?'observation':'site')+' and receptor revision '+next.witness.revision+'.')
    },()=>dialog.querySelector('#pcReference')??$('Review'))
  }
  function viewAt(i){
    if(busy)return
    return work('Opening pose on a new copy…',async()=>{
      if(!group.result.canRestore)validSource()
      const checked=await verifyPackage(group.data,current(),run)
      if(!dialog.open)return
      const copy=openPoseCopy(checked.doc,checkedPoses(group.data)[i])
      dialog.close()
      add(copy)
    })
  }
  function removeAt(i){
    if(busy)return
    return work('Checking remaining poses…',async()=>{
      const ids=checkedPoses(group.data).map(poseId)
      ids.splice(i,1)
      if(!ids.length){endComparison();status('Comparison cleared.');return}
      const next=await combinePoseChecks([group.data],current(),ids,true,run)
      displayGroup(next,await verifyPackage(next,current(),run),group.live)
      status('Removed. Only the remaining poses will be saved.')
    },()=>$('Save'))
  }
  async function refreshGroup(){
    if(!group.live){
      if(!group.result.canRestore)validSource()
      await verifyPackage(group.data,current(),run)
      return
    }
    validSource()
    for(const a of checkedPoses(group.data)){
      const {seed,rank}=a.result
      const job=await poseJob({id:a.id,seed,rank})
      const entry=await buildPackage(doc,{job,site:!!group.data.witness.site,observation:!!group.data.observation},run)
      if(entry.archive.reportSha256!==a.reportSha256)throw Error('A selected result or observation changed. Clear the comparison and reselect the poses.')
    }
    validSource()
  }
  $('AddPose').onclick=()=>work('Verifying selected result…',async()=>{
    validSource()
    const job=await poseJob(poses[+$('Rank').value],reviewedJob)
    const entry=await buildPackage(doc,{job,site:$('Site').checked,observation:$('Observation').checked,
      source:!group&&$('Source').checked},run)
    const data=group?await combinePoseChecks([group.data,entry],doc,null,true,run):entry
    const checked=await verifyPackage(data,doc,run)
    validSource()
    displayGroup(data,checked,true)
    status(group&&comparison?'Only selected poses will be saved. Remove any column to exclude it.':'First pose verified. Choose another rank or task.')
  },()=>$('Rank'))
  $('Reset').onclick=()=>{
    endComparison()
    status('Comparison cleared. No project files changed.')
    $('Open').focus()
  }
  $('CSV').onclick=()=>work('Verifying selected poses…',async()=>{
    await refreshGroup()
    if(!dialog.open)return
    const file=await io.write('csv','Pose comparison',comparisonCSV(comparison),null)
    status(file?'Contact and preparation table saved.':'Save canceled.')
  },()=>$('CSV'))
  $('Another').onclick=()=>work('Select a check for the same site…',async()=>{
    const base=group?.data??opened
    const other=await pickFile()
    if(!other){status('Open canceled.');return}
    const data=await combinePoseChecks([base,other],current(),null,true,run)
    displayGroup(data,await verifyPackage(data,current(),run),false)
    status('Verified together. Remove columns to export a subset.')
  },()=>$('Review'))
  $('Save').onclick=()=>work('Building check…',async()=>{
    if(group){
      await refreshGroup()
      if(!dialog.open)return
      const out=await io.write('pscheck','Pose review r'+group.data.witness.revision,JSON.stringify(group.data))
      status(out?'Saved. Only selected poses were included.':'Save canceled.')
      return
    }
    clear()
    validSource()
    let job
    if($('Docking').checked){
      job=await poseJob(poses[+$('Rank').value],reviewedJob)
    }else if($('Archive').checked){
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
  async function pickFile(){
    const file=await io.open('pscheck')
    if(!file)return null
    try{return JSON.parse(file.text)}catch{throw Error('Choose an intact .pscheck file.')}
  }
  $('Open').onclick=()=>work('Select a check package…',async()=>{
    clear()
    const data=await pickFile()
    if(!data){explain();status('Open canceled.');return}
    status('Replaying the project…')
    const result=await verifyPackage(data,current(),run)
    if(!dialog.open)return
    if(data.comparison){
      displayGroup(data,result,false)
      status('Verified offline. Review contacts or remove poses before saving.')
      $('Review').focus()
      return
    }
    show(data,result)
    opened=data
    status(result.canRestore?'Verified offline. A new tab leaves your originals unchanged.':'The active tab matches. No source copy was included.')
    if(!result.canRestore)$('Review').focus()
  })
  $('View').onclick=()=>work('Reconstructing the selected pose…',async()=>{
    if(!posed||!verified)return
    if(!verified.canRestore)validSource()
    const copy=openPoseCopy(verified.doc,posed)
    dialog.close()
    add(copy)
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
  $('Source').disabled=$('Archive').disabled=$('Docking').disabled=false
  $('Site').disabled=!selected||selected.hetero
  if(!$('Site').disabled)$('SiteHint').textContent='Link '+(selected.chain||'–')+' · '+selected.name+' '+selected.number+selected.icode+' to this exact revision.'
  sketchAvailable=!!sketch?.regions.some(r=>r.kind!=='avoid'&&r.priority!=='excluded')
  $('Sketch').disabled=!sketchAvailable
  $('SketchHint').textContent=$('Sketch').disabled?'Add a target in Easy-Scaffold at this revision.':
    sketch.regions.length+' targets · '+sketch.grid+' Å · seed '+sketch.seed+' · include layout scores'
  $('Observation').disabled=!doc.observation
  controls()
  status('Save a check or open an existing one to verify it.')
  if(poseSelection){
    if(poseSelection.site&&!$('Site').disabled)$('Site').checked=true
    if(poseSelection.linked&&doc.observation)$('Observation').checked=true
    explain()
    await dockingJobs(poseSelection)
  }
}
