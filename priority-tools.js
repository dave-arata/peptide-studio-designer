// Selection views share Designer's model and renderer. Nothing in these panels
// changes a coordinate or starts a Scheduler job.
import {nearestContacts} from './model.js'
import {pairs} from './project.js'
import {interfaceCSV} from './interface.js'
import {boxFor} from './pockets.js'
import {proteinChains,fmt,checkGrid,water} from './dock-model.js'

const site=r=>[r.chain||'–',r.name,r.number+(r.icode||'')].join(' ')
const chain=c=>'Chain '+(c||'–')
const pick=(root,id)=>root.querySelector('#'+id)
const describe=(model,i)=>site(model.residues[i])
const caption=(s,detail,handler)=>{
  const b=document.createElement('button'),a=document.createElement('span'),d=document.createElement('small')
  a.textContent=s;d.textContent=detail
  b.type='button';b.className='ptSite';b.append(a,d);b.onclick=handler
  return b
}
const checked=(work,fail,clearError)=>()=>{
  clearError()
  try {work()}catch(error){fail(error.message)}
}

export function interfaceSubset(model,rows,a,b){
  return rows.filter(({ri,rj})=>{
    const x=model.residues[ri].chain,y=model.residues[rj].chain
    return ((a==null||a===x)&&(b==null||b===y))||((a==null||a===y)&&(b==null||b===x))
  })
}

