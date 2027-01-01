import {stateFields,statePicker,stateCaption,preparationFromMol} from './ligand-states.js'
import {Viewport} from './viewport.js'
import {parseSDF,ligandAt,toSDF} from './ligand.js'
import {selectedSites,resolveBookmark} from './bookmarks.js'
import {takePocket} from './priority-tools.js'
import {contactsFor,boxFor} from './pockets.js'
import {labelOf,fmt,water,proteinChains,importRecords,siteName,placed,recordBox,checkGrid,
        recipe,receptorReport,receptorPDB,scoreCSV,poseDistance,flexReceptor,fixedProtocol} from './dock-model.js'
import {receptorMatch} from './receptor-set.js'
import {compareSites,contextCSV,flexByDistance,pocketContext} from './dock-context.js'
import {assembliesAt,assemblyPDB,assemblySource} from './dock-assembly.js'
import {comparisonRows,comparisonCSV,seedReviews,recoveryLabel,rankingHold} from './pose-review.js'
import {csv} from './reports.js'

const pos=a=>[a.x,a.y,a.z]
const label=c=>c||'Blank'
const idText=job=>job.id.slice(0,8)
const labels=['Ligands','Binding site','Receptor','Dock','Poses']
const scoringLabel=p=>p?.scoring==='vinardo'?'Vinardo':'Vina'
const el=(tag,text,cls='')=>{
  const e=document.createElement(tag)
  if(text!=null)e.textContent=text
  if(cls)e.className=cls
  return e
}

