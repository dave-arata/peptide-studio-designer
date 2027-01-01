import {scopeLabel} from './workspace-tools.js'
import {csv} from './reports.js'
import {directStudy,rankStudy,proteinSequence,workspaceInputs,recommendedPhysics} from './complex-inputs.js'

const kind='analysis_boltz'
const linux='Linux CPU via SSH',gpu='Linux GPU via SSH',colab='Export Colab notebook',zip='Import Colab results'
const external=['Import Boltz-2 model','Import Chai-1 model']
const choices=['CPU','CUDA',linux,gpu,colab,zip,...external]
const settings=[recommendedPhysics,'Without potentials','With and without potentials']
const name=k=>({plain:'Standard',potentials:'Physics potentials',imported:'Imported model'})[k]??k
const df=n=>Number.isFinite(n)?n.toFixed(2):'—'
const num=(n,hit)=>n==null?'—':(hit?'✓ ':'')+df(n)
const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
const read=(io,p)=>io.compute('request',{kind,action:'evaluation',...p})
const proof=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof
const base=file=>file.split(/[\\/]/).at(-1)||''
export function parameters({study,job,chain='',platform='CPU',physics=recommendedPhysics,seed=149,samples=1,prediction='',
    sequence,smiles='',ligandFile='',molBlock='',referenceProtein='',referenceLigand=''}){
  study??=job?rankStudy:directStudy
  if(!choices.includes(platform))throw Error('Choose a supported source.')
  if(!settings.includes(physics)||!Number.isInteger(seed)||seed<1||seed>2147483647||
      !Number.isInteger(samples)||samples<1||samples>5)throw Error('Choose 1–5 samples and a valid seed.')
  if(!/^[A-Za-z0-9]?$/.test(chain))throw Error('Choose a single receptor chain.')
  const p={study,platform,chain,physics,seed,samples}
  if(study===directStudy){
    if(job)throw Error('A direct prediction cannot use a docking job.')
    p.sequence=proteinSequence(sequence)
    if([smiles.trim(),molBlock,ligandFile].filter(Boolean).length!==1)throw Error('Select a ligand, paste a SMILES string or choose a ligand file.')
    if(smiles.trim()){
      if(/\s/.test(smiles.trim()))throw Error('Enter a single SMILES string without a compound name.')
      p.smiles=smiles.trim()
    }else if(molBlock)p.molBlock=molBlock
    else p.ligandFile=ligandFile
    if(Boolean(referenceProtein)!==Boolean(referenceLigand))throw Error('Select both the reference protein and its bound ligand, or clear the reference.')
    if(referenceProtein)Object.assign(p,{referenceProtein,referenceLigand})
  }else if(study===rankStudy&&/^[a-f0-9]{32}$/.test(job))p.job=job
  else throw Error('Choose a completed docking search.')
  if(platform===zip||external.includes(platform)){
    if(!prediction)throw Error('Choose a result file.')
    p.prediction=prediction
  }
  return p
}
export function checkedParameters(params,preview){
  if(!preview?.smiles||preview.sequence!==params.sequence)throw Error('The checked inputs changed. Check the sequence and ligand again.')
  const {molBlock,ligandFile,...checked}=params
  return {...checked,smiles:preview.smiles}
}
export function recoveryText(ref){
  if(!ref||!Number.isFinite(ref.rmsd)||!Number.isFinite(ref.cutoff))return 'Unknown'
  const margin=ref.rmsd-ref.cutoff
  const distance=margin<0.005?'<0.005':margin.toFixed(2)
  const result=ref.recovered?'within cutoff':'missed by '+distance+' Å'
  return ref.rmsd.toFixed(3)+' Å · '+result+' (≤ '+ref.cutoff+' Å)'
}
export function exportRows(report){
  if(report.direct){
    const d=report.direct
    return csv([['Setting','Source_chain','Residues','SMILES','Charge','Heavy_atoms','Confidence','Nearest_A','Short_contacts',
      'Contact_residues','Reference_fit_A','Reference_ligand_RMSD_A','Cutoff_A','Recovered','Contacts_retained',
      'Reference_contacts','Transferred_short_contacts','Model_SHA256','Warnings','Boltz_structure_checks','Centers_checked','Inverted','Flattened','Bonds_checked','Out_of_range','Check_source_SHA256'],
      ...Object.entries(d.models).map(([arm,m])=>{
        const r=m.reference
        return [arm,d.chain,d.sequence?.length,d.smiles,d.charge,d.heavyAtoms,m.confidence,m.minDistance,m.clashes,m.contacts,
          r?.fit,r?.rmsd,r?.cutoff,r?.recovered,r?.retained,r?.contacts,r?.transferClashes,m.sha256,
          [...(d.warnings||[]),...(m.warnings||[]),...(r?.warnings||[])].join(' · '),
          report.structureChecks?.[arm]?.passed,...(report.structureChecks?.[arm]?.counts||Array(5).fill(null)),report.structureChecks?.[arm]?.source]
      })])
  }
  const comparison=report.comparison??(report.orders&&report.rows?report:null)
  if(comparison){
    const fields=[...new Set(comparison.rows.flatMap(r=>Object.keys(r)))]
    return csv([fields,...comparison.rows.map(r=>fields.map(k=>r[k]))])
  }
  if(report.validation)return csv([['Structure','Group','Setting','State','RMSD_A','Recovered','Protein_fit_A','Bond_flags','SHA256'],
    ...report.validation.rows.flatMap(r=>Object.entries(r.arms).map(([a,v])=>[r.code,r.group,a,v.status,v.rmsd,v.hit,v.fit,v.bondFlags,v.sha256]))])
  return csv([['Docking_job','Chain','Setting','Agreement_rank','Original_seed','Original_rank','Original_score','Agreement_A','Protein_fit_A','Prediction_SHA256'],
    ...Object.entries(report.rankings).flatMap(([a,r])=>r.poses.map(p=>[r.id,r.chain,a,p.overallRank,p.seed,p.rank,p.score,p.agreement,r.fit,r.predictionSha256]))])
}