export function contactsPanel({action,doc,api,body,actions,dialog,workspace,followSelection,onExit,run,fail,clearError}){
  const {send,view,io}=workspace,{model}=doc,inter=action==='interfaces'
  const get=id=>pick(dialog,'pt'+id)
  const controls=inter?
    '<div class="ptFields"><label class="toolField">Partner A<select id="ptA"></select></label><label class="toolField">Partner B<select id="ptB"></select></label></div>'+
    '<p class="ptNote">Closest heavy atoms within 4 Å between protein chains. Hidden chains are included.</p>':
    '<p id="ptCenter" class="ptStatus"></p><div class="ptRow"><label class="toolField">Radius (Å)<select id="ptRadius"></select></label>'+
    '<button class="outline" id="ptFive">5 Å</button><button class="outline" id="ptEight">8 Å</button></div>'+
    '<div class="ptRow"><button id="ptIsolate" class="outline">Isolate</button><button id="ptRecenter" class="outline">Use selection</button></div>'
  body.innerHTML=controls+
    '<label class="ptOption"><input type="checkbox" id="ptLines" checked> Draw contact lines</label>'+
    '<p class="ptStatus" id="ptCount" role="status"></p>'+
    '<div class="ptRow"><button id="ptSelect" class="outline">Select sites</button>'+
    (inter?'<button id="ptArea" class="outline">Surface area</button>':'<button id="ptFocus" class="outline">Focus center</button>')+
    '</div><div class="ptPager" id="ptPager"><button id="ptPrev">Previous</button><span id="ptPage"></span><button id="ptNext">Next</button></div>'+
    '<div class="ptList" id="ptSites"></div>'
  if(inter)actions.innerHTML='<button class="primary" id="ptCSV">Export contacts CSV</button>'
  const visible=i=>{
    const r=model.residues[i],o=doc.options
    return !o.hidden.includes(r.chain)&&(!r.hetero||(water(r)?o.water:o.ligands))
  }
  let rows=[],last='',page=0,center=-1,selectedPair=null
  const perPage=12
  function draw(){
    const shown=selectedPair?[selectedPair]:rows.slice(page*perPage,(page+1)*perPage)
    const lines=get('Lines').checked?shown.filter(r=>visible(r.ri)&&visible(r.rj)).map(r=>({
      a:model.atoms[r.atomA],b:model.atoms[r.atomB],polar:false
    })):[]
    view.dockOverlay({lines})
  }
  function renderPage(){
    const all=rows.length,offset=page*perPage
    const shown=rows.slice(offset,offset+perPage)
    get('Prev').disabled=page===0
    get('Next').disabled=offset+perPage>=all
    get('Pager').hidden=all<=perPage
    get('Page').textContent=(offset+1)+'–'+(offset+shown.length)
    get('Sites').replaceChildren(...shown.map(row=>{
      const {ri,rj,distance,atomA,atomB}=row
      const label=inter?describe(model,ri)+'  /  '+describe(model,rj):describe(model,rj)
      const detail=model.atoms[atomA].name+'–'+model.atoms[atomB].name+'  ·  '+distance.toFixed(2)+' Å'
      const b=caption(label,detail,()=>{
        selectedPair=row
        // Keep the original center as the final (active) residue.
        api.highlightSites([rj,ri])
        for(const child of get('Sites').children)child.removeAttribute('aria-current')
        b.setAttribute('aria-current','true')
        draw()
      })
      if(selectedPair===row)b.setAttribute('aria-current','true')
      return b
    }))
    draw()
  }
  function update(){
    const o=doc.options
    center=o.pocket?.center??o.selected
    const key=JSON.stringify([inter?get('A').value:center,inter?get('B').value:o.radius,o.hidden,o.ligands,o.water,!!o.pocket])
    if(!inter){
      get('Radius').value=String(o.radius??5)
      get('Center').textContent=center<0?'Pick a residue or ligand in 3D or in the sequence.':(o.pocket?'Isolated · ':'Center · ')+describe(model,center)
      get('Isolate').textContent=o.pocket?'Show full model':'Isolate'
      get('Isolate').disabled=get('Focus').disabled=center<0
      get('Recenter').hidden=!o.pocket
      get('Recenter').disabled=o.selected<0||center===o.selected
    }
    if(key===last)return
    last=key;selectedPair=null;page=0
    if(inter){
      const chains=proteinChains(model)
      rows=interfaceSubset(model,pairs(model),chains[get('A').selectedIndex-1],chains[get('B').selectedIndex-1])
      get('Count').textContent=chains.length<2?'Choose a model with two or more protein chains.':
        rows.length?rows.length+' contacting pairs':'No contacts between these partners.'
      get('CSV').disabled=!rows.length
    }else{
      rows=center<0?[]:nearestContacts(model,center,o.radius??5).filter(r=>visible(r.ri)).map(r=>({...r,rj:r.ri,ri:center}))
      get('Count').textContent=rows.length+' visible neighbors'
    }
    get('Select').disabled=!rows.length
    get('Lines').disabled=!rows.length
    renderPage()
  }
  if(inter){
    for(const key of ['A','B']){
      get(key).add(new Option('All chains','*'))
      for(const c of proteinChains(model))get(key).add(new Option(chain(c),c))
      get(key).onchange=update
    }
    get('Area').onclick=()=>send('surfaceArea')
    get('CSV').onclick=()=>run('Exporting contacts…',()=>io.write('csv',doc.name+' chain contacts',interfaceCSV(model,doc.roles,rows),null),()=>{})
  }else{
    for(let n=2;n<=15;n++)get('Radius').add(new Option(String(n),String(n)))
    get('Radius').onchange=()=>send('radius',+get('Radius').value)
    get('Five').onclick=()=>send('radius',5)
    get('Eight').onclick=()=>send('radius',8)
    get('Isolate').onclick=()=>send('isolate')
    get('Recenter').onclick=async()=>{
      await send('isolate')
      if(dialog.open&&doc.options.selected>=0)await send('isolate')
    }
    get('Focus').onclick=()=>view.focus(center)
  }
  get('Lines').onchange=draw
  get('Select').onclick=()=>{
    if(!inter&&doc.options.pocket)return send('selectPocket')
    api.highlightSites(inter?rows.flatMap(r=>[r.ri,r.rj]):[...rows.map(r=>r.rj),center])
  }
  for(const [id,step] of [['Prev',-1],['Next',1]])get(id).onclick=()=>{
    page+=step;selectedPair=null;renderPage();get('Pager').scrollIntoView({block:'nearest'})
  }
  followSelection(update)
  onExit(()=>view.dockOverlay({}))
}

// Retain a reviewed box only for its exact model, tab and revision. A normal
// docking request consumes it once. Benchmark and saved recipes keep priority.
const pendingSites=new WeakMap()
export function takePocket(doc){
  const saved=pendingSites.get(doc)
  pendingSites.delete(doc)
  if(saved?.model===doc.model&&saved.cursor===doc.cursor)return saved.site
}

