import {Viewport} from './viewport.js'
import {change,goTo} from './project.js'
import {Vector3} from './node_modules/three/build/three.module.js'
import {sourceMetadata,principalCamera,siteLabel,hydrogenContacts,neighborCopies,preparationPreview,alternatives,stateSites} from './inspection-model.js'

const markup=`
<header>
  <h2>Structure review</h2>
  <button id="irInspect">Inspection</button><button id="irPrepare">Preparation</button>
  <span id="irSource" class="flex"></span><button id="irClose" class="outline">Done</button>
</header>
<div class="irBody">
  <div class="irScene">
    <div class="irBar">
      <button id="irFit">Fit</button><button id="irFocus">Focus</button>
      <button id="irAxes" title="Align occupied heavy atoms in this preview by principal axes">Principal axes</button>
      <button id="irRock" aria-pressed="false">Rock</button>
      <select id="irStyle" aria-label="Representation"><option value="cartoon">Cartoon</option><option value="tube">B-factor tubes</option><option value="sticks">Sticks</option><option value="spheres">Spheres</option></select>
      <select id="irLabel" aria-label="Metadata label"><option value="site">Residue</option><option value="atom">Atom &amp; serial</option><option value="b">B factor</option><option value="occ">Occupancy</option><option value="off">No label</option></select>
    </div>
    <div id="irCanvas"><div id="irLegend"></div><div id="irHover"></div></div>
    <div class="irBar">
      <small class="flex" id="irHint"></small>
      <select id="irPixels" aria-label="PNG long edge"><option>2048</option><option>3072</option><option>4096</option></select>
      <button class="outline" id="irPng">Save PNG</button>
    </div>
  </div>
  <div class="irPanel">
    <div class="irSection">
      <h4>Review site</h4>
      <div class="row"><select class="flex" aria-label="Review residue" id="irSite"></select><button id="irSend" class="outline">Select in entry</button></div>
      <small id="irAtom"></small>
    </div>
    <div id="irAnalysis">
      <div class="irSection">
        <label>Contacts<select id="irMode" class="flex"><option value="polar">Hydrogen bonds</option><option value="crystal">Crystal mates</option><option value="assembly">Assembly contacts</option></select></label>
        <div id="irPolar">
          <div class="row"><label>D–A ≤ <input type="number" id="irDistance" min="2" max="5" step="0.1" value="3.5"> Å</label><label>D–H–A ≥ <input type="number" id="irAngle" min="0" max="180" value="120">°</label></div>
          <label>Partner<select id="irGroup" class="flex"><option value="all">All supported groups</option><option value="backbone">Backbone</option><option value="side">Side chain</option><option value="water">Water</option></select></label>
          <div class="row"><label><input type="checkbox" id="irExplicit">Require H angle</label><label><input type="checkbox" id="irCross">Other chains</label></div>
        </div>
        <div id="irMates"><label>Heavy atoms within <input type="number" id="irRadius" min="2" max="12" value="5" step=".5"> Å</label></div>
        <small id="irMethod"></small>
      </div>
      <div class="irSection">
        <h4 id="irCount"></h4><div id="irRows"></div><small id="irNotes"></small>
      </div>
    </div>
    <div id="irPlan">
      <div class="irSection">
        <h4>Changes on a new copy</h4>
        <label>Scope<select class="flex" id="irScope"><option value="all">Entire entry</option><option value="site">Review site only</option><option value="selected">Original selection</option></select></label>
        <div class="row"><label><input id="irWaters" type="checkbox">Remove waters</label><label><input id="irH" type="checkbox">Strip H / D / T</label></div>
        <label>Ligand bond<select class="flex" id="irBond"></select></label>
        <label id="irOrderRow">CONECT order<select id="irOrder" class="flex"><option value="1">Single</option><option value="2">Double</option><option value="3">Triple</option><option value="0">Remove record</option></select></label>
        <small id="irBondHelp"></small>
        <div class="row"><button id="irBefore">Source</button><button id="irAfter">Preview copy</button></div>
        <div id="irDelta"></div>
      </div>
      <div class="irSection">
        <h4>Protonation &amp; tautomer proposals</h4>
        <select aria-label="Ionizable side chain" id="irIon"></select>
        <select aria-label="Proposed protonation or tautomer" id="irState"></select>
        <small id="irProposal"></small>
        <label>Refinement<select class="flex" id="irRefine"><option>Unresolved</option><option>Review restrained minimization</option><option>Keep coordinates</option></select></label>
        <small>Record decisions for external review. No pKₐ prediction, charge assignment, hydrogen placement or minimization runs here.</small>
      </div>
      <div class="irSection">
        <h4>Before submission</h4><div id="irFlags"></div><small id="irChain"></small>
        <small>Estimates use exported PDB records. The JSON report lists each component and proposal. No task is submitted.</small>
      </div>
    </div>
  </div>
</div>
<div class="irFoot"><span class="flex" role="status" id="irStatus"></span><button class="outline" id="irReport">Save report</button><button class="primary" id="irCopy">Open undoable copy</button></div>`

