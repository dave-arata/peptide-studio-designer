import {openVault} from './antibody-vault.js'
import {defineRegions,schemeNames} from './antibody-regions.js'
import {Viewport} from './viewport.js'

const roles=['heavy','light']
const roleName=k=>k==='heavy'?'Heavy':'Light'
const missing='—'
const pct=v=>Number.isFinite(v)?(100*v).toFixed(1)+'%':missing
const ang=v=>Number.isFinite(v)?v.toFixed(2):missing
const span=(a,b)=>a&&b?a+'–'+b:missing
const date=s=>s?new Date(s.length===10?s+'T00:00:00':s).toLocaleDateString():missing
const shown=x=>x==null||x===''?missing:String(x)
const number=i=>Number.isInteger(i)&&i>=0
const tabs={Compare:'Chain comparison',Human:'Human references',Library:'Structures',Loops:'CDR clusters',Saved:'Saved comparisons'}
const node=(tag,text='',cls='')=>{
  const el=document.createElement(tag)
  el.textContent=text
  if(cls)el.className=cls
  return el
}
const button=(label,fn,cls='')=>{
  const el=node('button',label,cls)
  el.type='button'
  el.onclick=fn
  return el
}
function options(el,rows,selected){
  el.replaceChildren(...rows.map(([id,label])=>new Option(label,id)))
  if(rows.some(([id])=>id===selected))el.value=selected
  el.title=el.selectedOptions[0]?.text||''
}
function labelled(label,el){
  const group=node('label',label)
  group.append(el)
  return group
}
function info(items){
  const list=node('dl')
  for(const [label,value] of items)list.append(node('dt',label),node('dd',shown(value)))
  return list
}
function table(host,headers,items,format,select,empty,focusRow=-1){
  const grid=node('table')
  const head=grid.createTHead().insertRow()
  for(const text of headers)head.append(node('th',text))
  const body=grid.createTBody()
  const activate=(i,focus=false)=>{
    const row=body.rows[i]
    if(!row)return
    body.querySelector('[aria-current]')?.removeAttribute('aria-current')
    row.setAttribute('aria-current','true')
    if(focus)row.querySelector('button').focus()
    select(items[i],i)
  }
  items.forEach((item,i)=>{
    const tr=body.insertRow()
    for(const [j,s] of format(item,i).entries()){
      const td=tr.insertCell()
      if(!j&&select)td.append(button(shown(s),null))
      else if(s instanceof Node)td.append(s)
      else td.textContent=shown(s)
      if(typeof s==='string')td.title=s
    }
    if(select){
      tr.onclick=()=>activate(i)
      tr.onkeydown=e=>{
        const move={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:items.length-1}[e.key]
        if(move!=null){e.preventDefault();activate(move,true)}
      }
    }
  })
  host.replaceChildren(grid)
  if(!items.length)host.append(node('p',empty,'abEmpty'))
  if(focusRow>=0&&select)activate(focusRow)
}
const html=`
<header>
  <h2 id="abTitle">Antibody library</h2>
  <label class="abVersion">Version<select id="abVersion"></select></label>
  <button id="abSave" class="primary" disabled>Save comparison</button>
  <button id="abExport" class="outline" disabled>Export CSV</button>
  <button id="abDone">Done</button>
</header>
<div id="abTabs" role="tablist" aria-label="Reference tools"></div>
<section id="abWork" role="tabpanel">
  <div id="abConfig" class="abLine">
    <label>Parent<select id="abParent"></select></label>
    <label>Donor<select id="abDonor"></select></label>
    <label>Numbering<select id="abScheme"></select></label>
  </div>
  <div id="abPair" class="abLine" hidden><strong>Investigator pair</strong><span id="abPairInfo"></span><button id="abUnlink">Clear pair</button></div>
  <div id="abColumns">
    <section id="abMain">
      <div id="abIntro"></div>
      <div id="abTools" class="abLine"></div>
      <div id="abTable" tabindex="0" role="region"></div>
      <div id="abCaption"></div>
    </section>
    <section id="abInspect" aria-label="Selection">
      <div id="abPreviewTools" class="abLine">
        <button id="abBase">Parent</button>
        <button id="abAlt">Donor</button>
        <button id="abFit">Fit</button><button id="abFocus">Focus</button>
      </div>
      <div id="abPreview"><div id="abTag"></div></div>
      <div id="abInfo" tabindex="0"></div>
      <div id="abActions" class="abLine"></div>
    </section>
  </div>
</section>
<section id="abPanel" hidden>
  <h3 id="abQuestion"></h3>
  <form id="abForm"></form>
  <div class="abLine"><button id="abCancel">Cancel</button><button form="abForm" id="abSubmit" class="primary" type="submit"></button></div>
</section>
<div id="abStatus" role="status" aria-live="polite">Reading local references…</div>`

