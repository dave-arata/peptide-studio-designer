import {panels,panelRows,summarize,panelCSV,h3Sites,interfaceGroups} from './loop-analysis-model.js'
import {hashText} from './observation-link.js'
import {checkedRuns,rankedRows} from './loop-ensemble.js'
import {parsePDB} from './model.js'

const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node}
const fixed=n=>Number.isFinite(n)?n.toFixed(2):'—'
function grid(head,rows){
  const t=document.createElement('table')
  const h=t.createTHead().insertRow()
  for(const key of head){const th=el('th',key);th.scope='col';h.append(th)}
  const b=t.createTBody()
  for(const row of rows){
    const tr=b.insertRow()
    for(const v of row)tr.insertCell().append(v??'—')
  }
  return t
}
export async function loopAnalysis({doc,io,api,act,current,save,visit,pair,openExample}){
  const dlg=document.createElement('dialog'),model=doc.model
  dlg.id='loopAnalysis'
  dlg.setAttribute('aria-labelledby','laTitle')
  dlg.innerHTML='<header><h2 id="laTitle">Loop ranking &amp; interfaces</h2><button id="laClose">Close</button></header>'+
    '<nav aria-label="Loop results"><button id="laPanel">CDR-H3 benchmarks</button><button id="laJobs">This structure’s results</button></nav>'+
    '<section id="laTools"><label>Experiment <select id="laDataset"></select></label><label>Length <select id="laLength"></select></label>'+
    '<label>Framework <select id="laFamily"></select></label><label>Close at ≤ <input type="number" id="laCut" value="2" step="0.1" min="0.1" max="20"> Å</label>'+
    '<button id="laCSV">Export CSV</button></section><div id="laBody"></div>'+
    '<footer><span id="laStatus" role="status"></span><button id="laPredict">Set up loop search</button><button id="laPartner">Partner docking</button></footer>'
  const get=k=>dlg.querySelector('#la'+k)
  const body=get('Body'),status=get('Status'),dataset=get('Dataset'),cut=get('Cut')
  const length=get('Length'),family=get('Family'),exportButton=get('CSV')
  let ticket=0,raw=[],rows=[]
  const check=()=>{if(current()!==doc||doc.model!==model)throw Error('The active model changed. Reopen this review.')}
  const guard=fn=>async()=>{try{await fn()}catch(e){status.textContent=e.message}}
  function button(text,fn){
    const b=el('button',text)
    b.onclick=guard(fn)
    return b
  }
  const move=(action,payload)=>{check();dlg.close();return act(action,payload)}
  function clear(panel){
    body.replaceChildren()
    get('Panel').setAttribute('aria-pressed',String(panel))
    get('Jobs').setAttribute('aria-pressed',String(!panel))
    get('Tools').hidden=!panel
    status.textContent='Loading local results…'
    exportButton.disabled=true
    return ++ticket
  }
  async function locate(r){
    const pdb=await io.example(r.source)
    if(await hashText(pdb)!==r.sha256)throw Error('This structure differs from the benchmark source.')
    const ids=h3Sites(parsePDB(pdb),r)
    if(!dlg.open||!rows.includes(r))return
    check()
    dlg.close()
    const next=openExample(pdb,r.code)
    return visit(next,ids)
  }
  function draw(){
    rows=[]
    body.replaceChildren()
    status.textContent=''
    exportButton.disabled=true
    const filtered=raw.filter(r=>(!family.value||r.family===family.value)&&(!length.value||r.length===Number(length.value)))
    const result=summarize(filtered,cut.valueAsNumber)
    rows=result.table
    const {found,verified,chosen}=result
    const headline=el('div','')
    headline.className='laSummary'
    for(const [k,v] of [['Structures assessed',verified+' / '+rows.length],['Close model retained',found],['Close model selected',chosen],['Ranking misses',found-chosen]]){
      const item=el('span',k);item.prepend(el('strong',v));headline.append(item)
    }
    body.append(headline,el('p','Cα RMSD measures how far the loop lies from its experimental position in the input frame. A ranking miss means a retained model met the threshold but the selected one missed it. Only saved models can be assessed.'))
    if(rows.length)body.append(grid(['Open H3','Residues','Context','Human group','Retained','Closest Å','Selected Å','Gap Å','Outcome'],rows.map(r=>{
      const ref=el('span',r.family)
      ref.title=r.allele?r.allele+' · '+fixed(r.identity*100)+'% identity across '+r.shared+' positions':'Insufficient framework positions'
      const outcome=el('b',r.outcome)
      outcome.className=r.best==null?'':r.chosen<=r.cutoff?'laGood':r.best<=r.cutoff?'laMiss':''
      const source=button(r.code,()=>locate(r))
      source.title='Open '+r.code+' and select the measured loop'
      return [source,r.length,r.context,ref,r.retained+(r.failed?' · '+r.failed+' failed':''),fixed(r.best),fixed(r.chosen),fixed(r.gap),outcome]
    })))
    else body.append(el('p','No structures match both filters.'))
    body.append(el('p','Human groups use the nearest IGHV framework over at least 50 shared IMGT positions in FR1–3. They estimate similarity, not genetic origin. The three rank runs reuse the same nine structures. Both sampling methods share a second set of nine.'))
    status.textContent='Choose a structure ID to inspect its experimental loop.'
    exportButton.disabled=!rows.length
  }
  async function panel(){
    const id=clear(true),i=dataset.selectedIndex,[file]=panels[i]
    raw=[];rows=[]
    const data=await Promise.all([file,file.split('-')[0]+'-domains','germline-panel'].map(async k=>JSON.parse(await io.example(k))))
    if(id!==ticket||!dlg.open)return
    raw=panelRows(i,data[0].results,data[1],data[2])
    for(const [key,menu] of [['length',length],['family',family]]){
      const values=[...new Set(raw.map(r=>r[key]))].sort((a,b)=>key==='length'?a-b:a.localeCompare(b))
      menu.replaceChildren(new Option('All',''),...values.map(v=>new Option(v,v)))
    }
    draw()
  }
  async function showJob(host,j,part){
    const tag=++ticket
    host.replaceChildren(el('p','Checking input and result…'))
    const data=await (part?api.partner('result',{job:j.id}):api.job('loops','status',j.settings,j.id))
    if(tag!==ticket||!dlg.open)return
    check()
    if(data.id!==j.id)throw Error('Job changed. Refresh this list before opening results.')
    host.replaceChildren()
    const highlight=ids=>{check();dlg.close();return visit(doc,ids)}
    if(!part){
      const runs=checkedRuns(data,model),ranked=rankedRows(runs),all=runs.flatMap(r=>r.rows)
      const first=ranked[0]||all[0]
      host.append(el('h3','Predicted loops · '+all.length+' retained'),
        el('p','Cα displacement uses this input as a reference. It cannot establish prediction accuracy. '+(ranked.length?'The consensus selected seed '+first.seed+', model '+first.rank+'.':'No cross-seed ranking was recorded.')),
        button('Locate input loop',()=>highlight(data.settings.sites.map(s=>s.ri))),
        button('Inspect models',()=>move('loops',{jobId:j.id})),
        grid(['Seed','Model','Consensus rank','Cα shift Å','Backbone shift Å'],runs.flatMap(run=>run.error?[[run.seed,run.error,'—','—','—']]:
          run.rows.map(r=>[run.seed,r.rank,r.consensus?.position,fixed(r.ca),fixed(r.backbone)]))))
    }else{
      const {poses,unassigned}=interfaceGroups(data,model),s=data.settings
      const contacts=(p,key,label)=>{
        const ids=p[key]
        if(!ids.length)return 'Unmapped'
        const b=button(label+' · '+ids.length,()=>highlight(ids))
        b.title=[...new Set(p.pairs.map(x=>x[key]))].join(', ')
        return b
      }
      host.append(el('h3','Partner clusters · '+s.kind+' · '+s.mode),el('p',s.samples+' trials · '+(unassigned==null?'membership unavailable':unassigned+' unassigned')+' · mask '+(s.mask||'none')+' · '+(s.restraints||[]).length+' distance restraints'),
        el('p',(s.restraints||[]).map(x=>x.fixed+' to '+x.mobile+' ≤ '+x.distance+' Å').join('  •  ')),
        el('p','Open the cluster for posed coordinates. Contact buttons highlight residues on the input structure. These are geometric predictions.'),
        grid(['Cluster','Members','Contacts','Clashes','Violations','Fixed side','Mobile side'],poses.map(p=>[
          button('Open '+p.rank,()=>move('partner',{jobId:j.id,poseRank:p.rank})),p.population,p.contacts,p.totalClashes,p.violations,
          contacts(p,'fixed',s.kind==='antibody'?'Paratope':'Fixed'),contacts(p,'mobile',s.kind==='antibody'?'Epitope':'Mobile')
        ])))
    }
  }
  async function jobs(){
    const id=clear(false)
    check()
    const results=await Promise.allSettled([api.history(),api.partner('list')])
    if(id!==ticket||!dlg.open)return
    const target=el('section','')
    let count=0
    const entries=[]
    for(const [i,result] of results.entries()){
      const kind=i?'Partner':'Loop'
      if(result.status==='rejected'){body.append(el('p',kind+' history unavailable. '+result.reason.message));continue}
      for(const j of i?result.value.jobs:result.value.filter(x=>x.kind==='loops')){
        const open=j.state==='Complete'?button('Inspect',()=>showJob(target,j,i)):'—'
        entries.push([kind,j.id.slice(0,12),j.state,j.message||j.error||'',open])
        count++
      }
    }
    if(count)body.append(grid(['Task','Job ID','State','Details','Results'],entries))
    body.append(target)
    status.textContent=count?count+' related jobs. Only completed results can be inspected.':'No matching jobs available. Set up a search or return to the benchmarks.'
  }
  panels.forEach(([,label],i)=>dataset.add(new Option(label,i)))
  dataset.onchange=get('Panel').onclick=guard(panel)
  family.onchange=length.onchange=cut.oninput=guard(draw)
  get('Jobs').onclick=guard(jobs)
  exportButton.onclick=guard(()=>save('cdr-h3-'+panels[dataset.selectedIndex][0]+(panels[dataset.selectedIndex][2]||'')+'.csv',panelCSV(rows)))
  get('Close').onclick=()=>dlg.close()
  const h3=pair?.cdrs?.find(r=>r.chain===pair.heavy&&r.name==='CDR3')
  get('Predict').onclick=guard(()=>move('loops',h3?.complete?{ids:h3.sites,name:'CDR-H3'}:{h3:true}))
  if(h3&&!h3.complete){get('Predict').disabled=true;get('Predict').title='Incomplete CDR-H3 coverage'}
  const selectedPair=pair?.valid?[pair.heavy,pair.light]:null
  if(selectedPair){
    get('Partner').textContent='Dock pair '+selectedPair.join(' / ')+ '…'
    get('Partner').title='Keep the selected heavy and light chains fixed. Verify the moving antigen before queuing.'
  }
  get('Partner').onclick=guard(()=>move('partner',selectedPair?{fixedPair:selectedPair}:undefined))
  dlg.addEventListener('close',()=>{ticket++;dlg.remove()},{once:true})
  document.body.append(dlg)
  dlg.showModal()
  await guard(panel)()
}