const option=(label,value)=>new Option(label,String(value))
const fmt=x=>x===null?'missing':x.toFixed(2)
const point=a=>new Vector3(a.x,a.y,a.z)

export function createInspection({current,act,view,io,add,makeProject}){
  let active=null
  function update(){
    if(active&&active.changed())active.close()
  }
  function open(tab){
    if(active)return
    const doc=current(), model=doc.model, revision=doc.cursor
    if(doc.preview)throw Error('Apply or cancel the mutation preview first.')
    view?.release()
    const dialog=document.createElement('dialog')
    dialog.id='inspectionDialog'
    dialog.setAttribute('aria-label','Structure review')
    dialog.innerHTML=markup
    const el=k=>dialog.querySelector('#ir'+k),val=k=>el(k).value,num=k=>+val(k),checked=k=>el(k).checked
    const text=(k,t)=>el(k).textContent=t
    const press=(k,v)=>el(k).setAttribute('aria-pressed',String(v))
    const hide=(k,v)=>el(k).hidden=v
    const changed=()=>current()!==doc||doc.cursor!==revision||doc.model!==model||!!doc.preview
    const {residues,atoms}=model, metadata=sourceMetadata(doc), ions=stateSites(model)
    const index=new Map(atoms.map((a,i)=>[a.serial,i]))
    const selected=doc.options.marked.length?doc.options.marked:[doc.options.selected].filter(i=>residues[i])
    const choices=new Map()
    const previous=doc.history[revision-1]
    if(previous?.action==='preparation'&&doc.reference){
      const bySerial=new Map(atoms.map(a=>[a.serial,a.ri]))
      for(const {ri,state} of previous.choices){
        const prior=doc.reference.residues[ri]
        const next=prior.atoms.map(i=>bySerial.get(doc.reference.atoms[i].serial)).find(i=>i!=null)
        if(next!=null)choices.set(next,state)
      }
      el('Refine').value=previous.refinement
    }
    let site=Math.max(0,doc.options.selected),atom=doc.options.atom,preview=true
    let scene,frame=0,report,params,copy,contact=-1
    const label=i=>siteLabel(residues[i])+' · #'+(i+1)
    const atomText=i=>siteLabel(residues[atoms[i].ri])+' '+atoms[i].name+(atoms[i].altloc?' / '+atoms[i].altloc:'')
    function status(message,error=false){
      text('Status',message)
      el('Status').classList.toggle('irAlert',error)
    }
    function guard(fn){
      return async(...args)=>{
        try{
          if(changed())return close()
          await fn(...args)
        }catch(e){status(e.message,true)}
      }
    }
    function stop(){
      cancelAnimationFrame(frame);frame=0
      press('Rock',false)
    }
    function close(){
      if(active?.close!==close)return
      active=null
      stop()
      scene?.dispose()
      dialog.close()
      dialog.remove()
    }
    function siteChange(i,chosen=-1){
      site=i;atom=chosen;contact=-1
      el('Site').value=i
      if(ions.includes(i)){el('Ion').value=i;stateOptions()}
      refresh()
    }
    function stateOptions(){
      const ri=num('Ion'),r=residues[ri]
      if(!ions.length){
        el('Ion').replaceChildren(option('No supported side chains',''))
        el('Ion').disabled=true
        hide('State',true);return
      }
      el('State').replaceChildren(option('Unresolved',''),...Object.keys(alternatives[r.name]).map(k=>option(k,k)))
      el('State').value=choices.get(ri)||''
    }
    function plan(){
      const scope=val('Scope')==='site'?[site]:val('Scope')==='selected'?selected:null
      const [from,to]=val('Bond').split(',').map(Number)
      params={scope,removeWaters:checked('Waters'),stripH:checked('H'),refinement:val('Refine'),
        bond:val('Bond')?{from,to,order:num('Order')}:null,choices:Array.from(choices,([ri,state])=>({ri,state}))}
      hide('OrderRow',!params.bond)
      const result=preparationPreview(doc,params)
      report=result.report;copy=result.next
      const {atomsBefore,atomsAfter,watersRemoved,hydrogensRemovedOutsideDroppedWaters:hs,bondChange,scheduler}=report
      text('Delta',atomsBefore+' → '+atomsAfter+' atoms · '+watersRemoved+' waters removed · '+hs+' other H / D / T removed'+
        (bondChange?' · bond '+bondChange.prior+' → '+bondChange.order:''))
      const ion=report.sideChainProposals.find(s=>s.ri===num('Ion'))
      text('Proposal',ion?.state?'Proposed side-chain H sites · '+(ion.proposedProtonSites.join(', ')||'none'):'Unresolved choices remain in the report.')
      const flags=[...report.issues,...report.unresolved,...(scheduler?.intactComplexIssues||[]).map(s=>'Intact complex · '+s)]
      el('Flags').replaceChildren(...flags.slice(0,8).map(s=>{
        const p=document.createElement('p');p.textContent=s;return p
      }))
      if(flags.length>8)el('Flags').append((flags.length-8)+' more in report')
      text('Chain',scheduler?'Single chain · '+(scheduler.automaticChain??'unavailable')+' · '+scheduler.chainTotals.Drop+' components excluded. Inspection excludes '+scheduler.inspectionExcludedAtoms+' atoms.':'')
      status(flags.length?flags.length+' items to review before submission. '+flags[0]:'Review the proposed copy before using Scheduler.',!!flags.length)
      el('Copy').disabled=false
      press('After',preview);press('Before',!preview)
    }
    function contacts(){
      const mode=val('Mode'),polar=mode==='polar',crystal=mode==='crystal'
      hide('Polar',!polar);hide('Mates',polar)
      const filters=polar?{cutoff:num('Distance'),minAngle:num('Angle'),explicit:checked('Explicit'),crossChain:checked('Cross'),group:val('Group')}:{radius:num('Radius')}
      const {rows,warnings}=polar?{rows:hydrogenContacts(model,site,filters),warnings:[]}:neighborCopies(model,metadata,site,mode,filters.radius)
      text('Method',polar?'Standard amino acid and water N/O pairs in the input. Angles use bonded H/D/T only. Missing angles indicate proximity candidates. Protonation is unverified.':
        crystal?'Packing contacts only · operator and cell translation [a,b,c]. Violet mates stay out of the biological assembly and exported coordinates.':
        'PDB REMARK 350 chain sets and BIOMT operators. Identity contacts include other chains only. No lattice translations.')
      text('Count',rows.length+(polar?' candidate pairs':' contacting residues'))
      text('Notes',warnings.join(' ')+(rows.length>100?' First 100 shown. Save the report for all contacts.':''))
      el('Rows').replaceChildren(...rows.slice(0,100).map((row,i)=>{
        const button=document.createElement('button')
        const name=document.createElement('span'),value=document.createElement('strong'),info=document.createElement('small')
        name.textContent=atomText(row.j)
        value.textContent=row.distance.toFixed(2)+' Å'
        info.textContent=polar?atoms[row.i].name+(row.donor===row.i?' → ':' ← ')+atoms[row.j].name+' · '+
          (row.angle==null?'angle missing':row.angle.toFixed(1)+'° via '+atoms[row.h].name):row.label+' · '+atoms[row.i].name
        button.append(name,value,info)
        button.setAttribute('aria-pressed',String(i===contact))
        button.onclick=()=>{contact=i;refresh();scene.focus(site);el('Rows').children[i]?.focus()}
        return button
      }))
      const identity=i=>{
        const a=atoms[i],{chain,number,icode,name,segment}=residues[a.ri]
        return {chain,number,icode,name,segment,atom:a.name,serial:a.serial,altloc:a.altloc}
      }
      report={format:'designer-inspection',version:1,source:{name:doc.name,entryId:doc.entryId,revision},mode,filters,
        site:identity(atom),bfactor:metadata.factors[atom],occupancy:metadata.occupancies[atom],method:el('Method').textContent,warnings,
        rows:rows.map(row=>({site:identity(row.i),partner:identity(row.j),distance_A:row.distance,...(polar?
          {donor:identity(row.donor),hydrogen:row.h==null?null:identity(row.h),angle_deg:row.angle}:
          {operation:row.label,rotationColumns:row.matrix.toArray(),translation_A:row.offset.toArray()})}))}
      status(warnings[0]||(mode==='polar'?'Choose a contact to focus its atom pair.':rows.length?'Select a row to inspect the labeled neighbor.':'No matching contacts within this radius.'),!!warnings.length)
      return contact>=0&&rows[contact]?[rows[contact]]:rows.slice(0,100)
    }
    function draw(rows){
      const preparing=tab==='prepare'
      const m=preparing&&preview?copy:model
      const style=val('Style'),tube=style==='tube'
      const scale=tube&&metadata.tube
      const mapped=m===model?null:m.atoms.map(a=>index.get(a.serial))
      const remap=arr=>mapped?mapped.map(i=>arr[i]):arr
      const id=m===model?atom:m.atoms.findIndex(a=>a.serial===atoms[atom].serial)
      const chosen=m.atoms[id]?.ri??-1
      const labels=[],items=[],lines=[]
      const field=val('Label')
      const extra=field==='atom'?' #'+atoms[atom].serial:field==='b'?' B '+fmt(metadata.factors[atom]):field==='occ'?' occ '+fmt(metadata.occupancies[atom]):''
      if(field!=='off'&&id>=0)labels.push({points:[m.atoms[id]],text:(field==='site'?siteLabel(residues[site]):atomText(atom))+extra,color:'#ff9c32'})
      const local=new Set()
      for(const row of rows){
        const a=atoms[row.i], b=atoms[row.j],mate=row.matrix&&!row.original
        const target=mate?point(b).applyMatrix3(row.matrix).add(row.offset):b
        lines.push({a,b:target,polar:row.angle!=null})
        if(!mate){
          for(const i of residues[row.ri].atoms)local.add(i)
        }else{
          const ids=residues[row.ri].atoms,positions=new Map(ids.map((n,i)=>[n,i]))
          const transformed={atoms:ids.map(i=>point(atoms[i]).applyMatrix3(row.matrix).add(row.offset)),
            bonds:model.bonds.filter(([i,j])=>positions.has(i)&&positions.has(j)).map(([i,j])=>[positions.get(i),positions.get(j)])}
          items.push({model:transformed,indices:ids.map((_,i)=>i),color:val('Mode')==='crystal'?'#8b52ba':'#3376a3',style:'sticks',label:contact>=0,name:row.label})
        }
      }
      if(local.size)items.push({indices:[...local],style:'sticks',color:'#178784'})
      if(preparing&&!preview&&report.removedAtoms.length)items.push({indices:report.removedAtoms.map(a=>index.get(a.serial)),style:'spheres',color:'#c34a73'})
      const camera=scene.model&&scene.getCamera(),roll=scene.roll
      scene.setModel(m,{selected:chosen,atom:id,style:tube?'backbone':style,water:preparing||val('Group')==='water',
        tubeScale:scale?{colors:remap(scale.colors),radii:remap(scale.radii)}:null,layers:{items,labels}})
      scene.dockOverlay({lines})
      if(camera){scene.roll=roll;scene.setCamera(camera)}
      text('Legend',scale?'Cα B · '+scale.low.toFixed(1)+' – '+scale.high.toFixed(1)+' Å² · gray = missing':'')
      hide('Legend',!scale)
      text('Hint',preparing?(preview?'Copy preview · retained coordinates unchanged':'Source · removed atoms in pink'):
        'Pick a site in 3D · double-click to focus')
    }
    function refresh(){
      if(changed())return close()
      report=copy=params=null
      el('Copy').disabled=el('Report').disabled=true
      const preparing=tab==='prepare'
      press('Inspect',!preparing);press('Prepare',preparing)
      hide('Analysis',preparing);hide('Plan',!preparing);hide('Copy',!preparing)
      el('Site').value=site
      if(atoms[atom]?.ri!==site)atom=residues[site].atoms.find(i=>atoms[i].name==='CA')??residues[site].atoms[0]
      text('Atom',atoms[atom].name+' #'+atoms[atom].serial+' · source B '+fmt(metadata.factors[atom])+' Å² · occupancy '+fmt(metadata.occupancies[atom]))
      try{
        if(preparing)plan()
        draw(preparing?[]:contacts())
        el('Report').disabled=false
      }catch(e){
        status(e.message,true)
        text('Delta','Preview unavailable')
        el('Rows').replaceChildren()
        text('Count','Review input')
        el('Copy').disabled=true
        hide('Canvas',true)
        return
      }
      hide('Canvas',false)
    }
    el('Site').replaceChildren(...residues.map((_,i)=>option(label(i),i)))
    el('Ion').replaceChildren(...ions.map(i=>option(label(i),i)))
    if(ions.includes(site))el('Ion').value=site
    stateOptions()
    const pairs=new Map()
    for(const [a,b] of model.conect){
      const i=index.get(a),j=index.get(b)
      if(!atoms[i]||!atoms[j]||atoms[i].ri!==atoms[j].ri||!residues[atoms[i].ri].hetero)continue
      const key=[Math.min(a,b),Math.max(a,b)].join(',')
      pairs.set(key,option(atomText(i)+'–'+atoms[j].name+' #'+a+' / '+b,key))
    }
    el('Bond').replaceChildren(option('Keep existing records',''),...pairs.values())
    el('Bond').disabled=!pairs.size
    text('BondHelp',pairs.size?'Only existing intra-ligand CONECT records can be revised. Verify orders independently.':'No intra-ligand CONECT pairs. Display edges do not establish bond order.')
    el('Style').querySelector('[value=tube]').disabled=!metadata.tube
    if(!metadata.tube)el('Style').querySelector('[value=tube]').textContent='B factors missing'
    text('Source',doc.name+' · r'+revision)
    el('Close').onclick=close
    dialog.oncancel=e=>{e.preventDefault();close()}
    el('Inspect').onclick=()=>{tab='inspect';refresh()}
    el('Prepare').onclick=()=>{tab='prepare';refresh()}
    el('Fit').onclick=()=>scene.fit()
    el('Focus').onclick=()=>scene.focus()
    el('Axes').onclick=guard(()=>{
      const camera=principalCamera(scene.model.atoms.filter(a=>scene.visible[a.ri]),scene.camera.aspect)
      scene.roll=camera.roll
      scene.setCamera(camera)
      status('Principal axes · occupied visible heavy atoms of this entry, equally weighted.')
    })
    el('Rock').onclick=()=>{
      if(frame)return stop()
      let prior=0
      const start=performance.now()
      const tick=now=>{
        const angle=.26*Math.sin((now-start)/760)
        scene.yaw+=angle-prior;prior=angle;scene.autoFit=false
        scene.reposition();scene.request()
        frame=requestAnimationFrame(tick)
      }
      press('Rock',true);frame=requestAnimationFrame(tick)
    }
    el('Before').onclick=()=>{preview=false;refresh()}
    el('After').onclick=()=>{preview=true;refresh()}
    dialog.onchange=e=>{
      if(e.target===el('Pixels'))return
      if(e.target===el('Site'))return siteChange(num('Site'))
      if(e.target===el('Ion'))return siteChange(num('Ion'))
      if(e.target===el('State')){
        if(val('State'))choices.set(num('Ion'),val('State'))
        else choices.delete(num('Ion'))
      }
      contact=-1;refresh()
    }
    // Programmatic change events in proof and assistive clients need not bubble.
    for(const node of dialog.querySelectorAll('input,select'))node.onchange=e=>{e.stopPropagation();dialog.onchange(e)}
    el('Send').onclick=guard(()=>{close();return act('select',site)})
    el('Copy').onclick=guard(()=>{
      if(!params||!copy)throw Error('Review a valid preview first.')
      const draft=makeProject(structuredClone(doc.input),{name:doc.name.slice(0,70)+' · Preparation',example:doc.example,
        description:'Preparation review only · choices in history and JSON report',source:'Copy of '+doc.name+' · r'+revision,
        properties:{'Preparation source':doc.entryId,'Source revision':revision,'Preparation review':'Check unresolved proposals before submission'}})
      draft.history=structuredClone(doc.history.slice(0,revision))
      goTo(draft,revision)
      draft.options.selected=site
      draft.options.marked=[]
      change(draft,{action:'preparation',...params,summary:'Preparation · '+report.removedAtoms.length+' atoms removed · '+choices.size+' state proposals'})
      draft.dirty=true;draft.saved=-1
      close()
      add(draft)
    })
    const save=async(kind,data)=>{
      const result=await io.write(kind,doc.name+' '+(tab==='prepare'?'preparation':'inspection')+' r'+revision,data,null)
      if(result)status('Saved '+result.name)
    }
    el('Report').onclick=guard(()=>save('json',JSON.stringify(report,null,2)))
    el('Png').onclick=guard(()=>save('png',scene.snapshot(num('Pixels'))))
    document.body.append(dialog)
    active={changed,close}
    try{
      dialog.showModal()
      scene=new Viewport(el('Canvas'),{pick:i=>{
        const n=index.get(scene.model.atoms[i].serial)
        siteChange(atoms[n].ri,n)
      },hover:i=>{
        const a=scene?.model?.atoms[i]
        text('Hover',a?atomText(index.get(a.serial))+' #'+a.serial:'')
      }})
      refresh()
    }catch(e){close();throw e}
  }
  return {open,update}
}