export async function openAntibodyLibrary(ctx,payload={}){
  if(document.querySelector('dialog[open]:not([data-workspace-docked])'))return
  document.querySelector('#antibodyLibrary:not([open])')?.remove()
  if(!document.getElementById('abStyle')){
    document.head.append(Object.assign(node('link'),{id:'abStyle',rel:'stylesheet',href:new URL('./antibody-library.css',import.meta.url).href}))
  }
  const dialog=node('dialog')
  dialog.id='antibodyLibrary'
  dialog.innerHTML=html
  dialog.setAttribute('aria-labelledby','abTitle')
  const $=id=>dialog.querySelector('#ab'+id)
  const details=$('Info'),tools=$('Tools'),intro=$('Intro'),list=$('Table'),actions=$('Actions'),form=$('Form')
  const text=(id,s)=>{$(id).textContent=s}
  const value=id=>$(id).value
  const status=(msg='',error=false)=>{
    text('Status',msg.replace(/^Error invoking remote method 'antibody-vault': Error: /,''))
    $('Status').classList.toggle('abError',error)
  }
  let busy=false,api,versions=[],library,report,saved=[],pair=payload?.pair||null
  let tab='Compare',role='heavy',region='CDR3',donorView=false,changedOnly=false,back
  let target,shownIds=[],scene,loaded,openRegion=[],pickSite
  const comparison=()=>tab==='Compare'||tab==='Human'
  const find=id=>library?.records.find(r=>r.id===id)
  const name=id=>find(id)?.name||id
  const labels=()=>library.records.map(r=>[r.id,r.name+' · '+(r.origin.startsWith('PDB ')?r.id:r.id.slice(0,8))])
  const sync=()=>{
    for(const id of ['Save','Export'])$(id).disabled=!report||!comparison()||!$('Panel').hidden
    $('Version').disabled=!!pair||!$('Panel').hidden||tab==='Saved'&&!!library||!versions.length
    $('Scheme').disabled=!!pair
    $('Pair').hidden=!pair
    $('Config').hidden=!comparison()||!report
    $('Work').hidden=$('Tabs').hidden=!$('Panel').hidden
  }
  const lock=b=>{
    busy=b
    dialog.setAttribute('aria-busy',String(b))
    for(const el of ['Tabs','Work','Panel'])$(el).inert=b
    for(const el of ['Version','Save','Export'])$(el).inert=b
  }
  const protect=fn=>async(...args)=>{
    if(busy)return
    lock(true)
    if($('Status').classList.contains('abError'))status('Checking references…')
    try{await fn(...args)}
    catch(e){
      if(dialog.open){
        if(library)config()
        status(e.message||String(e),true)
      }else ctx.notify?.(e.message||String(e))
    }finally{lock(false)}
  }
  function config(){
    const selected=library?.id||pair?.version||value('Version')
    const rows=versions.map(v=>[v.id,(v.unavailable?'Unavailable · ':'')+v.label+' · '+v.count+' · '+v.id.slice(0,8)])
    if(selected&&!rows.some(([id])=>id===selected))rows.unshift([selected,'Unavailable · '+selected.slice(0,8)])
    options($('Version'),rows,selected)
    if(pair)text('PairInfo',pair.heavy.length+' heavy · '+pair.light.length+' light residues · '+schemeNames[pair.scheme]+' · CSV includes aligned query residues')
    if(report){
      options($('Parent'),labels(),report.parent)
      options($('Donor'),labels().filter(([id])=>id!==report.parent),report.donor)
      options($('Scheme'),schemes(find(report.parent),find(report.donor)).map(k=>[k,schemeNames[k]]),report.scheme)
    }
    sync()
  }
  function schemes(a,b){
    return a.schemes.filter(k=>b.schemes.includes(k)&&['imgt','kabat','chothia'].includes(k))
  }
  function closeForm(){
    $('Panel').hidden=true
    form.replaceChildren()
    sync()
    back?.focus()
  }
  function edit(title,action,submit){
    back=document.activeElement
    $('Panel').hidden=false
    sync()
    text('Question',title)
    text('Submit',action)
    $('Submit').disabled=false
    form.replaceChildren()
    form.onsubmit=e=>{e.preventDefault();protect(submit)()}
    status('Changes stay on this computer.')
    requestAnimationFrame(()=>(form.querySelector('input,select,textarea')||$('Cancel')).focus())
  }
  function input(id,label,val='',limit=80){
    const el=Object.assign(node(limit>80?'textarea':'input'),{id:'ab'+id,maxLength:limit,value:val,required:limit<=80})
    form.append(labelled(label,el))
    return el
  }
  function select(id,label,items,selected){
    const el=Object.assign(node('select'),{id:'ab'+id})
    el.setAttribute('aria-label',label)
    options(el,items,selected)
    return el
  }
  function search(label){
    const el=Object.assign(node('input'),{id:'abSearch',type:'search',placeholder:label})
    el.setAttribute('aria-label',label)
    return el
  }
  function leave(fn){
    dialog.close()
    return fn()
  }
  function preview(record,ids=[],caption=''){
    target=record
    shownIds=[...new Set(ids.filter(number))]
    for(const id of ['Base','Alt'])$(id).hidden=tab!=='Compare'
    $('Base').setAttribute('aria-pressed',String(!donorView))
    $('Alt').setAttribute('aria-pressed',String(donorView))
    $('Focus').disabled=!shownIds.length||!scene
    $('Fit').disabled=!scene
    text('Tag',record?record.name+(caption?' · '+caption:''):'')
    if(!scene||!record)return
    const selected=shownIds[0]??-1
    if(loaded!==record){
      const {model}=api.model(record)
      const isolate=roles.flatMap(k=>record[k].positions.map(p=>p.ri))
      scene.setModel(model,{style:'cartoon',selected,marked:shownIds,ligands:false,isolate,color:'chain'})
      loaded=record
    }else scene.update({selected,marked:shownIds})
  }
  function openModel(label='Open in Designer'){
    return button(label,protect(()=>leave(()=>ctx.openRecord(target,shownIds,tab==='Loops'?value('LoopScheme'):tab==='Library'&&value('Scope')!=='all'?'imgt':target.schemes.includes(report?.scheme)?report.scheme:target.schemes[0]))),'outline')
  }
  function switchTab(id){
    if(!library&&id!=='Saved')return
    tab=id
    donorView=false
    pickSite=null
    openRegion=[]
    for(const k of Object.keys(tabs)){
      $(k).disabled=!library&&k!=='Saved'
      $(k).setAttribute('aria-selected',String(k===id))
      $(k).tabIndex=k===id?0:-1
    }
    $('Work').setAttribute('aria-labelledby','ab'+id)
    list.setAttribute('aria-label',tabs[id])
    for(const el of [intro,tools,details,actions,list])el.replaceChildren()
    $('Columns').classList.toggle('abFull',tab==='Saved'||(!report&&comparison())||!library?.records.length&&tab==='Loops')
    $('Inspect').hidden=$('Columns').classList.contains('abFull')
    text('Caption','')
    config()
    status(library?library.label+' · '+library.records.length+' structures · '+date(library.date):'Choose an available library version.')
    if(comparison()&&!report){
      list.append(node('p','A comparison requires two structures with compatible numbering. Add a numbered pair in Structures.','abEmpty'))
      return
    }
    if(tab==='Compare')compareView()
    else if(tab==='Human')referenceView()
    else if(tab==='Library')recordsView()
    else if(tab==='Loops')clusterView()
    else savedView()
  }
  async function load(version,{parent,donor,scheme,references}={},next=tab){
    if(versions.find(v=>v.id===version)?.unavailable){
      throw Error('The selected library version is unavailable. Restore the original reference files or choose another version.')
    }
    const lib=library?.id===version?library:await api.get(version)
    const a=lib.records.find(r=>r.id===parent)||lib.records[0]
    const others=lib.records.filter(r=>r!==a)
    const b=others.find(r=>r.id===donor)||others.find(r=>schemes(a,r).includes(pair?.scheme||scheme||'imgt'))||others[0]
    let comparison=null
    if(b){
      const available=schemes(a,b)
      const key=pair?.scheme||(available.includes(scheme)?scheme:available[0])
      if(key&&!available.includes(key))throw Error('The selected chain pair does not support this numbering scheme.')
      if(key)comparison=await api.compare({version,parent:a.id,donor:b.id,scheme:key,references,pair:pair||undefined})
    }
    if(!dialog.open)return
    library=lib
    report=comparison
    switchTab(next)
  }
  function chooseRegion(k,r){
    role=k
    region=r
    compareView()
    $('Intro').querySelector('[aria-pressed=true]')?.focus()
  }
  function compareView(){
    intro.replaceChildren()
    for(const key of roles){
      const part=report.chains[key],strip=node('div','','abStrip')
      const chain=button(roleName(key)+' '+part.id,()=>chooseRegion(key,''))
      chain.title='All '+key+' chain positions'
      chain.setAttribute('aria-pressed',String(role===key&&!region))
      strip.append(chain)
      for(const r of part.regions){
        const b=button(r.name,()=>chooseRegion(key,r.name),r.name.startsWith('CDR')?'abCdr':'')
        b.append(node('span',span(r.start,r.end)))
        b.setAttribute('aria-pressed',String(role===key&&region===r.name))
        const reason=r.reason||(r.gaps?'Missing or unmatched positions.':'')
        b.title=roleName(key)+' '+r.name+' · '+r.matched+' paired · '+pct(r.identity)+' identity'+(reason?' · '+reason:'')
        if(reason)b.classList.add('abCaution')
        b.setAttribute('aria-label',b.title)
        strip.append(b)
      }
      intro.append(strip)
    }
    const chain=report.chains[role],r=chain.regions.find(r=>r.name===region)
    const summary=node('div','','abSummary')
    summary.append(node('h3',roleName(role)+' '+(region||'chain')))
    if(r){
      const stats=[r.matched+' paired',pct(r.identity)+' identity',r.gaps+' gaps',ang(r.rmsd)+' Å RMSD',r.measured+' Cα pairs']
      if(pair)stats.push(r.queryIdentical+'/'+r.queryMatched+' query matches')
      for(const s of stats)summary.append(node('span',s))
    }
    const filter=Object.assign(node('input'),{type:'checkbox',id:'abDifferences',checked:changedOnly})
    filter.onchange=()=>{changedOnly=filter.checked;compareView();$('Differences').focus()}
    tools.replaceChildren(summary,labelled('Differences',filter))
    openRegion=chain.sites.filter(s=>!region||[s.region,s.donorRegion].includes(region))
    const sites=openRegion.filter(s=>!changedOnly||s.from!==s.letter||pair&&s.query!==s.from||s.uncertain)
    const scheme=schemeNames[report.scheme]
    const title=roleName(role)+' '+(region||'chain')
    function highlight(s){
      const key=donorView?'donorRi':'ri'
      const ids=s?[s[key]]:openRegion.filter(x=>!region||x[donorView?'donorRegion':'region']===region).map(x=>x[key])
      preview(find(donorView?report.donor:report.parent),ids,s?(donorView?s.letter:s.from)?(donorView?s.letter+' '+s.donorAuthor:s.from+' '+s.author):'Gap':title)
      details.replaceChildren(node('h3',s?'IMGT '+s.imgt:title))
      if(s){
        const pairLabel=(a,p)=>a?a+' '+shown(p):'Missing'
        details.append(info([
          ['Parent · '+chain.id,pairLabel(s.from,s.author)],
          ['Donor · '+chain.donorId,pairLabel(s.letter,s.donorAuthor)],
          ...(pair?[['Query · position',pairLabel(s.query,s.queryIndex)]]:[]),
          [scheme+' · parent / donor',shown(s.label)+' / '+shown(s.donorLabel)],
          ['Cα distance (Å)',ang(s.distance)]
        ]))
      }else if(r){
        details.append(info([
          ['Parent · '+chain.id,span(r.start,r.end)+' · '+r.parent+' aa'],
          ['Donor · '+chain.donorId,span(r.donorStart,r.donorEnd)+' · '+r.donor+' aa'],
          ['Identical / paired',r.identical+' / '+r.matched],
          ['Cα RMSD (Å)',ang(r.rmsd)]
        ]))
      }else details.append(node('p',openRegion.length+' alignment columns. Select a site to inspect its author and scheme numbering.'))
      const omitted=s?.uncertain||r?.reason
      if(omitted)details.append(node('p',omitted,'abAlert'))
      const notes=[...new Set([...chain.warnings,...report.warnings])]
      if(notes.length){
        const more=node('details')
        more.append(node('summary','Method & uncertainty ('+notes.length+')'),...notes.map(v=>node('p',v)))
        details.append(more)
      }
      actions.replaceChildren(openModel())
      actions.firstElementChild.disabled=!!s&&!number(s[key])
    }
    const cols=['IMGT','Region','Parent','Donor',...(pair?['Query']:[]),scheme==='IMGT'?'Author P / D':scheme+' P / D','Δ Cα (Å)']
    table(list,cols,sites,s=>[s.imgt,s.region||s.donorRegion,s.from,s.letter,...(pair?[s.query]:[]),
      (scheme==='IMGT'?shown(s.author)+' / '+shown(s.donorAuthor):shown(s.label)+' / '+shown(s.donorLabel)),ang(s.distance)],
      s=>{selected=s;highlight(s)},'No matching sites. Clear the Differences filter or choose another region.')
    const rows=[...list.querySelectorAll('tbody tr')]
    let selected
    rows.forEach((row,i)=>{
      const s=sites[i]
      if(s.from!==s.letter)row.cells[3].classList.add('abDiff')
      if(pair&&s.query!==s.from)row.cells[4].classList.add('abDiff')
      if(s.uncertain){row.title=s.uncertain;row.cells[0].classList.add('abCaution')}
    })
    pickSite=ri=>rows[sites.findIndex(s=>s[donorView?'donorRi':'ri']===ri)]?.click()
    for(const [id,state] of [['Base',false],['Alt',true]])$(id).onclick=()=>{donorView=state;highlight(selected)}
    actions.replaceChildren()
    highlight()
    text('Caption','P / D = parent / donor. Distances use a separate framework fit per chain. Amber marks incomplete mapping or a region to review.')
    status(pair?'Query sites are aligned to the parent. Non-identical mappings are uncertain. All geometry compares parent and donor only.':
      'Choose a region to review its alignment. Select a chain name to show all positions. '+scheme+' defines region boundaries.')
  }
  function roleSwitch(draw){
    const toolbar=node('div','','abChainSwitch')
    for(const key of roles){
      const b=button(roleName(key)+' '+report.chains[key].id,()=>{role=key;draw();$(role).focus()})
      b.id='ab'+key
      b.setAttribute('aria-pressed',String(key===role))
      toolbar.append(b)
    }
    return toolbar
  }
  function referenceView(){
    const chain=report.chains[role]
    const weak=chain.warnings.find(s=>s.startsWith('Weak mapping'))
    const selected=report.references[role].map(k=>chain.choices.find(c=>c.key===k))
    const choose=button('Choose references…',()=>editReferences(chain),'outline')
    choose.id='abRefs'
    const row=node('div','','abLine abHumanHead')
    row.append(roleSwitch(referenceView),node('h3','IMGT FR1–3'),choose)
    const summary=node('div','','abRefSummary')
    table(summary,['Human allele','Locus','Identity','Matches / paired','Ref. sites','Source'],selected,
      c=>[c.allele,c.locus,pct(c.identity),c.same+' / '+c.shared,c.reference,c.release],null,'No human references.')
    intro.replaceChildren(row,summary)
    tools.replaceChildren(node('strong',weak?'Comparison withheld':chain.changes.length+' differing sites'),node('small','Compared with the '+(pair?'Investigator sequence':'parent')))
    function show(s){
      preview(find(report.parent),s?[s.ri]:chain.changes.map(c=>c.ri),s?'IMGT '+s.imgt:'Differences')
      details.replaceChildren(node('h3',s?roleName(role)+' · IMGT '+s.imgt:'Reference differences'))
      if(s){
        details.append(info([[pair?'Query':'Parent',s.from],['Author / '+schemeNames[report.scheme],shown(s.author)+' / '+shown(s.label)],
          ...selected.map((m,i)=>[m.allele,s.letters[i]])]))
        if(s.uncertain)details.append(node('p',s.uncertain,'abAlert'))
      }else details.append(node('p','Select a site to inspect the reference residues together. The view shows parent coordinates.'))
      details.append(node('p','An unobserved position is shown as a dash. Similarity does not establish human origin, safety or function.'))
      actions.replaceChildren(openModel('Open parent in Designer'))
      actions.firstElementChild.disabled=!!s&&!number(s.ri)
    }
    const alt=report.scheme!=='imgt'
    table(list,['IMGT',...(alt?[schemeNames[report.scheme]]:[]),'Region',pair?'Query':'Parent',...selected.map(c=>c.allele)],chain.changes,
      s=>[s.imgt,...(alt?[s.label]:[]),s.region,s.from,...s.letters],show,weak||'No framework discrepancies in the paired positions.')
    const rows=[...list.querySelectorAll('tbody tr')]
    rows.forEach((tr,i)=>{
      const s=chain.changes[i]
      s.letters.forEach((a,j)=>{if(a&&a!==s.from)tr.cells[3+j+Number(alt)].classList.add('abDiff')})
      if(s.uncertain){tr.cells[0].classList.add('abCaution');tr.title=s.uncertain}
    })
    pickSite=ri=>rows[chain.changes.findIndex(s=>s.ri===ri)]?.click()
    show()
    text('Caption','Human framework positions use IMGT FR1–3. The Region column follows '+schemeNames[report.scheme]+'.')
    status(weak||'Amber cells differ from the '+(pair?'aligned query':'parent')+'. The selected references are included when saving this comparison.')
  }
  function editReferences(chain){
    const keys=new Set(report.references[role])
    edit('Compare '+role+'-chain references','Update comparison',async()=>{
      if(keys.size<1||keys.size>4)throw Error('Choose one to four references.')
      const references={...report.references,[role]:[...keys]}
      const next=await api.compare({version:library.id,parent:report.parent,donor:report.donor,scheme:report.scheme,references,pair:pair||undefined})
      report=next
      closeForm()
      switchTab('Human')
    })
    const filter=search('Find an allele, locus or release')
    const count=node('strong')
    const clear=button('Clear all',()=>{keys.clear();draw()})
    const text=node('div','','abLine'),body=node('div','','abChoices')
    text.append(filter,count,clear)
    function draw(){
      count.textContent=keys.size+' of 4 selected'
      $('Submit').disabled=!keys.size
      const rows=chain.choices.filter(c=>[c.allele,c.locus,c.release].join(' ').toLowerCase().includes(filter.value.toLowerCase()))
      const previous=body.scrollTop
      body.replaceChildren()
      for(const c of rows){
        const b=Object.assign(node('input'),{type:'checkbox',checked:keys.has(c.key)})
        b.disabled=keys.size===4&&!b.checked
        b.onchange=()=>{
          if(b.checked)keys.add(c.key)
          else keys.delete(c.key)
          const i=rows.indexOf(c)
          draw()
          body.children[i]?.querySelector('input').focus({preventScroll:true})
        }
        const label=node('label')
        label.append(b,node('b',c.allele),node('span',pct(c.identity)),node('span',c.same+' / '+c.shared+' paired'),node('small',c.release))
        body.append(label)
      }
      if(!rows.length)body.append(node('p','No matching references.','abEmpty'))
      body.scrollTop=previous
    }
    filter.oninput=draw
    form.append(node('p','Select one to four human OGRDB framework references. Identity counts identical amino acids among aligned IMGT FR1–3 positions.'),text,body)
    draw()
  }
  function useRecord(record,asDonor=false){
    return button(asDonor?'Use as donor':'Use as parent',protect(async()=>{
      const parent=asDonor?(report?.parent!==record.id?report?.parent:library.records.find(r=>r!==record)?.id):record.id
      const donor=asDonor?record.id:report?.donor
      await load(library.id,{parent,donor,scheme:report?.scheme},'Compare')
    }),'outline')
  }
  function recordsView(){
    const filter=search('Find a structure, annotation or sequence')
    const scope=select('Scope','Library contents',[['all','Structures'],['heavy','Heavy frameworks'],['light','Light frameworks']])
    const add=button('Add from tab…',()=>revisionForm('add'),'primary')
    add.id='abAdd'
    add.disabled=!!pair
    tools.append(filter,scope,add)
    function inspect(r){
      preview(r)
      const meta=node('details')
      meta.append(node('summary','Reference identity'),node('p',r.id),node('p',r.hash,'abSequence'))
      details.replaceChildren(node('h3',r.name),node('p',r.annotation||'No annotation.'),
        info([['Source',r.origin],['Heavy / light',r.heavy.id+' / '+r.light.id],['Numbering',r.schemes.map(k=>schemeNames[k]).join(', ')]]),meta)
      if(scope.value!=='all'){
        const pos=frameworks(r,scope.value)
        const rows=node('div','','abMembers')
        const select=(index,btn)=>{
          const fr=pos[index]
          preview(r,fr.map(p=>p.ri),roleName(scope.value)+' · FR'+(index+1))
          for(const b of rows.children)b.setAttribute('aria-pressed',String(b===btn))
        }
        details.replaceChildren(node('h3',r.name+' · '+roleName(scope.value)),node('p','IMGT framework regions · chain '+r[scope.value].id),rows)
        for(const [index,fr] of pos.entries()){
          const b=button('FR'+(index+1)+' · '+span(fr[0]?.imgt,fr.at(-1)?.imgt),()=>select(index,b))
          b.append(node('span',fr.map(p=>p.letter).join('')||'Unobserved','abSequence'))
          b.disabled=!fr.length
          rows.append(b)
        }
        rows.querySelector('button:not(:disabled)')?.click()
      }
      const parent=useRecord(r),donor=useRecord(r,true)
      parent.disabled=donor.disabled=library.records.length<2
      const edit=button('Edit annotation',()=>revisionForm('update',r))
      const remove=button('Remove',()=>revisionForm('remove',r))
      edit.id='abEdit'
      remove.id='abRemove'
      edit.disabled=remove.disabled=!!pair
      const extra=node('div','','abLine')
      extra.append(edit,remove)
      details.append(extra)
      actions.replaceChildren(parent,donor,openModel('Open model'))
    }
    function frameworks(record,k){
      const sites=defineRegions(record[k],'imgt','imgt').positions
      return [1,2,3,4].map(n=>sites.filter(s=>s.region==='FR'+n))
    }
    function draw(){
      const records=library.records.filter(r=>[r.id,r.name,r.annotation,r.origin,...(scope.value==='all'?roles.flatMap(k=>[
        r[k].sequence,r[k].positions.map(p=>p.letter).join('')]):frameworks(r,scope.value).map(fr=>fr.map(p=>p.letter).join('')))].join(' ').toLowerCase().includes(filter.value.trim().toLowerCase()))
      const frames=scope.value!=='all'
      const headers=frames?['Structure','Chain','FR1','FR2','FR3','FR4']:['Structure','Source','H','L','Annotation']
      table(list,headers,records,r=>frames?[r.name,r[scope.value].id,...frameworks(r,scope.value).map(fr=>fr.length)]:[r.name,r.origin,r.heavy.id,r.light.id,r.annotation],inspect,
        library.records.length?'No matching structures.':'Add a numbered model from an open Designer tab.',0)
      $('Inspect').hidden=!records.length
      $('Columns').classList.toggle('abFull',!records.length)
      text('Caption',frames?'IMGT framework lengths in observed residues. Select a framework sequence to highlight its positions.':records.length+' of '+library.records.length+' structures · '+(pair?'Clear the Investigator pair before making a new version.':'Editing creates a new version. Previous references stay available.'))
    }
    scope.onchange=filter.oninput=draw
    draw()
  }
  function revisionForm(mode,r){
    const drafts=ctx.docs.filter(d=>!d.preview).map(doc=>({doc,state:doc.model,revision:doc.cursor,domains:api.domains(doc)}))
    const eligible=drafts.filter(d=>roles.every(k=>d.domains.some(c=>c.role===roleName(k))))
    const title=mode==='add'?'Add a numbered structure':mode==='remove'?'Remove a structure':'Edit annotation'
    edit(title,'Create version',async()=>{
      const request={label:value('Label').trim()}
      if(mode==='remove')request.remove=r.id
      else{
        const fields={name:value('Name').trim(),annotation:value('Annotation').trim()}
        if(mode==='update')request.update={id:r.id,...fields}
        else{
          const {doc,state,revision}=eligible[Number(value('Doc'))]
          if(!ctx.docs.includes(doc)||doc.preview||doc.cursor!==revision||doc.model!==state)throw Error('The selected tab changed. Reopen this form.')
          request.add={doc,heavy:value('Heavy'),light:value('Light'),...fields}
        }
      }
      const next=await api.revise(library.id,request)
      versions=await api.versions()
      closeForm()
      await load(next.id,{},'Library')
      status('Created '+next.label+'. The previous version remains available.')
    })
    form.append(node('p','This creates a new version from '+library.label+'. Existing versions and saved comparisons keep their original references.'))
    if(mode==='add'&&!eligible.length){
      form.append(node('p','No open tab has both a numbered heavy chain and a numbered light chain. Number the active structure first.','abAlert'),
        button('Number active structure…',()=>leave(()=>ctx.act('numbering')),'outline'))
      $('Submit').disabled=true
      return
    }
    input('Label','New version name','Reference set '+(versions.length+1))
    if(mode==='remove')form.append(node('p','The new version will exclude '+r.name+'.','abAlert'))
    else{
      let tab
      if(mode==='add'){
        tab=select('Doc','Open structure',eligible.map(({doc},i)=>[String(i),doc.name+' · r'+doc.cursor]),
          String(eligible.findIndex(d=>d.doc===ctx.current())))
        form.append(labelled('Structure',tab),...roles.map(k=>labelled(roleName(k)+' chain',select(roleName(k),roleName(k),[]))))
      }
      const name=input('Name','Display name',r?.name||'')
      input('Annotation','Annotation',r?.annotation||'',500)
      if(tab){
        tab.onchange=()=>{
          const {domains,doc}=eligible[Number(tab.value)]
          name.value=doc.name.slice(0,80)
          for(const k of roles)options($(roleName(k)),domains.filter(c=>c.role===roleName(k)).map(c=>[c.id,c.id+' · '+c.positions.length+' positions']))
        }
        tab.onchange()
      }
    }
  }
  function clusterView(){
    if(!library.records.length){list.append(node('p','Add a structure to inspect its loops.','abEmpty'));return}
    const supported=['imgt','kabat','chothia'].filter(k=>library.records.some(r=>r.schemes.includes(k)))
    const scheme=select('LoopScheme','Loop numbering',supported.map(k=>[k,schemeNames[k]]),pair?.scheme||report?.scheme)
    scheme.disabled=!!pair
    const chain=select('LoopChain','Chain role',[['','Both chains'],['Heavy','Heavy'],['Light','Light']])
    const loop=select('LoopName','CDR',[['','All CDRs'],...['CDR1','CDR2','CDR3'].map(k=>[k,k])])
    const filter=search('Find a cluster, annotation or sequence')
    tools.append(filter,chain,loop,scheme)
    let groups
    function inspect(group){
      const k=group.role.toLowerCase()
      const members=node('div','','abMembers')
      function member(m,btn){
        const r=find(m.id)
        const pos=defineRegions(r[k],scheme.value,scheme.value).positions.filter(p=>p.region===group.region)
        preview(r,pos.map(p=>p.ri),m.chain+' '+group.region)
        for(const b of members.children)b.setAttribute('aria-pressed',String(b===btn))
        const parent=useRecord(r),donor=useRecord(r,true)
        parent.disabled=donor.disabled=library.records.length<2
        actions.replaceChildren(parent,donor,openModel('Open loop'))
      }
      for(const m of group.members){
        const btn=button(m.name+' · '+m.chain+' '+span(m.start,m.end),()=>member(m,btn))
        btn.append(node('span',m.sequence,'abSequence'))
        members.append(btn)
      }
      details.replaceChildren(node('h3',group.role+' '+group.region+' · '+group.id),
        node('p',group.members.length+' structure'+(group.members.length===1?'':'s')+' · '+group.length+' residues'),members)
      members.firstElementChild.click()
    }
    function draw(){
      const rows=groups.filter(g=>(!chain.value||chain.value===g.role)&&(!loop.value||loop.value===g.region)&&
        [g.id,...g.members.flatMap(m=>[m.name,m.sequence,find(m.id).annotation])].join(' ').toLowerCase().includes(filter.value.toLowerCase().trim()))
      table(list,['Cluster','Chain','CDR','Length','Members','First record'],rows,
        g=>[g.id,g.role,g.region,g.length,g.members.length,g.members[0].name],inspect,'No matching CDR groups.',0)
      $('Inspect').hidden=!rows.length
      $('Columns').classList.toggle('abFull',!rows.length)
      text('Caption','Same chain role, CDR and length. Every pair shares ≥80% ungapped sequence identity. These groups describe sequence similarity only.')
    }
    scheme.onchange=()=>{
      const records=library.records.filter(r=>r.schemes.includes(scheme.value))
      groups=api.clusters({...library,records},scheme.value)
      status(records.length+' of '+library.records.length+' structures support '+schemeNames[scheme.value]+' · '+groups.length+' loop groups.')
      draw()
    }
    chain.onchange=loop.onchange=filter.oninput=draw
    scheme.onchange()
  }
  function saveForm(){
    edit('Save comparison','Save locally',async()=>{
      const result=await api.save(value('SavedName').trim(),report)
      saved=await api.saved()
      closeForm()
      status('Saved '+result.name+' with library version '+library.label+'.')
    })
    input('SavedName','Name',(name(report.parent)+' vs '+name(report.donor)+' · '+schemeNames[report.scheme]).slice(0,80))
    form.append(node('p','This records both models, the numbering scheme, human references and results for '+library.label+'. Restoring requires that exact version.'))
    if(pair)form.append(node('p','This local comparison includes both Investigator sequences. Use a name without patient identifiers.','abAlert'))
  }
  function savedView(){
    const filter=search('Find a saved comparison')
    tools.append(filter)
    function draw(){
      const rows=saved.filter(s=>s.name.toLowerCase().includes(filter.value.toLowerCase()))
      const version=s=>{
        const v=versions.find(v=>v.id===s.version)
        return v&&!v.unavailable?v.label+' · '+v.id.slice(0,8):'Unavailable'
      }
      table(list,['Comparison','Library version','Saved','Actions'],rows,s=>{
        const group=node('div','','abLine')
        group.append(button('Restore',protect(async()=>{
          const next=await api.restore(s.id)
          if(!dialog.open)return
          library=next.library
          report=next.report
          pair=report.pair?{...report.pair,scheme:report.scheme,version:report.version}:null
          role='heavy';region='CDR3';changedOnly=false
          switchTab('Compare')
          status('Restored '+s.name+' · '+library.label+' · '+schemeNames[report.scheme]+'. Verified both references and results.')
        }),'outline'),button('Delete',()=>{
          edit('Delete saved comparison','Delete',async()=>{
            await api.deleteSaved(s.id)
            saved=await api.saved()
            closeForm()
            switchTab('Saved')
            status('Deleted the saved comparison.')
          })
          form.append(node('p','Delete “'+s.name+'” from this computer? The library remains unchanged. This cannot be undone.','abAlert'))
        }))
        return [s.name,version(s),date(s.date),group]
      },null,saved.length?'No matching comparisons.':'Choose Save comparison in Chain comparison or Human references to keep a local copy.')
      text('Caption','Restoring verifies the original library, numbering scheme, donor, human reference panel and results. Unavailable references are never substituted.')
    }
    filter.oninput=draw
    draw()
  }
  for(const [k,title] of Object.entries(tabs)){
    const b=button(title,()=>switchTab(k))
    b.id='ab'+k
    b.setAttribute('role','tab')
    b.setAttribute('aria-controls','abWork')
    b.onkeydown=e=>{
      const keys=Object.keys(tabs),i=keys.indexOf(k)
      const next={ArrowLeft:(i+keys.length-1)%keys.length,ArrowRight:(i+1)%keys.length,Home:0,End:keys.length-1}[e.key]
      if(next==null)return
      e.preventDefault()
      $(keys[next]).click();$(keys[next]).focus()
    }
    $('Tabs').append(b)
  }
  $('Version').onchange=protect(()=>load(value('Version'),{},library?tab:'Compare'))
  $('Parent').onchange=protect(()=>load(library.id,{parent:value('Parent'),donor:value('Donor'),scheme:report.scheme}))
  for(const id of ['Donor','Scheme'])$(id).onchange=protect(()=>load(library.id,{...report,[id.toLowerCase()]:value(id)}))
  $('Unlink').onclick=protect(async()=>{
    const prior=pair
    pair=null
    if(!library){
      sync()
      status('Pair cleared. Choose a retained version to continue.')
      return
    }
    try{await load(library?.id||versions[0].id,{parent:report?.parent,donor:report?.donor,scheme:report?.scheme})}
    catch(e){pair=prior;throw e}
  })
  $('Save').onclick=saveForm
  $('Export').onclick=protect(async()=>{
    const result=await ctx.io.write('csv','Antibody comparison '+report.scheme,api.exportCSV(report),null)
    if(result&&dialog.open)status('Exported comparison to '+result.name+'.')
  })
  $('Cancel').onclick=()=>{closeForm();status('No changes made.')}
  $('Done').onclick=()=>dialog.close()
  $('Fit').onclick=()=>scene?.fit()
  $('Focus').onclick=()=>scene?.focus(undefined,shownIds)
  dialog.addEventListener('cancel',e=>{if(!$('Panel').hidden){e.preventDefault();if(!busy)$('Cancel').click()}})
  dialog.addEventListener('close',()=>{scene?.dispose();dialog.remove()},{once:true})
  document.body.append(dialog)
  dialog.showModal()
  try{
    scene=new Viewport($('Preview'),{pick:i=>pickSite?.(scene.model.atoms[i]?.ri)})
    scene.canvas.setAttribute('aria-label','Rotate the paired domains or select a visible residue.')
  }catch{$('Preview').append(node('p','3D preview unavailable. Open the structure in Designer.'))}
  await protect(async()=>{
    api=await openVault(ctx.io)
    versions=await api.versions()
    saved=await api.saved()
    if(!dialog.open)return
    config()
    await load(pair?.version||versions[0].id)
  })()
  if(dialog.open){
    if(!library){
      $('Columns').classList.add('abFull')
      $('Inspect').hidden=true
      sync()
      list.append(node('p',pair?'The linked version is unavailable. Restore its reference files, or clear the pair to choose another version.':
        versions.length?'Choose an available version above or restore the missing reference files. No comparison has been loaded.':
        'The local library is unavailable. Check the message below.','abEmpty'))
      for(const k of Object.keys(tabs))$(k).disabled=k!=='Saved'||!saved.length
    }
    $(library?'Compare':$('Version').disabled?'Done':'Version').focus()
  }
}