export function pocketsPanel({body,actions,dialog,doc,api,fail,clearError,workspace,followSelection,onExit}){
  const {view}=workspace,{model}=doc
  const get=id=>pick(dialog,'dk'+id),safe=fn=>checked(fn,fail,clearError)
  const axes=kind=>'<div class="ptAxes">'+[...'XYZ'].map(a=>'<label>'+a+
    '<input type="number" required step="any" aria-label="'+kind+' '+a+' (Å)" id="dk'+kind+a+'"></label>').join('')+'</div>'
  body.innerHTML='<details class="ptDetails"><summary>Receptor chains</summary><div id="dkChains"></div></details>'+
    '<div class="ptRow"><button id="dkFind" class="primary">Find pockets</button><button class="outline" id="dkSelection">Use selection</button></div>'+
    '<p id="dkVolume" role="status" class="ptStatus"></p>'+
    '<div id="dkFound" class="ptList"></div>'+
    '<div class="ptRow"><button class="outline" id="dkSelectLining" disabled>Select lining sites</button><button id="dkFit">Fit box</button></div>'+
    '<label class="toolField">Saved sites<select id="dkSites"></select></label>'+
    '<label class="toolField">Center on<select id="dkSource"></select></label>'+
    '<div class="ptRow"><label class="toolField">Padding (Å)<input id="dkPad" type="number" min="0" max="20" step=".5" value="5"></label><button class="outline" id="dkFrom">Fit to source</button></div>'+
    '<label class="ptOption"><input type="checkbox" id="dkPick">Center on the next atom pick</label>'+
    '<div id="dkBox"><b>Center (Å)</b>'+axes('Center')+'<b>Full lengths (Å)</b>'+axes('Size')+'</div>'+
    '<button class="outline" id="dkMeasure">Measure space</button>'+
    '<label class="toolField">Site name<input id="dkBoxName" maxlength="60" placeholder="Name this box"></label>'+
    '<div class="ptRow"><button class="outline" id="dkSaveSite">Save site</button><button id="dkForget" disabled>Remove site</button></div>'+
    '<p class="ptNote">Cavity volume and free probe space measure different regions. The 1.4 Å probe can also reach bulk solvent inside the box.</p>'
  actions.innerHTML='<button class="primary" id="dkUse">Use for next docking</button>'
  const status=text=>{get('Volume').textContent=text}
  const chains=proteinChains(model)
  for(const c of chains){
    const label=document.createElement('label'),input=document.createElement('input')
    label.className='ptOption';input.type='checkbox';input.checked=true;input.value=c
    label.append(input,chain(c));get('Chains').append(label)
  }
  const controls=()=>[...get('Chains').querySelectorAll('input')]
  const protein=()=>{
    const ids=controls().filter(n=>n.checked).map(n=>n.value)
    if(!ids.length)throw Error('Choose a receptor chain first.')
    return ids
  }
  const chosen=()=>doc.options.marked.length?doc.options.marked:doc.options.selected>=0?[doc.options.selected]:[]
  get('Source').add(new Option('Current selection',''))
  model.residues.forEach((r,i)=>{
    if(r.hetero&&!water(r))get('Source').add(new Option(site(r),String(i)))
  })
  let worker=null,grid=null,lining=[],lastAtom=-1
  function stop(){
    if(worker){worker.onmessage=worker.onerror=null;worker.terminate();worker=null}
    get('Find').disabled=get('Measure').disabled=false
  }
  function refreshSaved(index=''){
    get('Sites').replaceChildren(new Option('Custom box',''))
    doc.docking.boxes.forEach((b,i)=>get('Sites').add(new Option(b.name,String(i))))
    get('Sites').value=String(index);get('Forget').disabled=index===''
  }
  function reset(){
    stop()
    lining=[];get('SelectLining').disabled=true;get('Sites').value='';get('Forget').disabled=true
    get('Found').querySelector('[aria-current]')?.removeAttribute('aria-current')
    status('')
  }
  function read(){
    const a=key=>[...'XYZ'].map(k=>get(key+k).valueAsNumber)
    const raw={center:a('Center'),size:a('Size')}
    checkGrid(raw)
    const result={center:raw.center.map(fmt),size:raw.size.map(fmt)}
    checkGrid(result)
    return result
  }
  function present(next,{fit=true,cloud=[],sites=[]}={}){
    reset()
    for(const kind of ['Center','Size'])Array.from('XYZ',(letter,i)=>get(kind+letter).value=fmt(next[kind.toLowerCase()][i]))
    grid=null
    view.dockOverlay({})
    grid=read()
    lining=sites;get('SelectLining').disabled=!lining.length
    view.dockOverlay({grid,cloud})
    if(fit)view.fitGrid(grid)
  }
  function fitSelection(ids){
    const padding=get('Pad')
    if(!padding.reportValidity())return
    if(!ids.length)throw Error('Select one or more residues or a ligand to fit the box.')
    present(boxFor(model,ids,padding.valueAsNumber))
    get('BoxName').value=''
    status('Box fitted to '+ids.length+' selected sites.')
  }
  function run(search){
    const request={model:{atoms:model.atoms,residues:model.residues},chains:protein()}
    if(!search)Object.assign(request,read())
    reset()
    if(search)get('Found').replaceChildren()
    const task=worker=new Worker(new URL('./pocket-worker.js',import.meta.url),{type:'module'})
    get('Measure').disabled=get('Find').disabled=true
    status(search?'Looking for enclosed regions…':'Measuring probe space…')
    task.onerror=()=>{if(worker===task){reset();fail('Pocket calculation failed. Try fewer receptor chains.')}}
    task.onmessage=({data})=>{
      if(worker!==task||!dialog.open)return
      stop();status('')
      if(data.error)return fail(data.error)
      const rows=data.result
      if(!search){
        lining=rows.lining
        get('SelectLining').disabled=!lining.length
        status(Math.round(rows.volume).toLocaleString()+' Å³ free space · '+(100*rows.fraction).toFixed(1)+'% · '+lining.length+' lining residues · '+rows.spacing.toFixed(2)+' Å spacing')
        return
      }
      if(!rows.length)return status('No enclosed pocket passed the filters. Try a known site with Use selection.')
      rows.forEach((r,i)=>{
        const name='Pocket '+(i+1)
        const b=caption(name+' · '+Math.round(r.volume)+' Å³',Math.round(r.occlusion*100)+'% enclosed · '+r.lining.length+' sites',safe(()=>{
          present(r,{cloud:r.points,sites:r.lining})
          get('BoxName').value=name
          b.setAttribute('aria-current','true')
          status(name+' · '+r.lining.length+' lining residues')
        }))
        get('Found').append(b)
      })
      get('Found').firstElementChild.click()
    }
    task.postMessage(request)
  }
  get('Find').onclick=safe(()=>run(true))
  get('Measure').onclick=safe(()=>run(false))
  get('Selection').onclick=safe(()=>fitSelection(chosen()))
  get('From').onclick=safe(()=>fitSelection(get('Source').value===''?chosen():[+get('Source').value]))
  get('SelectLining').onclick=safe(()=>api.highlightSites(lining))
  get('Fit').onclick=safe(()=>view.fitGrid(read()))
  get('Box').oninput=()=>{
    reset();grid=null;view.dockOverlay({});clearError()
    try {grid=read();view.dockOverlay({grid})}catch(error){status(error.message)}
  }
  get('Chains').onchange=()=>{reset();get('Found').replaceChildren();view.dockOverlay({grid})}
  get('Sites').onchange=safe(()=>{
    const i=get('Sites').value
    if(i===''){reset();return}
    const b=doc.docking.boxes[+i]
    if(b.chains.some(c=>!chains.includes(c)))throw Error('This site includes a chain absent from this revision.')
    for(const el of controls())el.checked=b.chains.includes(el.value)
    get('Found').replaceChildren()
    present(b);refreshSaved(i);get('BoxName').value=b.name
    status('Loaded '+b.name)
  })
  get('SaveSite').onclick=safe(()=>{
    const boxes=doc.docking.boxes,name=get('BoxName').value.trim()||'Site '+(boxes.length+1)
    if(boxes.some(b=>b.name===name))throw Error('Choose a new site name.')
    api.reviseDocking({...doc.docking,boxes:[...boxes,{...read(),chains:protein(),name}]})
    refreshSaved(boxes.length);status('Saved '+name+' to this entry.')
  })
  get('Forget').onclick=safe(()=>{
    const i=get('Sites').value
    if(i==='')return
    api.reviseDocking({...doc.docking,boxes:doc.docking.boxes.filter((_,j)=>j!==+i)})
    refreshSaved();status('Removed saved site. The current box is still visible.')
  })
  get('Use').onclick=safe(()=>{
    const site={...read(),chains:protein()}
    pendingSites.set(doc,{model,cursor:doc.cursor,site})
    status('Box set for Predict → Ligands and docking on this revision.')
    get('Volume').scrollIntoView({block:'nearest'})
  })
  followSelection(()=>{
    const id=doc.options.atom
    get('Selection').disabled=!chosen().length
    if(lastAtom===id)return
    lastAtom=id
    const a=model.atoms[id]
    if(a&&get('Pick').checked){
      get('Pick').checked=false
      safe(()=>present({center:[a.x,a.y,a.z],size:grid?.size??[18,18,18]}))()
    }
  })
  onExit(()=>{stop();view.dockOverlay({})})
  return safe(()=>{
    refreshSaved()
    const a=model.atoms[model.residues[doc.options.selected]?.atoms[0]??0]
    if(a)present({center:[a.x,a.y,a.z],size:[18,18,18]},{fit:false})
    run(true)
  })
}