export function docking({body,actions,dialog,doc,api,action,run,apply,fail,clearError,cancel}) {
  const model=doc.model,io=window.studio
  const chains=proteinChains(model),initial=selectedSites(doc.options)
  const bound=model.residues.flatMap((r,i)=>r.hetero&&!water(r)?[i]:[])
  const picked=initial.at(-1)
  const library=()=>doc.docking.library
  body.innerHTML=`
  <section class="dkStage">
    <div class="dkViewport" id="dkCanvas" tabindex="0" aria-label="Binding site in 3D"></div>
    <div class="dkViewBar">
      <select id="dkStyle" aria-label="View"><option value="cartoon">Whole receptor</option><option value="site">Pocket sticks</option><option value="spheres">Pocket spheres</option></select>
      <button id="dkFit">Fit box</button><button id="dkAll">Fit all</button>
      <label><input type="checkbox" id="dkWire" checked> Box</label>
      <button id="dkPNG">Save PNG</button>
    </div>
    <div id="dkInfo" role="status"></div>
  </section>
  <section class="dkForms">
    <div id="dkTabs" role="group" aria-label="Docking steps"></div>
    <div id="dkPages">
    <section>
      <div class="dkRow"><button class="primary" id="dkImport">Import SDF / MOL…</button><button id="dkDemo" class="outline">Try example</button></div>
      <button id="dkPartners" class="outline">Dock a protein, peptide or antibody…</button>
      <button id="dkBenchmark" class="outline">Explore experimental pose recovery…</button>
      <label>Project ligands<select id="dkLigand"></select></label>
      <div id="dkDetail"></div>
      ${stateFields}
      <div id="dkLibraryTools" class="dkRow">
        <button id="dkSeries" type="button">Compare compounds</button>
        <button id="dkEditor" type="button">Edit a copy in 2D</button>
        <button id="dkSaveOne">Export SDF</button><button id="dkSaveAll">Export library</button><button id="dkRemove">Remove</button>
      </div>
      <div id="dkPlace">
        <h4>Preview position</h4>
        <label class="dkCheck"><input type="checkbox" id="dkCenter"> Center on the search box</label>
        <label>Place in complex<select id="dkReplace"></select></label>
        <button class="outline" id="dkPlaceLigand">Apply as a revision</button>
      </div>
      <div id="dkExtract">
        <button id="dkBoundBox" class="outline">Use as binding site</button>
        <button id="dkDelete">Remove from model</button>
      </div>
      <p class="dkHint">Orange carbons show the candidate position. Check stereochemistry, formal charges and protonation before a search. Ligand files are stored with the project.</p>
    </section>
    <section>
      <div class="dkRow"><button class="primary" id="dkFind">Find pockets</button><button id="dkSelection" class="outline">Use selection</button></div>
      <div id="dkFound"></div>
      <label>Center on<select id="dkSource"></select></label>
      <div class="dkGrid" id="dkBox"><span>Box in Å</span><b>X</b><b>Y</b><b>Z</b></div>
      <div class="dkRow"><label>Padding (Å)<input id="dkPad" type="number" min="0" max="20" step=".5" value="5"></label>
      <button class="outline" id="dkFrom">Fit to source</button><button id="dkMeasure" class="outline">Measure space</button></div>
      <div id="dkVolume" class="dkHint"></div>
      <div class="dkRow"><input type="text" id="dkBoxName" maxlength="60" placeholder="Site name" aria-label="Name for saved box"><button id="dkSaveSite" class="outline">Save site</button></div>
      <div class="dkRow"><select id="dkSites" aria-label="Saved sites"></select><button id="dkForget">Delete site</button></div>
      <p class="dkHint">Click an atom to center the box. Pocket suggestions use protein geometry only. Free volume measures space for a 1.4 Å probe center. It can include bulk solvent.</p>
    </section>
    <section>
      <h4>Receptor chains</h4>
      <div id="dkChains" class="dkRow"></div>
      <section id="dkContext" aria-label="Binding site context">
        <b>Binding site and partners</b>
        <div id="dkRisk" role="status"></div>
        <div class="dkRow">
          <button id="dkRestore" class="outline" hidden>Include nearby chains</button>
          <button id="dkPreview" aria-pressed="false">Show excluded sites</button>
          <button id="dkContextCSV" aria-label="Export site context CSV">CSV</button>
        </div>
        <details id="dkSitesReview"><summary>Inspect nearby components</summary>
          <div id="dkLocal"></div>
          <p class="dkHint">Heavy atoms inside the box or within 4 Å of its surface. Center distances refer to the box center. Ca, Zn and Mg contacts measure proximity only. Coordination and binding are unverified.</p>
        </details>
        <div id="dkUnits"></div>
      </section>
      <div id="dkAudit"></div>
      <div class="dkRow"><button id="dkClean" class="outline">Export receptor PDB</button><button id="dkRepair">Repair geometry…</button></div>
      <p class="dkHint">The worker prepares protein heavy atoms with Meeko. Hydrogens are reassigned. Other components, including metals, ordered waters and cofactors, are omitted. Check whether this approximation fits the site.</p>
      <h4>Prepare an intact system for dynamics</h4>
      <p>Use the Scheduler to solvate and minimize the current project. The chain choices above apply to docking only.</p>
      <button id="dkMD" class="outline">Protein preparation…</button>
    </section>
    <section>
      <div id="dkSummary"></div>
      <details id="dkBatch"><summary>Queue selected library records</summary>
        <p class="dkHint">Choose up to 32 records for separate held tasks with the same box. Leave all unchecked for the active ligand.</p>
        <div id="dkBatchList"></div>
      </details>
      <details id="dkEnsemble"><summary>Include other receptor tabs</summary>
        <p class="dkHint">Use the same box on pre-aligned structures. Each checked tab adds a separate held job per ligand. Results stay with the submitted tab. Heterogens are omitted on every receptor.</p>
        <div id="dkReceptors"></div>
        <div id="dkSharedStatus" role="status" class="dkHint"></div>
        <details id="dkShared" hidden><summary>Inspect waters, metals and possible loop gaps</summary>
          <p class="dkHint">Water oxygens within 1 Å of the active tab in every checked tab, nearest pairs first. Occupancy ≥ 0.5, no alternate positions. Tabs may share the same source. Contacts are geometric only. Docking omits metals and waters.</p>
          <div id="dkSharedTable"></div>
          <button id="dkSharedCSV" aria-label="Export receptor site comparison CSV">Export comparison CSV</button>
        </details></details>
      <details id="dkFlex"><summary id="dkFlexTitle">Flexible side chains · rigid receptor</summary>
        <p class="dkHint">Choose up to four side chains. The backbone stays fixed. Only supported residues with Cα and all side-chain atoms inside the box appear here.</p>
        <div class="dkRow"><button id="dkSuggest" class="outline">Select nearest</button><button id="dkShift" class="outline">Select shifted</button><button id="dkRigid">Clear</button></div>
        <p class="dkHint" id="dkSuggestNote"></p>
        <p class="dkHint" id="dkShiftNote"></p>
        <div id="dkFlexList"></div></details>
      <label>Starting conformation<select id="dkGeometry"><option value="keep">Keep supplied 3D coordinates</option><option value="generate">Generate 3D from the ligand record</option></select></label>
      <label class="dkCheck"><input type="checkbox" id="dkReference"> Compare with supplied 3D pose</label>
      <label>Scoring function<select id="dkScoring" aria-describedby="dkScoringHint"><option value="vina">Vina (default)</option><option value="vinardo">Vinardo</option></select></label>
      <label class="dkCheck"><input type="checkbox" id="dkRescore" aria-describedby="dkRescoreHint"> Rescore fixed Vina poses with Vinardo</label>
      <p class="dkHint" id="dkRescoreHint"></p>
      <label>Search seeds<input id="dkSeeds" type="text" value="123" placeholder="Comma-separated"></label>
      <div class="dkRow dkTriple">
        <label>Exhaustiveness<input type="number" id="dkEffort" min="1" max="64" value="8"></label>
        <label>Poses / seed<input type="number" id="dkModes" min="1" max="15" value="9"></label>
        <label>Range (kcal/mol)<input type="number" id="dkRange" min="0.1" max="50" step="0.1" value="3"></label>
      </div>
      <label>Compute source<select id="dkDevice"></select></label>
      <div id="dkQueueNote" class="dkHint"></div>
      <label class="dkCheck"><input type="checkbox" id="dkReview"> Accept the ligand, receptor exclusions and box.</label>
      <button class="primary" id="dkSubmit">Queue held search</button>
      <p class="dkHint" id="dkScoringHint">Release in Scheduler. Each seed runs one search. Vina and Vinardo guide both the search and pose order. Compare scores only within one function. Neither measures affinity.</p>
    </section>
    <section>
      <div class="dkRow"><select id="dkHistory" aria-label="Jobs on this revision"></select><button id="dkRefresh">Refresh</button></div>
      <div id="dkState"></div>
      <div id="dkResults" hidden>
        <div class="dkRow"><button id="dkCross" class="outline">Compare receptor tabs</button>
          <span class="dkHint" id="dkSeedCount"></span></div>
        <div id="dkRecovery" role="status"></div>
        <p id="dkPoseNote" class="dkHint"></p>
        <button id="dkBoltz" class="outline">Rank poses with Boltz-2…</button>
        <div id="dkPoses"></div>
        <label>Open with<select id="dkPoseTarget"><option value="clean">Docked receptor chains only</option><option value="all">Full project, keep existing components</option></select></label>
        <div class="dkRow"><button class="outline" id="dkApplyPose">Open pose in new tab</button><button id="dkCompare">Overlay input</button></div>
        <label id="dkOverlayRow">Compare with another pose<select id="dkOverlay"></select></label>
        <p id="dkDeviation" class="dkHint"></p>
        <div class="dkRow"><button id="dkScores">Scores CSV</button><button id="dkSavePose">Pose SDF</button><button id="dkSavePoses">All poses</button><button id="dkMeasurePose">Compare…</button></div>
        <button id="dkPortablePose" class="outline">Save pose with Investigator site…</button>
        <p class="dkHint">Orange marks the docked pose. Scores are in kcal/mol. RMSD uses the supplied pose in the receptor frame. Ordered RMSD follows atom order. Symmetry RMSD also considers equivalent atom mappings. Neither fits the ligand. Clashes count protein–ligand heavy atom pairs closer than 2 Å. A dash means unavailable.</p>
      </div>
      <div id="dkCrossView" hidden>
        <div class="dkRow"><button id="dkBackToPoses" class="outline">Return to poses</button>
          <button id="dkCrossCSV" hidden>Comparison CSV</button></div>
        <div id="dkCrossStatus" class="dkHint" role="status"></div>
        <div id="dkCrossData" hidden>
          <div class="dkRow">
            <label>Seed<select id="dkCrossSeed"></select></label>
            <label>Gray overlay<select id="dkCrossBase">
              <option value="anchor">Active tab, rank 1</option><option value="input">Input ligand</option><option value="none">None</option>
            </select></label>
          </div>
          <div id="dkCrossTable"></div>
          <p class="dkHint">Each row shows the score and clashes at rank 1. Hit is the first rank within 2 Å by symmetry RMSD. Clear also requires zero heavy atom pairs closer than 2 Å. A dash means unavailable.</p>
          <div id="dkCrossDetail" role="status"></div>
          <div id="dkCrossPoses"></div>
          <p id="dkCrossMetric" class="dkHint"></p>
          <details id="dkExcluded"><summary></summary><div></div></details>
          <p class="dkHint">Coordinates share the original search box without additional fitting. Select a row to inspect its receptor and poses. To edit a different receptor, return to its project tab.</p>
        </div>
      </div>
      <p id="dkHold" class="dkWarn" hidden><span id="dkHoldText"></span>
        <button id="dkEvidence" class="outline" aria-haspopup="dialog" aria-describedby="dkHoldText">Review evidence</button></p>
    </section>
    </div>
    <section id="dkNearby">
      <div class="dkRow"><b id="dkContactTitle">Contacts</b><select aria-label="Contact radius" id="dkRadius"><option value="3">3 Å</option><option selected value="4">4 Å</option><option value="5">5 Å</option><option value="6">6 Å</option></select>
      <button id="dkMark">Select sites</button><button id="dkCSV">CSV</button></div>
      <div id="dkContacts"></div>
    </section>
  </section>`
  actions.innerHTML='<button id="dkPrevious">Back</button><button class="primary" id="dkNext">Binding site →</button>'
  cancel.textContent='Close'
  const get=k=>dialog.querySelector('#dk'+k)
  const note=txt=>el('p',txt,'dkHint')
  const line=txt=>get('Info').textContent=txt
  const trigger=(fn)=>()=>{clearError();try{Promise.resolve(fn()).catch(e=>fail(e.message))}catch(e){fail(e.message)}}
  const on=(k,fn,event='onclick')=>get(k)[event]=trigger(fn)
  function button(title,fn) {
    const b=el('button',title)
    b.onclick=trigger(fn)
    return b
  }
  const protein=()=>Array.from(get('Chains').querySelectorAll('input:checked'),a=>a.value)
  const contexts=new WeakMap()
  let assembly,preview=false
  const pages=Array.from(get('Pages').children)
  const available=(id,visible)=>get(id).hidden=!visible
  const roundGrid=g=>({center:g.center.map(fmt),size:g.size.map(fmt)})
  const box=indices=>boxFor(model,indices,get('Pad').valueAsNumber)
  let view,tab=-1,source=null,record=null,pose=null,job=null,jobs=[],cloud=[],worker,contacts=[],shown=null,grid
  let analysis=[],showOriginal=false,controller=0,clock,debounce,revision=0
  let runs=[],comparison=null,otherView=null,crossSequence=0
  get('HoldText').textContent=rankingHold
  on('Evidence',()=>api.showTool('comparisonStudio',{kind:'binding',review:true}))
  const isFile=()=>source?.startsWith('f')
  const isModel=()=>source?.startsWith('r')
  const files=()=>library().map(e=>({...parseSDF(e.mol)[0],fields:e.fields}))
  function table(host,heads,rows,click,active=-1) {
    const table=el('table'),header=el('tr')
    for(const title of heads)header.append(el('th',title))
    table.append(header)
    rows.forEach((cells,i)=>{
      const row=el('tr')
      if(i===active)row.className='chosen'
      for(const [j,value] of cells.entries()) {
        const td=el('td')
        if(j===0&&click)td.append(button(value,()=>click(i)))
        else td.textContent=value
        row.append(td)
      }
      if(click)row.onclick=e=>{if(!e.target.closest('button'))row.querySelector('button').click()}
      table.append(row)
    })
    host.replaceChildren(table)
  }
  for(const c of chains) {
    const check=el('input'),item=el('label',null,'dkCheck')
    check.type='checkbox';check.checked=true;check.value=c
    check.onchange=trigger(()=>{get('Found').replaceChildren();setGrid(grid);audit()})
    item.append(check,'Chain '+label(c))
    get('Chains').append(item)
  }
  function setChains(ids) {
    for(const input of get('Chains').querySelectorAll('input'))input.checked=ids.includes(input.value)
  }
  for(const type of ['Center','Size']) {
    get('Box').append(el('span',type))
    for(const axis of 'XYZ') {
      const n=el('input')
      n.id='dk'+type+axis
      n.setAttribute('aria-label',type+' '+axis+' in Å')
      n.type='number'
      n.step='any'
      if(type==='Size'){n.min=4;n.max=60}
      get('Box').append(n)
      n.oninput=()=>{
        if(worker)get('Found').replaceChildren()
        stopMeasurement()
        get('Volume').textContent=''
        if(analysis.length||cloud.length){analysis=[];cloud=[];draw()}
        get('Review').checked=false
        debounce=setTimeout(trigger(()=>setGrid(readGrid(),[],false)),160)
      }
    }
  }
  function readGrid(){
    const [center,size]=['Center','Size'].map(k=>Array.from('XYZ',a=>get(k+a).valueAsNumber))
    checkGrid({center,size})
    const clean=roundGrid({center,size})
    checkGrid(clean)
    return clean
  }
  function syncGrid() {
    clearTimeout(debounce)
    const next=readGrid()
    if(JSON.stringify(next)!==JSON.stringify(grid))setGrid(next,[],false)
    return next
  }
  function stopMeasurement() {
    clearTimeout(debounce)
    revision++
    worker?.terminate();worker=null
    get('Measure').disabled=get('Find').disabled=false
  }
  function setGrid(next,dots=[],fit=true,lining=[]) {
    stopMeasurement()
    const clean=roundGrid(next)
    const size=checkGrid(clean)
    analysis=lining
    get('Review').checked=false
    get('Volume').textContent=''
    grid=clean
    cloud=dots
    if(fit)for(const key of ['Center','Size'])Array.from('XYZ',(axis,i)=>get(key+axis).value=grid[key.toLowerCase()][i])
    get('Sites').value=''
    get('Forget').disabled=true
    if(view)draw(fit)
    get('Volume').textContent='Box volume '+Math.round(size).toLocaleString()+' Å³'
  }

  let shapePreview=null,previousCamera=null
  const updateStates=statePicker({
    dialog,get,on,submit:api.dock,
    showQueue:async id=>{await io.pane('show',{id});dialog.close()},
    preview:r=>{shapePreview=r;if(dialog.open&&tab===0)draw()},
    add:(mols,dock)=>{
      const {data,first,added}=importRecords(doc.docking,mols.map(m=>m+'$$$$\n').join(''))
      if(added)api.reviseDocking(data)
      get('States').open=false
      reloadLigands('f'+first)
      if(dock){
        const batchList=get('BatchList').querySelectorAll('input')
        if(mols.length>1){
          get('Batch').open=true
          batchList.forEach((box,i)=>{box.checked=mols.includes(data.library[i].mol)})
          if(batch().length!==mols.length)throw Error('Duplicate library records. Select the prepared inputs in Dock.')
        }
        get('Geometry').value='keep'
        get('Reference').checked=false
        go(3)
      }
      line(added?'Added '+added+' ligand shapes. Save your project to keep them.':'Selected shapes already in the library.')
    }
  })
  function workingLigand(){
    if(tab===0&&shapePreview)return placed(shapePreview,grid.center)
    if(tab===4)return otherView?.record??pose?.record
    if(!record||!record.is3D)return null
    return placed(record,isFile()&&get('Center').checked&&!get('Reference').checked?grid.center:null)
  }
  function draw(fit=false) {
    const currentPose=otherView||pose
    const model=tab===4&&currentPose?.receptor||doc.model
    if(!view)return
    const showShape=tab===0&&!!shapePreview
    get('Nearby').hidden=showShape
    for(const key of ['Style','All','Wire'])get(key).disabled=showShape
    get('Fit').textContent=showShape?'Fit shape':'Fit box'
    const review=tab===2&&preview,excluded=review?context().rows.filter(row=>!row.kept).map(row=>row.ri):[]
    const names=protein(),use=new Set(names),lig=review&&isModel()?null:workingLigand(),site=get('Style').value==='site'||get('Style').value==='spheres'
    const proteinIds=[],padding=site?4:0
    model.residues.forEach((r,i)=>{
      if(!r.hetero&&use.has(r.chain)&&(!site||r.atoms.some(a=>pos(model.atoms[a]).every((v,k)=>
          Math.abs(v-grid.center[k])<=grid.size[k]/2+padding))))proteinIds.push(i)
    })
    const offset=model.atoms.length,extra=lig?{hetero:true,name:'LIG',chain:'L',atoms:lig.atoms.map((_,i)=>offset+i)}:null
    const target=lig?{atoms:model.atoms.concat(lig.atoms),residues:[...model.residues,extra]}:model
    contacts=lig&&!showShape&&names.length?contactsFor(target,[model.residues.length],+get('Radius').value,{chains:names}):[]
    const options={style:site?(get('Style').value==='site'?'sticks':'spheres'):'cartoon',color:site?'element':'chain',
      selected:-1,marked:[],isolate:showShape?[]:proteinIds.concat(excluded),ligands:review,water:review,highlight:review?excluded:site?[]:analysis}
    if(view.model!==model){
      const camera=view.model&&!fit?view.getCamera():null
      view.setModel(model,options)
      if(camera)view.setCamera(camera)
    }
    else view.update(options)
    const lines=contacts.slice(0,48).map(c=>({a:target.atoms[c.a],b:model.atoms[c.b],polar:c.polar}))
    const other=tab===4&&job&&get('Overlay').value?job.poses[+get('Overlay').value]:null
    const reference=otherView?otherView.overlay:other?parseSDF(other.mol)[0]:tab===4&&showOriginal&&job?parseSDF(job.settings.ligand)[0]:null
    if(!otherView)get('Deviation').textContent=other&&lig?'Gray overlay · corresponding heavy-atom RMSD '+poseDistance(lig,reference).toFixed(2)+' Å':''
    if(showShape){
      view.dockOverlay({grid:null,record:lig,cloud:[],lines:[],reference:null})
      if(!previousCamera||fit){
        previousCamera??=view.getCamera()
        view.fitGrid(recordBox(lig,2))
      }
      line(labelOf(lig)+' · conformer preview, before docking')
      return
    }
    if(previousCamera){
      view.setCamera(previousCamera)
      previousCamera=null
    }
    view.dockOverlay({grid:get('Wire').checked?grid:null,record:lig,cloud,lines,reference})
    if(fit)view.fitGrid(grid)
    get('ContactTitle').textContent=lig?'Contacts · '+contacts.length:'Binding site'
    available('Radius',!!lig)
    available('CSV',!!contacts.length)
    const rows=lig?contacts.map(c=>c.ri):analysis
    get('Mark').disabled=!rows.length||!!otherView
    const contactLabel=c=>c.distance<2?'Overlap':c.polar?'Polar candidate':'Neighbor'
    const display=contacts.slice(0,100)
    if(contacts.length)table(get('Contacts'),['Residue','Nearest atoms','Å','Geometry'],
      display.map(c=>[siteName(model.residues[c.ri]),target.atoms[c.a].element+(c.a-offset+1)+' · '+model.atoms[c.b].name,
        c.distance.toFixed(2),contactLabel(c)]),i=>focusSite(display[i].ri))
    else if(!lig&&analysis.length)table(get('Contacts'),['Lining residue'],analysis.slice(0,100).map(i=>[siteName(model.residues[i])]),i=>focusSite(analysis[i]))
    else get('Contacts').replaceChildren(note(lig?'No protein contacts within this radius.':'Measure the box or choose a pocket to inspect lining residues.'))
    get('CSV').onclick=trigger(()=>save('csv','contacts',csv([['chain','author_position','residue','protein_atom','ligand_atom_index','ligand_element','distance_A','proximity'],
      ...contacts.map(c=>{
        const r=model.residues[c.ri]
        return [r.chain,r.number+r.icode,r.name,model.atoms[c.b].name,c.a-offset+1,target.atoms[c.a].element,c.distance,contactLabel(c)]
      })])))
    get('Mark').onclick=trigger(()=>{api.highlightSites(rows);dialog.close()})
    const collision=contacts.filter(c=>c.distance<2).length
    line((review?'Magenta sites are excluded from docking':currentPose&&tab===4?(otherView?otherView.tab+' · ':'')+'Seed '+currentPose.seed+' · pose '+currentPose.rank+' · '+currentPose.score.toFixed(2)+' kcal/mol':
      (lig?labelOf(lig)+(get('Center').checked&&isFile()&&!get('Reference').checked?' · centered preview':' · input position'):'Protein only'))+
      '   /   '+grid.size.map(v=>fmt(v)).join(' × ')+' Å'+(collision?'   /   '+collision+' residues within 2 Å':''))
  }
  function focusSite(i) {
    view.update({selected:i})
    const r=view.model.residues[i]
    line(siteName(r)+' · highlighted in the viewer')
  }
  function refreshSources() {
    const s=get('Source')
    s.replaceChildren()
    if(record)s.add(new Option('Ligand · '+labelOf(record),'ligand'))
    if(initial.length)s.add(new Option('Current selection · '+initial.length,'selection'))
    doc.bookmarks.selections.forEach((b,i)=>{
      const entry=resolveBookmark(model,b)
      if(!entry.missing)s.add(new Option('Selection · '+b.name,'s'+i))
    })
    for(const i of bound)s.add(new Option(siteName(model.residues[i]),'r'+i))
  }
  function showLigand(id){
    shapePreview=null
    record=null
    source=id
    pose=null
    const file=isFile(),inModel=isModel()
    const detail=get('Detail')
    detail.replaceChildren()
    available('LibraryTools',!!id);available('Extract',inModel);available('Place',file)
    available('Remove',file);available('SaveAll',!!library().length)
    get('SaveOne').disabled=false
    get('Review').checked=false
    get('Reference').checked=false
    get('Replace').value=''
    get('Center').checked=false
    if(!id)detail.append(note('Choose a molecule from the project or open a V2000 ligand file. A multi-record SDF adds a library to this project.'))
    else {
      const i=Number(id.slice(1))
      try {
        record=inModel?ligandAt(model,i):{...parseSDF(library()[i].mol)[0],fields:library()[i].fields}
      } catch(e){detail.append(note(e.message));get('SaveOne').disabled=true}
      if(record){
        get('Geometry').value=record.is3D?'keep':'generate'
        get('Geometry').options[0].disabled=!record.is3D
        get('Reference').disabled=!record.is3D||!!preparationFromMol(record.mol)
        const summary=el('div',null,'dkFacts')
        for(const [name,value] of [['Heavy atoms',record.heavyAtoms],['Bonds',record.bonds.length],
          ['Charge',record.charge+' e'],['Input',record.is3D?'3D':'2D']]){
          const item=el('div')
          item.append(el('small',name),el('b',value))
          summary.append(item)
        }
        detail.append(summary)
        const prep=preparationFromMol(record.mol)
        if(prep)detail.append(note(stateCaption(prep)))
        for(const w of record.warnings)detail.append(note(w))
        if(record.approximate)detail.append(note('Use this component to locate the site. A reviewed SDF or MOL is required for docking.'))
        get('PlaceLigand').disabled=!record.is3D||record.approximate
        if(file)get('Center').checked=record.atoms.every(a=>pos(a).some((v,k)=>Math.abs(v-grid.center[k])>grid.size[k]/2))
      }
      if(file)doc.ligandIndex=i
    }
    updateStates(record)
    refreshSources()
    draw()
  }
  function reloadLigands(want){
    const select=get('Ligand')
    select.replaceChildren(new Option('No ligand · explore the receptor',''))
    get('BatchList').replaceChildren()
    available('Batch',library().length>1)
    files().forEach((r,i)=>{
      const title=(i+1)+' · '+labelOf(r)
      select.add(new Option(title,'f'+i))
      const option=el('label',null,'dkCheck'),check=el('input')
      check.type='checkbox'
      check.value=i
      check.onchange=trigger(()=>{safety();summary()})
      option.append(check,title)
      get('BatchList').append(option)
    })
    for(const i of bound)select.add(new Option('Model · '+siteName(model.residues[i])+(model.residues[i].ligand?' · '+model.residues[i].ligand.name:''),'r'+i))
    select.value=want||''
    showLigand(select.value)
  }
  function addFile(text) {
    const {data,added,first}=importRecords(doc.docking,text)
    if(added)api.reviseDocking(data)
    reloadLigands('f'+first)
    line(added?'Added '+added+' to this project. Save the project to keep the library.':'Already in this library.')
  }
  async function save(type,description,contents){
    const result=await io.write(type,doc.name+' '+description,contents,null)
    if(result)line('Saved '+result.name)
  }
  on('Series',()=>{
    if(!record)throw Error('Choose a readable molecule first.')
    const query=record.mol
    dialog.close()
    api.showTool('series',{query})
  })
  on('Editor',()=>{
    if(!record)throw Error('Choose a readable ligand first.')
    const input=isModel()?{site:Number(source.slice(1))}:{library:Number(source.slice(1))}
    dialog.close()
    api.showTool('chemEditor',input)
  })
  on('Benchmark',()=>{dialog.close();api.showTool('benchmark')})
  on('Partners',()=>{dialog.close();api.showTool('partner')})
  on('Import',async()=>{const file=await io.open('ligand');if(file&&dialog.open)addFile(file.text)})
  on('Demo',async()=>addFile(await io.example('ligand')))
  on('Ligand',()=>showLigand(get('Ligand').value),'onchange')
  on('Remove',()=>{
    const next=library().filter((_,i)=>i!==+source.slice(1))
    api.reviseDocking({...doc.docking,library:next})
    delete doc.ligandIndex
    reloadLigands(next.length?'f0':'')
  })
  on('SaveOne',()=>save('sdf',record.name,toSDF(record)))
  on('SaveAll',()=>save('sdf','library',toSDF(files())))
  on('Center',()=>{get('Reference').checked=false;draw(true)},'onchange')
  on('PlaceLigand',()=>apply('Placing ligand…',()=>api.place({mol:record.mol,fields:record.fields,name:record.name,
    center:get('Center').checked?readGrid().center:undefined,replace:get('Replace').value?+get('Replace').value.slice(1):undefined})))
  on('Delete',()=>apply('Removing ligand…',()=>api.place({remove:+source.slice(1)})))
  on('BoundBox',()=>{go(1);fromSource(source)})
  on('Style',()=>draw(true),'onchange')
  on('Wire',()=>draw(),'onchange')
  on('Radius',()=>draw(),'onchange')
  on('Fit',()=>view.fitGrid(tab===0&&shapePreview?recordBox(workingLigand(),2):grid))
  on('All',()=>{get('Style').value='cartoon';draw();view.fit()})
  on('PNG',()=>save('png','binding site',view.snapshot()))
  function fromSource(key) {
    const pad=get('Pad').valueAsNumber
    if(!Number.isFinite(pad)||pad<0||pad>20)throw Error('Choose padding of 0–20 Å.')
    if(!key)throw Error('Select a residue, ligand or saved selection first.')
    const site=key==='ligand'?recordBox(record,pad):box(key==='selection'?initial:key.startsWith('r')?
      [+key.slice(1)]:resolveBookmark(model,doc.bookmarks.selections[+key.slice(1)]).sites)
    if(key==='ligand')get('Center').checked=false
    analysis=[]
    setGrid(site)
  }
  on('From',()=>fromSource(get('Source').value))
  on('Selection',()=>fromSource('selection'))
  function refreshBoxes() {
    const boxes=doc.docking.boxes
    get('Sites').replaceChildren(new Option('Saved sites ('+boxes.length+')',''))
    boxes.forEach((b,i)=>get('Sites').add(new Option(b.name,String(i))))
    get('Forget').disabled=true
  }
  on('SaveSite',()=>{
    const name=get('BoxName').value.trim()||'Site '+(doc.docking.boxes.length+1)
    if(doc.docking.boxes.some(b=>b.name===name))throw Error('Choose a new site name.')
    if(!protein().length)throw Error('Choose a receptor first.')
    const boxes=[...doc.docking.boxes,{...syncGrid(),name,chains:protein()}]
    api.reviseDocking({...doc.docking,boxes})
    refreshBoxes()
    get('BoxName').value=''
    get('Sites').value=String(boxes.length-1)
    get('Forget').disabled=false
    line('Saved '+name+' in this project.')
  })
  on('Sites',()=>{
    const key=get('Sites').value
    get('Forget').disabled=!key
    if(!key)return
    const b=doc.docking.boxes[+key]
    if(b.chains.some(c=>!chains.includes(c)))throw Error('This site includes a chain missing from the structure.')
    setChains(b.chains)
    get('Found').replaceChildren()
    analysis=[]
    setGrid(b)
    get('Sites').value=key
  },'onchange')
  on('Forget',()=>{
    if(!get('Sites').value)return
    api.reviseDocking({...doc.docking,boxes:doc.docking.boxes.filter((_,i)=>i!==+get('Sites').value)})
    refreshBoxes()
  })
  function measure(search) {
    if(!protein().length)throw Error('Choose a receptor chain first.')
    const current=syncGrid()
    const request={model:{atoms:model.atoms,residues:model.residues},chains:protein(),...(search?{}:current)}
    const seq=++revision
    worker?.terminate()
    worker=new Worker(new URL('./pocket-worker.js',import.meta.url),{type:'module'})
    const stop=()=>{
      worker.terminate();worker=null
      get('Measure').disabled=get('Find').disabled=false
    }
    get('Measure').disabled=get('Find').disabled=true
    if(search)get('Found').replaceChildren(note('Searching for enclosed regions…'))
    else get('Volume').textContent='Measuring probe space…'
    worker.onerror=()=>{if(seq===revision){stop();fail('Pocket worker failed. Try a smaller structure.')}}
    worker.onmessage=({data})=>{
      if(seq!==revision||!dialog.open)return
      stop()
      if(data.error){get('Found').replaceChildren();get('Volume').textContent='';fail(data.error);return}
      const result=data.result
      if(!search) {
        analysis=result.lining
        get('Volume').textContent=Math.round(result.volume).toLocaleString()+' Å³ free space · '+(100*result.fraction).toFixed(1)+'% · '+analysis.length+' lining residues · '+result.spacing.toFixed(2)+' Å spacing'
        draw()
        return
      }
      if(!result.length){get('Found').replaceChildren(note('No pocket passed the geometric filters. Try centering on residues or a ligand.'));return}
      const choose=i=>{
        const item=result[i]
        setGrid(item,item.points,true,item.lining)
        get('BoxName').value='Pocket '+(i+1)
        get('Volume').textContent='Candidate volume '+Math.round(item.volume)+' Å³ · '+analysis.length+' lining residues'
        for(const [j,row] of [...get('Found').querySelectorAll('tr')].slice(1).entries())row.classList.toggle('chosen',i===j)
      }
      table(get('Found'),['Pocket','Volume Å³','Occlusion','Sites'],result.map((r,i)=>[String(i+1),Math.round(r.volume),(r.occlusion*100).toFixed(0)+'%',r.lining.length]),choose)
      trigger(()=>choose(0))()
    }
    worker.postMessage(request)
  }
  on('Measure',()=>measure(false))
  on('Find',()=>measure(true))

  function context(m=model){
    const selected=protein(),key=JSON.stringify([selected,grid])
    if(contexts.get(m)?.key!==key) {
      const next=pocketContext(m,selected,grid)
      if(m===model){
        assembly??=assemblySource(doc)
        next.assembly=assembliesAt(m,assembly,selected,grid)
        if(next.assembly.units.some(u=>u.nearby.length))
          next.summary=[next.summary,'Additional assembly copies near box'].filter(Boolean).join(' · ')
      }
      contexts.set(m,{key,value:next})
    }
    return contexts.get(m).value
  }
  function previewSites(enabled){
    preview=enabled
    get('Preview').setAttribute('aria-pressed',enabled)
    get('Preview').textContent=enabled?'Hide excluded sites':'Show excluded sites'
    if(enabled)get('Style').value='site'
  }
  on('Preview',()=>{previewSites(!preview);draw(true)})
  on('ContextCSV',()=>save('csv','site context',contextCSV(context(),grid,protein())))
  on('Restore',()=>{
    setChains([...protein(),...context().restore])
    get('Found').replaceChildren()
    setGrid(grid)
    audit()
    get('SitesReview').querySelector('summary').focus()
  })
  function renderContext(info){
    const {rows,count,summary,restore,assembly}=info
    const risk=get('Risk')
    risk.textContent=count+' selected residues in or within 4 Å of box. '+(summary||'No local exclusions or incomplete sites detected.')
    risk.className=summary?'dkWarn':'dkHint'
    available('Restore',!!restore.length)
    get('Restore').textContent='Include '+restore.map(label).join(', ')
    const shown=rows.filter(r=>!r.kept||r.issues.length)
    available('Preview',shown.some(r=>!r.kept))
    if(preview&&get('Preview').hidden){previewSites(false);draw()}
    get('ContextCSV').disabled=!rows.length
    const menu=get('SitesReview')
    menu.hidden=!shown.length
    menu.querySelector('summary').textContent='Inspect excluded or flagged sites · '+shown.length
    const list=shown.slice().sort((a,b)=>Number(b.issues.length>0)-Number(a.issues.length>0)||
      Number(a.role==='Water')-Number(b.role==='Water')).slice(0,100)
    table(get('Local'),['Site','Role','Center Å','Review'],
      list.map(row=>[row.site,row.role,row.nearest.toFixed(1),[row.kept?'Included':'Excluded',...row.issues].join(' · ')]),
      i=>{
        if(!list[i].kept)previewSites(true)
        get('Style').value='site'
        draw(true)
        focusSite(list[i].ri)
      })
    if(shown.length>list.length)get('Local').append(note('Showing 100. Export CSV for all sites.'))
    const units=get('Units')
    units.replaceChildren()
    if(assembly.reason)units.append(note(assembly.reason))
    for(const unit of assembly.units) {
      const generated=unit.copies.some(c=>!c.identity)
      const row=el('div',null,'dkUnit')
      row.append(note('PDB assembly '+unit.unit+' · original chains '+unit.origin.map(label).join(', ')))
      if(unit.nearby.length)row.append(el('p','Additional chains near the box (chain × BIOMT operator) · '+unit.nearby.join(', '),'dkWarn'))
      if(generated||chains.some(id=>!unit.origin.includes(id))) {
        const b=button('Open assembly '+unit.unit+' in new tab',()=>{
          const {text,chains}=assemblyPDB(model,unit)
          const title='Assembly '+unit.unit
          api.openComplex(text,doc.name+' · '+title,title+' · PDB REMARK 350',null,
            {name:title+' site',...grid,chains})
          dialog.close()
        })
        b.className='outline'
        row.append(b,note('Copies the deposited chain set, transformed coordinates, current box and ligand library. Review the new tab before docking.'))
      }
      units.append(row)
    }
  }
  function audit() {
    const r=receptorReport(model,protein(),grid)
    const info=context()
    if(tab===2)renderContext(info)
    const detail=el('details')
    detail.append(el('summary','Excluded across entire model'),note(r.omitted.map(([type,count])=>type+' × '+count).join(', ')||'None'))
    get('Audit').replaceChildren(el('b',r.residues+' residues · '+r.count+' heavy atoms'),
      note(r.inside+' receptor atoms in the box. '+r.protons+' input hydrogens omitted.'),detail)
    for(const issue of r.issues.slice(0,8))get('Audit').append(el('div',issue,'dkWarn'))
    if(r.issues.length>8)get('Audit').append(note((r.issues.length-8)+' more issues. Use Structure review.'))
    if(!r.issues.length&&!info.summary)get('Audit').append(el('div','Ready for worker preparation.','dkReady'))
    return r
  }
  on('Clean',()=>save('pdb','rigid receptor',receptorPDB(model,protein())))
  for(const [id,name] of [['Repair','repair'],['MD','prepare']])on(id,()=>{dialog.close();api.showTool(name)})
  const batch=()=>Array.from(get('BatchList').querySelectorAll('input:checked'),v=>+v.value)
  function safety() {
    const multiple=batch().length>0
    get('Geometry').options[0].disabled=!multiple&&!record?.is3D
    const keep=get('Geometry').value==='keep'
    if(!keep||multiple)get('Reference').checked=false
    if(get('Reference').checked)get('Center').checked=false
    get('Reference').disabled=!record?.is3D||!keep||multiple||!!preparationFromMol(record?.mol)
    if(get('Reference').disabled)get('Reference').checked=false
    get('Review').checked=false
    get('Submit').disabled=true
    draw()
  }
  const receptor=()=>protein().map(label).join(', ')||'None'
  let flexible=[]
  const targets=api.receptors()
  const extras=()=>Array.from(get('Receptors').querySelectorAll('input:checked'),item=>targets[+item.value])
  function compareReceptors(){
    const tabs=extras(),status=get('SharedStatus'),list=get('SharedTable')
    list.replaceChildren()
    status.textContent=''
    available('Shared',false)
    if(!tabs.length)return
    try{
      const {waters,flags}=compareSites(model,protein(),grid,tabs.map(t=>t.model),flexible,context)
      const labels=['Active · '+doc.name,...tabs.map(t=>t.label)]
      const rows=flags.map(f=>[labels[f.index],f.site,f.detail])
      for(const w of waters)rows.push([labels[0],w.site,w.matches.map((m,i)=>labels[i+1]+' · '+m.site+' '+m.distance.toFixed(2)+' Å').join(' / ')])
      status.textContent=waters.length+' matching water sites within 1 Å across '+labels.length+' tabs · '+flags.length+' metal or loop flags.'
      if(!rows.length)return
      const heads=['Tab','Site','Review or matching water']
      available('Shared',true)
      table(list,heads,rows.slice(0,40))
      if(rows.length>40)list.append(note('Showing 40. Export CSV for all sites.'))
      on('SharedCSV',()=>save('csv','receptor comparison',csv([heads,...rows])))
    }catch(e){status.textContent='Comparison unavailable. '+e.message}
  }
  function receptorMenu(){
    const root=get('Receptors')
    const selected=new Set(extras())
    root.replaceChildren()
    if(!targets.length)root.append(note('Open additional aligned structures in separate tabs first.'))
    targets.forEach((target,i)=>{
      const row=el('label',null,'dkCheck')
      const check=el('input')
      check.type='checkbox';check.value=i
      try{
        const test=receptorMatch(model,target.model,protein(),grid,flexible)
        check.checked=selected.has(target)
        check.onchange=trigger(()=>{movingMenu();compareReceptors();summary()})
        row.append(check,target.label+' · '+test.count+' Cα · '+test.rmsd.toFixed(2)+' Å')
      }catch(e){
        check.disabled=true
        row.append(check,target.label+' · '+e.message)
      }
      root.append(row)
    })
    compareReceptors()
  }
  function movingMenu() {
    const list=get('FlexList'),others=extras().map(t=>t.model),sites=flexByDistance(model,protein(),grid,others)
    const stale=flexible.filter(key=>!sites.some(s=>s.key===key))
    flexible=flexible.filter(key=>!stale.includes(key))
    list.replaceChildren()
    if(stale.length)list.append(el('p','Outside the new receptor or box, removed '+stale.join(', '),'dkWarn'))
    if(!sites.length)list.append(note('No eligible side chains. Enlarge the binding site or keep the receptor rigid.'))
    const suggested=sites.filter(s=>s.suggested).slice(0,2)
    const shifted=sites.filter(s=>s.suggested&&s.shift>=1).sort((a,b)=>b.shift-a.shift).slice(0,2)
    get('Suggest').disabled=!suggested.length
    available('Shift',!!others.length)
    get('Shift').disabled=!shifted.length
    get('ShiftNote').textContent=others.length?
      'Select shifted uses the largest side-chain RMSD beyond Cβ after a local N–Cα–C fit. Matching residues must be nearby in every tab. '+
      (shifted.length?shifted.map(s=>s.key+' '+s.name+' · '+s.shift.toFixed(1)+' Å').join(', '):'No shift of at least 1 Å found.')+
      (sites.some(s=>!s.supported)?' Disabled sites are unavailable on a selected receptor.':''):
      'Include other aligned receptor tabs to identify shifted side chains.'
    get('SuggestNote').textContent='Up to two side chains with atoms beyond Cβ within 6 Å of the box center. Distance guides selection only. '+
      (suggested.length?suggested.map(s=>s.key+' '+s.name+' · '+s.nearest.toFixed(1)+' Å').join(', '):'No nearby candidates.')
    const choose=next=>{
      flexible=next
      movingMenu()
      receptorMenu()
      summary()
      if(next.length)focusSite(sites.find(s=>s.key===next[0]).ri)
    }
    on('Suggest',()=>choose(suggested.map(s=>s.key)))
    on('Shift',()=>choose(shifted.map(s=>s.key)))
    on('Rigid',()=>choose([]))
    for(const site of sites) {
      const item=el('label',null,'dkCheck'),check=el('input')
      check.type='checkbox';check.value=site.key
      check.checked=flexible.includes(site.key)
      check.disabled=!site.supported
      item.title=site.nearest.toFixed(2)+' Å from box center to nearest atom beyond Cβ'
      check.onchange=trigger(()=>{
        if(check.checked&&flexible.length>=4){check.checked=false;throw Error('Choose up to four mobile side chains.')}
        flexible=check.checked?[...flexible,site.key]:flexible.filter(k=>k!==site.key)
        receptorMenu()
        summary()
        if(check.checked)focusSite(site.ri)
      })
      item.append(check,site.key+' '+site.name)
      list.append(item)
    }
  }
  function summary() {
    const fixed=get('Rescore')
    fixed.disabled=!!flexible.length||get('Scoring').value!=='vina'
    if(fixed.disabled)fixed.checked=false
    get('RescoreHint').textContent=fixed.disabled?'Choose Vina and remove all mobile side chains to enable rescoring.':
      'Optional second ranking of the same coordinates. The coordinator scores each pose once after the search.'
    get('FlexTitle').textContent='Flexible side chains · '+(flexible.join(', ')||'rigid receptor')
    get('Review').checked=false
    const report=audit()
    const host=get('Summary')
    host.replaceChildren(el('b',record?record.name:'Choose a ligand first'),note('Chain '+receptor()+' · '+report.count+' heavy atoms · '+report.inside+' inside box'),
      note('Center '+grid.center.join(', ')+' Å · Size '+grid.size.join(' × ')+' Å'))
    const prepared=preparationFromMol(record?.mol)
    if(prepared)host.append(note(stateCaption(prepared)))
    if(get('Geometry').value==='generate'&&(prepared||batch().some(i=>preparationFromMol(library()[i].mol))))host.append(el('p','Generating 3D will replace the selected shape. Choose Keep supplied 3D coordinates to retain it.','dkWarn'))
    if(context().summary)host.append(el('p',context().summary,'dkWarn'),button('Review receptor context',()=>go(2)))
    for(const t of extras()){
      const warn=context(t.model).summary
      if(warn)host.append(el('p',t.label+' · '+warn,'dkWarn'))
    }
    const n=batch().length,total=Math.max(1,n)*(1+extras().length)
    const issue=report.issues[0]||(total>32?'Use at most 32 receptor and ligand combinations.':n>32?'Choose at most 32 library records per submission.':
      !n&&(!record||record.approximate)?'Import a reviewed SDF or MOL in Ligands.':'')
    if(n)host.prepend(el('p',n+' library records selected. Viewer shows the active ligand only.','dkReady'))
    get('Submit').textContent=total>1?'Queue '+total+' held searches':'Queue held search'
    if(issue)host.append(el('p',issue,'dkWarn'))
    if(get('Center').checked)host.append(note('The centered display is a preview. The submitted record uses the original coordinates.'))
    get('Review').disabled=!!issue
    get('Submit').disabled=true
  }
  function settings(){
    const report=audit()
    if(report.issues.length)throw Error(report.issues[0])
    const indices=batch()
    const items=indices.length?files().filter((_,i)=>indices.includes(i)):[record]
    return items.map(record=>({...recipe({record,chains:protein(),grid:readGrid(),seeds:get('Seeds').value,
      modes:get('Modes').valueAsNumber,exhaustiveness:get('Effort').valueAsNumber,
      energy_range:get('Range').valueAsNumber,geometry:get('Geometry').value,scoring:get('Scoring').value,reference:get('Reference').checked,
      rescore:get('Rescore').checked?fixedProtocol:undefined,flex:flexible}),...(flexible.length?{flex:flexible.slice()}:{} )}))
  }
  const metric=v=>Number.isFinite(v)?v.toFixed(2):'—'
  const clashes=p=>p.clashPairs==null?'—':String(p.clashPairs)
  function poseTable(host,poses,choose,selected){
    const fixed=poses[0]?.vinardoRank!=null
    const headers=['Pose','Seed',scoringLabel(job.settings),...(fixed?['Vinardo','Rank shift']:[]),'Order Å','Sym. Å','Clashes']
    const rows=poses.map(v=>[String(v.rank),v.seed,metric(v.score),...(fixed?[metric(v.vinardoScore),v.rank+' → '+v.vinardoRank]:[]),
      metric(v.rmsd),metric(v.symmetryRmsd),clashes(v)])
    table(host,headers,rows,choose,selected)
    const tr=host.querySelectorAll('tr')
    poses.forEach((v,i)=>{
      tr[i+1].querySelector('button').setAttribute('aria-label','Inspect seed '+v.seed+', pose '+v.rank)
      if(v.clashPairs>0)tr[i+1].lastElementChild.classList.add('dkClash')
    })
  }
  on('Boltz',async()=>{
    if(!job)throw Error('Select a completed docking task.')
    const anchor=job
    const {boltzReview}=await import('./boltz-review.js')
    if(!dialog.open||job!==anchor)return
    boltzReview({io,job,showQueue:async id=>{await io.pane('show',id?{id}:{});dialog.close()},inspect:p=>{
      if(!dialog.open||job!==anchor)return
      const i=job.poses.findIndex(v=>v.rank===p.rank&&v.seed===p.seed)
      if(i>=0)setResults(i)
    }})
  })
  function setResults(selected) {
    if(!job)return
    const {poses,settings:p}=job
    const item=poses[selected]
    const receptor=flexReceptor(model,p,item)
    pose={...item,record:parseSDF(item.mol)[0],receptor}
    get('PoseNote').textContent=[p.rescore?'Vina pose '+pose.rank+' → fixed Vinardo rank '+pose.vinardoRank+
      ' for this seed. Original order retained. Only compare ranks across methods.':scoringLabel(p)+' scoring',
      p.flex?.length?'Moving side chains · '+p.flex.join(', ')+' · heavy-atom receptor only':'',item.symmetryWarning||''].filter(Boolean).join(' · ')
    get('PoseNote').hidden=!get('PoseNote').textContent
    get('PoseTarget').disabled=!!p.flex?.length
    if(p.flex?.length)get('PoseTarget').value='clean'
    get('Compare').setAttribute('aria-pressed',showOriginal)
    available('Compare',p.geometry==='keep')
    get('Recovery').textContent='Seed '+pose.seed+' · '+recoveryLabel(runs.find(r=>r.seed===pose.seed))
    poseTable(get('Poses'),poses,setResults,selected)
    draw()
  }
  function resetCross(){
    crossSequence++
    comparison=otherView=null
    available('CrossView',false)
    available('State',true)
    for(const id of ['CrossTable','CrossPoses'])get(id).replaceChildren()
  }
  function inspectCross(index,position=0){
    if(!comparison)return
    const seed=+get('CrossSeed').value,mode=get('CrossBase').value
    const rows=comparison.rows
    const search=row=>row.runs.find(r=>r.seed===seed)
    const row=rows[index],run=search(row)
    row.assertCurrent?.()
    const selected=run.list[position],p=row.job.settings
    const record=parseSDF(selected.mol)[0],anchor=search(rows[0]).list[0]
    const overlay=mode==='none'?null:parseSDF(mode==='input'?p.ligand:anchor.mol)[0]
    const separation=overlay?poseDistance(record,overlay):null
    const receptor=flexReceptor(row.model,p,selected)
    otherView={...selected,record,overlay,receptor,tab:row.label,index,position}
    const rank=n=>typeof n==='number'?'#'+n:n==='none'?'miss':'—'
    const summary=rows.map(r=>{
      const result=search(r),top=result.list[0]
      return [r.label.split(' · ')[0],metric(top.score),clashes(top),rank(result.first),rank(result.clear)]
    })
    table(get('CrossTable'),['Receptor','Score','Clashes','Hit','Clear'],summary,i=>inspectCross(i),index)
    const cells=get('CrossTable').querySelectorAll('tr')
    rows.forEach((r,i)=>{
      const line=cells[i+1]
      line.querySelector('button').title=r.label
      if(search(r).list[0].clashPairs>0)line.cells[2].classList.add('dkClash')
    })
    get('CrossDetail').replaceChildren(el('b',row.label),note([idText(row.job),
      row.fit?row.fit.count+' Cα · '+metric(row.fit.rmsd)+' Å displacement':'Active receptor',
      p.flex?.length?'Moving '+p.flex.join(', '):'Rigid',recoveryLabel(run)].join(' · ')))
    poseTable(get('CrossPoses'),run.list,i=>inspectCross(index,i),position)
    get('CrossMetric').textContent=[overlay?'Ordered RMSD to gray pose · '+metric(separation)+' Å':'',
      selected.symmetryWarning||'',scoringLabel(p)+' scores in kcal/mol. Orange shows this pose on its own receptor.'].filter(Boolean).join(' · ')
    draw()
  }
  on('BackToPoses',()=>{
    resetCross()
    available('Results',!!job)
    get('Pages').scrollTop=0
    draw()
  })
  on('CrossSeed',()=>inspectCross(otherView?.index??0),'onchange')
  on('CrossBase',()=>inspectCross(otherView?.index??0,otherView?.position??0),'onchange')
  on('CrossCSV',()=>{
    if(!comparison)return
    for(const row of comparison.rows)row.assertCurrent?.()
    return save('csv','receptor comparison',comparisonCSV(comparison))
  })
  on('Cross',async()=>{
    const seq=++crossSequence,anchor=job,status=get('CrossStatus')
    const current=()=>dialog.open&&tab===4&&job===anchor&&crossSequence===seq
    available('State',false)
    available('Results',false)
    available('CrossView',true)
    available('CrossData',false)
    available('CrossCSV',false)
    get('Pages').scrollTop=0
    status.textContent='Checking the selected search…'
    try {
      const primary={job,model,label:'Active · '+doc.name+' · r'+doc.cursor}
      const review=await comparisonRows(primary,targets,{current,progress:(i,n)=>{
        status.textContent='Checking Scheduler results for receptor '+i+' of '+n+'…'
      }})
      if(!review||!current())return
      comparison=review
      const {rows,excluded}=review
      status.textContent=job.settings.name+' · '+(rows.length===1?'Active receptor only. Open aligned tabs with matching completed searches.':
        rows.length+' receptors · identical ligand, search settings and engines.')
      const group=get('Excluded')
      group.hidden=!excluded.length
      group.open=rows.length===1
      group.querySelector('summary').textContent='Excluded tabs · '+excluded.length
      group.querySelector('div').replaceChildren(...excluded.map(x=>note(x.label+' · '+x.reason)))
      const seeds=get('CrossSeed')
      seeds.replaceChildren(...runs.map(r=>new Option(String(r.seed),String(r.seed))))
      seeds.value=String(pose.seed)
      get('CrossBase').options[1].disabled=job.settings.geometry!=='keep'
      get('CrossBase').value='anchor'
      available('CrossData',true)
      available('CrossCSV',true)
      inspectCross(rows.length>1?1:0)
    }catch(e){
      if(current())status.textContent='Cannot compare · '+e.message
    }
  })
  function searchSummary(p){
    return note(p.name+' · '+scoringLabel(p)+(p.rescore?' + fixed Vinardo':'')+' · chains '+p.chains.map(label).join(', ')+' · '+p.seeds.length+' seed'+(p.seeds.length===1?'':'s')+' · effort '+p.exhaustiveness)
  }
  async function readResult(active,seq) {
    available('Results',false)
    pose=job=null
    draw()
    const host=get('State')
    host.replaceChildren()
    if(!active) {
      host.append(note('Completed searches for this project revision appear here.'))
      return
    }
    const p=active.settings
    const queueButton=button('Show in Scheduler',async()=>{await io.pane('show',{id:active.id});dialog.close()})
    const buttons=el('div',null,'dkRow')
    const reuse=button('Reuse settings',()=>{
      const {data,first,added}=importRecords(doc.docking,p.ligand)
      if(added)api.reviseDocking(data)
      reloadLigands('f'+first)
      shown={...shown,chains:p.chains,grid:roundGrid(p),analysis:[],cloud:[]}
      setChains(p.chains)
      get('Found').replaceChildren()
      setGrid(p)
      get('Seeds').value=p.seeds.join(', ')
      get('Geometry').value=p.geometry
      get('Scoring').value=p.scoring??'vina'
      get('Effort').value=p.exhaustiveness
      get('Modes').value=p.modes
      get('Range').value=p.energy_range
      get('Reference').checked=p.reference
      flexible=[...(p.flex||[])]
      get('Rescore').checked=p.rescore===fixedProtocol
      go(3)
    })
    reuse.id='dkReuse'
    buttons.append(queueButton,reuse)
    host.append(searchSummary(p),buttons)
    if(p.preparation)host.append(note(stateCaption(p.preparation)+(p.geometry==='generate'?' · subsequently re-embedded':'')))
    if(active.state!=='Complete') {
      host.append(note(active.state==='Held'?'Release this held job in Compute Scheduler to start.':active.message||active.state))
      if(['Running','Queued','Starting','Held','Pausing'].includes(active.state))
        clock=setTimeout(()=>{if(seq===controller&&dialog.open)load(active.id)},10000)
      return
    }
    const result=await api.dock('result',{job:active.id})
    if(!dialog.open||seq!==controller)return
    if(!result.poses?.length||result.id!==active.id)throw Error('No matching poses returned.')
    runs=seedReviews(result)
    const known=runs.filter(r=>r.first!=='unknown')
    get('SeedCount').textContent=p.reference?
      (known.length?known.filter(r=>r.first===1).length+' / '+known.length+' rank 1 hits':'Rank 1 unknown')+
        (known.length<runs.length?' · incomplete':''):
      'No reference'
    job=result
    grid={center:p.center,size:p.size}
    analysis=[];cloud=[]
    setChains(p.chains)
    showOriginal=false
    get('Overlay').replaceChildren(new Option('No pose overlay',''),
      ...job.poses.map((p,i)=>new Option('Seed '+p.seed+' · pose '+p.rank+' · '+p.score.toFixed(2)+' kcal/mol',String(i))))
    available('OverlayRow',job.poses.length>1)
    get('Style').value='site'
    available('Results',true)
    available('Hold',true)
    setResults(0)
    view.fitGrid(p)
  }
  async function load(id){
    const seq=++controller
    clearTimeout(clock)
    const panel=get('State'),device=get('Device'),message=get('QueueNote')
    const pending=tab===4?panel:message
    const prev=device.value
    device.replaceChildren()
    available('Hold',false)
    pending.replaceChildren(note('Checking Scheduler…'))
    if(tab===4){
      resetCross()
      available('Results',false)
      get('History').replaceChildren()
      get('Poses').replaceChildren()
      pose=job=null
      draw()
    }
    get('Submit').disabled=true
    try {
      const folder=await api.location()
      if(!dialog.open||seq!==controller)return
      if(!folder){
        device.add(new Option('No device connected',''))
        pending.replaceChildren(note(tab===4?'Working offline. Connect to see completed searches on this revision.':
          'Review inputs offline. Connect to Compute Scheduler to run a new search.'),
          button('Connect Scheduler…',async()=>{if(await api.connect())load(id)}))
        return
      }
      const data=await api.dock('list')
      if(!dialog.open||seq!==controller)return
      jobs=data.jobs
      for(const d of data.devices)device.add(new Option(d.name+(d.available===false?' · offline':''),d.id))
      if(data.devices.some(d=>d.id===(prev||'local')))device.value=prev||'local'
      message.textContent=device.value?'Local and compatible SSH CPUs · searches start held.':'No compatible Vina device. Check Scheduler settings.'
      get('Submit').disabled=!device.value||!get('Review').checked
      if(tab===4){
        const menu=get('History')
        menu.replaceChildren(...jobs.map(j=>new Option(j.state+' · '+scoringLabel(j.settings)+' · '+j.settings.name+' · '+idText(j),j.id)))
        if(jobs.some(j=>j.id===id))menu.value=id
        await readResult(jobs.find(j=>j.id===menu.value),seq)
      }
    } catch(error) {
      if(seq!==controller||!dialog.open)return
      pending.replaceChildren(el('p',error.message,'dkWarn'),button('Connect Scheduler…',async()=>{if(await api.connect())load(id)}))
    }
  }
  on('Refresh',()=>load(get('History').value))
  on('History',()=>load(get('History').value),'onchange')
  on('Compare',()=>{get('Overlay').value='';showOriginal=!showOriginal;get('Compare').setAttribute('aria-pressed',showOriginal);draw()})
  on('Overlay',()=>{showOriginal=false;get('Compare').setAttribute('aria-pressed',false);draw()},'onchange')
  on('Scores',()=>save('csv',scoringLabel(job.settings)+' scores',scoreCSV(job)))
  const poseRecord=p=>({...parseSDF(p.mol)[0],name:job.settings.name+' seed '+p.seed+' pose '+p.rank,
    fields:Object.entries({TASK_ID:job.id,SEED:p.seed,POSE:p.rank,SCORING_FUNCTION:scoringLabel(job.settings),
      [scoringLabel(job.settings).toUpperCase()+'_SCORE_KCAL_MOL']:p.score,
      INPUT_PREPARATION:job.settings.preparation?JSON.stringify(job.settings.preparation):undefined,
      RESCORE_PROTOCOL:job.settings.rescore,FIXED_VINARDO_KCAL_MOL:p.vinardoScore,FIXED_VINARDO_RANK:p.vinardoRank,POSE_PDBQT_SHA256:p.pdbqtSha256,
      REFERENCE_RMSD_A:p.rmsd,SYMMETRY_RMSD_A:p.symmetryRmsd,CLASH_PAIRS_LT_2_A:p.clashPairs})
      .filter(([,v])=>v!=null).map(([name,v])=>'>  <'+name+'>\n'+v+'\n\n').join('')})
  on('MeasurePose',async()=>{
    if(!job||!pose)throw Error('Select a completed pose first.')
    const source='Docking task '+job.id
    const chosen=get('Overlay').value
    const other=chosen!==''?job.poses[+chosen]:null
    const original={text:job.settings.ligand,name:'Docking input · '+job.settings.name,source}
    const item=p=>({text:p.mol,name:poseRecord(p).name,source})
    const records=other&&other!==pose?[item(other),item(pose),original]:[original,item(pose)]
    for(const p of job.poses)if(p!==other&&p!==pose&&records.length<256)records.push(item(p))
    const {openPoseCompare}=await import('./pose-compare.js')
    if(!dialog.open)return
    openPoseCompare({io,records,save:(name,text)=>io.write(name.split('.').at(-1),name.split('.')[0],text,null),
      context:'An input pose is a reference only if its coordinates are verified in this receptor frame. Ligand fitting does not establish pose recovery.'})
  })
  on('SavePose',()=>save('sdf',scoringLabel(job.settings)+' pose',toSDF(poseRecord(pose))))
  on('PortablePose',()=>{
    const poseSelection={id:job.id,seed:pose.seed,rank:pose.rank}
    dialog.close()
    api.showTool('portableCheck',{poseSelection})
  })
  on('SavePoses',()=>save('sdf',scoringLabel(job.settings)+' poses',toSDF(job.poses.map(poseRecord))))
  on('ApplyPose',()=>apply('Opening pose…',()=>{
    const item=poseRecord(pose)
    const p=job.settings,destination=get('PoseTarget').value
    return api.place({name:p.name,mol:item.mol,fields:item.fields,pose:scoringLabel(p)+' · seed '+pose.seed+' · pose '+pose.rank+' · '+pose.score.toFixed(2)+' kcal/mol',
      replace:destination.startsWith('r')?+destination.slice(1):undefined,
      search:{id:job.id,seed:pose.seed,rank:pose.rank,score:pose.score,scoring:p.scoring??'vina',
        ...(p.rescore?{rescore:p.rescore,vinardoScore:pose.vinardoScore,vinardoRank:pose.vinardoRank,pdbqtSha256:pose.pdbqtSha256}:{}),
        rmsd:pose.rmsd,center:p.center,size:p.size,chains:p.chains}},
      true,destination==='clean'||p.flex?.length?receptorPDB(pose.receptor,p.chains):null)
  }))
  for(const k of ['Geometry','Reference','Scoring','Rescore'])on(k,()=>{safety();summary()},'onchange')
  for(const k of ['Seeds','Modes','Range','Effort'])on(k,()=>{get('Review').checked=false;get('Submit').disabled=true},'oninput')
  on('Review',()=>{get('Submit').disabled=!get('Review').checked||!get('Device').value},'onchange')
  on('Submit',()=>{
    if(!get('Review').checked||get('Review').disabled)throw Error('Check the inputs first.')
    const configs=settings(),target=get('Device').value,additions=extras()
    const total=configs.length*(additions.length+1)
    if(total>32)throw Error('Use at most 32 searches.')
    for(const tab of additions)receptorMatch(model,tab.model,protein(),grid,flexible)
    run('Freezing the receptor, ligand and search settings…',async()=>{
      const tasks=[]
      try{
        for(const tab of [null,...additions])for(const config of configs){
          get('QueueNote').textContent='Submitting '+(tasks.length+1)+' of '+total+' · '+config.name
          tasks.push(await (tab?tab.submit(config,target):api.dock('submit',{settings:config,target})))
        }
        return tasks
      } catch(e){
        throw Error('Submitted or matched '+tasks.length+' of '+total+'. '+e.message)
      } finally {io.pane('refresh')}
    },tasks=>{
      go(4,tasks[0].id)
      line(tasks.length+' matching tasks in Scheduler. Release held searches to begin.')
    },true)
  })
  function go(index,jobId) {
    if(index===tab||index<0||index>=pages.length)return
    clearError()
    if(tab===1) {
      if(worker){
        get('Found').replaceChildren()
        get('Volume').textContent=''
      }
      stopMeasurement()
      try{
        const next=readGrid()
        if(JSON.stringify(next)!==JSON.stringify(grid))setGrid(next)
      }catch(error){
        if(index!==0&&index!==4)throw error
        setGrid(grid)
      }
    }
    if(tab===4&&shown) {
      resetCross()
      grid=shown.grid
      cloud=shown.cloud
      analysis=shown.analysis
      setChains(shown.chains)
      get('Style').value=shown.style
      pose=job=shown=null
    }
    if(index===4)shown={grid,cloud,analysis,chains:protein(),style:get('Style').value}
    if(tab===2)previewSites(false)
    if(index!==3)for(const c of dialog.querySelectorAll('#dkBatchList input,#dkReceptors input'))c.checked=false
    controller++
    clearTimeout(clock)
    tab=index
    pages.forEach((page,i)=>{
      page.hidden=i!==tab
      get('Tabs').children[i].setAttribute('aria-pressed',i===tab)
    })
    get('Pages').scrollTop=0
    get('Previous').disabled=tab===0
    get('Next').hidden=tab===4
    get('Next').textContent=tab===3?'View history':labels[tab+1]+' →'
    if(tab===2)audit()
    if(tab===3){movingMenu();receptorMenu();safety();summary()}
    draw()
    if(tab>=3)load(jobId)
  }
  on('Previous',()=>go(tab-1))
  on('Next',()=>go(tab+1))
  labels.forEach((title,i)=>{const b=button(title,()=>go(i));b.id='dkTab'+i;get('Tabs').append(b)})
  get('Replace').add(new Option('Add as new ligand',''))
  for(const i of bound)for(const key of ['Replace','PoseTarget'])get(key).add(new Option('Replace '+siteName(model.residues[i]),'r'+i))
  dialog.addEventListener('close',()=>{
    controller++
    crossSequence++
    worker?.terminate()
    clearTimeout(clock)
    clearTimeout(debounce)
    view?.dispose()
  },{once:true})
  return ()=>{
    let first=initial.length?initial:[model.residues.findIndex(r=>!r.hetero)]
    if(first[0]<0)first=[0]
    const site=box(first)
    grid=roundGrid({center:site.center,size:site.size.map(v=>Math.min(36,Math.max(16,v)))})
    setGrid(grid)
    refreshBoxes()
    const key=doc.ligandIndex!=null&&library()[doc.ligandIndex]?'f'+doc.ligandIndex:
      bound.includes(picked)?'r'+picked:library().length?'f0':bound.length?'r'+bound[0]:''
    reloadLigands(key)
    view=new Viewport(get('Canvas'),{pick:i=>trigger(()=>{
      const a=view.model.atoms[i]
      if(tab===1){
        analysis=[]
        setGrid({...grid,center:pos(a)},[],true)
      }
      focusSite(a.ri)
    })()})
    const preset=doc.searchPreset
    if(doc.inspectDockSite&&doc.docking.boxes[0]&&action==='docking'){
      delete doc.inspectDockSite
      const site=doc.docking.boxes[0]
      setChains(site.chains)
      setGrid(site)
      go(2)
      return
    }
    if(preset&&action==='docking'){
      delete doc.searchPreset
      setChains(preset.chains)
      setGrid(preset)
      get('Seeds').value=preset.seeds.join(', ')
      get('Geometry').value=preset.geometry
      get('Scoring').value=preset.scoring??'vina'
      get('Effort').value=preset.exhaustiveness
      get('Modes').value=preset.modes
      get('Range').value=preset.energy_range
      get('Reference').checked=false
      flexible=[...(preset.flex||[])]
      get('Rescore').checked=preset.rescore===fixedProtocol
      go(3)
      view.fitGrid(grid)
      return
    }
    const selected=takePocket(doc)
    if(selected){
      setChains(selected.chains)
      setGrid(selected)
      go(1)
      view.fitGrid(grid)
    }else go(0)
  }
}
