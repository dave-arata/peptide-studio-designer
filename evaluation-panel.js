import {openPairedReview,measurement} from './evaluation-review.js'
import {saveAudit,openAudit} from './evaluation-replay.js'
import {rules,checkedCase,entry,exposure,checkCases,freezePlan,restorePlan,taskFor,audit,auditCSV,preparePanel} from './evaluation-plan.js'

const el=(tag,...items)=>{const b=document.createElement(tag);b.append(...items);return b}
const pc=x=>(100*x).toFixed(1)+'%'
const resultText=measurement
const score=s=>s.hits+' / '+s.n+'  ('+s.interval.map(pc).join(' – ')+')'
const block=(cls,...items)=>{const b=el('div',...items);b.className=cls;return b}
function table(titles,rows){
  const t=el('table'),tr=t.createTHead().insertRow()
  titles.forEach(s=>tr.append(Object.assign(el('th',s),{scope:'col'})))
  const body=t.createTBody()
  for(const row of rows){
    const line=body.insertRow()
    for(const item of row)line.insertCell().append(item)
  }
  return block('epTable',t)
}

export function openEvaluation({io,session:s,checked,info,read,offline,preflight}){
  if(document.getElementById('evalPlan'))return
  const d=el('dialog')
  d.id='evalPlan'
  d.setAttribute('aria-labelledby','epTitle')
  d.innerHTML='<header><h2 id="epTitle">Paired evaluation</h2><button id="epOpen">Open plan…</button><button id="epClose">Back to prediction</button></header>'+
    '<section><div id="epIntro"><strong>Direct Boltz-2 · physics off vs on</strong><p id="epRules"></p></div>'+
    '<div id="epPanels"><div><strong>Reference panel</strong><p id="epHint"></p></div>'+
    '<button id="epProtocol" title="Recheck the bundled X-ray structures against the saved CPU plan. No jobs are submitted.">Open PDB benchmark</button>'+
    '<button id="epPublic" class="outline">Use PDB inputs</button><button id="epImport" class="outline">Import panel…</button></div>'+
    '<div id="epLoading" hidden><progress id="epProgress" aria-label="Reference and molecule checks"></progress><button id="epStop">Stop checking</button></div>'+
    '<div id="epDraft"><div class="epForm"><label>Population, data source and eligibility<textarea rows="3" id="epScope" maxlength="240" placeholder="Which cases qualify and where did they come from?"></textarea></label>'+
    '<label>Compute<select id="epDevice"><option>CPU</option><option>CUDA</option></select></label>'+
    '<label>Seed<input id="epSeed" type="number" value="149" min="1" max="2147483647"></label></div>'+
    '<details id="epManual" open><summary>Register a case individually</summary><p id="epInput"></p><div class="epForm">'+
    '<label>Case ID<input id="epCode" maxlength="40" placeholder="e.g. PDB ID"></label>'+
    '<label>Split<select id="epRole"><option>Development</option><option>Held out</option><option>Excluded</option></select></label>'+
    '<label>Protein family<input id="epFamily" maxlength="40"></label><label>Chemical series<input id="epSeries" maxlength="40"></label>'+
    '<label>Training overlap<select id="epTraining"></select></label></div>'+
    '<div class="epForm"><label>Source, review note or reason for exclusion<input id="epReason" maxlength="180"></label><button id="epAdd">Add case</button></div>'+
    '<small>Use consistent family and series IDs. For an invalid input, select Excluded and record the reason. This draft stays in memory while the prediction window is open.</small></details></div>'+
    '<div id="epLocked"></div><div id="epRows"></div><div id="epStats"></div>'+
    '<details><summary>How each target counts</summary><div id="epMethod"></div></details></section>'+
    '<footer><span role="status" id="epStatus"></span><button id="epNew">New draft</button><button id="epAudit">Refresh results</button>'+
    '<button id="epCSV">Per-case CSV</button><button id="epReview" class="outline">Review &amp; save…</button><button id="epFreeze" class="primary">Freeze and save…</button></footer>'
  const $=id=>d.querySelector('#ep'+id)
  let busy=false,prepared,problem,stopping=false
  const status=(message,warn=false)=>{$('Status').textContent=message;$('Status').classList.toggle('epError',warn)}
  const guard=fn=>async()=>{
    if(busy)return
    busy=true
    const enabled=[...d.querySelectorAll('button:enabled,select:enabled,input:enabled,textarea:enabled')].filter(n=>n!==$('Stop'))
    enabled.forEach(n=>n.disabled=true)
    try{await fn()}catch(e){status(e.message,true)}
    finally{
      busy=false
      enabled.forEach(n=>n.disabled=false)
      fields()
    }
  }
  const btn=(text,fn)=>Object.assign(el('button',text),{onclick:guard(fn)})
  const fields=()=>{
    if(busy)return
    for(const id of ['Family','Series','Training'])$(id).disabled=$('Role').value==='Excluded'
    $('Add').disabled=!prepared&&$('Role').value!=='Excluded'
    $('Freeze').disabled=s.rows.length<2
    $('Review').disabled=$('CSV').disabled=!s.report
  }
  $('Rules').textContent=rules.endpoint+'. One prediction per setting, using the same seed. The first submitted pair counts.'
  $('Method').append(...[rules.population+'.',rules.count,rules.missing,rules.uncertainty,rules.overlap,
    'The bundled reference panel has three human X-ray complexes from the PDB. The five prior pilot cases are development controls. The 12 excluded cases have screening notes. Two ligands have contacts with neighboring crystal copies. Training overlap remains unknown.',
    'A .pspanel stores the test sequences, ligand graphs and reference coordinates. Import caches the reference files locally. The .psplan contains fingerprints only. Reimport the same panel to reconnect the references after reopening a plan.',
    'The current runner requests 3 recycles and 200 sampling steps. Each local inference process has a 12-hour timeout. This is a ceiling, not an estimate.',
    'Family and series assignments are supplied by the reviewer. An acyclic molecule has no Murcko ring framework. These checks cannot rule out undisclosed training examples or sequence similarity.',
    'Stage the matching local model cache before releasing tasks. Each setting uses a separate inference process. CPU memory is the process peak resident set. GPU memory covers PyTorch allocations only. Missing measurements stay blank.',
    'A plan saves input fingerprints, case labels, review notes and settings. It omits structures, local paths and sequences. A checksum detects changes to a saved plan. It cannot authenticate the author or certify when a plan was written.',
    'Results use the current local Scheduler history. Removing a task can remove evidence of a previous attempt. Keep the original plan, queue records and CSV together.'].map(v=>el('p',v)))
  for(const key of exposure)$('Training').add(new Option(key,key))
  try{if(checked)prepared=checkedCase(info)}catch(e){problem=e.message}
  $('Input').textContent=prepared?'Checked · '+info.sequence.length+' residues · '+info.heavyAtoms+' ligand atoms · '+(prepared.proteinRef?'reference supplied':'no reference · development only')+' · '+(prepared.scaffold==='acyclic'?'acyclic ligand':'scaffold '+prepared.scaffold.slice(0,10)):
    problem||'Choose Back to prediction and use Check inputs. Include both experimental reference files for held-out cases.'
  for(const [field,key] of [['Scope','scope'],['Device','platform'],['Seed','seed']]){
    $(field).value=s[key]??$(field).value
    $(field).oninput=()=>{s[key]=$(field).value}
  }
  $('Role').onchange=fields
  $('Stop').onclick=()=>{stopping=true;status('Stopping after this input check…')}
  function loadPanel(bundled,useProtocol=false){
    return guard(async()=>{
      if(!s.plan&&s.rows.length&&!confirm('Replace the current draft after all panel checks pass?'))return
      const panel=await(bundled?io.example('paired-inputs'):io.open('pspanel'))
      if(!panel)return
      const plan=useProtocol?await restorePlan(await io.example('paired-protocol')):s.plan
      stopping=false
      $('Loading').hidden=false
      try{
        const prepared=await preparePanel(panel,async checked=>{
          const answer=await read({preview:checked})
          if(stopping||!d.open)throw Error('Stopped. The register is unchanged.')
          return answer
        },plan,(code,index,total)=>{
          $('Progress').max=total
          $('Progress').value=index-1
          status('Checking '+code+' · '+index+' of '+total+' with local Scheduler. No prediction will run.')
        })
        if(useProtocol){
          if(prepared.scope!==plan.protocol.scope)throw Error('The bundled reference population changed.')
          s.plan=plan
          s.rows=plan.protocol.rows
        }else if(!s.plan){
          s.rows=prepared.rows
          $('Scope').value=s.scope=prepared.scope
          $('Manual').open=false
        }
        s.inputs=prepared.inputs
        s.panel={name:prepared.name,sha256:prepared.sha256}
        if(s.plan)await refresh()
        else render()
        status(prepared.inputs.size+' reference pairs checked · '+(s.plan?'reconnected to the frozen plan.':'review before freezing.')+' No jobs submitted.')
      }finally{$('Loading').hidden=true}
    })
  }
  $('Public').onclick=loadPanel(true)
  $('Protocol').onclick=loadPanel(true,true)
  $('Import').onclick=loadPanel(false)
  function attach(){
    if(!prepared)return
    for(const r of s.rows)if(r.role==='Held out'&&r.key.input===prepared.input)
      s.inputs.set(r.code,{checked:{...checked},info:structuredClone(info)})
  }
  async function refresh(){
    s.report=null
    render()
    status('Checking Scheduler submissions and saved report checksums…')
    const checks=new Map()
    const report=await audit(s.plan,async req=>{
      const receipt=await read(req)
      if(req.id&&receipt.structureChecks)checks.set(req.id,Object.fromEntries(
        Object.entries(receipt.structureChecks).filter(([arm,q])=>['plain','potentials'].includes(arm)&&
          typeof q?.model==='string'&&receipt.report?.records?.['complex_'+arm]===q.model)))
      return receipt
    })
    s.checks=checks
    if(!d.open)return
    s.report=report
    render()
    status(report.pending?report.pending+' target(s) outstanding. Results are interim.':'Review the individual rows before interpreting the rates.')
  }
  let remote=false
  function queue(r){
    if(!s.inputs.has(r.code))return 'Recheck inputs'
    const available=preflight?.[s.plan.protocol.platform]
    if(!remote&&available&&(!available.ready||!available.cached))return 'Local setup needed'
    const add=btn('Queue pair',async()=>{
      if(offline)throw Error('Job submission is disabled in the isolated preview.')
      const available=s.inputs.get(r.code)
      const params={...taskFor(s.plan,r,available.checked,available.info)}
      if(remote&&preflight?.sshCPU&&s.plan.protocol.platform==='CPU')params.pairHost=preflight.sshCPU
      const history=await read({plan:s.plan.sha256})
      if(history.jobs.some(j=>j.key===params.planKey)){await refresh();return}
      const receipt=await io.compute('request',{kind:'analysis_boltz',action:'submit',target:'local',receipt:true,
        name:'Paired evaluation · '+r.code+(params.pairHost?' · SSH CPU':''),params,hold:true})
      if(!receipt?.id)throw Error('Check Scheduler before trying again. No task ID returned.')
      await io.pane('refresh')
      await refresh()
      status(receipt.created===false?'Already registered as '+receipt.id.slice(0,8)+'. No duplicate submitted.':'Saved '+receipt.id.slice(0,8)+' in Scheduler. Release the held task to start.')
    })
    add.dataset.agentJob='new'
    add.setAttribute('aria-label','Queue paired evaluation for '+r.code)
    return add
  }
  function render(){
    const frozen=!!s.plan,p=s.plan?.protocol
    if(!frozen||p.platform!=='CPU'||!preflight?.sshCPU)remote=false
    for(const k of ['Draft','Freeze','Protocol'])$(k).hidden=frozen
    for(const k of ['Locked','New','Audit','CSV','Review','Stats'])$(k).hidden=!frozen
    const held=s.rows.filter(x=>x.role==='Held out').length
    const n=held*2
    $('Public').textContent=frozen?'Reattach PDB inputs':'Use PDB inputs'
    $('Hint').textContent=s.panel?s.panel.name+' · '+s.panel.sha256.slice(0,12)+' · '+s.inputs.size+' pairs attached':
      frozen?'Reattach the original inputs with their matching panel.':'Open the frozen CPU plan for 3 X-ray structures or use their inputs in a new draft. Checks run locally.'
    $('Hint').title=s.panel?.sha256||''
    $('Rows').replaceChildren(el('h3','Case register · '+held+' held out · '+n+' planned predictions'))
    if(n)$('Rows').append(el('small','Each setting uses one sample. Up to '+n*12+' inference hours in series at the 12-hour timeout per prediction.'))
    if(s.rows.length){
      const headers=['ID','Split','Family / series','Training overlap','Framework','Note']
      if(!frozen)headers.push('Edit')
      function row(r,i){
        const cells=[r.code,r.role,r.key?r.family+' / '+r.series:'—',r.training||'—',r.key?.scaffold.slice(0,10)||'—',r.reason||'—']
        if(!frozen)cells.push(btn('Remove',()=>{s.rows.splice(i,1);s.inputs.delete(r.code);s.panel=null;render();status('Removed '+r.code)}))
        return cells
      }
      const split=role=>s.rows.flatMap((r,i)=>r.role===role?[row(r,i)]:[])
      if(held)$('Rows').append(table(headers,split('Held out')))
      for(const role of ['Development','Excluded']){
        const other=split(role)
        if(other.length){
          const details=el('details',el('summary',role+' · '+other.length),table(headers,other))
          details.open=s.rows.length<6
          $('Rows').append(details)
        }
      }
    }else $('Rows').append(el('p','Add at least one development record and one separate held-out target.'))
    $('Stats').replaceChildren()
    if(frozen){
      $('Locked').replaceChildren(el('strong',p.scope),el('p',p.platform+' · seed '+p.seed+' · frozen '+new Date(p.created).toISOString()),
        el('code',s.plan.sha256),el('p',s.inputs.size===held?'All held-out inputs attached. Each new pair stays on hold until released in Scheduler.':'Reattach a matching panel above or check a case individually in Predict complex.'))
    }
    if(frozen){
      const availability=preflight?.[p.platform]
      if(p.platform==='CPU'&&preflight?.sshCPU){
        const toggle=Object.assign(el('input'),{type:'checkbox',id:'epSSH',checked:remote})
        toggle.onchange=()=>{remote=toggle.checked;render();$('SSH').focus()}
        $('Locked').append(el('label',toggle,' Run new pairs on the Linux CPU over SSH · '+preflight.sshCPU),
          el('small','Release in Scheduler sends sequence, ligand SMILES and seed to this host. Reference files stay here. Leave Scheduler online to collect each pair and dispatch the next.'))
      }
      if(!remote&&availability&&(!availability.ready||!availability.cached)){
        const message=availability.ready?'Install the model cache before submitting a pair.':'Set up the local '+p.platform+' prediction runtime and cache before submitting a pair.'
        $('Locked').append(el('strong',message+' Planning and report review remain available.'))
      }
    }
    if(s.report){
      const {stats,gained,lost,rows,pending}=s.report
      const measured=rows.some(x=>[x.plain,x.potentials].some(v=>Number.isFinite(v.rmsd)))
      $('Stats').append(el('h3',!measured?'No verified measurements yet':pending?'Interim recovery · missing arms count as misses':'Recovery across planned targets'),
        el('p',!measured?'The plan includes '+held+' targets. Each pair runs with physics off and on.':'Physics off  '+score(stats.plain)+'     ·     Physics on  '+score(stats.potentials)+'     ·     Gained '+gained+' / lost '+lost),
        el('small','95% Wilson intervals by target. Differences include failed arms. The CSV includes the per-case contacts, transfer clashes, elapsed time and memory when available.'),
        table(['Case','First attempt','Physics off','Physics on','Later attempts'],rows.map(x=>{
          const row=s.rows.find(r=>r.code===x.code)
          return [x.code,x.id?x.state+' · '+x.id.slice(0,8):queue(row),resultText(x.plain),resultText(x.potentials),String(Math.max(0,x.attempts.length-1))]
        })))
      const details=rows.flatMap(row=>Object.entries(s.checks?.get(row.id)||{}).filter(([arm,test])=>
        row.state==='Complete'&&test.counts?.length===5).map(([arm,test])=>{
        const [centers,inverted,flat,bonds,outside]=test.counts
        return [row.code,arm==='plain'?'Off':'On',test.passed?'Passed':'Failed',inverted+' / '+centers,flat+' / '+centers,outside+' / '+bonds]
      }))
      if(details.length)$('Stats').append(el('h3','Boltz chemistry checks'),
        el('small','Separate from pose recovery. Counts apply only to checked features. Unavailable checks are omitted.'),
        table(['Case','Physics','Structure','Inverted','Flattened','Bond lengths outside range'],details))
    }
    fields()
  }
  $('Add').onclick=guard(()=>{
    const get=key=>$(key).value.trim()
    const r=entry({code:get('Code'),role:get('Role'),family:get('Family'),series:get('Series'),
      training:get('Training'),reason:get('Reason')},prepared)
    s.rows=checkCases([...s.rows,r])
    s.panel=null
    attach()
    for(const f of ['Code','Family','Series','Reason'])$(f).value=''
    $('Training').selectedIndex=0
    render()
    status('Added '+r.code+'. Use Back to prediction to check the next input.')
  })
  $('Freeze').onclick=guard(async()=>{
    const plan=await freezePlan({rows:s.rows,scope:$('Scope').value.trim(),platform:$('Device').value,seed:$('Seed').valueAsNumber})
    const saved=await io.write('psplan','Evaluation '+plan.sha256.slice(0,10),JSON.stringify(plan,null,2),null)
    if(!saved)return
    s.plan=plan;s.rows=plan.protocol.rows
    await refresh()
  })
  $('Open').onclick=guard(async()=>{
    const source=await io.open('psplan')
    if(!source)return
    const plan=await restorePlan(source.text)
    if(!s.plan&&s.rows.length&&!confirm('Replace the current unsaved draft?'))return
    s.inputs.clear();s.panel=null;s.plan=plan;s.rows=plan.protocol.rows;attach()
    await refresh()
  })
  $('New').onclick=guard(()=>{
    s.inputs.clear();s.panel=null;s.rows=[];s.report=null;s.plan=null
    $('Manual').open=true
    $('Scope').value=s.scope=''
    render();status('New draft. The saved plan is unchanged.')
  })
  $('Review').onclick=guard(()=>{openPairedReview({io},{plan:s.plan,report:s.report})})
  $('CSV').onclick=guard(async()=>{
    const cleaned=await openAudit(await saveAudit(s.plan,s.report))
    await io.write('csv','Paired evaluation '+s.plan.sha256.slice(0,10),auditCSV(cleaned.plan,cleaned.report),null)
  })
  $('Audit').onclick=guard(refresh)
  $('Close').onclick=()=>d.close()
  d.oncancel=e=>{if(busy)e.preventDefault()}
  d.onclose=()=>d.remove()
  document.body.append(d);d.showModal()
  attach();render()
  if(s.plan)guard(refresh)()
}
