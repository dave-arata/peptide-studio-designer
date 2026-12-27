import {Viewport} from './viewport.js'
import {applyLoop,checkedRuns,consensus,rankedRows,longLoop,enhanced,classic,seedSpread,loopCSV,loopRegions,loopSettings,predictionEdit,rangeName} from './loop-ensemble.js'
import {deviceLabel} from './pane-state.js'
import {toPDB} from './model.js'

const fields=[
  '<div class="lpBar"><b id="lpLabel">Select a loop</b><button id="lpPin" aria-keyshortcuts="Alt+P" title="Use this model as the orange overlay (Alt+P)" hidden>Pin model</button><button id="lpFit">Fit loop</button><button id="lpSave">PNG</button></div>',
  '<div id="lpCanvas" class="dkViewport" aria-label="3D loop preview. Drag to rotate and scroll to zoom."></div>',
  '<div class="lpBar lpLegend"><span id="lpKey">Selected loop</span><label><input id="lpParent" type="checkbox" checked> Overlay</label><select id="lpCompare" aria-label="Overlay reference" hidden></select><select id="lpScope" aria-label="Structure visibility"><option value="chain">Chain</option><option value="loop">Loop only</option><option value="all">Full complex</option></select><label><input id="lpAtoms" type="checkbox"> Atoms</label></div>',
  '<div id="lpSites"><div class="lpBar"><b id="lpAxis">Sequence</b><button id="lpSpread" aria-pressed="false" hidden>Seed spread</button><span id="lpRange"></span></div><div id="lpBars" aria-label="Click a residue to focus it"></div></div>'
]
const controls=[
  '<div class="lpBar"><select id="lpJobs" aria-label="Saved predictions for this revision"><option value="">New prediction</option></select><button id="lpRefresh">Refresh</button></div>',
  '<div id="lpEmpty" hidden><h3>Choose a loop</h3><p>Number the antibody chains, or select 2–18 consecutive residues in a sequence using Shift and click. Leave one fixed residue at each end.</p>',
  '<button id="lpExample">Open D1.3 Fab</button> <button id="lpNumber">Number chains…</button></div>',
  '<div id="lpSetup" hidden><div class="lpBar"><label for="lpLoop">Loop</label><select id="lpLoop"></select><button id="lpH3" hidden>CDR-H3</button></div><p id="lpHint"></p>',
  '<div class="lpMethods"><label class="lpField">Backbone search<select id="lpMethod" aria-describedby="lpMethodHint"><option value="'+longLoop+'">Long-loop · 0.16</option><option value="'+enhanced+'">Guided · 0.14</option><option value="'+classic+'">Classic · 0.13</option></select></label>',
  '<label class="lpField">Independent runs<select id="lpRepeats"><option value="1">1 seed</option><option value="3" selected>3 seeds</option><option value="5">5 seeds</option></select></label></div>',
  '<p id="lpMethodHint" aria-live="polite"></p>',
  '<div class="lpFields"><label>Starts / run<input type="number" id="lpStarts" min="16" max="4096" value="128"></label>',
  '<label>Keep / run<input type="number" id="lpKeep" min="1" max="20" value="5"></label>',
  '<label>First seed<input type="number" id="lpSeed" min="0" max="2147483647" value="13"></label></div>',
  '<div class="lpBar"><button id="lpQuick">Quick · 32</button><button id="lpDefault">Standard · 128</button><button id="lpDeep">Extended · 512</button></div>',
  '<div id="lpRankingBox" hidden><label for="lpRanking"><input type="checkbox" id="lpRanking" checked aria-describedby="lpRankHelp"> Rank models across runs</label><p id="lpRankHelp">Compare all retained models using contacts, geometry and agreement between seeds. Each seed keeps its own ranking.</p></div>',
  '<p id="lpBudget" aria-live="polite"></p>',
  '<div class="lpBar"><label for="lpDevice">CPU</label><select id="lpDevice"></select><button id="lpConnect">Connect…</button></div></div>',
  '<div id="lpStatus" role="status"></div><progress aria-label="Loop search progress" id="lpProgress" max="100" hidden></progress>',
  '<div id="lpReport" hidden><div class="lpBar" id="lpChooser"><label for="lpRun">View</label><select id="lpRun"></select><span id="lpDispersion"></span></div>',
  '<div id="lpChoice" hidden><div class="lpBar"><b id="lpChoiceLabel" aria-live="polite"></b><button id="lpTop" aria-keyshortcuts="Alt+R" title="Show the overall first choice (Alt+R)">Top pick</button><button id="lpOld" aria-keyshortcuts="Alt+B" title="Show model 1 of the first successful run (Alt+B)">First run</button></div><p id="lpEvidence"></p></div>',
  '<p id="lpFailures" role="status" hidden></p><div class="lpBar"><b id="lpIndex" aria-live="polite"></b><button id="lpPrev" aria-label="Previous model">←</button><button id="lpPlay">Play</button><button id="lpNext" aria-label="Next model">→</button></div>',
  '<div id="lpGrid"><table aria-label="Predicted loop models"><thead><tr><th>Model</th><th>Penalty</th><th>Clashes</th><th title="Closure error at the fixed right anchor">End (Å)</th><th title="Cα RMSD to parent">Cα (Å)</th><th title="Backbone RMSD to parent">Backbone (Å)</th></tr></thead><tbody></tbody></table></div>',
  '<div class="lpBar"><p id="lpRisk"></p><button id="lpMore" title="Reuse these settings with the next seeds. Review before queuing.">Try new seeds</button></div><p>Cα and backbone shifts use the parent as reference. Seed spread measures agreement. Predictions can agree and still be wrong.</p></div>',
  '<details id="lpKeys"><summary>Keyboard controls</summary><p>Alt + ← / → steps through models. Alt + ↑ / ↓ switches views. Alt + R opens the overall first choice and Alt + B the first model of the first successful run. Alt + P pins the current model in orange for comparison. On a rank button, use ↑ / ↓ to move or Home and End to jump to either end. Shortcuts leave text fields and dropdowns alone.</p></details>',
  '<details id="lpDetails"><summary>How predictions are ranked</summary><p>The search omits the original loop coordinates. It uses the sequence, two anchors and the surrounding structure. The penalty combines backbone angle preferences, closure error and steric overlap. Guided also samples hairpins for longer loops with close anchors. Compare penalties within a run only.</p>',
  '<p>Long-loop uses the shape of the two stems and the reach of the tip observed in nine earlier H3 examples. It steers about 70% of starts toward varied hairpin paths. This requires 12–18 residues, a Cys anchor with SG, a Trp anchor with NE1 and CH2, and a Cα separation of 4.5–7.5 Å. The left carbonyl sets the orientation. Other segments use Guided. Similar models merge within each run at 1.2 Å Cα RMSD for eligible Long-loop searches and 0.5 Å otherwise.</p>',
  '<p>Overall rank favors contacts with surrounding protein, low geometry penalties, fewer clashes and agreement across seeds. Lower scores are preferred. A seed supports a model if it contains a backbone within 2 Å Cα RMSD. Top pick and First run overlay the two choices. If they match, the parent appears in orange. The nearest distance is the RMS of each other seed’s closest match. Neither quantity gives a probability of being correct.</p>',
  '<p>End error measures the fit at the right N and Cα. Clashes count nonlocal heavy-atom pairs under 2 Å. Backbone RMSD includes N, Cα, C and O in the fixed parent frame. The score has no energy units. Seed spread is the root mean square of the pairwise Cα differences between first-ranked models in the same fixed frame. Failed runs are excluded.</p></details>',
  '<details id="lpSamplingStudy"><summary>Long CDR-H3 · Guided vs Long-loop</summary><p id="lpSamplingPlan"></p>',
  '<div class="lpBar"><label for="lpContext">Show</label><select id="lpContext"><option value="">All structures</option><option value="bound">Bound only</option><option value="unbound">Unbound only</option></select></div>',
  '<p id="lpSamplingSummary" aria-live="polite"></p>',
  '<table aria-label="CDR-H3 Cα RMSD in angstroms by structure and search"><colgroup span="2"></colgroup><colgroup span="2"></colgroup><colgroup span="2"></colgroup><thead><tr><th rowspan="2" scope="col">Open</th><th rowspan="2" scope="col">Form · size</th><th colspan="2" scope="colgroup">Closest (Å)</th><th colspan="2" scope="colgroup">Selected (Å)</th></tr>',
  '<tr><th scope="col">Guided</th><th scope="col">Long-loop</th><th scope="col">Guided</th><th scope="col">Long-loop</th></tr></thead><tbody></tbody><tfoot></tfoot></table>',
  '<p>Closest is the best fit after revealing the experimental coordinates. Selected is the top pick before revealing them. Lower Cα error is better. Open a PDB to try Long-loop with the test settings.</p>',
  '<details><summary>All structures · uncertainty and CPU time</summary><p id="lpSamplingNote"></p><p id="lpSamplingTiming"></p></details></details>',
  '<details id="lpRankStudy"><summary>Long CDR-H3 · test the ranking</summary><p id="lpRankSummary"></p><label class="lpField">Seed group<select id="lpGroup"><option value="0">13–15 · primary test</option><option value="1">16–18 · repeat</option><option value="2">19–21 · repeat</option></select></label>',
  '<table aria-label="First-choice Cα errors by structure in angstroms"><thead><tr><th>Open</th><th>Form</th><th>Length</th><th>0.14 (Å)</th><th>0.15 (Å)</th></tr></thead><tbody></tbody></table><p id="lpRankNote"></p></details>',
  '<details id="lpStudy"><summary>Earlier CDR-H3 test · classic vs guided</summary><p id="lpSummary"></p>',
  '<table aria-label="Rank 1 Cα error in angstroms"><thead><tr><th>Open PDB</th><th>Length</th><th>Classic (Å)</th><th>Guided (Å)</th></tr></thead><tbody></tbody></table><p id="lpInterval"></p></details>',
  '<details id="lpValidation"><summary>Classic checks · 1JHL and 1BVK</summary><label class="lpField">Test structure<select id="lpTest"><option value="1JHL">1JHL · D11.15</option><option value="1BVK">1BVK · HuLys11</option></select></label><p id="lpBenchmark"></p><table><thead><tr><th>Loop</th><th>Length</th><th>Rank 1 (Å)</th><th>Closest (Å)</th></tr></thead><tbody></tbody></table>',
  '<p>The closest model can only be identified after revealing the experimental coordinates. These six loops come from one structure.</p><button id="lpReference">Open 1JHL in a new tab</button></details>'
]
const two=x=>x.toFixed(2)
const idsOf=job=>job.settings.sites.map(s=>s.ri)
const terminal=new Set(['Complete','Failed','Cancelled','Interrupted'])
// Match the Scheduler worker's anchor test using the PDB coordinates it receives.
function longEligibility(m,ids){
  if(ids.length<12||ids.length>18)return 'Long-loop needs 12–18 residues.'
  const flank=i=>new Map(m.residues[i]?.atoms.map(k=>{
    const a=m.atoms[k]
    return [a.name,[a.x,a.y,a.z].map(x=>Number(x.toFixed(3)))]
  }))
  const left=flank(ids[0]-1),right=flank(ids.at(-1)+1)
  if(!left.has('SG')||!right.has('NE1')||!right.has('CH2'))return 'Long-loop needs Cys and Trp anchor atoms on either side.'
  if(!left.has('CA')||!left.has('C')||!right.has('CA'))return 'The anchor backbone is incomplete.'
  const relative=point=>point.map((v,i)=>v-left.get('CA')[i])
  const [x,y,z]=relative(right.get('CA')),[a,b,c]=relative(left.get('C'))
  const gap=Math.hypot(x,y,z)
  if(gap<4.5||gap>7.5)return 'Anchor spacing is '+two(gap)+' Å. Long-loop needs 4.5–7.5 Å.'
  if(Math.hypot(y*c-z*b,z*a-x*c,x*b-y*a)<=1e-5)return 'The left carbonyl cannot define the hairpin orientation.'
  return ''
}
const methodLabel=(method,m,ids)=>method===longLoop?(longEligibility(m,ids)?'Long-loop → Guided':'Long-loop'):
  method===enhanced?'Guided':'Classic'
