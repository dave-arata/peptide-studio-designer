import {amino,kinds,snapSizes,initialReference,identity,history,exampleRegions,parseScaffold,region,serializeScaffold,voxels,priority,directions,inspectMarker,reviewLayout,toleranceBounds,draftContext} from './scaffold-model.js'
import {aminoCodes,requirementFor,sequenceFor} from './scaffold-amino.js'
import {sceneFor} from './scaffold-scene.js'
import {solve,exportCheck} from './layout-engine.js'
import {appendConstraints} from './pharmacophore-scaffold.js'

const remembered=new WeakMap()
const symbols={
  model:'M3 7 12 2 21 7 12 12Z M3 7V17L12 22L21 17V7 M12 12V22',
  open:'M2 7V4H9L12 7H20V10 M2 7V20H19L22 10H6L2 20',
  save:'M4 3H17L21 7V21H4Z M8 3V10H16V3 M8 21V14H17V21',
  undo:'M9 5 3 11 9 17 M3 11H15Q21 11 21 20',
  redo:'M15 5 21 11 15 17 M21 11H9Q3 11 3 20',
  edit:'M3 2 21 11 13 14 10 22Z',
  add:'M12 4V20 M4 12H20',
  delete:'M3 6H21 M9 6V3H15V6 M6 6L7 21H17L18 6 M10 10V17 M14 10V17',
  paint:'M10 3 20 13 12 21H8L2 15 13 4 M4 13H20 M20 16Q16 21 20 21Q24 21 20 16 M8 2L13 7',
  pick:'M4 17 16 5 19 8 7 20H4Z M12 5 19 12 M15 6L19 2Q21 1 22 4L18 9',
  grid:'M3 3H21V21H3Z M9 3V21 M15 3V21 M3 9H21 M3 15H21',
  dimensions:'M3 16 16 3 21 8 8 21Z M6 13L9 16 M10 9L13 12 M14 5L17 8',
  fit:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M7 7H17V17H7Z',
  home:'M2 12 12 3 22 12 M5 10V21H19V10 M10 21V15H14V21',
  minus:'M4 12H20',done:'M4 13 10 19 21 6',
  copy:'M8 8H21V21H8Z M4 16H3V3H16V4',
  lock:'M5 10H19V21H5Z M8 10V7Q8 2 12 2Q16 2 16 7V10 M12 14V17',
  focus:'M12 1V6 M12 18V23 M1 12H6 M18 12H23 M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12',
  help:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M9 9Q9 6 12 6Q15 6 15 9Q15 11 12 12V14 M12 17V17.1',
  run:'M6 4 20 12 6 20Z',
  pane:'M3 4H21V20H3Z M14 4V20'
}
const icon=id=>'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+symbols[id]+'"/></svg>'
const button=(id,glyph,title,label='')=>'<button id="sc'+id+'" type="button" title="'+title+'" aria-label="'+title+'">'+icon(glyph)+label+'</button>'
const names={edit:'Edit',add:'Add',delete:'Delete',paint:'Paint',pick:'Pick'}
const guides={
  edit:'Drag a face or edge to resize · Shift-drag to move · Click a residue to choose a site',
  add:'Click on a face or the grid to add a region · Select a color to change its requirement',
  delete:'Click a region to remove it · The reference is locked',
  paint:'Choose a requirement, then click a region to assign it',
  pick:'Click a region to sample its requirement'
}
const axes=['X','Y','Z']
function inputs(label,id,min,max){
  return '<div class="scCaption">'+label+'<span>Å</span></div><div class="scXYZ">'+axes.map((axis,i)=>
    '<label>'+axis+'<input id="sc'+id+i+'" aria-label="'+label+' '+axis+'" type="number" min="'+min+'" max="'+max+'" step="0.5"></label>').join('')+'</div>'
}
function body(){
  return `
  <div class="scTop">
    <h2 id="scTitle">${icon('model')} Easy-Scaffold</h2>
    <i></i><strong id="scName"></strong><i></i>
    ${button('Undo','undo','Undo (Ctrl+Z)')}${button('Redo','redo','Redo (Ctrl+Y)')}
    <span id="scState"></span><span class="scSpace"></span>
    ${button('Help','help','Controls and methods')}
    ${button('Open','open','Open sketch','Open')}${button('Save','save','Save sketch (Ctrl+S)','Save')}
    ${button('Done','done','Return to Designer','Done')}
  </div>
  <div class="scBar">
    ${Object.entries(names).map(([key,name],i)=>button(key,key,name+' ('+(i+1)+')',name+'<kbd>'+(i+1)+'</kbd>')).join('')}
    <span class="scSpace"></span>
    <select id="scCamera" aria-label="Camera controls"><option value="orbit">Orbit</option><option value="fly">Fly</option></select>
    ${button('Grid','grid','Show grid','Grid')}
    <label>Snap<select id="scSnap" aria-label="Grid size">${snapSizes.map(g=>'<option value="'+g+'">'+g+' Å</option>').join('')}</select></label>
    ${button('Dims','dimensions','Show selected dimensions','Dimensions')}
    ${button('Pane','pane','Toggle inspector')}
  </div>
  <div class="scWork">
    <div class="scSurface">
      <canvas id="scWorld" tabindex="0" aria-label="3D scaffold. Right drag to orbit. Middle drag to pan. Scroll to zoom."></canvas>
      <canvas id="scInk" aria-hidden="true"></canvas>
      <div id="scPins" role="group" aria-label="Select a region in the model"></div>
      <div class="scView">
        <div class="scFloat">${icon('lock')}<select id="scReference" aria-label="Reference style"><option value="amino">Amino acids</option><option value="requirements">Requirements</option><option value="gray">Gray ghost</option><option value="hidden">Hide reference</option></select></div>
        <button id="scPaletteToggle">Color key</button>
        <button id="scMarkers" aria-controls="scPins" aria-pressed="true" title="Show numbered region controls in Edit mode">Markers</button>
      </div>
      <div id="scPalette" class="scFloat" hidden></div>
      <div class="scNavigation scFloat">
        ${button('Home','home','Home view')}${button('Fit','fit','Fit all (F)')}${button('Focus','focus','Frame selected region')}
        <i></i>${button('Out','minus','Zoom out')}${button('In','add','Zoom in')}
      </div>
      <div id="scPoint" hidden></div>
    </div>
    <div id="scInspector" aria-label="Inspector" role="region">
      <div class="scSection scCompact">
        <div class="scCap">Inspector<span id="scCount"></span></div>
        <div class="scRow"><select id="scRegions" aria-label="Active region"></select>
        ${button('Copy','copy','Duplicate region')}${button('Remove','delete','Delete selected region')}</div>
        ${inputs('Dimensions','Size',.5,10000)}
        ${inputs('Position · min','Min',-1000000,1000000)}
        <div class="scLimits">
          <label>Priority<select id="scPriority" aria-describedby="scConstraintNote"><option value="required">Required</option><option value="optional">Optional</option><option value="excluded">Excluded</option></select></label>
          <label>Direction<select id="scDirection">${directions.map(d=>'<option value="'+d+'">'+(d==='any'?'Any':d)+'</option>').join('')}</select></label>
          <label>Tol. ± Å<input id="scTolerance" type="number" min="0" max="30" step="0.5" aria-label="Tolerance in Å" aria-describedby="scConstraintNote"></label>
        </div>
        <p id="scConstraintNote"></p>
        <p id="scCollision" role="status"></p>
      </div>
      <div class="scSection">
        <div class="scCap">Place a region<span id="scMode"></span></div>
        <div class="scRow scTabs"><button id="scGeneric" aria-controls="scKinds">Requirements</button><button id="scSpecific" aria-controls="scAminos">Amino acids</button></div>
        <div id="scKinds">${Object.entries(kinds).map(([key,[label,color]])=>'<button data-kind="'+key+'"><span style="background:'+color+'"></span>'+label+'</button>').join('')}</div>
        <div id="scAminos" hidden>${aminoCodes.map(code=>'<button data-amino="'+code+'" title="'+code+' · '+kinds[requirementFor(code)][0]+'"><span style="background:'+amino[code]+'"></span>'+code+'</button>').join('')}</div>
        <div class="scRow scNew">${button('AtSite','add','Add a region above this site','Above site')}<span id="scSite"></span></div>
        <button id="scPharmacophore" aria-haspopup="dialog" title="Exchange donor, acceptor, nonpolar and keep-clear regions with a pharmacophore">Pharmacophore…</button>
      </div>
      <div class="scSection">
        <div class="scCap">Candidate layouts<label>Seed <input id="scSeed" type="number" value="17" min="1" max="999999"></label></div>
        <div class="scRow scSearch">${button('Run','run','Generate candidate layouts','Generate layouts')}<button id="scCompare" title="Compare 0.5, 1, 5, 10 and 30 Å grids">Compare grids</button></div>
        <button id="scStop" hidden>Stop</button>
        <div id="scFeedback" role="status"></div><button id="scExample">Try example</button>
        <div id="scResult" hidden>
          <select id="scCandidate" aria-label="Preview layout"></select>
          <p id="scDetails"></p><div id="scMisses"></div>
          <details id="scReview"><summary>Review constraints</summary><div id="scChecks"></div></details>
          <button id="scSequences" aria-describedby="scEvidenceHold">Generate sequence drafts</button>
          <p id="scEvidenceHold">Geometry drafts only. Molecular recommendations and affinity rankings are withheld.</p>
          <button id="scEvidence" class="outline" aria-haspopup="dialog" aria-describedby="scEvidenceHold">Review evidence</button>
          <div id="scDrafts" hidden>
            <select id="scSequence" aria-label="Sequence draft"></select>
            <code id="scLetters"></code>
            <p>Idealized starting model. Check the fit, clashes and geometry in Designer.</p>
            <button id="scAddPeptide">Add peptide to Designer</button>
          </div>
          ${button('Export','save','Export layout check','Export check')}
        </div>
        <div id="scComparison" aria-live="polite" hidden></div>
      </div>
      <div class="scSection scHelp">
        <div>Orbit<span>Right drag</span></div><div>Pan<span>Middle drag</span></div><div>Zoom<span>Scroll</span></div>
      </div>
    </div>
  </div>
  <div class="scFoot"><span id="scHint"></span><span class="scSpace"></span><span id="scOccupancy"></span><i></i><span id="scProjection"></span></div>
  <div class="scGuide scFloat" hidden id="scGuide" role="region" aria-label="Controls and methods">
    <h2>Working in Å</h2>
    <p>1 Edit · 2 Add · 3 Delete · 4 Paint · 5 Pick</p>
    <p>Orbit with right drag. Use middle drag or Shift + right drag to pan. Click a view cube face for an orthographic view. Press F to fit all.</p>
    <p>Click the protein to select a residue. <b>Above site</b> starts a block above the highest occupied cell at that site’s X and Y. Alternatively click any face or the grid in Add mode. Resize with a face drag, Shift-drag to move or type coordinates. Position is the lower XYZ corner.</p>
    <p>The locked reference uses all non-water heavy atoms. At 0.5 and 1 Å, cells within 1.4 Å of an atom center are filled. Coarser grids use the cell containing each center. The closest atom sets the residue color. Changing snap resamples the reference and preserves exact sketch coordinates.</p>
    <p>Required targets come first, then optional targets and shorter routes. Excluded cells stay clear. An anchor shares a face with the reference. Tolerance expands a box on each side or lets a residue move by whole grid steps.</p>
    <p>Use a numbered marker in Edit mode to change its priority and tolerance. Press [ or ] to step through regions. The orange outline shows the tolerance envelope. Red cells show where the drawn shape intersects the reference grid before any movement. These checks cannot resolve atomic clashes.</p>
    <p>In a layout, marker lines point to assigned cells. Open Review constraints for the placement coordinates and missed requirements. Overlapping labels may hide some markers. All are available in Active region.</p>
    <p>Choose a direction to require a one-cell extension from a target, or to orient a residue template. Amino acids have fixed dimensions. Shift-drag to move one. Reference requirements are illustrative group labels.</p>
    <p>Use two or more targets to compare paths. Flexible, nonpolar and H-bond labels describe your intent. Layouts check space only. They cannot verify chemistry, folding or binding.</p>
    <p>Use Pharmacophore to compare chemical features with regions in this coordinate frame. A sphere and a grid box cover different space. Review the conversion before adding boxes. Undo removes the whole addition in one step.</p>
    <p>To check contacts in a known complex, choose Done, then Tools → Scaffold grid review. Choose the known partner and Project sketch. The search leaves the partner out and compares the resulting target contacts with its observed atoms.</p>
    <p>The sketch stays with these coordinates when you save the project. Save here to export it separately. In Fly, move with WASD or the arrow keys. Space rises, Ctrl descends and Shift boosts speed. Hold the right button and drag to look while moving. Middle drag pans.</p>
    <button id="scHelpClose">Close</button>
  </div>`
}
export async function openScaffold({doc,io,changed,addPeptide}){
  if(document.getElementById('scaffold'))return
  if(!document.getElementById('scaffoldCSS')){
    const link=document.createElement('link')
    Object.assign(link,{id:'scaffoldCSS',rel:'stylesheet',href:new URL('./scaffold.css',import.meta.url).href})
    await new Promise((resolve,reject)=>{
      link.onload=resolve
      link.onerror=()=>{link.remove();reject(Error('The scaffold stylesheet is unavailable.'))}
      document.head.append(link)
    })
  }
  const dialog=document.createElement('dialog')
  dialog.id='scaffold'
  dialog.setAttribute('aria-labelledby','scTitle')
  dialog.innerHTML=body()
  const $=id=>dialog.querySelector('#sc'+id)
  const press=(id,v)=>$(id).setAttribute('aria-pressed',String(v))
  const model=doc.model
  const digest=await identity(model)
  if(doc.model!==model||document.querySelector('dialog[open]'))return
  const sessions=remembered.get(doc)||new Map()
  const memory=sessions.get(digest)
  const same=!!memory
  const prior=doc.sketch?.[digest]
  const initial=same||prior?voxels(model,same?memory.history.current.grid:prior.grid):initialReference(model)
  const active=same?memory.history:history(prior||{grid:initial.grid,regions:[],seed:17})
  const state=()=>active.current
  const serialized=()=>serializeScaffold(state(),digest)
  let saved=same?memory.saved:serialized()
  let selected=same?memory.selected:prior?.regions.length?0:-1,site=doc.options.selected
  let residue=null,draft=null,sequences=[],review,showMarkers=true
  const pins=$('Pins')
  const pinControls=()=>!pins.hidden?pins.children:null
  let tool='edit',kind='flexible',drawGrid=true,dims=true,busy=false,file=false,controller,ref,input,results=[]
  const name=r=>r?[r.chain,r.name,r.number+(r.icode||'')].join(' '):'No site'
  const hasSelection=()=>!!state().regions[selected]
  const message=(text,error=false)=>{
    $('Feedback').textContent=text
    $('Feedback').classList.toggle('scError',error)
    if(error){
      $('Inspector').hidden=false
      press('Pane',true)
      $('Feedback').scrollIntoView({block:'nearest'})
    }
  }
  const err=e=>message(e.message||String(e),true)
  let view
  function refresh(){
    const {grid,regions,seed}=state()
    $('State').textContent=serialized()!==saved?'Updated in project':''
    $('Snap').value=grid
    $('Seed').value=seed
    $('Undo').disabled=!active.canUndo
    $('Redo').disabled=!active.canRedo
    $('Example').hidden=regions.length!==0
    $('Compare').disabled=$('Run').disabled=!regions.some(r=>priority(r)!=='excluded')
    $('Count').textContent=regions.length+(regions.length===1?' region':' regions')
    $('Occupancy').textContent=ref.sites.size.toLocaleString()+' occupied · '+grid+' Å'
    $('Regions').replaceChildren(new Option('No selection',-1),...regions.map((r,i)=>new Option((i+1)+' · '+(r.amino||kinds[r.kind][0])+' · '+priority(r),i)))
    $('AtSite').disabled=!model.residues[site]||regions.length>=64
    $('Site').textContent=name(model.residues[site])
    buildReview(results[+$('Candidate').value])
    select(selected)
  }
  function dimensions(box){
    for(const i of [0,1,2])for(const k of ['Min','Size']){
      const el=$(k+i)
      el.disabled=!box||!!box.amino&&k==='Size'
      el.value=box?box[k.toLowerCase()][i]:''
    }
  }
  function select(i){
    selected=state().regions[i]?i:-1
    $('Regions').value=selected
    $('Focus').disabled=$('Remove').disabled=!hasSelection()
    $('Copy').disabled=!hasSelection()||state().regions.length>=64
    const box=state().regions[selected]
    if(tool==='edit'&&box)setKind(box.kind,box.amino)
    dimensions(box)
    for(const id of ['Priority','Direction','Tolerance'])$(id).disabled=!box
    $('Priority').value=box?priority(box):'required'
    $('Direction').value=box?.direction||'any'
    $('Tolerance').value=box?.tolerance||0
    $('Direction').disabled=!box||!box.amino&&priority(box)==='excluded'
    $('ConstraintNote').textContent=!box?'Select a region to change its constraints.':priority(box)==='excluded'?
      'Keep this region and its margin clear.':box.amino?'Fixed shape. Orient the side chain or set translation tolerance.':
      'Direction adds a one-cell exit. Tolerance extends each side.'
    const preview=review.rows[selected]
    const audit=inspectMarker(box,ref)
    const collision=$('Collision')
    collision.hidden=!box
    collision.classList.toggle('scWarn',!!audit?.overlaps?.length||preview?.status==='missed')
    let hint=''
    if(preview?.status==='missed')hint='Missed. '+preview.reason+' '
    else if(preview?.status==='met')hint='Assigned at '+preview.position.join(', ')+' Å. '
    if(audit?.limited)hint+='Region exceeds the 32,768-cell preview limit.'
    else if(audit){
      hint+='Drawn shape · '+audit.overlaps.length+' / '+audit.cells+' cells overlap the reference.'
      if(audit.sites.length){
        hint+=' '+audit.sites.slice(0,3).map(i=>name(model.residues[i])).join(', ')+(audit.sites.length>3?' and '+(audit.sites.length-3)+' more.':'.')
      }
    }else if(box)hint+='This region is a barrier and receives no target placement.'
    if(box?.tolerance){
      const margin=toleranceBounds(box,ref.grid)
      hint+=margin?' Orange margin ±'+(box.min[0]-margin.min[0])+' Å.':' Translation rounds down to zero on this grid.'
    }
    collision.textContent=hint
    for(const [n,pin] of Array.from(pins.children).entries())pin.setAttribute('aria-pressed',String(n===selected))
    const overlap=preview?.status==='met'?review.clashes:audit?.overlaps
    view.regions(state().regions,selected,overlap)
  }
  function inspect(i,focus=true){
    if(busy||file)return
    setTool('edit')
    $('Inspector').hidden=false
    press('Pane',true)
    select(i)
    if(focus)view.fit(true)
    $('Inspector').scrollTop=0
    $('Priority').focus({preventScroll:true})
  }
  function buildReview(candidate){
    review=reviewLayout(state(),ref,candidate)
    const checks=$('Checks')
    checks.replaceChildren()
    pins.replaceChildren()
    $('Review').hidden=!candidate
    if(candidate){
      const summary=document.createElement('p')
      summary.textContent=review.clashes.length+' route cells overlap the reference. This grid check cannot confirm atomic fit.'
      checks.append(summary)
    }
    for(const [i,row] of review.rows.entries()){
      const pin=document.createElement('button')
      pin.id='scPin'+i
      pin.dataset.state=row.status
      pin.type='button'
      pin.textContent=i+1
      const details=row.label+' · ±'+(state().regions[i].tolerance||0)+' Å'
      pin.title=details+' · '+row.status
      pin.setAttribute('aria-label','Edit region '+pin.title)
      pin.setAttribute('aria-pressed',String(i===selected))
      pin.setAttribute('aria-controls','scInspector')
      pin.onclick=()=>inspect(i,false)
      pins.append(pin)
      if(candidate){
        const b=document.createElement('button')
        b.className='scCheck'
        b.dataset.state=row.status
        b.textContent=details
        const status=document.createElement('span')
        status.textContent=row.status==='met'?'Met at '+row.position.join(', ')+' Å':row.status==='excluded'?'Keep clear':row.reason||'Unknown'
        b.append(status)
        b.onclick=()=>inspect(i)
        checks.append(b)
      }
    }
    view.schedule()
  }
  function palette(specific){
    $('Aminos').hidden=!specific
    $('Kinds').hidden=specific
    press('Generic',!specific)
    press('Specific',specific)
  }
  function setKind(v,code=null){
    kind=v
    residue=code
    palette(!!code)
    for(const b of $('Kinds').children)b.setAttribute('aria-pressed',String(!code&&b.dataset.kind===v))
    for(const b of $('Aminos').children)b.setAttribute('aria-pressed',String(b.dataset.amino===code))
  }
  function setTool(v){
    tool=v
    for(const key of Object.keys(names))press(key,key===tool)
    $('Hint').textContent=$('Camera').value==='fly'?'WASD or arrows · Space up · Ctrl down · Shift fast · Drag to look':guides[v]
    $('Mode').textContent=tool==='edit'?'Selected / new':'Brush'
    pins.hidden=!showMarkers||tool!=='edit'
    press('Markers',!pins.hidden)
    if(!pins.hidden)view.schedule()
    if(tool==='edit'&&hasSelection())setKind(state().regions[selected].kind,state().regions[selected].amino)
    view.mode()
  }
  function afterEdit(data,index,fit=false,initial=false){
    if(!initial){
      doc.sketch={...doc.sketch,[digest]:structuredClone(state())}
      doc.saved=-1
      doc.dirty=true
      changed?.()
    }
    if(data){
      ref=data
      view.setReference(ref)
    }
    selected=index
    results=[]
    input=null
    view.result()
    $('Result').hidden=true
    $('Comparison').hidden=true
    $('Comparison').replaceChildren()
    message(state().regions.length?'Geometric fit only. Chemistry and folding are untested.':'Add a target on a face or use Above site.')
    refresh()
    if(fit)view.fit()
  }
  function commit(changes,index=selected){
    if(busy||file)return
    try{
      const next={...state(),...changes}
      if(next.regions.length>64)throw Error('Use at most 64 regions.')
      next.regions=next.regions.map(region)
      const nextRef=next.grid!==ref.grid?voxels(model,next.grid):null
      if(active.set(next))afterEdit(nextRef,index,!!nextRef)
      else refresh()
    }catch(e){refresh();err(e)}
  }
  function step(back){
    if(busy||file||!(back?active.canUndo:active.canRedo))return
    if(back)active.undo()
    else active.redo()
    const next=ref.grid!==state().grid?voxels(model,state().grid):null
    afterEdit(next,Math.min(selected,state().regions.length-1),!!next)
  }
  function change(i,box){
    const regions=state().regions.slice()
    if(!regions[i])return
    regions[i]=box
    commit({regions},i)
  }
  function add(box){commit({regions:[...state().regions,{amino:residue,...box}]},state().regions.length)}
  function remove(i){
    if(!state().regions[i])return
    commit({regions:state().regions.filter((_,j)=>j!==i)},-1)
  }
  function above(){
    const r=model.residues[site],g=ref.grid
    const a=r.atoms.map(i=>model.atoms[i]).find(a=>a.name==='CA')||model.atoms[r.atoms[0]]
    const min=[a.x,a.y,a.z].map(v=>Math.floor(v/g)*g)
    const {size}=region({kind,min,size:[g,g,g],amino:residue})
    if(residue)for(const j of [0,1])min[j]-=g*Math.floor(size[j]/(2*g))
    for(const {cell:[x,y,z]} of ref.sites.values())
      if([x,y].every((c,j)=>c*g<min[j]+size[j]&&(c+1)*g>min[j]))min[2]=Math.max(min[2],(z+1)*g)
    for(const b of state().regions)if([0,1].every(i=>min[i]<b.min[i]+b.size[i]&&min[i]+size[i]>b.min[i]))
      min[2]=Math.max(min[2],b.min[2]+b.size[2])
    add({kind,min,size})
    setTool('edit')
    view.fit()
  }
  function hover(ri){
    const r=model.residues[ri],p=$('Point')
    p.hidden=!r
    if(r){
      p.textContent=name(r)
      p.style.borderLeftColor=amino[r.name]||'#939bad'
    }
  }
  function settings(){
    view.settings({grid:drawGrid,dimensions:dims,reference:$('Reference').value})
    const legend=$('Reference').value==='requirements'?
      Object.fromEntries(Object.entries(kinds).filter(([id])=>id!=='avoid').map(([,v])=>v)):amino
    $('Palette').innerHTML=Object.entries({...legend,Other:'#939bad'}).map(([name,color])=>
      '<div><span style="background:'+color+'"></span>'+name+'</div>').join('')
    press('Grid',drawGrid)
    press('Dims',dims)
  }
  function preview(){
    const c=results[+$('Candidate').value]
    view.result(c?.cells,c?.placements)
    buildReview(c)
    select(selected)
    $('Details').textContent=c?counts(c)+' · '+c.misses.length+' missed · '+review.clashes.length+' reference overlaps':'Sketch only'
    $('Misses').replaceChildren()
    $('Drafts').hidden=true
    sequences=[]
    $('Sequences').disabled=!c||c.requiredHits!==c.required
    $('Sequences').title=c&&c.requiredHits!==c.required?'Resolve missed required regions first.':'Generate up to three starting sequences'
    if(c)explain(c,$('Misses'))
  }
  const counts=c=>c.hits+' / '+c.total+' targets · '+c.requiredHits+'/'+c.required+' required · '+c.blocks+' blocks'
  function explain(c,parent){
    for(const {region:i,reason} of c.misses){
      const b=document.createElement('button'),r=state().regions[i]
      b.textContent='Region '+(i+1)+' ('+priority(r)+') · '+reason
      b.className='scMiss'
      b.onclick=()=>inspect(i)
      parent.append(b)
    }
  }
  function lock(value){
    busy=value
    pins.inert=value
    for(const el of dialog.querySelectorAll('.scTop,.scBar,.scView,.scSection:not(:has(#scRun)),#scSeed'))el.inert=value
    $('Run').hidden=$('Compare').hidden=value
    $('Result').inert=$('Comparison').inert=value
    $('Stop').hidden=!value
  }
  async function generate(){
    if(busy||file)return
    lock(true)
    results=[]
    view.result()
    buildReview()
    select(selected)
    $('Result').hidden=true
    controller=new AbortController()
    try{
      const {grid,regions,seed}=state()
      input={grid,regions,seed,occupied:Array.from(ref.sites.values(),v=>v.cell)}
      results=await solve(input,{signal:controller.signal,onProgress:p=>message('Fitting layouts · '+Math.round(p*100)+'%')})
      if(!results.length)throw Error('No layouts found. Check the position of your targets.')
      $('Candidate').replaceChildren(...results.map((c,i)=>new Option('Layout '+c.index+' · fit '+c.score.toFixed(3),i)),new Option('Sketch only',-1))
      $('Result').hidden=false
      preview()
      message(results[0].requiredHits===results[0].required?'Teal paths join targets. Geometry only.':'Required regions were missed. Select a reason to inspect the region.')
      $('Export').scrollIntoView({block:'nearest'})
      view.fit()
    }catch(e){if(e.name==='AbortError')message('Stopped.');else err(e)}
    finally{controller=null;lock(false)}
  }
  async function compare(){
    if(busy||file)return
    controller=new AbortController()
    const {signal}=controller
    lock(true)
    const host=$('Comparison')
    host.hidden=false
    host.replaceChildren()
    const {regions,seed}=state()
    try{
      for(const grid of snapSizes){
        const row=document.createElement('div')
        row.className='scGridResult'
        host.append(row)
        row.textContent=grid+' Å · Checking…'
        row.scrollIntoView({block:'nearest'})
        try{
          const sampled=grid===ref.grid?ref:voxels(model,grid)
          const occupied=Array.from(sampled.sites.values(),v=>v.cell)
          const [best]=await solve({grid,regions,seed,occupied},{signal,
            onProgress:p=>message('Comparing grids · '+grid+' Å · '+Math.round(p*100)+'%')})
          row.textContent=grid+' Å · '+counts(best)
          explain(best,row)
        }catch(e){
          if(signal.aborted)throw e
          row.textContent=grid+' Å · '+e.message
        }
      }
      message('Same coordinates and seed. To check atomic contacts, choose Done, then Tools → Scaffold grid review.')
      host.scrollIntoView({block:'nearest'})
    }catch(e){if(signal.aborted)message('Stopped.');else err(e)}
    finally{controller=null;lock(false)}
  }
  const letters=()=>$('Letters').textContent=sequences[+$('Sequence').value]||''
  $('Sequence').onchange=letters
  $('Sequences').onclick=()=>{
    const c=results[+$('Candidate').value]
    if(!c||c.requiredHits<c.required)return
    try{
      sequences=[...new Set([0,1,2].map(v=>sequenceFor(c,state().regions,state().grid,v)))]
      $('Sequence').replaceChildren(...sequences.map((s,i)=>new Option('Draft '+(i+1)+' · '+s.length+' residues',i)))
      letters()
      $('Drafts').hidden=false
      $('AddPeptide').disabled=typeof addPeptide!=='function'
      $('AddPeptide').scrollIntoView({block:'nearest'})
      $('Sequence').focus({preventScroll:true})
    }catch(e){err(e)}
  }
  $('AddPeptide').onclick=()=>{
    const c=results[+$('Candidate').value],sequence=sequences[+$('Sequence').value]
    if(!c||!sequence||busy||file||!addPeptide||doc.model!==model)return
    draft={sequence,layout:{...c,grid:state().grid,...draftContext(state(),digest,c,review,doc.cursor)}}
    done()
  }
  async function ioAction(fn){
    if(file||busy)return
    file=true
    try{await fn()}catch(e){err(e)}
    finally{file=false}
  }
  $('Evidence').onclick=()=>ioAction(async()=>{
    const {openComparison}=await import('./comparison-studio.js')
    if(dialog.open)openComparison({io},{kind:'scaffold',review:true})
  })
  $('Pharmacophore').onclick=()=>ioAction(async()=>{
    const [{openPharmacophore},{seriesSources},{saveRecord}]=await Promise.all([
      import('./pharmacophore.js'),import('./series-workspace.js'),import('./workspace-chemistry.js')
    ])
    if(!dialog.open)return
    const snapshot=state(),revision=doc.cursor,original=serialized(),sketch=doc.sketch?.[digest]
    const {records}=doc.docking?.library?seriesSources([doc],doc):{records:[]}
    const unchanged=()=>dialog.open&&!busy&&!file&&doc.model===model&&doc.cursor===revision&&
      doc.sketch?.[digest]===sketch&&state()===snapshot&&serialized()===original
    const apply=async proposed=>{
      // Copy and validate before awaiting the coordinate identity check.
      const next=appendConstraints(snapshot.regions,proposed)
      if(!next.added)throw Error('No new regions. Existing boxes are unchanged.')
      if(!unchanged()||await identity(model)!==digest||!unchanged())
        throw Error('The reference or sketch changed. Reopen the pattern from Easy-Scaffold.')
      active.set({...snapshot,regions:next.regions})
      afterEdit(null,snapshot.regions.length,true)
      setTool('edit')
      message('Added '+next.added+' region'+(next.added===1?'':'s')+'. Use Undo to remove this transfer.')
      return {added:next.added,skipped:next.skipped}
    }
    openPharmacophore({io,records,save:(name,text)=>saveRecord(io,name,text),
      scaffold:{digest,regions:structuredClone(snapshot.regions),apply}})
  })
  $('Save').onclick=()=>ioAction(async()=>{
    const text=serialized()
    if(await io.write('psscaffold','Easy-Scaffold',text)){
      saved=text
      refresh()
      message('Saved sketch. Keep the matching Designer project.')
    }
  })
  $('Open').onclick=()=>ioAction(async()=>{
    const text=await io.readScaffold()
    if(!text)return
    const data=parseScaffold(text,digest)
    const next=voxels(model,data.grid)
    if(saved!==serialized()&&!confirm('Replace the unsaved sketch? You can undo this change.'))return
    active.set(data)
    saved=serialized()
    afterEdit(next,data.regions.length-1,true)
    setTool('edit')
    message('Sketch opened. Coordinates match this revision.')
  })
  $('Export').onclick=()=>ioAction(async()=>{
    const report=await exportCheck(input,results,doc.cursor)
    if(await io.write('json','Scaffold check',JSON.stringify(report,null,2)))message('Saved summary for Investigator.')
  })
  function done(){
    if(busy||file)return
    sessions.set(digest,{history:active,selected,saved})
    remembered.set(doc,sessions)
    dialog.close()
  }
  $('Done').onclick=done
  $('Regions').onchange=()=>select(+$('Regions').value)
  $('Snap').onchange=()=>commit({grid:+$('Snap').value})
  $('Camera').value=doc.options.mode==='fly'?'fly':'orbit'
  $('Camera').onchange=()=>{
    view.setMode($('Camera').value)
    $('Projection').textContent=$('Camera').value==='fly'?'Perspective':'Orthographic'
    setTool(tool)
    $('World').focus({preventScroll:true})
  }
  for(const id of ['Priority','Direction','Tolerance'])$(id).onchange=()=>{
    const box=state().regions[selected],input=$(id)
    if(!box)return
    if(input.value===''||!input.checkValidity()){refresh();message('Use a tolerance from 0 to 30 Å.',true);return}
    const key=id.toLowerCase()
    const next={...box,[key]:id==='Tolerance'?+input.value:input.value}
    if(id==='Priority'&&next.kind==='avoid'&&next.priority!=='excluded')next.kind='flexible'
    if(priority(next)==='excluded'&&!next.amino)delete next.direction
    change(selected,next)
  }
  $('Seed').onchange=()=>{
    if(!$('Seed').value||!$('Seed').checkValidity()){refresh();message('Choose a seed from 1 to 999999.',true);return}
    commit({seed:+$('Seed').value})
  }
  for(const i of [0,1,2])for(const key of ['Min','Size']){
    const el=$(key+i)
    el.onchange=()=>{
      const box=structuredClone(state().regions[selected])
      if(!box)return
      if(!el.value||!el.checkValidity()){refresh();message('Enter values in 0.5 Å increments within the allowed range.',true);return}
      box[key.toLowerCase()][i]=+el.value
      change(selected,box)
    }
  }
  $('Undo').onclick=()=>step(true)
  $('Redo').onclick=()=>step(false)
  $('AtSite').onclick=above
  $('Copy').onclick=()=>{
    const b=structuredClone(state().regions[selected])
    b.min[0]+=b.size[0]
    add(b)
    view.fit()
  }
  $('Remove').onclick=()=>remove(selected)
  $('Grid').onclick=()=>{drawGrid=!drawGrid;settings()}
  $('Dims').onclick=()=>{dims=!dims;settings()}
  $('Reference').onchange=settings
  $('Pane').onclick=()=>{
    $('Inspector').hidden=!$('Inspector').hidden
    press('Pane',!$('Inspector').hidden)
  }
  $('Generic').onclick=()=>palette(false)
  $('Specific').onclick=()=>palette(true)
  function toggle(button,id){
    $(id).hidden=!$(id).hidden
    $(button).setAttribute('aria-expanded',String(!$(id).hidden))
  }
  $('PaletteToggle').onclick=()=>toggle('PaletteToggle','Palette')
  $('Markers').onclick=()=>{
    showMarkers=pins.hidden
    setTool(showMarkers?'edit':tool)
  }
  $('Help').onclick=()=>{
    toggle('Help','Guide')
    if(!$('Guide').hidden)$('HelpClose').focus()
  }
  $('HelpClose').onclick=()=>{$('Help').click();$('Help').focus()}
  for(const id of Object.keys(names))$(id).onclick=()=>setTool(id)
  for(const b of [...$('Kinds').children,...$('Aminos').children])b.onclick=()=>{
    const code=b.dataset.amino
    setKind(code?requirementFor(code):b.dataset.kind,code)
    if(hasSelection()&&tool==='edit')change(selected,{...state().regions[selected],kind,amino:residue})
    else if(tool!=='paint')setTool('add')
  }
  $('Home').onclick=()=>{view.orient();view.fit()}
  $('Fit').onclick=()=>view.fit()
  $('Focus').onclick=()=>view.fit(true)
  $('In').onclick=()=>view.zoom(1.25)
  $('Out').onclick=()=>view.zoom(.8)
  $('Example').onclick=()=>{
    if(state().regions.length)return
    try{
      commit({regions:exampleRegions(ref)},1)
      setTool('edit')
      view.fit()
      message('Four editable targets. Generate layouts to connect them.')
    }catch(e){err(e)}
  }
  $('Run').onclick=generate
  $('Compare').onclick=compare
  $('Stop').onclick=()=>controller?.abort()
  $('Candidate').onchange=preview
  dialog.oncancel=e=>{
    e.preventDefault()
    if(!$('Guide').hidden)$('HelpClose').click()
    else if(!$('Palette').hidden)$('PaletteToggle').click()
    else if(busy)controller?.abort()
    else if(tool!=='edit')setTool('edit')
    else done()
  }
  dialog.onkeydown=e=>{
    if(busy||file||e.defaultPrevented||e.isComposing)return
    const ctrl=e.ctrlKey||e.metaKey,key=e.key.toLowerCase()
    if(ctrl&&key==='s'){
      e.preventDefault()
      if(e.target.tagName==='INPUT')e.target.blur()
      $('Save').click()
      return
    }
    if(e.target.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){
      if(e.key==='Enter'&&e.target.tagName==='INPUT')e.target.blur()
      return
    }
    if(!ctrl&&!e.altKey&&(key==='['||key===']')&&state().regions.length){
      e.preventDefault()
      const count=state().regions.length
      const i=selected<0?(key==='['?count-1:0):(selected+(key==='['?-1:1)+count)%count
      select(i)
      view.fit(true)
      return
    }
    const action=ctrl?{z:e.shiftKey?'Redo':'Undo',y:'Redo',o:'Open'}[key]:
      ({1:'edit',2:'add',3:'delete',4:'paint',5:'pick',f:'Fit',delete:'Remove'}[key])
    if(action){e.preventDefault();$(action).click()}
  }
  document.body.append(dialog)
  dialog.showModal()
  $('Name').textContent=doc.name+' · r'+doc.cursor
  try{
    view=sceneFor($('World'),$('Ink'),model,{
      tool:()=>tool,kind:()=>kind,amino:()=>residue,busy:()=>busy||file,error:err,select,change,add,remove,dimensions,hover,pins:pinControls,
      pick:(v,code)=>{setKind(v,code);setTool('paint')},
      site:ri=>{site=ri;$('Site').textContent=name(model.residues[ri]);$('AtSite').disabled=state().regions.length>=64}
    })
    if(location.search==='?proof=1')dialog.getCamera=view.getCamera
    $('Camera').onchange()
    afterEdit(initial,selected,true,true)
    setTool(tool)
    setKind(kind,residue)
    settings()
    press('Pane',true)
    $('World').focus()
    requestAnimationFrame(()=>{if(dialog.open)view.fit()})
    if(!same&&!prior&&(sessions.size||Object.keys(doc.sketch||{}).length))message('Coordinates changed. Return to the prior revision for its sketch.')
    if(!prior&&!same&&initial.grid!==.5)message('This reference exceeds the fine-grid cell limit. Showing a '+initial.grid+' Å grid.')
    await new Promise(resolve=>{dialog.onclose=()=>resolve()})
  }finally{
    controller?.abort()
    view?.destroy()
    dialog.remove()
  }
  if(draft)return addPeptide(draft.sequence,draft.layout)
}
