import {peptideReview,peptideDefinitions,peptideCSV} from './peptide-review-model.js'

const make=(tag,...children)=>{const el=document.createElement(tag);el.append(...children);return el}
const box=(name,...content)=>{const el=make('div',...content);el.className=name;return el}
const line=(...content)=>box('prLine',...content)
const text=s=>make('p',s)
const small=s=>make('small',s)
const details=(title,...contents)=>make('details',make('summary',title),...contents)
const hint=s=>box('prHint',s)
const segment=g=>'Chain '+(g.chain||'–')+' · segment '+(g.segment+1)
function table(label,fields,rows){
  const t=make('table')
  t.setAttribute('aria-label',label)
  const head=t.createTHead().insertRow()
  for(const field of fields){const cell=make('th',field);cell.scope='col';head.append(cell)}
  const tbody=t.createTBody()
  for(const values of rows){
    const tr=tbody.insertRow()
    for(const item of values)tr.insertCell().append(item??'—')
  }
  return t
}
const modes={Topology:'Topology',Sites:'Residues',Links:'Connections',Definitions:'Definitions',Readiness:'Preparation'}
const size=50
export function openPeptideReview({doc,docs=[],current,act,save,visit,notify,campaign,io}){
  const model=doc.model,report=peptideReview(doc),defs=peptideDefinitions()
  const sites=new Map(report.sites.map(r=>[r.ri,r])),library=new Map(defs.map(d=>[d.code,d]))
  const extra=report.links.filter(l=>l.kind!=='Backbone'||l.issues.length)
  let mode='Topology',selected=doc.options.selected,page=0,filter='all',query='',special=true
  const hasSketch=doc.sketch?.[doc.properties?.['Scaffold reference SHA256']]&&doc.properties?.['Draft sequence']
  const sections=hasSketch?{...modes,SketchCompare:'Sketch comparison',...(io?{SketchMotion:'Simulated motion'}:{})}:modes
  let pendingCampaign=false
  let track=report.chains.find(g=>g.sites.includes(selected))||report.chains[0]
  let offset=Math.max(0,Math.floor((track?.sites.indexOf(selected)??0)/20)*20)
  let code=sites.get(selected)?.code||report.sites[0]?.code||'ALA'
  const dialog=make('dialog')
  dialog.id='peptideReview'
  dialog.setAttribute('aria-labelledby','prTitle')
  dialog.innerHTML='<div class="prBar"><h2 id="prTitle">Peptide chemistry review</h2><span id="prSource"></span>'+
    '<button id="prClose" class="outline">Done</button></div><nav id="prNav" aria-label="Review sections"></nav>'+
    '<div id="prBody" tabindex="0" role="region" aria-label="Peptide review"></div>'+
    '<div class="prBar"><span id="prStatus" role="status"></span><button id="prCSV">Residues CSV</button>'+
    '<button id="prExport">Export report</button><button id="prFormats" class="outline">Sequence formats…</button>'+
    '<button id="prEdit" class="primary">Edit chemistry…</button></div>'
  const get=k=>dialog.querySelector('#pr'+k),body=get('Body'),status=get('Status')
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dialog.open)status.textContent=e.message;else notify?.(e.message)}}
  const button=(title,fn)=>{const el=make('button',title);el.onclick=guard(fn);return el}
  const check=()=>{
    if(current()!==doc||model!==doc.model||doc.cursor!==report.revision||doc.preview)throw Error('The active revision changed. Reopen peptide review.')
  }
  const route=(key,payload)=>{check();dialog.close();return act(key,payload)}
  const locate=ids=>button('Locate in 3D',async()=>{
    check()
    dialog.close()
    if(ids.some(i=>model.residues[i]?.hetero))await act('options',{ligands:true})
    return visit(doc,ids)
  })
  const go=(next,find)=>{mode=next;page=0;draw();(find?get(find):body)?.focus({preventScroll:true})}
  function residueButton(r,title=r.site+' '+r.code){
    const b=button(title,()=>{selected=r.ri;code=r.code;query='';filter='all';go('Sites','Inspect')})
    b.title=r.code+' '+r.site+' · inspect this residue'
    b.setAttribute('aria-label',b.title)
    return b
  }
  function showDefinition(c){code=c;go('Definitions','Inspect')}
  function sequenceTrack(){
    const choices=make('select')
    choices.setAttribute('aria-label','Sequence to inspect')
    report.chains.forEach((g,i)=>choices.add(new Option(segment(g),i,false,g===track)))
    const panel=box('prTrack'),letters=box('prSequence'),range=small(''),prev=button('Previous 20',()=>{offset-=20;paint()}),
      next=button('Next 20',()=>{offset+=20;paint()})
    function paint(){
      const ids=track.sites.slice(offset,offset+20)
      range.textContent=(offset+1)+'–'+(offset+ids.length)+' of '+track.sites.length
      prev.disabled=offset===0
      next.disabled=offset+ids.length===track.sites.length
      letters.replaceChildren(...ids.map(ri=>{
        const r=sites.get(ri),letter=r.stereo==='D'?'D·'+r.letter:r.letter||r.code
        const b=residueButton(r)
        b.replaceChildren(make('strong',letter),small(String(r.number)+(r.icode||'')))
        b.classList.toggle('prModified',r.stereo==='D'||r.stereo==='Unknown')
        if(r.issues.length){b.classList.add('prFlagged');b.title+=' · '+r.issues.join(' · ')}
        b.setAttribute('aria-pressed',String(ri===selected))
        return b
      }))
    }
    choices.onchange=()=>{track=report.chains[Number(choices.value)];offset=0;paint()}
    panel.append(line(make('h3','Observed residues'),choices,range,prev,next),letters)
    paint()
    return panel
  }
  function definitions(){
    const def=library.get(code)
    const side=box('prDetails',make('h3',code+(def?' · '+def.stereo:' · Unassigned')))
    side.id='prInspect';side.tabIndex=-1
    const found=report.sites.filter(r=>r.code===code)
    const unknown=[...new Set(report.sites.map(r=>r.code).filter(c=>!library.has(c)))]
    const list=box('prLetters')
    for(const id of [...library.keys(),...unknown]){
      const b=button(id,()=>showDefinition(id))
      b.setAttribute('aria-pressed',String(id===code))
      b.title=library.get(id)?.stereo||'Component from this structure'
      list.append(b)
    }
    if(def){
      side.append(text('Parent '+(def.parent||'terminal group')+' · attachment atoms '+def.connections.join(', ')),
        make('h4','Heavy atoms'),make('code',def.atoms.join('  ')),make('h4','Connectivity'),
        make('code',def.bonds.map(p=>p.join('–')).join('  ')||'One atom'))
      if(def.optional)side.append(small('Optional free terminus · '+def.optional.join('–')))
      side.append(text(def.use),small(def.source+' · '+def.rights))
    }else side.append(hint('Unrecognized component. Only atom records from this model are available. Preserve the original source and verify the monomer definition and usage rights.'))
    if(found.length)side.append(make('h4',found.length+' in the active structure'),line(...found.slice(0,20).map(r=>residueButton(r,r.site))))
    if(found.length>20)side.append(button('List all '+code,()=>{filter='all';query=code;go('Sites')}))
    body.append(line(make('h3','Residue definitions'),small(report.library+' · 20 standard residues, 19 D forms and two caps')),
      box('prCols',box('prList',list,text('Select a code to review the template. These definitions describe atom names, handedness and connectivity. Bond orders, protonation, partial charges and force-field parameters require separate checks.')),side))
  }
  function provenance(){
    const p=doc.properties||{},key=p['Scaffold reference SHA256']
    const sketch=doc.sketch?.[key]
    if(!sketch||!p['Draft sequence'])return
    const parent=docs.find(d=>d.entryId===doc.layers?.entries?.[0]?.entryId)
    const orig=button('Save original sketch…',async()=>{
      const {serializeScaffold}=await import('./scaffold-model.js')
      check()
      if(await save('original-layout.psscaffold',serializeScaffold(sketch,key)))status.textContent='Saved the sketch in the reference coordinate frame.'
    })
    const follow=button('Show reference',async()=>{
      const {identity}=await import('./scaffold-model.js')
      const source=parent?.model
      if(!source||parent.preview||await identity(source)!==key||source!==parent.model)throw Error('Reopen the reference with the matching coordinates.')
      check();dialog.close()
      return visit(parent)
    })
    orig.id='prSketch';follow.id='prParent';follow.disabled=!parent
    const compare=button('Compare geometry',()=>go('SketchCompare'))
    compare.id='prGeometry'
    const launch=button('Add inspection to Campaigns',async()=>{
      if(pendingCampaign||!campaign)return
      check()
      pendingCampaign=true;launch.disabled=true
      try{
        if(await campaign()!==false&&dialog.open)dialog.close()
      }finally{
        pendingCampaign=false
        if(get('Campaign'))get('Campaign').disabled=false
      }
    })
    launch.id='prCampaign';launch.disabled=pendingCampaign;launch.hidden=!campaign
    body.append(box('prHint',line(make('h3','Easy-Scaffold draft'),compare,orig,follow,launch),
      text('Original layout '+p['Scaffold layout']+' · grid '+sketch.grid+' Å · required '+p['Required regions met']+
      ' · optional '+p['Optional regions met']+' · unmatched regions '+p['Unmatched regions']),
      small('These values describe the source layout. Edits to this peptide do not update them. Folding and binding are untested.')))
  }
  async function motion(){
    const pane=box('prMotion',small('Checking linked simulations…'))
    body.append(pane)
    try{
      const {mountSketchMotion}=await import('./sketch-motion-panel.js')
      if(!pane.isConnected||!dialog.open)return
      check()
      await mountSketchMotion({pane,io,doc,check,save,locate,route,button,table})
    }catch(e){pane.replaceChildren(hint(e.message))}
  }
  async function compareDraft(){
    const area=box('prCompare',text('Checking draft and reference coordinates…'))
    area.setAttribute('aria-live','polite')
    body.append(area)
    try{
      check()
      const {compareSketch}=await import('./sketch-comparison.js')
      const parent=docs.find(d=>d.entryId===doc.layers?.entries?.[0]?.entryId)
      const report=await compareSketch(doc,parent)
      if(!area.isConnected||!dialog.open)return
      check()
      const download=button('Save comparison…',async()=>{
        check()
        if(await save('sketch-comparison.json',JSON.stringify(report,null,2)))status.textContent='Saved geometry, region observations and assumptions.'
      })
      download.id='prCompareSave'
      const angle=v=>v==null?'—':v.toFixed(1)+'°'
      const dist=n=>n.toFixed(2)+' Å'
      const count=(r,excluded)=>excluded?(r.allAtoms?'Occupied · '+r.allAtoms:'Clear'):(r.count?r.count+' inside':'Empty')
      const nearest=ri=>sites.get(ri)
      area.replaceChildren(line(make('h3','Original peptide vs revision '+report.revision),download,...(io?[button('Simulated motion',()=>go('SketchMotion'))]:[])),
        small(report.limitations[0]+' The receptor supplies the frame and is excluded from peptide measurements.'),
        line(small(report.startVerified?'Starting coordinates verified.':'Earlier draft without a starting coordinate checksum.'),
          small(report.referenceMatched?'Reference coordinates verified.':'Reference missing or changed. Using the saved layout.')))
      if(!report.matched)area.append(hint('Residue positions or chain addresses changed. Only independent region counts are shown.'))
      else area.append(line(make('strong','Cα displacement · '+dist(report.rms)+' RMS'),
        small(report.sites.length+' matched positions · '+report.sites.filter(s=>s.start!==s.current).length+' substitutions')))
      area.append(make('h3','Region occupancy'),small(report.limitations[1]+' '+report.limitations[2]))
      area.append(box('prList',table('Original and current region occupancy',['Region','Original','Current','Nearest atom to center','Current view'],report.regions.map(r=>{
        const ids=r.current.sites.length?r.current.sites:[r.current.nearest]
        const site=nearest(r.current.nearest)
        const go=locate(ids)
        go.textContent=r.current.sites.length?'Locate occupied':'Locate nearest'
        const now=count(r.current,r.excluded)
        return [r.label,count(r.start,r.excluded),r.excluded&&r.current.allAtoms?box('prHint',now):now,
          box('prEnd',dist(r.start.distance)+' → '+dist(r.current.distance),small(site?site.site+' '+site.code:'')),go]
      }))))
      if(report.matched){
        area.append(make('h3','Flexibility clues from backbone angles and local packing'),small(report.limitations[3]),
          small('Absolute torsion changes use the shortest angular distance. A dash means the angle was unavailable. Select a residue to inspect its current coordinates.'))
        const local=box('prList')
        function showPage(){
          local.replaceChildren(table('Residue changes',['Position','Identity','Cα shift','Δφ','Δψ','Δω','Neighbors'],report.sites.slice(page*size,(page+1)*size).map(s=>{
            const site=sites.get(s.ri)
            return [site?residueButton(site,s.address):s.address,s.start===s.current?s.start:s.start+' → '+s.current,
              dist(s.shift),angle(s.phi),angle(s.psi),angle(s.omega),s.startContacts+' → '+s.currentContacts]
          })))
          pager(local,report.sites.length,showPage)
        }
        showPage()
        area.append(local)
      }
    }catch(e){area.replaceChildren(hint(e.message))}
  }
  function topology(){
    provenance()
    body.append(line(make('h3',report.title+' · revision '+report.revision),
      small(report.generated?'Builder coordinates · design draft':report.input.toUpperCase()+' coordinates · '+report.source)))
    body.append(text('Choose a chain end to inspect its atoms. Backbone topology describes the recorded C–N links. Disulfide bridges and side-chain crosslinks are listed separately.'))
    if(!report.chains.length)body.append(hint('No peptide chain was identified in the current model.'))
    const chains=report.chains
    if(chains.length){
      body.append(sequenceTrack())
      const start=page*size
      body.append(table('Peptide chains',['Chain','Residues','Backbone','N terminus','C terminus','D or unknown'],chains.slice(start,start+size).map(g=>{
        const a=sites.get(g.sites[0]),b=sites.get(g.sites.at(-1))
        const choose=button(segment(g),()=>{track=g;offset=0;filter='chain'+chains.indexOf(g);query='';selected=a.ri;go('Sites')})
        return [choose,g.residueCount,g.topology+(g.gaps.length?' · '+g.gaps.length+' breaks':''),box('prEnd',residueButton(a),small(g.nTerminus)),box('prEnd',residueButton(b),small(g.cTerminus)),g.modifications]
      })))
      pager(body,chains.length)
    }
    const modified=report.sites.filter(r=>r.stereo==='D'||r.cap||!library.has(r.code)||r.issues.length)
    const warnings=report.readiness.blocks
    body.append(box('prCols',box('prDetails',make('h3','Modifications & links'),
      button(modified.length+' modified or flagged residues',()=>{filter='modified';query='';go('Sites')}),
      button(extra.length+' crosslinks, caps or flagged edges',()=>go('Links')),
      ...report.changes.slice(-3).map(e=>small('r'+e.revision+' · '+e.summary))),
      box('prDetails',make('h3','Sequence & preparation'),
      text(warnings.length?'Plain sequence export blocked for this model. '+warnings[0]+'.':'The observed chain can be represented by standard residue letters.'),
      small('No simulation parameters or binding measurements are established here.'),
      button('Check preparation routes',()=>go('Readiness')))))
    if(report.changes.length>3)body.append(details('Chemistry edit history',...report.changes.map(e=>text('r'+e.revision+' · '+e.summary))))
    body.append(small('A free-looking end can also mark a missing segment. Confirm terminal chemistry with the deposited record.'))
  }
  function pager(container,n,again=draw){
    if(n<=size)return
    const prev=button('Previous',()=>{page--;again()}),next=button('Next',()=>{page++;again()})
    prev.disabled=!page;next.disabled=(page+1)*size>=n
    container.append(line(prev,small((page*size+1)+'–'+Math.min(n,(page+1)*size)+' of '+n),next))
  }
  function inspect(r){
    const side=box('prDetails',make('h3',r.site+' · '+r.code),text('Expected '+r.stereo+' · observed '+r.geometry),
      small('Heavy atoms in current coordinates'),make('code',r.atoms.join('  ')),
      line(locate([r.ri]),button('View definition',()=>showDefinition(r.code))))
    side.id='prInspect';side.tabIndex=-1
    if(r.issues.length)side.append(...r.issues.map(hint))
    const links=report.links.filter(l=>l.sites.includes(r.ri))
    if(links.length)side.append(make('h4','Inter-residue connections'),...links.slice(0,10).map(l=>small(l.from+' → '+l.to+' · '+l.distance.toFixed(2)+' Å')))
    side.append(small('Alpha-carbon geometry is checked in the N–Cα–C plane. Threonine and isoleucine also receive a side-chain check. Imported codes alone cannot establish stereochemistry.'))
    return side
  }
  function residues(){
    const choose=make('select'),search=make('input')
    search.type='search';search.id='prFind';search.placeholder='Name or site';search.value=query
    search.setAttribute('aria-label','Find a residue')
    choose.setAttribute('aria-label','Residue filter')
    for(const [id,name] of [['all','All residues'],['modified','Modified or flagged'],['issues','Checks only'],...report.chains.map((g,i)=>['chain'+i,segment(g)])])
      choose.add(new Option(name,id))
    choose.value=filter
    const list=box('prList'),side=box('prSide')
    const update=(choosePage=false)=>{
      const g=filter.startsWith('chain')?report.chains[Number(filter.slice(5))]:null
      const rows=report.sites.filter(r=>{
        if(filter==='modified'&&!r.issues.length&&!r.cap&&r.stereo!=='D')return false
        if(filter==='issues'&&!r.issues.length)return false
        if(g&&(g.chain!==r.chain||g.segment!==r.segment||r.cap))return false
        return (r.site+' '+r.code).toLowerCase().includes(query.trim().toLowerCase())
      })
      if(choosePage){
        const index=rows.findIndex(r=>r.ri===selected)
        if(index<0)selected=rows[0]?.ri??-1
        page=Math.max(0,Math.floor(index/size))
      }
      list.replaceChildren()
      if(!rows.length)list.append(text('No matching residues.'))
      else list.append(table('Residue geometry',['Residue','Expected','Observed','Check'],rows.slice(size*page,size*(page+1)).map(r=>{
        const b=button(r.site+' '+r.code,()=>{selected=r.ri;update();get('Inspect').focus({preventScroll:true})})
        b.setAttribute('aria-pressed',String(selected===r.ri))
        return [b,r.stereo,r.geometry,r.issues.length?hint(r.issues.length+' flags'):'—']
      })))
      pager(list,rows.length,()=>{selected=rows[page*size]?.ri??-1;update()})
      const r=sites.get(selected)
      side.replaceChildren(r&&rows.length?inspect(r):text('Select a residue to inspect.'))
      updateEdit()
    }
    choose.onchange=()=>{filter=choose.value;update(true)}
    search.oninput=()=>{query=search.value;update(true)}
    body.append(line(make('h3','Residue checks'),choose,search),box('prCols',list,side))
    update(true)
  }
  function connections(){
    const all=make('input')
    all.type='checkbox';all.checked=!special
    all.onchange=()=>{special=!all.checked;page=0;draw()}
    const rows=special?extra:report.links
    body.append(line(make('h3','Inter-residue connections'),make('label',all,' Include standard backbone links')),
      text('A model edge can come from a residue template, inferred backbone geometry or a source link. CONECT identifies explicit atom pairs. Check the source before assigning bond orders.'))
    const gaps=report.chains.flatMap(g=>g.gaps)
    if(gaps.length)body.append(details(gaps.length+' missing backbone links',...gaps.slice(0,100).map(ids=>line(
      text(ids.map(i=>sites.get(i).site).join(' → ')),locate(ids))),...(gaps.length>100?[small('First 100 shown. Export the report for all breaks.')]:[])))
    const geometry=l=>{
      const g=l.geometry
      if(!g)return l.issues.join(' · ')||'—'
      const angle=n=>n.toFixed(1)+'°'
      return details(l.issues.length?'Check geometry':'Within editor limits',
        text('Angles '+g.angles.map(angle).join(', ')),
        small(g.twist!=null?'Absolute torsion '+angle(g.twist):'Absolute ω '+angle(g.omega)+' · plane '+angle(g.plane)),
        ...l.issues.map(hint))
    }
    if(!rows.length)body.append(text('No connections in this filter.'))
    else body.append(table('Links',['Class','From','To','Distance','Source','Check','Structure'],rows.slice(size*page,size*(page+1))
      .map(l=>[l.kind,l.from,l.to,l.distance.toFixed(2)+' Å',l.evidence,geometry(l),locate(l.sites)])))
    pager(body,rows.length)
  }
  function readiness(){
    const {blocks,sequence,preparation:p}=report.readiness
    const reasons=blocks.length?blocks.map(s=>make('li',s)):[]
    const copy=button('Export observed sequence',async()=>{
      check()
      if(!sequence)throw Error('Resolve the review flags before converting this model.')
      if(await save('peptide-sequence.txt','>Observed_chain_revision_'+report.revision+'\n'+sequence.match(/.{1,70}/g).join('\n')+'\n'))status.textContent='Saved the observed sequence.'
    })
    copy.id='prSequence';copy.disabled=!sequence
    const section=box('prDetails',make('h3','Plain sequence · '+(sequence?'Available':'Blocked')),
      text('Includes observed residues only. Coordinates, protonation and annotations stay in the original project.'),
      sequence?make('code',sequence):make('ul',...reasons),line(copy))
    const prep=box('prDetails',make('h3','Simulation parameters · unverified'),
      text('This review checks the current graph. Preparation must verify that every intended residue and link survives export and has a supported template.'))
    if(p.error)prep.append(hint(p.error))
    else{
      prep.append(make('h4','Single-chain preview · '+(p.chain||'automatic')),
        text(Object.entries(p.single).filter(([,n])=>n).map(([key,n])=>key+' '+n).join(' · ')),
        small('Counts are estimated from the PDB export. Automatic preparation can replace D residues, remove caps or lose ring closures.'),
        make('h4','Intact complex preview'),
        p.complexIssues.length?details(p.complexIssues.length+' concerns',...p.complexIssues.slice(0,40).map(text),...(p.complexIssues.length>40?[small('First 40 shown. Export the report for all concerns.')]:[])):small('No issues detected by the component filter.'))
    }
    prep.append(button('Inspect structure',()=>route('inspectStructure')))
    body.append(box('prCols',section,prep))
    if(report.warnings.length)body.append(details('Source warnings',...report.warnings.map(text)))
  }
  function updateEdit(){
    const r=sites.get(selected)
    if(r&&r.polymer&&mode==='Sites'){
      track=report.chains.find(g=>g.chain===r.chain&&g.segment===r.segment)
      offset=Math.floor(r.position/20)*20
    }
    get('Edit').disabled=!r||r.hetero||!['L','Achiral'].includes(r.stereo)||!!r.issues.length
    get('Edit').title=get('Edit').disabled?'Select a complete, standard L residue or glycine in Residues.':'Open chemistry edits for '+r.site+' '+r.code
    status.textContent=(r?r.site+' '+r.code+' · ':'')+report.sites.length+' sites · '+report.links.length+' inter-residue links'
  }
  function draw(){
    body.replaceChildren()
    for(const key of Object.keys(sections))get(key).setAttribute('aria-pressed',String(key===mode))
    ;({Topology:topology,Sites:residues,Links:connections,Definitions:definitions,Readiness:readiness,SketchCompare:compareDraft,SketchMotion:motion})[mode]()
    updateEdit()
    body.scrollTop=0
  }
  for(const [id,title] of Object.entries(sections)){
    const b=button(title,()=>go(id))
    b.id='pr'+id
    get('Nav').append(b)
  }
  get('Source').textContent=report.title+' · r'+report.revision
  get('CSV').onclick=guard(async()=>{check();if(await save('peptide-residues.csv',peptideCSV(report)))status.textContent='Saved the residue table.'})
  get('Export').onclick=guard(async()=>{
    check()
    if(!confirm('The report contains residue identities, sequence, site addresses, source and entry name. Save a local JSON copy?'))return
    if(await save('peptide-review.json',JSON.stringify({...report,definitions:defs},null,2)))status.textContent='Saved the chemistry report.'
  })
  get('Formats').onclick=guard(()=>route('peptideFormats'))
  get('Edit').onclick=guard(async()=>{
    check()
    dialog.close()
    await act('select',selected)
    check()
    return act('peptideTools')
  })
  get('Close').onclick=()=>dialog.close()
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  draw()
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}