const median=values=>{
  const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2)
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
}
export function loopTool({body,actions,doc,api,run,apply,fail,clearError,dialog,cancel,preset}){
  body.innerHTML='<section id="lpView">'+fields.join('')+'</section><section id="lpSide">'+controls.join('')+'</section>'
  actions.innerHTML='<button id="lpOpen" hidden>Show in Scheduler</button><button id="lpCSV" hidden>Review CSV</button><button id="lpPDB" hidden>Save PDB</button><button class="primary" id="lpFork" hidden>Open model in new tab</button><button class="primary" id="lpQueue" disabled>Queue held prediction</button>'
  cancel.textContent='Close'
  const get=id=>dialog.querySelector('#lp'+id)
  const m=doc.model,io=window.studio
  let pinned=null,pooled=[],runs=[],spread=null,explicitMethod=false,repeatCount=3,h3=-1
  let view,regions=[],ids=[],settings,job,rows=[],selected=0,model=m,poll,playing,devices=[]
  const bySeed=get('Grid').querySelector('thead tr').cloneNode(true)
  const isPooled=()=>pooled.length>0&&rows===pooled
  const safe=fn=>()=>{clearError();try{fn()}catch(e){stop();fail(e.message)}}
  function stop(){
    clearInterval(playing)
    playing=null
    get('Play').textContent='Play'
  }
  function stage(reset){
    const prev=!reset&&view.model?view.getCamera():null
    const whole=get('Scope').value==='all'||!ids.length
    const local=get('Scope').value==='loop'||get('Atoms').checked
    const isolate=whole?null:m.residues.flatMap((r,i)=>r.chain===m.residues[ids[0]].chain&&!r.hetero&&
      (!local||i>=ids[0]-2&&i<=ids.at(-1)+2)?[i]:[])
    const style=get('Atoms').checked?'sticks':'cartoon'
    view.setModel(model,{style,color:'chain',highlight:ids,isolate,ligands:whole})
    const backbone=[]
    if(model!==m&&get('Parent').checked){
      const compare=get('Compare').value==='pin'?pinned:get('Compare').value==='best'?pooled[0]:runs.find(r=>String(r.seed)===get('Compare').value)?.rows[0]
      let last
      for(const ri of [ids[0]-1,...ids,ids.at(-1)+1]){
        for(const key of ['N','CA','C']){
          const p=compare?.model.sites.find(site=>site.ri===ri)?.positions[key]
          const point=p?{x:p[0],y:p[1],z:p[2]}:m.atoms[m.residues[ri].atoms.find(i=>m.atoms[i].name===key)]
          if(last&&point)backbone.push({a:last,b:point})
          last=point
        }
      }
    }
    view.dockOverlay({backbone})
    if(prev)view.setCamera(prev)
    else if(!whole)view.focus(undefined,ids)
  }
  function sequence(row){
    const bars=get('Bars')
    bars.replaceChildren()
    get('Range').textContent=ids.length?rangeName(m,ids)+' · '+ids.length+' residues':''
    const showSpread=row&&spread&&get('Spread').getAttribute('aria-pressed')==='true'
    const sites=showSpread?spread.perSite:row?.perSite
    get('Axis').textContent=showSpread?'Cα spread (Å)':row?'Cα shift (Å)':'Loop sequence'
    const max=showSpread?Math.max(.01,...sites.map(s=>s.ca)):row?Math.max(.01,...rows.flatMap(r=>r.perSite.map(s=>s.ca))):1
    for(const [i,ri] of ids.entries()){
      const r=m.residues[ri],b=document.createElement('button'),d=sites?.[i].ca
      const tag=r.letter+r.number+(r.icode||'')
      b.title='Focus '+tag+(row?' · '+two(d)+' Å':'')
      b.setAttribute('aria-label',b.title)
      if(row){
        const h=document.createElement('span')
        h.textContent=d.toFixed(1)
        h.style.height=(18+45*d/max)+'px'
        b.append(h)
      }
      b.append(document.createTextNode(tag))
      b.onclick=()=>{stop();view.focus(ri)}
      bars.append(b)
    }
  }
  function review(index,reset=false){
    selected=(index+rows.length)%rows.length
    const row=rows[selected]
    model=applyLoop(m,predictionEdit(job,row))
    stage(reset)
    sequence(row)
    get('Label').textContent=(regionTitle(ids)||rangeName(m,ids))+' · seed '+row.seed+' · model '+row.rank
    get('Label').title=get('Label').textContent
    get('Pin').textContent=pinned===row?'Unpin':'Pin model'
    get('Pin').setAttribute('aria-pressed',String(pinned===row))
    get('Key').textContent=isPooled()?'Overall #'+(selected+1):'Prediction '+row.rank
    get('Index').textContent=(isPooled()?'Rank ':'Model ')+(selected+1)+' of '+rows.length
    const pick=row.consensus
    if(pick){
      get('ChoiceLabel').textContent='Rank '+pick.position+' · seed '+row.seed+' · #'+row.rank
      get('ChoiceLabel').title=get('ChoiceLabel').textContent
      get('Top').setAttribute('aria-pressed',String(row===pooled[0]))
      get('Old').setAttribute('aria-pressed',String(row===runs.find(r=>r.rows.length).rows[0]))
      get('Evidence').classList.toggle('weak',!pick.support)
      get('Evidence').textContent=(pick.support?pick.support+' of '+pick.otherSeeds+' other runs within 2 Å. ':'No other run within 2 Å. ')+
        'Nearest matches '+two(pick.distance)+' Å RMS.'+(!pick.support?' Inspect alternatives.':'')
    }
    for(const [i,tr] of [...get('Grid').querySelectorAll('tbody tr')].entries()){
      tr.classList.toggle('selected',i===selected)
      tr.querySelector('button').setAttribute('aria-pressed',String(i===selected))
      tr.querySelector('button').tabIndex=i===selected?0:-1
      const box=get('Grid')
      if(i===selected&&tr.offsetTop<box.scrollTop+30)box.scrollTop=Math.max(0,tr.offsetTop-30)
      if(i===selected&&tr.offsetTop+tr.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=tr.offsetTop+tr.offsetHeight-box.clientHeight
    }
    const n=row.model.clashes
    get('Risk').classList.toggle('warning',!!n)
    get('Risk').textContent=(n?n+' close atom pair'+(n>1?'s':'')+' under 2 Å. Check overlaps.':'No counted clashes under 2 Å.')+
      (row.rank>1?' '+two(row.fromFirst)+' Å from its seed’s first model.':'')
  }
  function table(reset=true){
    const target=get('Grid').querySelector('tbody')
    const head=bySeed.cloneNode(true)
    if(isPooled()){
      const names=['Rank','Seed','Model','Score','Clashes','Cα (Å)']
      const info=['Across all retained models','Original seed','Original rank in this seed','Consensus penalty, lower scores rank first','Nonlocal heavy-atom pairs under 2 Å','Cα RMSD to parent']
      for(const [i,th] of [...head.cells].entries()){
        th.textContent=names[i]
        th.title=info[i]
      }
    }
    get('Grid').querySelector('thead').replaceChildren(head)
    target.replaceChildren()
    get('Grid').scrollTop=0
    rows.forEach((r,i)=>{
      const tr=target.insertRow(),b=document.createElement('button')
      b.textContent=String(i+1)
      b.setAttribute('aria-label','Preview '+(isPooled()?'overall rank '+(i+1)+', ':'')+'seed '+r.seed+', model '+r.rank)
      b.onkeydown=e=>{
        if(e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return
        const next={ArrowUp:Math.max(0,i-1),ArrowDown:Math.min(rows.length-1,i+1),Home:0,End:rows.length-1}[e.key]
        if(!Number.isInteger(next))return
        e.preventDefault()
        stop()
        review(next)
        target.rows[next].querySelector('button').focus({preventScroll:true})
      }
      tr.insertCell().append(b)
      const values=isPooled()?[r.seed,r.rank,two(r.consensus.score),r.model.clashes,two(r.ca)]:
        [two(r.model.score),r.model.clashes,r.model.closure.toFixed(3),two(r.ca),two(r.backbone)]
      for(const v of values)tr.insertCell().textContent=v
      tr.onclick=safe(()=>{stop();review(i)})
    })
    for(const key of ['Prev','Next','Play'])get(key).disabled=rows.length<2
    review(0,reset)
  }
  function chooseRun(reset=false){
    stop()
    const previous=rows[selected]?.seed
    const active=runs.find(r=>String(r.seed)===get('Run').value)
    rows=active?.rows||pooled
    const compare=get('Compare'),old=compare.value
    compare.replaceChildren(new Option('Parent',''))
    for(const r of runs)if(r!==active&&r.rows.length)
      compare.add(new Option('Seed '+r.seed+' · #1',String(r.seed)))
    if(pooled.length)compare.add(new Option('Overall #1','best'))
    if(pinned)compare.add(new Option('Pin '+pinned.seed+' · #'+pinned.rank,'pin'))
    const wanted=active&&old===String(active.seed)?String(previous):old
    if([...compare.options].some(o=>o.value===wanted))compare.value=wanted
    table(reset)
  }
  function showRuns(){
    pinned=null
    runs=checkedRuns(job,m)
    spread=seedSpread(runs)
    pooled=rankedRows(runs)
    get('Choice').hidden=!pooled.length
    const choices=get('Run')
    choices.replaceChildren()
    if(pooled.length)choices.add(new Option('Overall ranking · '+pooled.length+' models','overall'))
    get('Compare').replaceChildren()
    for(const r of runs){
      const o=new Option('Seed '+r.seed+(r.error?' · failed':''),String(r.seed))
      o.disabled=!!r.error
      o.title=r.error
      choices.add(o)
    }
    choices.value=pooled.length?'overall':String(runs.find(r=>r.rows.length).seed)
    const errors=runs.filter(r=>r.error).map(r=>'Seed '+r.seed+' failed. '+r.error)
    if(settings.ranking&&!pooled.length)errors.push('Only one run succeeded. Overall ranking requires two successful runs.')
    get('Failures').hidden=!errors.length
    get('Failures').textContent=errors.join(' ')
    get('Chooser').hidden=runs.length===1
    get('Dispersion').textContent=spread?'Cα spread '+two(spread.rms)+' Å':'Spread unavailable'
    get('Dispersion').title=spread?.pairs.map(p=>p.a+' vs '+p.b+' · '+two(p.ca)+' Å').join('\n')||'Requires two successful seeds.'
    reportMode(true)
    chooseRun(true)
  }
  function plan(){
    settings=null
    get('Queue').disabled=true
    const method=get('Method').value
    const repeats=method===classic?1:repeatCount
    get('Repeats').value=String(repeats)
    get('Repeats').disabled=method===classic
    get('RankingBox').hidden=repeats===1
    const ranking=repeats>1&&get('Ranking').checked?consensus:undefined
    const reason=longEligibility(m,ids)
    get('MethodHint').textContent=method===longLoop?
      (reason?reason+' Using Guided for this selection.':'Eligible Cys and Trp anchors. Long-loop varies the tip and guides both stems toward a hairpin.'):
      method===classic?'One search between fixed anchors.':('Guided mixes ordinary starts with hairpins when the anchors are close.'+
        (!reason?' This selection also supports Long-loop.':''))
    get('Budget').textContent=''
    try{
      const values=['Starts','Keep','Seed'].map(key=>get(key).valueAsNumber)
      settings=loopSettings(m,ids,...values,{method,repeats,ranking})
      const directed=method===longLoop&&!reason?Math.floor(settings.attempts*7/10)*repeats:0
      get('Budget').textContent=(settings.attempts*repeats).toLocaleString()+' starts in total'+
        (directed?' including '+directed.toLocaleString()+' steered hairpins':'')+'. Up to '+(settings.keep*repeats)+' models after merging similar shapes.'
      get('Status').textContent=get('Device').value?'Release the job in Scheduler, then select Review loop models when it finishes.':'Connect a Scheduler with loop prediction support.'
      get('Queue').disabled=!get('Device').value
    }catch(e){get('Status').textContent=e.message}
  }
  function reportMode(complete){
    for(const key of ['Report','CSV','Fork','PDB'])get(key).hidden=!complete
    get('Pin').hidden=!complete
    get('Parent').disabled=!complete
    get('Compare').hidden=!complete
    get('Compare').disabled=!get('Parent').checked
    get('Spread').hidden=!complete||!spread
    get('Spread').setAttribute('aria-pressed','false')
    get('Key').textContent='Selected loop'
  }
  function setup(){
    clearTimeout(poll)
    stop()
    job=null
    model=m
    reportMode(false)
    get('Empty').hidden=!!regions.length
    get('Setup').hidden=get('Queue').hidden=!regions.length
    get('Queue').textContent='Queue held prediction'
    get('Open').hidden=get('Progress').hidden=true
    get('Jobs').value=''
    get('Jobs').title='Saved jobs for this structure revision'
    const reg=regions[get('Loop').selectedIndex]
    ids=reg?.ids||[]
    get('Label').textContent=reg?.label||'No loop selected'
    get('Label').title=get('Label').textContent
    get('Status').textContent=''
    if(reg){
      if(!explicitMethod)get('Method').value=!longEligibility(m,ids)?longLoop:ids.length>=9?enhanced:classic
      get('H3').setAttribute('aria-pressed',String(get('Loop').selectedIndex===h3))
      get('Hint').textContent=ids.length+' residues · '+ids.map(i=>m.residues[i].letter).join('')+
        (ids.length>=15?' · high uncertainty at this length':ids.length>8?' · compare several seeds':' · fixed flanks')
      plan()
    }
    sequence()
    stage(true)
  }
  const regionTitle=indices=>regions.find(r=>r.ids.length===indices.length&&r.ids.every((v,i)=>v===indices[i]))?.label
  const caption=j=>{
    const {seed,method,repeats,ranking}=j.settings
    const seeds=repeats>1?'seeds '+seed+'–'+((seed+repeats-1)%2147483648):'seed '+seed
    const interval=rangeName(m,idsOf(j))
    return interval+' · '+methodLabel(method,m,idsOf(j))+(ranking?' + consensus':'')+' · '+seeds+' · '+j.state+' · '+j.id.slice(0,6)
  }
  function present(next){
    clearTimeout(poll)
    stop()
    const unchanged=job?.id===next.id&&job?.state===next.state
    job=next
    settings=job.settings
    ids=idsOf(job)
    const complete=job.state==='Complete',done=terminal.has(job.state)
    get('Open').hidden=false
    get('Setup').hidden=get('Empty').hidden=true
    get('Queue').hidden=!done||complete
    get('Queue').disabled=!get('Device').value
    get('Queue').textContent='Retry held prediction'
    reportMode(false)
    get('Label').textContent=rangeName(m,ids)+' · '+job.state
    let o=[...get('Jobs').options].find(o=>o.value===job.id||o.dataset.key===job.key)
    if(!o){o=new Option();get('Jobs').add(o)}
    o.dataset.key=job.key
    o.value=job.id
    o.textContent=caption(job)
    get('Jobs').value=job.id
    get('Jobs').title=caption(job)+' · '+job.id
    get('Progress').hidden=done||job.state==='Held'
    get('Progress').value=job.progress||0
    const desc=methodLabel(settings.method,m,ids)+' · '+(settings.repeats||1)+' × '+settings.attempts+' starts'+(settings.repeats>1?'':' · seed '+settings.seed)
    get('Status').textContent=job.state+' · '+desc+' · '+(job.state==='Held'?'Release this CPU job in Scheduler to start.':complete?
      (job.payload?.ranking?.length?'Ranked across runs':'Ranked within each run'):job.message||'Waiting for worker')
    if(complete){
      showRuns()
    }else{
      model=m
      sequence()
      stage(!unchanged)
      if(!done)poll=setTimeout(()=>{if(dialog.open&&job===next)refresh()},10000)
    }
  }
  function refresh(connect=false,requested){
    stop()
    clearTimeout(poll)
    const id=requested||get('Jobs').value,old=get('Device').value
    run('Reading Scheduler…',async()=>{
      if(connect)await api.connect()
      if(!await api.location())return {list:[],history:[]}
      const list=(await api.devices()).filter(d=>d.kinds?.includes('analysis_loops')&&d.id!=='colab')
      const history=(await api.history()).filter(j=>j.kind==='loops')
      const previous=history.find(j=>j.id===id)
      if(requested&&!previous)throw Error('This result is unavailable on the current revision.')
      const current=previous&&await api.job('loops','status',previous.settings)
      if(previous&&current?.id!==previous.id)throw Error('A different job now uses this plan. Refresh and select the newer job.')
      return {list,history,current}
    },({list,history,current})=>{
      devices=list
      get('Device').replaceChildren()
      for(const d of devices)get('Device').add(new Option(deviceLabel(d,'cpu'),d.id))
      if(devices.some(d=>d.id===old))get('Device').value=old
      else if(devices.some(d=>d.id==='auto'))get('Device').value='auto'
      if(!devices.length)get('Device').add(new Option('Scheduler unavailable',''))
      get('Jobs').replaceChildren(new Option('New prediction · '+history.length+' saved jobs',''))
      const seen=new Set()
      for(const item of history){
        if(seen.has(item.key))continue
        seen.add(item.key)
        const o=new Option(caption(item),item.id)
        o.dataset.key=item.key
        get('Jobs').add(o)
      }
      if(current)present(current)
      else setup()
    })
  }
  get('Jobs').onchange=()=>{
    const requested=get('Jobs').value
    if(!requested)return setup()
    get('Jobs').value=job?.id||''
    refresh(false,requested)
  }
  get('Connect').onclick=()=>refresh(true)
  get('Refresh').onclick=()=>refresh()
  get('Device').onchange=plan
  get('Loop').onchange=safe(setup)
  get('H3').onclick=safe(()=>{get('Loop').selectedIndex=h3;setup()})
  get('Ranking').onchange=plan
  get('Method').onchange=()=>{explicitMethod=true;plan()}
  get('Repeats').onchange=()=>{repeatCount=Number(get('Repeats').value);plan()}
  get('More').onclick=safe(()=>{
    const match=regions.findIndex(r=>r.ids.length===ids.length&&r.ids.every((ri,k)=>ids[k]===ri))
    if(match<0){
      regions.push({label:'Saved selection · '+rangeName(m,ids),ids:ids.slice()})
      get('Loop').add(new Option(regions.at(-1).label,regions.length-1))
    }
    get('Loop').selectedIndex=match<0?regions.length-1:match
    explicitMethod=true
    get('Method').value=settings.method||classic
    repeatCount=settings.repeats||3
    get('Ranking').checked=settings.repeats>1?!!settings.ranking:true
    get('Starts').value=settings.attempts
    get('Keep').value=settings.keep
    get('Seed').value=(settings.seed+(settings.repeats||1))%2147483648
    setup()
    get('Seed').focus()
  })
  get('Run').onchange=safe(()=>chooseRun())
  function comparePicks(original){
    if(!pooled.length)return
    const prior=runs.find(r=>r.rows.length).rows[0]
    get('Run').value='overall'
    if(!isPooled())chooseRun()
    stop()
    get('Compare').value=prior===pooled[0]?'':original?'best':String(prior.seed)
    get('Parent').checked=true
    get('Compare').disabled=false
    review(original?prior.consensus.position-1:0)
  }
  get('Pin').onclick=safe(()=>{
    stop()
    pinned=pinned===rows[selected]?null:rows[selected]
    const compare=get('Compare')
    compare.querySelector('option[value="pin"]')?.remove()
    if(pinned)compare.add(new Option('Pin '+pinned.seed+' · #'+pinned.rank,'pin'))
    compare.value=pinned?'pin':''
    get('Parent').checked=true
    compare.disabled=false
    review(selected)
  })
  get('Top').onclick=safe(()=>comparePicks(false))
  get('Old').onclick=safe(()=>comparePicks(true))
  get('Compare').onchange=safe(()=>{get('Parent').checked=true;stage(false)})
  get('Spread').onclick=safe(()=>{
    const button=get('Spread')
    button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'))
    sequence(rows[selected])
  })
  dialog.addEventListener('keydown',e=>{
    if(!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey||get('Report').hidden||
       dialog.getAttribute('aria-busy')==='true'||e.target.closest('input,textarea,select'))return
    const key=e.key
    if(key.toLowerCase()==='p'){
      e.preventDefault()
      return get('Pin').click()
    }
    if(pooled.length&&['r','b'].includes(key.toLowerCase())){
      e.preventDefault()
      return safe(()=>comparePicks(key.toLowerCase()==='b'))()
    }
    if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(key))return
    e.preventDefault()
    if(['ArrowLeft','ArrowRight'].includes(key))return get(key==='ArrowLeft'?'Prev':'Next').click()
    const valid=[...get('Run').options].filter(o=>!o.disabled)
    const index=valid.findIndex(o=>o.selected)
    get('Run').value=valid[(index+(key==='ArrowUp'?-1:1)+valid.length)%valid.length].value
    safe(()=>chooseRun())()
  })
  for(const key of ['Starts','Keep','Seed'])get(key).oninput=plan
  for(const [key,n] of Object.entries({Quick:32,Default:128,Deep:512}))
    get(key).onclick=()=>{get('Starts').value=n;plan()}
  get('Queue').onclick=()=>{
    if(!settings||!get('Device').value)return
    api.route(get('Device').value)
    run('Saving the frozen structure and sampling plan…',()=>api.job('loops','submit',settings),result=>{
      present(result)
      io.pane('refresh').catch(e=>fail(e.message))
    },true)
  }
  get('Open').onclick=()=>apply('Opening Scheduler…',()=>io.pane('show',{id:job.id}))
  get('Prev').onclick=safe(()=>{stop();review(selected-1)})
  get('Next').onclick=safe(()=>{stop();review(selected+1)})
  get('Play').onclick=()=>{
    if(playing)return stop()
    get('Play').textContent='Pause'
    playing=setInterval(safe(()=>review(selected+1)),1550)
  }
  get('Fit').onclick=()=>ids.length?view.focus(undefined,ids):view.fit()
  for(const key of ['Scope','Atoms','Parent'])get(key).onchange=safe(()=>{
    get('Compare').disabled=!get('Parent').checked
    stage(key==='Scope')
  })
  function save(type,name,data){
    stop()
    run('Exporting…',()=>io.write(type,doc.name+' '+name,data(),null),()=>{})
  }
  get('Save').onclick=()=>save('png',get('Label').textContent,()=>view.snapshot())
  get('CSV').onclick=()=>save('csv','loop ensemble',()=>loopCSV(job,m,rows,runs))
  get('PDB').onclick=()=>save('pdb','loop seed '+rows[selected].seed+' model '+rows[selected].rank,()=>toPDB(model))
  get('Fork').onclick=()=>{
    stop()
    apply('Opening prediction…',()=>api.forkLoop(predictionEdit(job,rows[selected]),'Loop '+rangeName(m,ids)+' · seed '+rows[selected].seed+' · model '+rows[selected].rank))
  }
  get('Example').onclick=()=>apply('Opening Fab…',()=>api.showTool('example','antibody'))
  get('Number').onclick=()=>apply('Opening numbering…',()=>setTimeout(()=>api.showTool('numbering'),0))
  get('Reference').onclick=()=>apply('Opening example…',async()=>{
    const code=get('Test').value
    api.openComplex(await io.example(code),get('Test').selectedOptions[0].text,'PDB '+code+' · experimental reference')
    setTimeout(()=>api.showTool('loops'),0)
  })
  dialog.addEventListener('close',()=>{clearTimeout(poll);stop();view?.dispose()},{once:true})
  return ()=>run('Finding loop boundaries…',async()=>{
    const [map,extra,second,one,two,panel,report,rankMaps,sampleMaps,sampling,...tests]=await Promise.all([
      'fab-domains','1JHL-domains','1BVK-domains','loop-validation','loop-validation-1BVK',
      'h3-domains','h3-validation','rank-domains','sampling-domains','sampling-validation',
      'rank-validation','rank-validation-16','rank-validation-19'
    ].map(k=>io.example(k).then(JSON.parse)))
    regions=loopRegions(doc,{...map,...extra,...second,...panel,...rankMaps,...sampleMaps},preset)
    return {one,two,report,sampling,tests}
  },controls=>{
    view=new Viewport(get('Canvas'))
    for(const [i,r] of regions.entries())get('Loop').add(new Option(r.label,i))
    const target=typeof preset==='string'?Number(preset):doc.options.selected
    const hit=regions.findIndex(r=>r.ids.includes(target))
    const marked=doc.options.marked||[]
    const selection=regions.findIndex(r=>r.ids.length===marked.length&&r.ids.every((ri,i)=>marked.includes(ri)&&ri===r.ids[0]+i&&m.residues[ri].chain===m.residues[r.ids[0]].chain))
    if(!preset?.ids)get('Loop').selectedIndex=preset==null&&selection>=0?selection:Math.max(0,hit)
    h3=regions.findIndex(r=>r.label.startsWith('Heavy CDR3'))
    get('H3').hidden=h3<0
    if(preset?.h3&&h3>=0)get('Loop').selectedIndex=h3
    if(preset?.seed!==undefined)get('Seed').value=preset.seed
    if(preset?.method){
      explicitMethod=true
      get('Method').value=preset.method
      if(preset.plan){
        const {seeds,attempts,keep,ranking}=preset.plan
        repeatCount=seeds.length
        get('Seed').value=seeds[0]
        get('Starts').value=attempts
        get('Keep').value=keep
        get('Ranking').checked=!!ranking
      }
    }
    samplingStudy(controls.sampling)
    get('Group').onchange=()=>rankStudy(controls.tests[get('Group').selectedIndex])
    get('Group').onchange()
    study(controls.report)
    get('Test').onchange=()=>benchmark(get('Test').value==='1JHL'?controls.one:controls.two)
    benchmark(controls.one)
    setup()
    setTimeout(()=>{if(dialog.open)refresh(false,preset?.jobId)},0)
  })
  function samplingStudy({plan,results,summary:s}){
    const box=get('SamplingStudy'),filter=get('Context')
    const table=box.querySelector('tbody'),foot=box.querySelector('tfoot')
    get('SamplingPlan').textContent='Both searches used the same ranking on '+s.total+' new H3 sequences. '+
      plan.seeds.length+' seeds × '+plan.attempts+' starts, up to '+plan.keep+' models per seed. The surrounding structure stayed fixed.'
    const interval=x=>two(x.difference)+' Å ('+two(x.interval[0])+' to '+two(x.interval[1])+')'
    get('SamplingNote').textContent='Median paired change in Cα error, Long-loop minus Guided, with 95% bootstrap intervals. Closest '+
      interval(s.closest)+'. Selected '+interval(s.selected)+'. Negative values favor Long-loop.'
    const seconds=k=>median(results.map(r=>r[k].cpuSeconds)).toFixed(1)
    get('SamplingTiming').textContent='Median sampling CPU time per structure was '+seconds('guided')+' s for Guided and '+
      seconds('long')+' s for Long-loop. Timing excludes ranking and queue overhead. The test matched starts. CPU budgets could differ.'
    const columns=[['guided','closest'],['long','closest'],['guided','selected'],['long','selected']]
    filter.onchange=()=>{
      const visible=results.filter(r=>!filter.value||filter.value===r.context)
      const paired=visible.filter(r=>r.guided.selection&&r.long.selection)
      const improved=field=>paired.filter(r=>r.long.selection[field]<r.guided.selection[field]).length
      const hits=paired.some(r=>r.guided.selection.closest<=2||r.long.selection.closest<=2)
      get('SamplingSummary').textContent=paired.length?
        'Long-loop reduced error in '+improved('closest')+' of '+paired.length+' pairs for the closest model and '+
        improved('selected')+' of '+paired.length+' for the selected model.'+
        (hits?'':' Neither search retained a model within 2 Å in these pairs.')+
        (visible.length!==paired.length?' Dashes indicate missing results. Medians use paired results only.':''):'No paired results.'
      table.replaceChildren()
      foot.replaceChildren()
      for(const row of visible){
        const tr=table.insertRow(),button=document.createElement('button')
        button.textContent=row.code
        button.setAttribute('aria-label','Open '+row.code+', '+row.context+', '+row.length+' residues, with Long-loop settings')
        button.onclick=()=>apply('Opening experimental structure…',async()=>{
          api.openComplex(await io.example('sampling-'+row.code),row.code+' · CDR-H3','PDB '+row.code+' · '+row.context)
          setTimeout(()=>api.showTool('loops',{h3:true,method:longLoop,plan}),0)
        })
        tr.insertCell().append(button)
        tr.insertCell().textContent=row.context+' · '+row.length
        for(const [key,metric] of columns){
          const value=row[key].selection?.[metric]
          tr.insertCell().textContent=Number.isFinite(value)?two(value):'—'
        }
      }
      if(paired.length){
        const tr=foot.insertRow(),label=tr.insertCell()
        label.colSpan=2
        label.textContent='Median'
        for(const [key,metric] of columns)tr.insertCell().textContent=two(median(paired.map(r=>r[key].selection[metric])))
      }
    }
    filter.onchange()
  }
  function rankStudy({plan,results,summary:s}){
    const table=get('RankStudy').querySelector('tbody')
    table.replaceChildren()
    const pairs=results.map(r=>r.selection).filter(Boolean)
    const mean=k=>two(pairs.reduce((sum,r)=>sum+r[k],0)/pairs.length)
    get('RankSummary').textContent='Cα error, original vs overall pick. Median '+two(s.first)+' vs '+two(s.selected)+
      ' Å. Mean '+mean('first')+' vs '+mean('selected')+' Å. Of '+s.paired+' pairs, '+s.improved+' improved, '+s.tied+' tied and '+(s.paired-s.improved-s.tied)+' worsened. Lower is better.'
    for(const row of results){
      const tr=table.insertRow(),button=document.createElement('button')
      button.textContent=row.code
      button.setAttribute('aria-label','Open '+row.code+', select CDR-H3 and start at seed '+plan.seeds[0])
      button.onclick=()=>apply('Opening experimental structure…',async()=>{
        api.openComplex(await io.example('rank-'+row.code),row.code+' · CDR-H3','PDB '+row.code+' · '+row.context)
        setTimeout(()=>api.showTool('loops',{h3:true,method:enhanced,plan}),0)
      })
      tr.insertCell().append(button)
      const x=row.selection
      for(const v of [row.context,row.length,x?two(x.first):'—',x?two(x.selected):'—'])tr.insertCell().textContent=v
    }
    get('RankNote').textContent='Both choices use the same Guided candidates. 0.14 opens the first model of the first successful run. 0.15 ranks all runs together. Median paired change '+two(s.pairedDelta)+
      ' Å. The 95% bootstrap interval is '+two(s.interval[0])+' to '+two(s.interval[1])+' Å. Repeats use the same antibodies. Open a PDB to try these settings.'
  }
  function study({plan,results,summary:s}){
    const score=group=>{
      const values=group.runs.flatMap(r=>r.models.length?[r.models[0].ca]:[]).sort((a,b)=>a-b)
      return values.length===plan.seeds.length?two(values[Math.floor(values.length/2)]):'—'
    }
    get('Summary').textContent='Guided search had lower error on '+s.improved+' of '+s.paired+
      ' structures. Overall median error fell from '+two(s.classic)+' to '+two(s.enhanced)+' Å. Each row shows the median Cα RMSD of the top model across '+plan.seeds.length+
      ' seeds with '+plan.attempts+' starts each. The surrounding complex stayed fixed.'
    const table=get('Study').querySelector('tbody')
    for(const row of results){
      const tr=table.insertRow(),button=document.createElement('button')
      button.textContent=row.code
      button.setAttribute('aria-label','Open '+row.code+' in a new tab and select CDR-H3')
      button.onclick=()=>apply('Opening experimental structure…',async()=>{
        api.openComplex(await io.example('h3-'+row.code),row.code+' · CDR-H3','PDB '+row.code+' · experimental reference')
        setTimeout(()=>api.showTool('loops',{h3:true,method:enhanced,plan}),0)
      })
      tr.insertCell().append(button)
      for(const v of [row.length,score(row.classic),score(row.enhanced)])tr.insertCell().textContent=v
    }
    get('Interval').textContent='Median paired change (guided minus classic) '+two(s.pairedDelta)+' Å. The 95% bootstrap interval runs from '+
      two(s.interval[0])+' to '+two(s.interval[1])+' Å. Negative values favor guided search. The longest loop (1BJ1) had higher error with this method.'
  }
  function benchmark(data){
    get('Reference').textContent='Open '+data.code+' in a new tab'
    get('Validation').querySelector('tbody').replaceChildren()
    const count=data.results.filter(r=>r.models[0]?.ca<=2).length
    get('Benchmark').textContent='Rank 1 was within 2 Å of the observed Cα positions for '+count+' of '+data.results.length+
      ' loops. Each search used '+data.attempts+' starts and kept up to '+data.keep+' models. The framework and antigen stayed fixed. '+
      (data.code==='1BVK'?'HuLys11 shares all six loop sequences with the D1.3 example. This tests the same sequences on a different framework.':'The search method was fixed before testing this structure.')
    for(const r of data.results){
      const tr=get('Validation').querySelector('tbody').insertRow()
      for(const v of [r.label,r.length,r.models.length?two(r.models[0].ca):'—',r.models.length?two(Math.min(...r.models.map(x=>x.ca))):'—'])tr.insertCell().textContent=v
    }
  }
}
