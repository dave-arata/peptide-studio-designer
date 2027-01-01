import {Viewport} from './viewport.js'
import {checkBudget,fingerprint,projectPoint,reportIds} from './correspondence-model.js'

const template=`
<header>
  <h2 class="flex">Compare corresponding sites</h2>
  <button id="corOpen" class="outline">Open report</button>
  <input hidden type="file" id="corFile" accept=".json,application/json">
  <button id="corSave" class="outline" disabled>Save report</button>
  <button id="corClose" class="outline">Done</button>
</header>
<div class="corBody">
  <div id="corSetup">
    <h4>Reference frame</h4>
    <select aria-label="Reference frame" id="corRef"></select>
    <h4>Compare with</h4>
    <div id="corEntries"></div>
    <h4>Alignment</h4>
    <select id="corMode" aria-label="Alignment method">
      <option value="sequence">Sequence · Cα</option>
      <option value="structure">Structure · Cα</option>
      <option value="binding">Binding site</option>
      <option value="selected">Selected atoms</option>
    </select>
    <small id="corHelp"></small>
    <div id="corBinding" hidden>
      <label>Center<select class="flex" id="corCenter"></select></label>
      <label>Radius <input id="corRadius" type="number" min="1" max="20" step=".5" value="6"> Å</label>
    </div>
    <div id="corSelected" hidden>
      <select aria-label="Reference atoms to include" id="corAtoms" multiple></select>
      <div class="row"><button id="corBackbone">Backbone</button><button id="corAll">All heavy</button></div>
    </div>
    <h4>Consensus molecules</h4>
    <label>Within <input id="corTolerance" type="number" min=".1" max="5" step=".1" value="1.5"> Å</label>
    <button class="primary" id="corRun">Find matches</button>
    <details><summary>How matches are found</summary>
      <small>Each protein segment needs a unique reciprocal best match. At least half of both the shorter segment and the alignment span must be identical, with three identities or the full shorter sequence. Author numbers can differ. Equally good placements and duplicate positions are excluded.</small>
      <small>The fit requires three non-collinear pairs. Occupied heavy atoms need unique names, matching elements and no alternate locations. Molecule sites compare water oxygens, single ions by element and other HETATM groups by label and heavy-atom center. All centers must be within the chosen distance of each other.</small>
      <small>Each aligned entry counts once, including the reference. Missing coordinates do not establish biological absence. Save the workspace too. Reports require the original entries and revisions.</small>
    </details>
  </div>
  <div class="corScene">
    <div class="corBand">
      <select class="flex" aria-label="Moving entry" id="corMoving"></select>
      <button class="outline" id="corFit">Fit view</button>
    </div>
    <div id="corCanvas"><div id="corKey"></div></div>
    <div id="corSequence" hidden></div>
    <div id="corSummary"></div>
  </div>
  <div class="corReview">
    <div class="corBand">
      <button id="corMatches" aria-pressed="true">Atom matches</button>
      <button id="corMolecules" aria-pressed="false">Molecules</button>
      <select class="flex" id="corFilter" aria-label="Filter results"></select>
    </div>
    <div id="corInfo"></div>
    <div id="corList"></div>
    <div class="corBand" id="corPages">
      <small class="flex" id="corCount"></small>
      <button id="corPrev">Previous</button><button id="corNext">Next</button>
    </div>
  </div>
</div>
<div class="corBand corFoot"><span role="status" class="flex" id="corStatus"></span>
  <small>Read-only overlay · Å</small>
</div>`

const explanation={
  sequence:'Fit Cα atoms in sequence order. Inspect insertions, substitutions and gaps.',
  structure:'Start from a sequence fit. Rematch Cα atoms within 4 Å in order, then refit.',
  binding:'Fit corresponding protein heavy atoms within the radius of the reference residue or ligand.',
  selected:'Choose atoms on the marked reference residues. Use Ctrl or Shift for multiple atoms.'
}
const label=s=>s?(s.chain||'–')+' '+s.name+' '+s.number+(s.icode||''):'—'
const fmt=n=>n==null?'—':n.toFixed(2)
const node=(tag,text,cls)=>{
  const el=document.createElement(tag)
  if(text!=null)el.textContent=text
  if(cls)el.className=cls
  return el
}
const color={reference:'#067971',moving:'#bc5925'}
const heavy=a=>!['H','D','T'].includes(a.element)
const pageSize=50

