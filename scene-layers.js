// Only persist entry IDs and atom addresses. Renderer indices are rebuilt
// for each model, including edited structures and reopened workspaces.
const paint=['#9951a8','#bb5d32','#3573b9','#337c65','#b74d6b']
const styles=['','cartoon','backbone','sticks','spheres']
const key=(m,i)=>{
  const a=m.atoms[i],r=m.residues[a.ri]
  return JSON.stringify([r.chain,r.segment,r.number,r.icode,r.name,a.name,a.altloc||''])
}
const indexes=new WeakMap()
function addressMap(m){
  if(!indexes.has(m)){
    const ids=new Map()
    m.atoms.forEach((_,i)=>{
      const name=key(m,i)
      ids.set(name,ids.has(name)?-1:i)
    })
    indexes.set(m,ids)
  }
  return indexes.get(m)
}
export function addresses(m,ids){
  const map=addressMap(m)
  return [...new Set(ids)].map(i=>{
    const name=key(m,i)
    if(map.get(name)!==i)throw Error('Two atoms share this address. Resolve the duplicate before saving the set.')
    return name
  })
}
export function resolveAtoms(m,keys){
  const map=addressMap(m)
  return [...new Set(keys.map(k=>map.get(k)).filter(i=>i>=0))]
}
export function combineAtoms(first,second,op='replace',allowed=null){
  const a=new Set(first),b=new Set(second)
  const ids=op==='union'?[...new Set([...a,...b])]:
    op==='subtract'?[...a].filter(i=>!b.has(i)):
    op==='intersect'?[...a].filter(i=>b.has(i)):[...b]
  return allowed?ids.filter(i=>allowed.has(i)):ids
}
export function expandAtoms(model,start,steps,allowed=null){
  if(!Number.isInteger(steps)||steps<0||steps>12)throw Error('Choose 0–12 bond steps.')
  const seed=new Set(start.filter(i=>model.atoms[i]&&(!allowed||allowed.has(i))))
  for(let n=0;n<steps;n++){
    const next=new Set()
    for(const [a,b] of model.bonds){
      if(seed.has(a)===seed.has(b))continue
      const add=seed.has(a)?b:a
      if(!allowed||allowed.has(add))next.add(add)
    }
    if(!next.size)break
    for(const i of next)seed.add(i)
  }
  return [...seed]
}
const bounded=n=>Number.isInteger(n)?Math.min(95,Math.max(n,0)):0
const short=s=>typeof s==='string'&&s.length<=80
function appearance(x={}){
  return {visible:x?.visible!==false,included:x?.included!==false,label:x?.label===true,
    style:styles.includes(x?.style)?x.style:'',color:typeof x?.color==='string'&&/^#[\da-f]{6}$/i.test(x.color)?x.color:''}
}
export function readLayers(raw){
  const near=bounded(raw?.near),far=Math.min(95-near,bounded(raw?.far))
  const result={version:1,base:appearance(raw?.base),entries:[],sets:[],near,far}
  if(!raw)return result
  if(raw.version!==1||!Array.isArray(raw.sets)||!Array.isArray(raw.entries)||raw.entries.length>64||raw.sets.length>64)
    throw Error('Invalid or unsupported scene layers.')
  const valid=keys=>Array.isArray(keys)&&keys.length<=250000&&keys.every(k=>typeof k==='string'&&k.length<=250)
  const unique=new Set()
  for(const e of raw.entries){
    if(!e?.entryId||!short(e.entryId)||unique.has(e.entryId))throw Error('Invalid or duplicate scene entry.')
    unique.add(e.entryId)
    result.entries.push({...appearance(e),entryId:e.entryId,name:short(e.name)?e.name:'Entry'})
  }
  for(const s of raw.sets){
    if(!s?.id||!short(s.id)||unique.has(s.id)||!s.name||!short(s.name)||!valid(s.atoms))throw Error('Invalid atom set.')
    unique.add(s.id)
    result.sets.push({...appearance(s),id:s.id,name:s.name,atoms:s.atoms})
  }
  if(valid(raw.selection))result.selection=raw.selection
  return result
}
const shown=layer=>layer.visible&&layer.included
const targets=o=>o.marked.length?o.marked:o.selected>=0?[o.selected]:[]
export function sceneOptions(d,m,docs){
  if(!d.layers)return null
  const cfg=readLayers(d.layers)
  const items=[]
  for(const e of cfg.entries){
    if(!shown(e))continue
    const matches=docs.filter(other=>other!==d&&other.entryId===e.entryId)
    if(matches.length!==1)continue
    const other=matches[0],model=other.model
    const hidden=new Set(other.options.hidden)
    const indices=model.atoms.flatMap((a,i)=>{
      const r=model.residues[a.ri]
      return hidden.has(r.chain)||(r.hetero&&(/^(HOH|DOD|WAT|H2O)$/i.test(r.name)?!other.options.water:!other.options.ligands))?[]:[i]
    })
    items.push({...e,name:other.name,style:e.style||other.options.style,indices,model})
  }
  for(const s of cfg.sets)if(shown(s))
    items.push({...s,style:s.style||d.options.style,indices:resolveAtoms(m,s.atoms)})
  return {base:{...cfg.base,name:d.name},items,near:cfg.near,far:cfg.far,
    selected:cfg.selection&&resolveAtoms(m,cfg.selection)}
}
export function mountLayers({docs,current,view,render,panel}){
  const css=document.createElement('link')
  Object.assign(css,{rel:'stylesheet',href:new URL('./scene-layers.css',import.meta.url).href})
  document.head.append(css)
  const title=document.querySelector('#structure h2')
  const toggle=document.createElement('button')
  toggle.id='layersToggle'
  toggle.innerHTML='<svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" fill="none" stroke-width="1.6"><path d="M2 6 10 2 18 6 10 10Z M2 10 10 14 18 10 M2 14 10 18 18 14"/></svg>Layers'
  toggle.setAttribute('aria-controls','sceneLayers')
  toggle.setAttribute('aria-expanded','false')
  toggle.setAttribute('aria-keyshortcuts','Control+Shift+Y')
  toggle.title='Scene layers (Ctrl+Shift+Y)'
  title.append(toggle)
  const pane=document.createElement('section')
  pane.id='sceneLayers'
  pane.dataset.panelKey='layers'
  pane.hidden=true
  pane.setAttribute('aria-label','Scene layers')
  pane.innerHTML=`
    <section><h4>Active layer</h4>
      <select id="layersPick" aria-label="Active layer"></select>
      <div><label><input type="checkbox" id="layersVisible">Visible</label><label><input id="layersLabel" type="checkbox">Label</label></div>
      <div><select aria-label="Layer representation" id="layersStyle">
        <option value="">Inherit style</option><option value="cartoon">Cartoon</option><option value="backbone">Backbone</option>
        <option value="sticks">Sticks</option><option value="spheres">Spheres</option></select>
        <input id="layersColor" type="color" aria-label="Layer color" title="Custom color">
        <button id="layersDefault" title="Restore default colors" aria-label="Reset layer color">↺</button></div>
      <div><button id="layersInclude" class="outline">Remove</button><button id="layersDelete">Delete</button><button id="layersFit">Fit</button></div>
      <div id="layersConfirm" role="group" aria-labelledby="layersQuestion" hidden>
        <span id="layersQuestion"></span>
        <div><button id="layersKeep" class="outline">Keep</button><button id="layersDeleteNow">Delete layer</button></div>
      </div>
      <small id="layersInfo"></small>
    </section>
    <section><h4>Overlay entry</h4>
      <div><select id="layersEntry" aria-label="Entry to overlay"></select><button class="outline" id="layersAdd">Add</button></div>
      <small>Uses original coordinates. Edit each entry in its own tab.</small>
    </section>
    <section><h4>Atom sets</h4>
      <div><select id="layersSource" aria-label="Atom source">
        <option value="selection">Selection</option><option value="picked">Picked atom</option>
        <option value="backbone">Backbone atoms</option><option value="side">Side chains</option>
        <option value="all">All atoms</option></select>
        <button id="layersUse" class="outline">Select</button></div>
      <label><input type="checkbox" id="layersOnly">Visible atoms only</label>
      <div><input id="layersName" placeholder="New set name" maxlength="64" aria-label="New atom set name"><button id="layersSave" class="primary">Save</button></div>
      <div id="layersCombine"><select id="layersOp" aria-label="Combine current selection with active set">
        <option value="replace">Replace with set</option><option value="union">Add set</option>
        <option value="intersect">Intersect</option><option value="subtract">Subtract set</option></select>
        <button id="layersApply" class="outline">Apply</button></div>
      <div><label>Bond steps<input type="number" id="layersSteps" min="1" max="12" value="1"></label>
      <button id="layersExpand" class="outline">Expand</button></div>
      <small id="layersCount"></small>
    </section>
    <section><div><h4>Clip depth</h4><button id="layersReset">Reset</button></div>
      <label>Front<input id="layersNear" type="range" min="0" max="95" value="0"><output for="layersNear" id="layersFront"></output></label>
      <label>Back<input id="layersFar" type="range" min="0" max="95" value="0"><output for="layersFar" id="layersBack"></output></label>
    </section>
    <p id="layersStatus" role="status"></p>`
  title.after(pane)
  const get=id=>pane.querySelector('#layers'+id)
  const status=t=>get('Status').textContent=t
  const pick=get('Pick'),entry=get('Entry')
  const drafts=new WeakMap()
  let owner=null,rows=[],cached,chosen='base'
  function options(d,m){
    if(!d.layers){cached=null;return null}
    // A different selection (even the same residue picked again) drops
    // atom-level restrictions. Selection anchors are local to each tab.
    const previous=masks.get(d)
    if(d.layers.selection){
      const sites=targets(d.options)
      if(previous?(previous.marked!==d.options.marked||previous.model!==m):
        !sameSites(m,d.layers.selection,sites)){
        delete d.layers.selection
        masks.delete(d)
        cached=null
      }else masks.set(d,{marked:d.options.marked,model:m})
    }
    const refs=docs.map(x=>x.model)
    if(cached?.d===d&&cached.m===m&&cached.config===d.layers&&cached.refs.length===refs.length&&refs.every((x,i)=>x===cached.refs[i]))return cached.opts
    cached={d,m,config:d.layers,refs,opts:sceneOptions(d,m,docs)}
    return cached.opts
  }
  const masks=new WeakMap()
  function sameSites(m,selection,sites){
    const ids=new Set(resolveAtoms(m,selection).map(i=>m.atoms[i].ri))
    return ids.size===sites.length&&sites.every(i=>ids.has(i))
  }
  function source(d){
    const m=d.model,o=d.options,kind=get('Source').value
    if(kind==='all')return m.atoms.map((_,i)=>i)
    if(kind==='picked')return m.atoms[o.atom]?[o.atom]:[]
    const ids=selected(d)
    if(kind==='selection')return ids
    return ids.filter(i=>!m.residues[m.atoms[i].ri].hetero&&
      /^(N|CA|C|O|OXT)$/.test(m.atoms[i].name.trim())===(kind==='backbone'))
  }
  function selected(d){
    return d.layers?.selection?resolveAtoms(d.model,d.layers.selection):targets(d.options).flatMap(i=>d.model.residues[i]?.atoms||[])
  }
  function scope(d){
    if(!get('Only').checked)return null
    const allowed=new Set()
    const camera=view.camera,dir=camera.getWorldDirection(view.center.clone())
    const origin=dir.dot(camera.position)
    d.model.atoms.forEach((a,i)=>{
      if(!view.visible[a.ri]||d.model.hiddenAtoms?.has(i)||view.visibleAtoms&&!view.visibleAtoms.has(i))return
      const depth=dir.dot(a)-origin
      if(depth>=camera.near&&depth<=camera.far)allowed.add(i)
    })
    return allowed
  }
  function open(){
    if(!current()||current().preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))return
    if(!panel.open(pane,{title:'Scene layers',expandable:false,onClose:()=>{
      if(owner)drafts.set(owner,{chosen,name:get('Name').value,source:get('Source').value,
        entry:entry.value,operation:get('Op').value,only:get('Only').checked,steps:get('Steps').value,scroll:pane.scrollTop})
      get('Confirm').hidden=true
      toggle.setAttribute('aria-expanded','false')
    }}))return
    toggle.setAttribute('aria-expanded','true')
    refresh()
    pick.focus({preventScroll:true})
  }
  function close(){
    panel.close(pane)
  }
  toggle.onclick=()=>pane.hidden?open():close()
  document.addEventListener('keydown',e=>{
    if(!e.defaultPrevented&&!document.querySelector('dialog[open]:not([data-workspace-docked])')&&(e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='y'){
      e.preventDefault()
      if(!e.repeat)toggle.click()
    }
  },true)
  function refresh(){
    const d=current()
    if(!d||pane.hidden)return
    const draft=owner!==d&&drafts.get(d)
    if(owner!==d){
      owner=d
      chosen=draft?.chosen||'base'
      status('')
      get('Name').value=draft?.name||''
      get('Source').value=draft?.source||'selection'
      get('Only').checked=!!draft?.only
      get('Op').value=draft?.operation||'replace'
      get('Steps').value=draft?.steps??'1'
    }
    const cfg=readLayers(d.layers)
    rows=[{id:'base',layer:cfg.base,name:d.name+' · active',kind:'base'}]
    for(const layer of cfg.entries){
      const other=docs.find(x=>x!==d&&x.entryId===layer.entryId)
      rows.push({id:'entry:'+layer.entryId,layer,name:other?other.name+' · r'+other.cursor:layer.name+' · missing',kind:'entry'})
    }
    for(const layer of cfg.sets)rows.push({id:'set:'+layer.id,layer,name:layer.name+' · set',kind:'set'})
    const row=rows.find(r=>r.id===chosen)||rows[0],x=row.layer
    chosen=row.id
    pick.replaceChildren(...rows.map(r=>new Option((r.layer.included?r.layer.visible?'':'Hidden · ':'Removed · ')+r.name,r.id)))
    pick.value=chosen
    const prev=draft?.entry??entry.value
    const possible=docs.filter(other=>other!==d&&other.entryId&&!cfg.entries.some(e=>e.entryId===other.entryId))
    entry.replaceChildren(...possible.map(other=>new Option(other.name+' · r'+other.cursor,other.entryId)))
    if(possible.some(other=>other.entryId===prev))entry.value=prev
    if(!possible.length)entry.add(new Option('No other entries',''))
    entry.disabled=get('Add').disabled=!possible.length
    get('Visible').checked=x.visible
    get('Visible').disabled=!x.included
    get('Label').checked=x.label
    get('Style').value=x.style
    get('Color').value=x.color||'#169d99'
    get('Default').disabled=!x.color
    get('Delete').disabled=row.kind==='base'
    get('Include').textContent=x.included?'Remove':'Restore'
    get('Include').title='Remove from the scene or restore the layer. The entry and its settings stay available.'
    get('Delete').title='Delete this layer definition only. Source entries stay open.'
    get('Info').textContent=row.kind==='set'?resolveAtoms(d.model,x.atoms).length+' of '+x.atoms.length+' atoms mapped':
      row.kind==='entry'?'Read-only overlay · '+row.name:'Editable entry · '+d.name
    get('Combine').hidden=row.kind!=='set'
    const atoms=selected(d).length,sites=targets(d.options).length
    get('Count').textContent=atoms.toLocaleString()+(atoms===1?' atom':' atoms')+' selected · '+sites+(sites===1?' site':' sites')
    get('Near').value=cfg.near
    get('Far').value=cfg.far
    get('Front').textContent=cfg.near+'%'
    get('Back').textContent=cfg.far+'%'
    if(draft)pane.scrollTop=draft.scroll
    if(get('Confirm').dataset.target!==chosen)get('Confirm').hidden=true
  }
  pick.onchange=()=>{chosen=pick.value;refresh();status('')}
  function edit(id,fn,event='onclick'){
    get(id)[event]=()=>{
      const d=current()
      try{
        if(owner!==d||d.preview||document.querySelector('.cadActive'))throw Error('Finish the current preview first.')
        const cfg=readLayers(d.layers)
        const layer=chosen==='base'?cfg.base:cfg.entries.find(e=>'entry:'+e.entryId===chosen)||cfg.sets.find(s=>'set:'+s.id===chosen)
        if(!layer)throw Error('Choose a current layer.')
        const note=fn(cfg,layer,d)
        if(note===false)return
        if(['Near','Far','Reset'].includes(id)&&cached?.config===d.layers&&cached?.d===d){
          cached.config=cfg
          cached.opts={...cached.opts,near:cfg.near,far:cfg.far}
        }
        d.layers=cfg
        d.saved=-1
        d.dirty=true
        render()
        status(note||'')
      }catch(e){refresh();status(e.message)}
    }
  }
  for(const id of ['Visible','Label','Style','Color'])edit(id,(_,x)=>{
    x[id.toLowerCase()]=['Visible','Label'].includes(id)?get(id).checked:get(id).value
  },'onchange')
  edit('Default',(_,x)=>{x.color=''})
  edit('Include',(_,x)=>{x.included=!x.included;if(x.included)x.visible=true})
  get('Delete').onclick=()=>{
    if(chosen==='base')return
    get('Question').textContent='Delete '+rows.find(r=>r.id===chosen).name+' and its layer settings? The source structure stays open.'
    get('Confirm').dataset.target=chosen
    get('Confirm').hidden=false
    get('Keep').focus()
  }
  get('Keep').onclick=()=>{get('Confirm').hidden=true;get('Delete').focus()}
  edit('DeleteNow',cfg=>{
    if(chosen==='base'||get('Confirm').hidden||get('Confirm').dataset.target!==chosen)return false
    get('Confirm').hidden=true
    cfg.entries=cfg.entries.filter(e=>'entry:'+e.entryId!==chosen)
    cfg.sets=cfg.sets.filter(s=>'set:'+s.id!==chosen)
    chosen='base'
    pick.focus()
    return 'Layer deleted.'
  })
  get('Fit').onclick=()=>{view.fit(); render()}
  edit('Add',(cfg,_,d)=>{
    const other=docs.find(x=>x!==d&&x.entryId===entry.value)
    if(!other||cfg.entries.some(x=>x.entryId===entry.value))throw Error('Choose another open entry.')
    if(cfg.entries.length>=64)throw Error('This scene has 64 entry overlays.')
    cfg.entries.push({...appearance({color:paint[cfg.entries.length%paint.length]}),entryId:other.entryId,name:other.name.slice(0,80)})
    chosen='entry:'+other.entryId
    requestAnimationFrame(()=>{if(current()===d)view.fit()})
    return 'Overlay added. No alignment applied.'
  })
  function choose(cfg,d,ids){
    cfg.selection=addresses(d.model,ids)
    const sites=[...new Set(ids.map(i=>d.model.atoms[i].ri))]
    Object.assign(d.options,{selected:sites.at(-1)??-1,marked:sites.length>1?sites:[],distance:[],atom:-1})
    d.measuring=false
    masks.set(d,{marked:d.options.marked,model:d.model})
    return ids.length+' atoms in '+sites.length+' sites.'
  }
  edit('Use',(cfg,_,d)=>choose(cfg,d,combineAtoms([],source(d),'replace',scope(d))))
  edit('Apply',(cfg,x,d)=>choose(cfg,d,combineAtoms(selected(d),resolveAtoms(d.model,x.atoms),get('Op').value,scope(d))))
  edit('Expand',(cfg,_,d)=>choose(cfg,d,expandAtoms(d.model,selected(d),Number(get('Steps').value),scope(d))))
  edit('Save',(cfg,_,d)=>{
    const name=get('Name').value.trim()
    if(!name)throw Error('Name the atom set first.')
    if(cfg.sets.length>=64)throw Error('This scene has 64 atom sets.')
    if(cfg.sets.some(s=>s.name.toLowerCase()===name.toLowerCase()))throw Error('Choose a unique set name.')
    const atoms=addresses(d.model,combineAtoms([],source(d),'replace',scope(d)))
    if(!atoms.length)throw Error('Select atoms in this entry first.')
    const id=crypto.randomUUID()
    cfg.sets.push({...appearance({style:'sticks',color:paint[(cfg.sets.length+1)%paint.length]}),id,name,atoms})
    chosen='set:'+id
    get('Name').value=''
    return 'Saved '+atoms.length+' atoms. Clear selection to see the layer color.'
  })
  get('Name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();get('Save').click()}}
  edit('Near',cfg=>{cfg.near=+get('Near').value;cfg.far=Math.min(cfg.far,95-cfg.near)},'oninput')
  edit('Far',cfg=>{cfg.far=+get('Far').value;cfg.near=Math.min(cfg.near,95-cfg.far)},'oninput')
  edit('Reset',cfg=>{cfg.near=cfg.far=0})
  return {options,refresh,open,close}
}