export function boltzReview({io,project=null,job=null,inspect=null,open=null,showQueue=null,addToCampaign=null,jobId='',fixture=null}){
  if(document.getElementById('boltzReview'))return
  if(!document.getElementById('bzStyle'))document.head.append(Object.assign(el('link'),{
    id:'bzStyle',rel:'stylesheet',href:new URL('./boltz-review.css',import.meta.url).href}))
  const d=el('dialog')
  d.id='boltzReview'
  d.setAttribute('aria-labelledby','bzTitle')
  d.innerHTML=`<header><h2 id="bzTitle">Boltz-2</h2><span id="bzSubtitle"></span><button id="bzPlan">Evaluation plan…</button><button id="bzRefresh">Refresh</button><button id="bzClose">Done</button></header>
    <div id="bzContent"><section id="bzSetup" aria-label="Prediction setup">
    <div id="bzMode" role="group" aria-label="Workflow"><button id="bzPredict">Predict complex</button><button id="bzRank">Rank Vina poses</button></div>
    <h3 id="bzHead" hidden></h3>
    <label id="bzPick">Saved Vina search<select id="bzDock"></select></label>
    <div id="bzDirect">
      <label>Protein<select id="bzProtein"></select></label>
      <textarea id="bzSequence" aria-label="Protein sequence" spellcheck="false" rows="2" maxlength="15000" placeholder="Paste one-letter sequence or FASTA"></textarea>
      <small id="bzProteinNote"></small>
      <label>Ligand<select id="bzLigand"></select></label>
      <textarea id="bzSmiles" aria-label="Ligand SMILES" spellcheck="false" rows="2" maxlength="4096" placeholder="Paste an isomeric SMILES string"></textarea>
      <button id="bzLigandFile" hidden>Choose SDF, MOL or SMI…</button>
      <small id="bzLigandNote"></small>
      <details id="bzReference"><summary>Experimental reference (optional)</summary>
        <p class="bzFine">Provide a matching single-chain protein and its bound ligand in the same coordinates. Used only for evaluation.</p>
        <button id="bzRefProtein">Choose protein PDB…</button><button id="bzRefLigand">Choose bound SDF or MOL…</button>
        <button id="bzClearReference" hidden>Clear reference</button>
      </details>
    </div>
    <p id="bzScope"></p>
    <div id="bzOptions">
    <label id="bzChainRow">Receptor chain<select id="bzChain"></select></label>
    <label>Prediction source<select id="bzDevice"></select></label>
    <div id="bzBudget"><label>Physics potentials<select id="bzArm"></select></label>
    <details id="bzAdvanced"><summary>Sampling settings</summary>
    <div class="bzLine"><label>Seed<input type="number" id="bzSeed" min="1" max="2147483647" value="149"></label>
    <label>Samples<input type="number" id="bzN" min="1" max="5" value="1"></label></div></details></div>
    <button id="bzChoose" hidden>Choose file…</button><small id="bzFile"></small>
    <button id="bzCheck" class="primary">Check inputs</button>
    </div>
    <p id="bzRankNote" class="bzFine">Only the selected receptor chain is aligned. Ligand distances measure agreement with a prediction. Original Vina scores are preserved.</p></section>
    <section id="bzResults" aria-label="Review and results">
      <div id="bzSummary">
        <h3 id="bzSummaryTitle">Review prediction</h3>
        <p id="bzSummaryNote"></p>
        <div id="bzPreview" aria-live="polite"></div>
        <div id="bzRequirements"></div>
        <p id="bzHelp"></p>
        <div class="bzActions"><button class="primary" id="bzRun">Queue prediction</button><button id="bzCampaign" hidden>Add to campaign</button></div>
      </div>
      <label id="bzList">Completed tasks<select id="bzJobs"></select></label>
      <div id="bzBody" aria-live="polite"></div>
    </section></div>
    <footer><span id="bzStatus" role="status"></span><button id="bzCSV" hidden>Save CSV</button><button id="bzQueue">Compute Scheduler</button></footer>`
  const get=n=>d.querySelector('#bz'+n)
  const body=get('Body'),jobs=get('Jobs'),dev=get('Device'),dock=get('Dock'),chain=get('Chain')
  const protein=get('Protein'),sequence=get('Sequence'),ligand=get('Ligand'),smiles=get('Smiles')
  const inputs=workspaceInputs(job||jobId?null:project)
  let epoch=0,catalog={},selected='',report,submitting=false,ticket='',source
  const evaluation={inputs:new Map(),rows:[]}
  let checkedInfo=null
  let direct=!job,ligandFile='',referenceProtein='',referenceLigand='',checked=null,revision=0,checking=false
  const status=(text,error=false)=>{get('Status').textContent=text;get('Status').classList.toggle('bzWarn',error)}
  const guard=fn=>async()=>{try{await fn()}catch(e){status(e.message,true)}}
  const button=(title,action)=>Object.assign(el('button',title,'outline'),{onclick:guard(action)})
  const fixed=job?{id:job.id,name:job.settings.name,chains:job.settings.chains}:null
  get('Subtitle').textContent=jobId?'Results':fixed?'Pose ranking':project?.options?scopeLabel(project):'Protein–ligand modeling'
  get('Subtitle').title=get('Subtitle').textContent
  get('Setup').hidden=get('List').hidden=get('Refresh').hidden=get('Summary').hidden=!!jobId
  get('Content').classList.toggle('bzSingle',!!jobId)
  get('Plan').hidden=!!job||!!jobId
  get('Plan').onclick=guard(async()=>{
    if(checking||submitting)return
    const {openEvaluation}=await import('./evaluation-panel.js')
    if(!d.open)return
    openEvaluation({io,session:evaluation,checked,info:checkedInfo,preflight:catalog.preflight,read:data=>read(io,data),offline:!!fixture||!!proof()})
  })
  get('Mode').hidden=!!job
  if(fixed){get('Head').hidden=false;get('Head').textContent=fixed.name}
  for(const a of settings)get('Arm').add(new Option(a===recommendedPhysics?'With potentials · recommended':a,a))
  for(const v of choices)dev.add(new Option(v==='CPU'?'Local CPU':v==='CUDA'?'Local NVIDIA GPU':v,v))
  for(const [i,item] of inputs.chains.entries())protein.add(new Option(item.label,i))
  protein.add(new Option('Paste sequence or FASTA','paste'))
  protein.value=String(inputs.preferredChain??'paste')
  for(const [i,item] of inputs.ligands.entries())ligand.add(new Option(item.label,i))
  ligand.add(new Option('Paste SMILES','paste'))
  ligand.add(new Option('Open ligand file…','file'))
  ligand.value=String(inputs.preferredLigand??'paste')
  const activeChain=()=>inputs.chains[protein.value]
  let pasted=''
  function changeChain(){
    const c=activeChain()
    sequence.readOnly=!!c
    sequence.value=c?.sequence??pasted
    get('ProteinNote').className=c?.error||c?.warning?'bzWarn':''
    get('ProteinNote').textContent=c?[project.name+' · r'+project.cursor,c.error||c.warning||'Observed residues only.'].join(' · '):
      project?.preview?'Apply or discard the active preview to use the workspace chain.':'One protein, 4–5,000 standard amino acids.'
  }
  function changeLigand(){
    smiles.hidden=ligand.value!=='paste'
    get('LigandFile').hidden=ligand.value!=='file'
    get('LigandFile').textContent=base(ligandFile)||'Choose SDF, MOL or SMI…'
    get('LigandNote').textContent=ligand.value==='paste'&&inputs.unverified?
      'Some workspace compounds lack a verified chemical record. Supply their SMILES or a ligand file.':
      'One molecule, 2–256 heavy atoms.'
  }
  function args(){
    const c=activeChain()
    if(direct&&c?.error)throw Error(c.error)
    return parameters({study:direct?directStudy:rankStudy,job:direct?undefined:source?.id,
      chain:direct?c?.chain:chain.value,platform:dev.value,physics:get('Arm').value,
      seed:get('Seed').valueAsNumber,samples:get('N').valueAsNumber,prediction:selected,sequence:sequence.value,
      smiles:ligand.value==='paste'?smiles.value:'',ligandFile:ligand.value==='file'?ligandFile:'',
      molBlock:inputs.ligands[ligand.value]?.molBlock,referenceProtein,referenceLigand})
  }
  function facts(rows,where){
    const list=el('dl','','bzFacts')
    for(const [k,v] of rows)list.append(el('dt',k),el('dd',v??'—'))
    where.append(list)
  }
  function setup(){
    const v=dev.value,remote=v===linux||v===gpu
    const file=v===zip||external.includes(v)
    get('Predict').setAttribute('aria-pressed',String(direct))
    get('Rank').setAttribute('aria-pressed',String(!direct))
    get('Pick').hidden=direct||!!job
    get('Direct').hidden=!direct
    get('ChainRow').hidden=get('Scope').hidden=get('RankNote').hidden=direct
    get('Options').hidden=!direct&&!source
    get('Scope').textContent=source?'Choose a receptor chain to compare with saved poses.':
      dock.disabled?'Finish a Vina search in Docking and refresh this list.':'Select a completed search to queue a ranking.'
    get('Budget').hidden=external.includes(v)
    get('Choose').hidden=!file
    get('File').textContent=base(selected)
    get('RefProtein').textContent=base(referenceProtein)||'Choose protein PDB…'
    get('RefLigand').textContent=base(referenceLigand)||'Choose bound SDF or MOL…'
    get('ClearReference').hidden=!referenceProtein&&!referenceLigand
    const pre=catalog.preflight?.[v]
    const ready=file?!!selected:remote?catalog.host:v==='CPU'?catalog.cpu:v==='CUDA'?catalog.gpu:true
    const available=pre?pre.ready:ready
    get('Check').hidden=!direct
    get('Check').disabled=submitting||checking
    get('Check').textContent=checking?'Checking…':checked?'Recheck inputs':'Check inputs'
    get('Check').classList.toggle('primary',!checked)
    get('SummaryTitle').textContent=direct?(checked?'Inputs checked':'Review prediction'):'Pose ranking'
    get('SummaryNote').textContent=direct?(checked?'Check the ligand identity before adding this task.':
      'Start from a protein sequence and ligand. Check inputs locally to preview the chemistry before queuing.'):'Rank the original Vina poses by agreement with the predicted ligand.'
    const req=get('Requirements')
    req.replaceChildren()
    if(pre){
      const rows=[['Device',dev.selectedOptions[0].text+' · '+(pre.ready?'Ready':'Setup required')],
        ['Available',df(pre.diskGiB)+' GiB disk · '+df(pre.ramGiB)+' GiB RAM'],
        ['Model files',pre.cached?'Cached':(pre.downloadGiB?'Approx. '+pre.downloadGiB+' GiB to download':'Not cached')]]
      if(pre.cache)rows.push(['Cache',pre.cache])
      facts(rows,req)
      for(const warning of pre.issues||[])req.append(el('p',warning,'bzWarn'))
    }
    get('Help').textContent=remote?(catalog.host?'Sends the sequence and ligand to the configured Linux host when queued. Keep this computer connected.':'No Linux host configured. See the Boltz setup guide.'):
      file?v===zip?'Match the exported settings and choose boltz-results.zip.':'Select a predicted mmCIF with protein chain A and ligand chain B. Geometry and atom mapping must pass.':
      v===colab?'Creates a notebook locally. Review inputs before uploading to Colab.':
      pre?.issues?.length?(!available&&addToCampaign&&direct?'Save a campaign draft while setup is pending.':''):
      !ready?'Install the local runtime with setup-boltz.ps1 in the compute engine.':
      pre?.cached?'Uses the local model cache.':'First use may download model files to the local cache.'
    get('Run').textContent=v===colab?'Queue notebook export':file?'Queue analysis':direct?'Queue prediction':'Queue ranking'
    get('Run').disabled=submitting||!available||(direct?!checked:(!source||chain.selectedIndex<0))
    get('Campaign').hidden=!direct||!addToCampaign
    get('Campaign').disabled=submitting||!checked
  }
  function changed(){
    revision++
    checkedInfo=null
    checked=null
    ticket=''
    checking=false
    get('Preview').replaceChildren()
    status('Ready')
    setup()
  }
  changeChain()
  changeLigand()
  protein.onchange=()=>{changeChain();changed()}
  sequence.oninput=()=>{pasted=sequence.value;changed()}
  ligand.onchange=()=>{changeLigand();changed()}
  smiles.oninput=changed
  dev.onchange=()=>{selected='';changed()}
  get('Arm').onchange=changed
  get('Seed').oninput=get('N').oninput=changed
  get('ClearReference').onclick=()=>{referenceProtein=referenceLigand='';changed()}
  const choose=(type,assign)=>guard(async()=>{
    const before=revision
    const file=await io.boltzFile(type)
    if(file&&d.open&&before===revision){assign(file);changeLigand();changed()}
  })
  get('Choose').onclick=()=>choose(dev.value===zip?'zip':'cif',file=>{selected=file})()
  get('LigandFile').onclick=choose('ligand',file=>{ligandFile=file})
  get('RefProtein').onclick=choose('reference',file=>{referenceProtein=file})
  get('RefLigand').onclick=choose('ligand',file=>{
    if(!/\.(mol|sdf)$/i.test(file))throw Error('Choose a bound reference SDF or MOL file.')
    referenceLigand=file
  })
  get('Check').onclick=guard(async()=>{
    if(checking||submitting||!direct)return
    changed()
    const raw=args(),before=revision
    checking=true
    setup()
    status('Checking chemistry locally…')
    try{
      const info=fixture?.preview??await read(io,{preview:raw})
      if(!d.open||before!==revision)return
      checked=checkedParameters(raw,info)
      checkedInfo=info
      const where=get('Preview')
      facts([['Protein',info.sequence.length+' residues'+(raw.chain?' · chain '+raw.chain:'')],
        ['Ligand',info.smiles],['Chemistry',info.heavyAtoms+' heavy atoms · charge '+info.charge],
        ['Method',external.includes(raw.platform)?raw.platform:raw.physics+' · seed '+raw.seed+' · '+raw.samples+' sample'+(raw.samples===1?'':'s')]],where)
      if(raw.referenceProtein)where.append(el('p','Reference supplied for evaluation only.','bzFine'))
      for(const warning of info.warnings||[])where.append(el('p',warning,'bzWarn'))
      status('Review the checked inputs.')
    }finally{
      if(before===revision&&d.open){
        checking=false;setup()
        if(checked)get('Summary').scrollIntoView({block:'nearest'})
      }
    }
  })
  function table(head,parent=body){
    const t=el('table'),tr=t.createTHead().insertRow()
    head.forEach(h=>tr.append(Object.assign(el('th',h),{scope:'col'})))
    const b=t.createTBody()
    parent.append(t)
    return (...cells)=>{
      const line=b.insertRow()
      cells.forEach(v=>line.insertCell().append(v instanceof Node?v:String(v)))
    }
  }
  function comparison(r){
    body.append(el('h3','First-pose recovery'))
    const group=table(['Seed','Set','Vina','Reordered','Gained / lost'])
    for(const x of r.summary)group(x.seed,x.group,x.vina+'/'+x.n,x.reranked+'/'+x.n,x.gains+' / '+x.losses)
    const seeds=el('select')
    seeds.setAttribute('aria-label','Search seed to inspect')
    for(const seed of new Set(r.rows.map(x=>x.seed)))seeds.add(new Option('Seed '+seed,seed))
    const block=el('div')
    body.append(el('h3','Ligand RMSD after receptor alignment'),seeds,block)
    function draw(){
      block.replaceChildren()
      const row=table(['Structure','Vina Å','Reordered Å','Original rank'],block)
      for(const x of r.rows.filter(r=>String(r.seed)===seeds.value)){
        row(x.code+(x.ligand?' · '+x.ligand:''),num(x.vinaError,x.vina),num(x.selectedError,x.reranked),
          x.usable?x.originalRank:x.count?'Fallback':'—')
        if(x.issue)block.append(el('p',x.code+' · '+x.issue,'bzWarn'))
      }
    }
    seeds.onchange=draw
    draw()
    body.append(el('p','✓ indicates recovery under this task’s scoring rules. Fallback retains the original order. The CSV includes all seeds.','bzFine'))
  }
  function directResult(r,id){
    const m=r.direct
    const arms=Object.keys(m.models)
    const options=el('select')
    options.setAttribute('aria-label','Prediction to inspect')
    for(const arm of arms)options.add(new Option(name(arm),arm))
    if(arms.length>1)body.append(options)
    const scored=Object.values(m.models).filter(x=>typeof x?.reference?.recovered==='boolean')
    if(scored.length)body.append(el('p',scored.filter(x=>x.reference.recovered).length+' / '+scored.length+
      ' models within the reference cutoff for this input · '+(arms.length-scored.length)+' unscored','bzFine'))
    const frame=el('div')
    body.append(frame)
    function draw(){
      const arm=options.value,x=m.models[arm]
      frame.replaceChildren()
      if(!x){frame.append(el('p','No usable prediction was returned.','bzWarn'));return}
      const tag=x.tag||'complex_'+arm
      frame.append(el('h3',name(arm)))
      const diagnostic=r.structureChecks?.[arm]
      if(diagnostic?.model===x.sha256&&diagnostic?.counts?.length===5){
        const [centers,inverted,flat,bonds,outside]=diagnostic.counts
        frame.append(el('p','Boltz structure checks '+(diagnostic.passed?'passed':'failed')+' · '+inverted+' inverted and '+flat+' flattened of '+centers+' stereocenters · '+outside+' of '+bonds+' bond lengths out of range.',diagnostic.passed?'bzFine':'bzWarn'))
      }else if(r.planKey)frame.append(el('p','Boltz structure checks unavailable. Pose recovery alone does not establish chemical validity.','bzFine'))
      if(open&&!id.startsWith('tracked:')&&x.sha256){
        const openButton=button('Open complex in new tab',async()=>{
          const before=epoch
          const res=await read(io,{id,model:tag})
          if(!d.open||before!==epoch||options.value!==arm)return
          if(res.sha256!==x.sha256)throw Error('Model identity changed.')
          await open(res.model,(r.engine||'Boltz-2')+' · '+name(arm)+' · '+id.slice(0,7),r.engine||'Boltz-2')
          d.close()
        })
        openButton.className='primary'
        frame.append(openButton)
      }
      facts([['Protein',m.sequence.length+' residues'+(m.chain?' · source chain '+m.chain:'')],
        ['Ligand',m.smiles],['Chemistry',m.heavyAtoms+' heavy atoms · charge '+m.charge],
        ['Confidence',Number.isFinite(x.confidence)?df(x.confidence):'Unavailable'],
        ['Nearest contact',df(x.minDistance)+' Å'],['Pairs under 2 Å',x.clashes],['Residues within 4 Å',x.contacts]],frame)
      for(const warning of [...(m.warnings||[]),...(x.warnings||[])])frame.append(el('p',warning,'bzWarn'))
      if(x.clashes>0)frame.append(el('p','Check short contacts in the predicted model before interpreting this pose.','bzWarn'))
      const ref=x.reference
      if(ref){
        frame.append(el('h3','Experimental reference'))
        facts([['Alignment',ref.alignment],['Receptor fit',df(ref.fit)+' Å'],
          ['Ligand RMSD',recoveryText(ref)],
          ['Contacts retained',ref.retained+' / '+ref.contacts],['Extra contacts',ref.extraContacts],['After transfer',ref.transferClashes+' pairs under 2 Å · nearest '+df(ref.transferMinDistance)+' Å']],frame)
        if(ref.transferClashes>0)frame.append(el('p','Transferring this ligand to the reference receptor introduces short contacts. Inspect the original complex separately.','bzWarn'))
        for(const warning of ref.warnings||[])frame.append(el('p',warning,'bzWarn'))
        if(ref.atomErrors?.length){
          const detail=el('details')
          detail.append(el('summary','Atom contributions to the error'))
          const add=table(['Atom','Error Å','Squared error %'],detail)
          for(const a of ref.atomErrors)add(a.atom,df(a.distance),df(a.percent))
          frame.append(detail)
        }
      }else frame.append(el('p','No experimental reference. Pose recovery is unknown.','bzFine'))
      frame.append(el('p','Confidence and contact counts describe a prediction. They cannot establish binding affinity.','bzFine'))
      const details=el('details')
      details.append(el('summary','Model details'))
      const metadata=[['Method',r.engine||'Boltz-2'],['Source',r.platform],['Runtime version',r.release],
        ['Physics',r.physics],['Seed',r.seed],['Samples',r.samples],['Input mode',r.alignment],
        ['Elapsed',Number.isFinite(r.elapsedSeconds)?df(r.elapsedSeconds)+' s':null],['Weights',r.weightsRelease],
        ['Expected weights SHA-256',r.expectedWeightsSha256],['Model SHA-256',x.sha256],['Sequence SHA-256',m.sequenceSha256],
        ['Ligand SHA-256',m.smilesSha256],['Sequence',m.sequence],['Contact positions',x.contactPositions?.join(', ')]]
      facts(metadata.filter(([,value])=>value!=null),details)
      frame.append(details)
    }
    options.onchange=draw
    draw()
  }
  function result(r,id){
    body.replaceChildren()
    const v=r.validation
    if(r.name)body.append(el('h3',r.name))
    if(r.notebook){
      body.append(el('h3','Notebook ready'),el('p','Open the task output in Compute Scheduler. Review boltz.ipynb, then run it in a GPU Colab runtime. Return to import the downloaded ZIP with the same inputs and sampling settings.'))
    }else if(r.direct){
      directResult(r,id)
    }else if(r.comparison){
      comparison(r.comparison)
    }else if(v){
      body.append(el('h3','Pose recovery'))
      const arms=Object.keys(v.summary)
      const add=table(['Setting','Recovered','Failed','Mean Å'])
      for(const a of arms){
        const g=v.summary[a]
        add(name(a),g.hits+' / '+g.n,g.failed,df(g.mean))
      }
      if(v.paired)body.append(el('p','With potentials · '+v.paired.gained+' gained, '+v.paired.lost+' lost. Both settings recovered '+v.paired.both+'.'))
      const row=table(['Protein and ligand',...arms.map(a=>name(a)+' Å')])
      for(const x of v.rows){
        const cells=arms.map(a=>{
          const o=x.arms[a],tag=x.code+'_'+a
          if(!o)return '—'
          const label=o.status==='ok'?num(o.rmsd,o.hit)+(o.bondFlags?' ⚠':''):'Failed'
          const canOpen=open&&o.status==='ok'&&!id.startsWith('tracked:')
          const b=canOpen?button(label,async()=>{
            const before=epoch
            const res=await read(io,{id,model:tag})
            if(!d.open||epoch!==before)return
            if(res.sha256!==o.sha256)throw Error('Model identity changed.')
            open(res.model,x.code+' · '+name(a));d.close()
          }):el('span',label)
          b.title=o.error||'Cα fit '+df(o.fit)+' Å · '+(o.bondFlags||0)+' bond length flags'
          return b
        })
        row(x.code+(x.title?' · '+x.title:''),...cells)
      }
      body.append(el('p','✓ indicates recovery under this task’s scoring rules. The CSV includes failed predictions.','bzFine'))
    }else if(r.rankings){
      const options=el('select')
      options.setAttribute('aria-label','Ranking to inspect')
      for(const a of Object.keys(r.rankings))options.add(new Option(name(a),a))
      function draw(){
        const which=options.value,data=r.rankings[which]
        body.replaceChildren(el('h3','Poses nearest the prediction'),options)
        body.append(el('p',data.name+' · chain '+(data.chain||'blank')+' · Cα fit '+df(data.fit)+' Å · '+r.engine))
        for(const msg of data.warnings)body.append(el('p',msg,'bzWarn'))
        const row=table(['New rank','Seed','Vina rank','Score','Distance Å'])
        for(const p of data.poses){
          const canInspect=inspect&&job?.id===data.id&&job.poses.some(q=>q.rank===p.rank&&q.seed===p.seed)
          row(canInspect?button('View '+p.overallRank,()=>{inspect(p);d.close()}):p.overallRank,p.seed,p.rank,df(p.score),df(p.agreement))
        }
        if(!inspect)body.append(el('p','Open Docking → Poses on the source search to inspect the coordinates.','bzFine'))
        body.append(el('p',data.note,'bzFine'))
      }
      options.onchange=draw
      draw()
    }
    report=r
    get('CSV').hidden=!v&&!r.comparison&&!r.rankings&&!r.direct
    for(const [label,msg] of Object.entries(r.issues||{})){
      const arm=label.replace(/^complex_/,'')
      const diag=r.structureChecks?.[arm]
      const detail=diag?.counts?.length===5&&diag.model===r.records?.[label]?
        ' Boltz flagged '+diag.counts[1]+' inverted and '+diag.counts[2]+' flattened stereocenters out of '+diag.counts[0]+' checked.':''
      body.append(el('p',label+' · '+msg+detail,'bzWarn'))
    }
  }
  function clearResult(){
    report=null
    get('CSV').hidden=true
    body.replaceChildren()
  }
  async function review(id){
    const current=++epoch
    clearResult()
    if(!id){
      body.append(el('p',jobs.disabled?'Completed results will appear here. Open Compute Scheduler to follow queued or running tasks.':'Choose a completed task above to inspect its results.','bzFine'))
      status('Ready')
      return
    }
    status('Opening result…')
    try{
      const request=id.startsWith('tracked:')?{tracked:id}:{id}
      const info=fixture??await read(io,request)
      if(!d.open||epoch!==current)return
      result(info.structureChecks?{...info.report,structureChecks:info.structureChecks}:info.report,id)
      const item=catalog.jobs?.find(j=>j.id===id)
      status([item?.name,item?.platform].filter(Boolean).join(' · ')||'Completed task')
    }catch(e){
      if(d.open&&epoch===current){
        body.replaceChildren(el('p','Open Compute Scheduler to check the selected task and its output.','bzWarn'))
        status(e.message,true)
      }
    }
  }
  function selectSource(){
    const last=source?.id,previousChain=chain.value,previousResult=jobs.value
    source=direct?null:fixed??catalog.docking?.find(x=>x.id===dock.value)
    if(last!==source?.id){selected='';ticket=''}
    chain.replaceChildren()
    for(const c of source?.chains??[])chain.add(new Option(c||'Blank chain',c))
    if(last===source?.id&&source?.chains?.includes(previousChain))chain.value=previousChain
    setup()
    const list=(catalog.jobs??[]).filter(j=>j.state==='Complete'&&(!source||j.job===source.id))
    jobs.disabled=!list.length
    jobs.replaceChildren(new Option(list.length?'Choose a completed result':'No completed results',''))
    for(const j of list)jobs.add(new Option(j.name+' · '+j.id.slice(-7),j.id))
    if(list.some(j=>j.id===previousResult))jobs.value=previousResult
    else if(list.length&&source)jobs.value=list[0].id
    return review(jobs.value)
  }
  async function reload(){
    if(jobId)return review(jobId)
    const current=++epoch
    clearResult()
    status('Checking compute options…')
    get('Refresh').disabled=true
    dock.disabled=jobs.disabled=true
    get('Options').hidden=true
    try{
      const data=fixture??await read(io,{})
      if(!d.open||epoch!==current)return
      catalog=data
      if(!dev.dataset.set){
        dev.dataset.set='1'
        if(!catalog.cpu&&catalog.gpu)dev.value='CUDA'
      }
      const searches=catalog.docking??[]
      dock.disabled=!searches.length
      dock.replaceChildren(new Option(searches.length?'Choose a search':'No saved searches',''))
      for(const s of searches)dock.add(new Option(s.name+' · '+s.id.slice(0,7),s.id))
      if(searches.some(s=>s.id===source?.id))dock.value=source.id
      await selectSource()
    }catch(e){
      if(d.open&&epoch===current){
        setup()
        body.replaceChildren(el('p','Unable to open the Scheduler workspace.','bzWarn'))
        status(e.message,true)
      }
    }finally{get('Refresh').disabled=false}
  }
  dock.onchange=guard(selectSource)
  jobs.onchange=guard(()=>{ticket='';return review(jobs.value)})
  get('Refresh').onclick=guard(()=>{changed();return reload()})
  get('Close').onclick=()=>d.close()
  get('CSV').onclick=guard(()=>io.write('csv','Boltz comparison',exportRows(report),null))
  get('Queue').onclick=guard(async()=>{
    const id=ticket||jobId||jobs.value
    if(showQueue)await showQueue(id)
    else await io.pane('show',id?{id}:{})
    d.close()
  })
  get('Predict').onclick=()=>{if(!direct){direct=true;selected='';changed();selectSource()}}
  get('Rank').onclick=()=>{if(direct){direct=false;selected='';changed();selectSource()}}
  function lock(){
    submitting=true
    setup()
    const fields=[...d.querySelectorAll('input,select,textarea,button')].filter(x=>!x.disabled)
    for(const field of fields)field.disabled=true
    return ()=>{
      for(const field of fields)field.disabled=false
      submitting=false;setup()
    }
  }
  d.oncancel=e=>{if(submitting)e.preventDefault()}
  get('Campaign').onclick=guard(async()=>{
    if(!direct||!checked||submitting||!addToCampaign)return
    const unlock=lock()
    try{
      if(await addToCampaign({...checked})!==false)d.close()
    }finally{unlock()}
  })
  get('Run').onclick=guard(async()=>{
    if(proof()||fixture)throw Error('Submission disabled during isolated checks.')
    if(submitting||get('Run').disabled)return
    const params=direct?checked:args()
    if(!params)throw Error('Check inputs before submitting.')
    const unlock=lock()
    try{
      const receipt=await io.compute('request',{kind,action:'submit',params,target:'local',receipt:true})
      if(!d.open)return
      ticket=receipt.id
      if(!ticket)throw Error('No task ID returned. Verify the queue before resubmitting.')
      checked=null
      checkedInfo=null
      status('Queued. Open Compute Scheduler to follow the task.')
      get('Queue').focus()
      if(showQueue)await showQueue(ticket)
      else await io.pane('show',{id:ticket})
      d.close()
    }finally{unlock()}
  })
  d.addEventListener('close',()=>{epoch++;revision++;d.remove()},{once:true})
  document.body.append(d)
  d.showModal()
  setup()
  reload()
}