export function openCorrespondence({docs,current,act,io,view}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  if(current()?.preview)throw Error('Apply or cancel the preview before comparing entries.')
  if(!document.getElementById('corStyles')){
    const css=node('link')
    css.rel='stylesheet'
    css.href=new URL('./correspondence.css',import.meta.url).href
    css.id='corStyles'
    document.head.append(css)
  }
  view?.release()
  const dialog=node('dialog')
  dialog.id='corDialog'
  dialog.setAttribute('aria-label','Compare corresponding sites')
  dialog.innerHTML=template
  document.body.append(dialog)
  const $=id=>dialog.querySelector('#cor'+id)
  const docFor=id=>docs.find(d=>d.entryId===id)
  const ref=()=>docFor($('Ref').value)
  const name=id=>{
    const d=docFor(id)
    return d?d.name+' · r'+d.cursor+' · '+id.slice(0,6):'Unavailable'
  }
  const report=(message,error=false)=>{
    $('Status').textContent=message
    $('Status').classList.toggle('corError',error)
  }
  const safe=handler=>async event=>{
    try{await handler(event)}catch(err){report(err.message,true)}
  }
  const button=(text,fn,cls)=>{
    const b=node('button',text,cls)
    b.onclick=safe(fn)
    return b
  }
  let result=null,worker=null,scene=null,snapshots=[],molecules=false,page=0,shown=[],focus=null,chosenAtom=null
  const fit=()=>result?.fits.find(f=>f.entryId===$('Moving').value)
  function stop(){
    worker?.terminate()
    worker=null
    $('Run').textContent='Find matches'
    $('Setup').removeAttribute('aria-busy')
  }
  function close(){
    stop()
    scene?.dispose()
    scene=null
    dialog.close()
    dialog.remove()
  }
  $('Close').onclick=close
  dialog.oncancel=e=>{e.preventDefault();close()}
  function reset(){
    stop()
    result=focus=chosenAtom=null
    $('Sequence').hidden=true
    $('Save').disabled=true
    $('Summary').replaceChildren()
    $('Moving').replaceChildren(new Option('No fit selected',''))
    $('Info').textContent='Choose the reference and comparison entries, then find matches.'
    $('List').replaceChildren()
    $('Pages').hidden=true
    $('Filter').replaceChildren()
    $('Key').textContent='Reference'
    report('Settings changed. Find matches to update the comparison.')
    overlay()
  }
  function setup(saved=null){
    const d=ref(),{model,options}=d
    const chosen=saved?new Set(reportIds(saved)):null
    $('Entries').replaceChildren()
    for(const other of docs){
      if(other===d)continue
      const row=node('label'),check=node('input')
      check.type='checkbox'
      check.value=other.entryId
      check.checked=chosen?chosen.has(other.entryId):!other.preview&&docs.length<=12
      check.disabled=!!other.preview
      check.onchange=reset
      row.append(check,node('span',name(other.entryId)+(other.preview?' · preview':'')))
      row.title=row.textContent
      $('Entries').append(row)
    }
    if(docs.length===1)$('Entries').append(node('small','Open another structure in a new tab first.'))
    const opt=saved?.options
    if(opt){
      $('Mode').value=opt.mode
      $('Tolerance').value=opt.tolerance
      $('Radius').value=opt.radius??6
    }
    const picked=opt?.selection?new Set(opt.selection):null
    const sites=picked?new Set([...picked].map(i=>model.atoms[i].ri)):
      new Set([...options.marked,options.selected])
    const atomOptions=[]
    for(const ri of sites){
      const r=model.residues[ri]
      if(!r||r.hetero)continue
      for(const i of r.atoms){
        const a=model.atoms[i]
        if(!heavy(a))continue
        const o=new Option(label(r)+' · '+a.name,i)
        o.selected=picked?picked.has(i):['N','CA','C','O'].includes(a.name)
        o.dataset.name=a.name
        atomOptions.push(o)
        if(atomOptions.length>12000)break
      }
      if(atomOptions.length>12000)break
    }
    $('Atoms').replaceChildren(...(atomOptions.length>12000?[]:atomOptions))
    $('Center').replaceChildren()
    if(model.residues.length<=35000){
      const centers=model.residues.map((r,i)=>new Option(label(r),i))
      $('Center').replaceChildren(...centers)
    }
    $('Center').value=opt?.center??Math.max(0,options.selected)
    how()
  }
  function how(){
    const mode=$('Mode').value
    $('Binding').hidden=mode!=='binding'
    $('Selected').hidden=mode!=='selected'
    $('Help').textContent=mode==='selected'&&!$('Atoms').length?
      'Mark protein residues with up to 12,000 heavy atoms in the reference, then reopen this tool.':explanation[mode]
  }
  $('Ref').replaceChildren(...docs.filter(d=>!d.preview).map(d=>new Option(name(d.entryId),d.entryId)))
  $('Ref').value=current().entryId
  $('Ref').onchange=()=>{setup();reset()}
  $('Mode').onchange=()=>{how();reset()}
  for(const k of ['Center','Radius','Atoms','Tolerance'])$(k).onchange=reset
  for(const k of ['Backbone','All'])$(k).onclick=()=>{
    for(const o of $('Atoms').options)o.selected=k==='All'||['N','CA','C','O'].includes(o.dataset.name)
    reset()
  }
  function unchanged(){
    if(snapshots.some(({d,model,cursor,id})=>docFor(id)!==d||d.preview||d.model!==model||d.cursor!==cursor))
      throw Error('A source entry changed. Run a new alignment.')
  }
  function compute(saved=null){
    const selected=saved?reportIds(saved).map(docFor):
      [ref(),...Array.from($('Entries').querySelectorAll('input:checked'),i=>docFor(i.value))]
    if(selected.some(d=>!d))throw Error('Missing source entry. Reopen the original workspace or projects first.')
    checkBudget(selected)
    const options={mode:$('Mode').value,tolerance:$('Tolerance').valueAsNumber,center:Number($('Center').value),
      radius:$('Radius').valueAsNumber,selection:Array.from($('Atoms').selectedOptions,o=>Number(o.value))}
    reset()
    snapshots=selected.map(d=>({d,model:d.model,id:d.entryId,cursor:d.cursor}))
    const w=worker=new Worker(new URL('./correspondence-worker.js',import.meta.url),{type:'module'})
    $('Setup').setAttribute('aria-busy','true')
    $('Run').textContent='Cancel alignment'
    report(saved?'Rechecking coordinates, fits and molecule counts…':'Finding related segments and fitting coordinates…')
    w.onerror=e=>{if(w===worker){stop();report(e.message||'Could not load the alignment worker.',true)}}
    w.onmessage=safe(({data})=>{
      if(w!==worker)return
      stop()
      if(data.error)throw Error(data.error)
      unchanged()
      result=data.result
      if(saved){
        $('Ref').value=result.referenceId
        setup(result)
      }
      const ranked=result.fits.slice().sort((a,b)=>b.fitCount-a.fitCount)
      $('Moving').replaceChildren(...ranked.map(f=>new Option((f.frame?'':'Excluded · ')+name(f.entryId),f.entryId)))
      $('Save').disabled=false
      selectTab(false)
      const count=result.consensus.eligible.length-1
      report((saved?'Verified report · ':'')+count+' of '+ranked.length+' entries aligned to '+ref().name+
        '. Select a row to inspect it or use a source link to open the original entry.')
    })
    w.postMessage({docs:selected.map(({model,entryId,cursor,name,source})=>({
      model:{residues:model.residues,atoms:model.atoms},entryId,cursor,name,source})),
      referenceId:ref().entryId,options,saved})
  }
  $('Run').onclick=safe(()=>{if(worker){stop();report('Alignment canceled.')}else compute()})
  $('Open').onclick=()=>$('File').click()
  $('File').onchange=safe(async()=>{
    const file=$('File').files[0]
    $('File').value=''
    if(!file)return
    if(file.size>48000000)throw Error('Choose a Designer alignment report up to 48 MB.')
    const data=JSON.parse(await file.text())
    if(dialog.open){reportIds(data);compute(data)}
  })
  $('Save').onclick=safe(async()=>{
    unchanged()
    const snapshot=result
    for(const entry of snapshot.entries){
      if(await fingerprint(docFor(entry.entryId).model)!==entry.sha256)
        throw Error('Source coordinates changed. Run a new alignment before saving.')
    }
    if(!dialog.open||snapshot!==result)return
    unchanged()
    const text=JSON.stringify(snapshot)
    if(new Blob([text]).size>48000000)throw Error('Report exceeds 48 MB. Compare fewer entries.')
    const saved=await io.write('json',ref().name+' alignment',text,null)
    if(saved&&snapshot===result)report('Saved '+saved.name+'. Reopen with the same workspace or project files.')
  })
  function source(id,s,i){
    if(!s)return node('span','—')
    const link=button(label(s),async()=>{
      const d=docFor(id),snapshot=result
      unchanged()
      const digest=await fingerprint(d.model)
      if(snapshot!==result||!dialog.open)return
      unchanged()
      if(digest!==result.entries.find(e=>e.entryId===id).sha256)throw Error('Source changed. Run a new alignment.')
      close()
      await act('tab',docs.indexOf(d))
      await act('select',s.ri)
      const opts={atom:i??-1}
      if(d.model.residues[s.ri].hetero)opts[/^(HOH|DOD|WAT|H2O)$/.test(s.name)?'water':'ligands']=true
      await act('options',opts)
      await act('focus')
    },'corSource')
    link.title='Open '+name(id)+' · '+label(s)+(i!=null?' · '+docFor(id).model.atoms[i].name:'')
    return link
  }
  function overlay(){
    if(!scene)return
    const base=ref().model,f=fit(),items=[]
    const selected=focus?.reference?.ri??-1
    if(f?.frame){
      const m=docFor(f.entryId).model
      const model={...m,atoms:m.atoms.map(a=>({...a,...projectPoint(f.frame,a)}))}
      const indices=model.residues.flatMap(r=>r.hetero?[]:r.atoms)
      items.push({model,indices,color:color.moving,style:'backbone'})
      if(focus?.moving)items.push({model,indices:model.residues[focus.moving.ri].atoms,color:'#db7d19',style:'sticks'})
    }
    if(focus?.items){
      // Keep actual source geometry for ligands, including any bonds. Cations
      // and water oxygens are spheres. Draw no inferred atoms at the centroid.
      for(const id of focus.members){
        const indices=focus.items.filter(x=>x.entryId===id).flatMap(x=>x.indices)
        const original=docFor(id).model
        const frame=result.fits.find(t=>t.entryId===id)?.frame
        const model={...original,atoms:original.atoms.slice()}
        if(frame)for(const i of indices){
          const a=model.atoms[i]
          model.atoms[i]={...a,...projectPoint(frame,a)}
        }
        items.push({model,indices,color:frame?color.moving:color.reference,style:focus.kind==='Ligand'?'sticks':'spheres'})
      }
    }else if(result?.options.mode==='binding'){
      const r=base.residues[result.options.center]
      items.push({model:base,indices:r.atoms,color:'#973472',style:r.atoms.length===1?'spheres':'sticks'})
    }
    scene.setModel(base,{style:'cartoon',ligands:false,water:false,selected,atom:chosenAtom?.reference?.index??-1,
      layers:{base:{color:color.reference},items}})
    if(focus?.center)scene.setCamera({...scene.getCamera(),distance:29,target:Object.values(focus.center)})
    else if(selected>=0)scene.focus(selected)
    else if(focus?.moving&&f?.frame){
      const p=items[0].model.atoms[items[0].model.residues[focus.moving.ri].atoms[0]]
      scene.setCamera({...scene.getCamera(),distance:29,target:[p.x,p.y,p.z]})
    }
    $('Key').replaceChildren(node('span','Reference','corTeal'))
    if(f?.frame)$('Key').append(node('span',focus?.items?'Aligned entries':'Moving','corOrange'))
    if(result?.options.mode==='binding'&&!focus?.items)$('Key').append(node('span','Site center','corPink'))
  }
  $('Fit').onclick=()=>{focus=chosenAtom=null;overlay()}
  function summary(){
    const f=fit()
    if(!f)return
    const s=$('Summary')
    s.replaceChildren()
    if(f.error)s.append(node('strong',f.error,'corError'))
    else s.append(node('strong',f.fitCount+' fitted atoms · RMSD '+fmt(f.rmsd)+' Å'))
    for(const r of f.regions)s.append(node('p',(r.reference||'–')+' → '+(r.moving||'–')+' · '+
      (r.identity==null?'—':Math.round(100*r.identity)+'% identity')+' · '+r.paired+'/'+r.referenceLength+
      ' sites · '+r.gaps+' gaps · '+r.ambiguous+' ambiguous · '+fmt(r.rmsd)+' Å'))
    for(const e of f.excluded){
      const p=node('p',e.reason+' · '+e.side+' · '+e.count+' sites ')
      p.append(source(e.side==='reference'?result.referenceId:f.entryId,e.first))
      s.append(p)
    }
  }
  function selectTab(kind){
    molecules=kind
    $('Matches').setAttribute('aria-pressed',!kind)
    $('Molecules').setAttribute('aria-pressed',kind)
    const values=kind?['Recurring','All sites','Water','Ion','Ligand','Ambiguous','Excluded']:['All sites','Fitted','Gaps','Substitutions','Ambiguous','Excluded']
    $('Filter').replaceChildren(...values.map(v=>new Option(v,v)))
    refresh()
  }
  function refresh(){
    if(!result)return
    unchanged()
    focus=chosenAtom=null
    page=0
    const f=fit(),filter=$('Filter').value,info=$('Info')
    if(molecules){
      const {groups,eligible,ineligible,rejected}=result.consensus
      const count=groups.filter(g=>g.support>1).length
      info.textContent=count+' recurring sites · '+eligible.length+' eligible entries · '+ineligible.length+' excluded · '+rejected.length+' unusable records'
      shown=filter==='Excluded'?rejected:groups.filter(g=>filter==='All sites'||filter===g.kind||
        filter==='Recurring'&&g.support>1||filter==='Ambiguous'&&g.ambiguous)
    }else{
      const rows=f.rows.flatMap(r=>r.atoms.length?r.atoms.map(atom=>({row:r,atom,reason:atom.reason||r.reason})):[{row:r,reason:r.reason}])
      shown=rows.filter(({row:r,reason})=>filter==='All sites'||filter==='Fitted'&&!reason&&f.frame||
        filter==='Gaps'&&(!r.reference||!r.moving)||filter==='Ambiguous'&&/Ambiguous|Duplicate/.test(reason)||
        filter==='Substitutions'&&r.reference&&r.moving&&r.reference.name!==r.moving.name||
        filter==='Excluded'&&(reason||!f.frame))
      info.textContent='Reference → moving · atom · distance after fitting'
    }
    summary()
    overlay()
    display()
  }
  function inspect(item,control,atom=null){
    focus=item
    chosenAtom=atom
    $('List').querySelector('.corActive')?.classList.remove('corActive')
    control.classList.add('corActive')
    $('Sequence').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.record===focus))
    overlay()
  }
  function atomRow({row:r,atom:a,reason}){
    const line=node('div',null,'corAtom')
    const entry=fit().entryId
    const show=button((a?a.name+' · ':'')+(reason||(a?.shift==null?'No fit':fmt(a.shift)+' Å')),()=>inspect(r,line,a),reason?'corReason':'corDistance')
    show.title='Inspect this site in the overlay'
    line.append(source(result.referenceId,r.reference,a?.reference?.index),source(entry,r.moving,a?.moving?.index),show)
    return line
  }
  function moleculeRow(g){
    const line=node('div',null,'corGroup')
    if(g.reason){
      line.append(source(g.entryId,g.site,g.indices[0]),node('small',name(g.entryId)+' · '+g.reason))
      return line
    }
    const title=g.kind+' · '+g.name+' · '+(g.ambiguous?'Ambiguous site':g.support+' of '+result.consensus.eligible.length+' entries')
    const head=button(title,()=>{
      const first=g.items.find(item=>item.entryId!==result.referenceId)
      if(first)$('Moving').value=first.entryId
      summary()
      inspect(g,line)
    },'corGroupHead')
    line.append(head,node('small','Center '+Object.values(g.center).map(fmt).join(', ')+' Å'))
    for(const x of g.items){
      const row=node('div',null,'row')
      row.append(source(x.entryId,x.site,x.indices[0]),node('span',name(x.entryId)))
      line.append(row)
    }
    if(g.ambiguous)line.append(node('small','The cluster spans more than the tolerance. Support withheld.','corError'))
    for(const id of g.missing)line.append(node('small','Missing here · '+name(id)+(g.noRecord.includes(id)?' · no usable '+g.name+' record':' · observed elsewhere')))
    return line
  }
  function display(){
    const start=page*pageSize,end=Math.min(start+pageSize,shown.length)
    const list=$('List'),slice=shown.slice(start,end),sequence=$('Sequence')
    list.replaceChildren(...slice.map(molecules?moleculeRow:atomRow))
    sequence.hidden=molecules||!slice.length
    sequence.replaceChildren()
    if(!sequence.hidden){
      const frame=node('div',null,'corTracks')
      const keys=node('div',null,'corTrackLabels')
      keys.append(node('span','Ref'),node('span','Fit'))
      frame.append(keys)
      const seen=new Set()
      for(const [i,{row,atom}] of slice.entries()){
        if(seen.has(row))continue
        seen.add(row)
        const {reference:a,moving:b}=row
        const cell=button('',()=>{
          const line=list.children[i]
          line.scrollIntoView({block:'nearest'})
          inspect(row,line,atom)
        })
        cell.record=row
        cell.append(node('span',a?.letter??'–'),node('span',b?.letter??'–'))
        cell.title=label(a)+' → '+label(b)+(row.reason?' · '+row.reason:'')
        cell.setAttribute('aria-label',cell.title)
        if(!a||!b||row.reason==='Ambiguous match')cell.className='corGap'
        else if(a.name!==b.name)cell.className='corDifferent'
        frame.append(cell)
      }
      sequence.append(frame)
      sequence.scrollLeft=0
    }
    list.scrollTop=0
    if(!shown.length)list.append(node('p',molecules?'No sites in this filter. Choose All sites to include individual observations.':'No matching rows in this filter. Review the chain summary.','corEmpty'))
    $('Pages').hidden=false
    $('Count').textContent=shown.length?(start+1)+'–'+end+' of '+shown.length:'0 rows'
    $('Prev').disabled=!page
    $('Next').disabled=end>=shown.length
  }
  $('Prev').onclick=()=>{page--;display()}
  $('Next').onclick=()=>{page++;display()}
  $('Matches').onclick=()=>selectTab(false)
  $('Molecules').onclick=()=>selectTab(true)
  $('Moving').onchange=refresh
  $('Filter').onchange=refresh
  dialog.showModal()
  try{
    setup()
    scene=new Viewport($('Canvas'),{pick:index=>{
      if(!result||molecules)return
      const ri=ref().model.atoms[index].ri
      const i=shown.findIndex(item=>item.row.reference?.ri===ri)
      if(i<0){report('That site is outside the displayed matches. Try the All sites filter.');return}
      page=Math.floor(i/pageSize)
      display()
      const line=$('List').children[i%pageSize]
      line.scrollIntoView({block:'nearest'})
      inspect(shown[i].row,line,shown[i].atom)
    }})
    if(docs.length>1&&docs.length<=12)compute()
    else{reset();report('Choose a reference and 1–11 other open entries.')}
  }catch(error){report(error.message,true)}
}
