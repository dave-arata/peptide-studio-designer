import {composeRecord,readRecord,comparison,recordLimit,methods,origin,rowType,modelKind,reusableTemplate} from './record-review-model.js'
import {spaces} from './patient-registration.js'
import {geneOK} from './patient-model.js'

function node(tag,text,cls){
  const n=document.createElement(tag)
  if(text!=null)n.textContent=String(text)
  if(cls)n.className=cls
  return n
}
const byId=id=>document.getElementById('frv'+id)
const item=(list,label,value)=>{
  list.append(node('dt',label),node('dd',value!=null&&value!==''?value:'Not recorded'))
}
const description=r=>[r.test||r.gene||r.label,r.mutation,r.specimen,r.date].filter(Boolean).join(' · ')
const fullSite=r=>[r.chain||'–',r.name,r.number+(r.icode||'')].join(' ')
const point=r=>[r.x,r.y,r.z].every(Number.isFinite)

export function spatialSummary(projection,row){
  const {scan,warning,review,approved}=projection||{}
  if(!scan)return ['No image on file.']
  const f=scan.frame,mm=f?.mm
  const resolution=Array.isArray(mm)&&mm.length===12&&mm.every(Number.isFinite)?
    [0,1,2].map(i=>+Math.hypot(mm[i],mm[i+4],mm[i+8]).toFixed(4)).join(' × ')+' mm':
    (scan.spacing||[]).join(' × ')+' in header units · physical scale unverified'
  const placement=review?approved&&review.ok?'Reviewed affine projection':'Overlay disabled':'Native grid'
  const lines=[placement+' · '+(f?.form||'no transform')+(spaces[f?.code]?' · '+spaces[f.code]:''),
    scan.dims.join(' × ')+' voxels · spacing '+resolution]
  if(warning||f?.issue)lines.push(warning||f.issue)
  if(row&&point(row)){
    const projected=(!review||review.ok&&approved)&&projection.sites.find(s=>s.id===row.id)
    if(projected&&point(projected))lines.push('Specimen marker · voxel '+[projected.x,projected.y,projected.z]
      .map((v,i)=>Math.round(v*(scan.dims[i]-1))+1).join(', ')+' (one-based)')
    else lines.push('No marker on the current view.')
    lines.push(row.uncertaintyMm?'Reported location uncertainty · '+row.uncertaintyMm+' mm':'Location uncertainty unknown.')
  }else if(row)lines.push('No specimen coordinates for this result.')
  lines.push('A marker locates a specimen. A bulk assay does not describe individual voxels.')
  return lines
}
function table(parent,title,headings,rows){
  const wrap=node('div',null,'frvTable'),t=node('table'),tr=node('tr'),body=node('tbody')
  t.append(node('caption',title),node('thead'),body)
  t.tHead.append(tr)
  for(const h of headings){const cell=node('th',h);cell.scope='col';tr.append(cell)}
  for(const cols of rows){
    const r=node('tr')
    for(const value of cols)r.append(node('td',value??'—'))
    body.append(r)
  }
  wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',title)
  wrap.append(t);parent.append(wrap)
}
const content=[
  '<div class="frvTop"><h2 id="frvTitle">Research record</h2><button id="frvBack" hidden>Back to record</button>',
  '<button id="frvOpen" class="outline">Open report…</button><input type="file" accept=".json" id="frvFile" hidden>',
  '<button id="frvClose">Close</button></div>',
  '<div id="frvEdit"><section id="frvLocal"><h3 id="frvRecord">Observations</h3>',
  '<input type="search" id="frvSearch" placeholder="Gene, variant, test or specimen" aria-label="Search this record">',
  '<select id="frvRow" aria-label="Observation"></select><small id="frvCount" aria-live="polite"></small>',
  '<div id="frvPages" hidden><button id="frvPrevious" class="outline">Previous 150</button> <button id="frvNext" class="outline">Next 150</button></div>',
  '<dl id="frvValues"></dl><button id="frvBrowse" class="outline">Find structures…</button>',
  '<h3>Imaging &amp; specimen</h3><div id="frvScan"></div></section>',
  '<section><h3>Prepare an offline report</h3><p>Start with one observation type. Add only the information your reviewer needs.</p>',
  '<label><input id="frvDetails" type="checkbox"> Include supported biological labels and numeric result</label>',
  '<small>Only recognized units and test names are retained. Check the preview for omissions.</small>',
  '<h3>Structure and contacts</h3><label><input type="checkbox" id="frvInclude"> <span id="frvEntry">Link selected residue</span></label>',
  '<fieldset id="frvStructure" disabled><label>Compare with <select id="frvCompare"><option value="">Single structure</option></select></label>',
  '<label>Contact radius (Å) <input id="frvRadius" type="number" min="1" max="10" step="0.1" value="4"></label>',
  '<label><input id="frvSource" type="checkbox"> Include coordinates and edit history for replay</label></fieldset>',
  '<small>Choose the corresponding residue in Designer first. Linking a residue records your choice. Verify sequence and numbering yourself.</small>',
  '<h3>Campaign</h3><button id="frvRuns" class="outline">Choose a local run…</button>',
  '<select id="frvRun" aria-label="Campaign run" hidden><option value="">No campaign attached</option></select>',
  '<small>Optional. Shares a reusable template and hashed run references. No files, output data or credentials.</small>',
  '<h3>Excluded from every report</h3><p>Chart ID, specimen labels, dates, scans, notes, local paths, device names and other tabs. A rare measurement or sequence can still be identifying.</p>',
  '</section></div>',
  '<section id="frvRead" tabindex="-1" hidden></section>',
  '<div class="frvFooter"><span role="status" id="frvStatus"></span><button id="frvPreview" class="primary">Preview report</button>',
  '<button id="frvTemplate" class="outline" hidden>Save campaign template…</button>',
  '<button id="frvMethods" hidden>Save methods…</button><button id="frvSave" class="primary" hidden>Save report…</button></div>'
].join('')

export function openRecordReview({io,chart,projection,selected,docs,current,valid,openDoc,browse}){
  if(document.getElementById('recordReview'))return
  if(!byId('Style')){
    const link=node('link')
    Object.assign(link,{href:'./record-review.css',rel:'stylesheet',id:'frvStyle'})
    document.head.append(link)
  }
  const dialog=node('dialog')
  dialog.className='psPrivate'
  dialog.id='recordReview';dialog.setAttribute('aria-labelledby','frvTitle')
  dialog.innerHTML=content
  document.body.append(dialog)
  const $=byId,read=$('Read'),status=$('Status'),edit=$('Edit')
  const all=[...chart.sites,...chart.labs],choices=docs.slice()
  const doc=current(),selection=doc?.options.selected,site=doc?.model.residues[selection],revision=doc?.cursor,model=doc?.model
  const usable=site&&!site.hetero&&!doc?.preview
  let row=all.find(r=>r.id!=null&&r.id===selected)||all[0],runs=[],types=[],receipt,busy=false
  const guard=()=>{
    if(!dialog.open||!valid())throw Error('The chart changed. Reopen this review.')
  }
  function message(text,error=false){
    status.textContent=text
    status.classList.toggle('frvError',error)
  }
  const safe=fn=>async()=>{
    if(busy)return
    busy=true
    message('')
    dialog.setAttribute('aria-busy','true')
    try{await fn()}
    catch(err){if(dialog.open)message(err.message,true)}
    finally{busy=false;dialog.removeAttribute('aria-busy')}
  }
  function draw(){
    const detail=$('Values'),scan=$('Scan')
    detail.replaceChildren();scan.replaceChildren()
    item(detail,'Origin',origin(chart))
    item(detail,'Source',chart.source)
    if(row){
      item(detail,'Result',row.test||row.gene||row.label)
      item(detail,'Type',rowType(row))
      item(detail,'Assay',row.assay)
      item(detail,'Collection',row.date)
      item(detail,'Specimen',row.specimen)
      if(!row.test){item(detail,'Change',row.mutation);item(detail,'Accession',row.accession)}
      if(row.depth!=null)item(detail,'Reads',row.depth===0?'Zero depth · unavailable':row.depth)
      item(detail,'Value',row.depth===0?null:row.expression??row.value)
      item(detail,'Units',row.unit)
      if(row.gene){
        const links=[...(chart.models||[]),...(chart.foldJobs||[])].filter(x=>x.gene===row.gene)
        item(detail,'Same gene',links.length?links.map(x=>[x.code||'Predicted',x.change||x.mutation].filter(Boolean).join(' ')).join(', '):'No linked entries')
      }
    }
    $('Browse').hidden=!row?.gene||!geneOK(row.gene)
    for(const line of spatialSummary(projection,row))scan.append(node('p',line))
    $('Preview').disabled=!row
  }
  function filter(page){
    const q=$('Search').value.trim().toLowerCase(),pick=$('Row')
    const matches=[]
    all.forEach((r,i)=>{if([description(r),r.assay,r.accession,r.label].join(' ').toLowerCase().includes(q))matches.push(i)})
    const ix=all.indexOf(row)
    const position=Math.max(0,matches.indexOf(ix))
    const first=Number.isInteger(page)?page:Math.floor(position/150)*150
    pick.replaceChildren()
    for(const index of matches.slice(first,first+150))pick.add(new Option(description(all[index])||'Observation '+(index+1),String(index)))
    if(matches.slice(first,first+150).includes(ix))pick.value=String(ix)
    $('Pages').hidden=matches.length<=150
    $('Previous').disabled=first===0
    $('Next').disabled=first+150>=matches.length
    $('Previous').onclick=()=>{filter(first-150);pick.focus()}
    $('Next').onclick=()=>{filter(first+150);pick.focus()}
    pick.disabled=!matches.length
    row=pick.value?all[+pick.value]:null
    $('Count').textContent=matches.length?(matches.length>150?'Showing '+(first+1)+'–'+(first+pick.length)+' of '+matches.length+'. Narrow your search.':matches.length+' matching observations'):'No matching observations.'
    draw()
  }
  function readyToRead(value,preview){
    receipt=value
    const {report,models,sha256}=value
    read.replaceChildren()
    const lines=methods(report)
    read.append(node('h3',lines[0]))
    for(const line of lines.slice(1))read.append(node('p',line))
    for(const [i,m] of report.models.entries()){
      const info=models[i],check=node('div',null,'frvCheck')
      check.append(node('strong','Model '+(i+1)+' · '+info.state))
      if(info.doc){
        const restore=node('button','Open model '+(i+1)+' in Designer','outline')
        restore.id='frvRestore'+i
        restore.onclick=safe(()=>{
          if(current()?.preview)throw Error('Finish the current edit before opening a structure.')
          dialog.close()
          openDoc(info.doc)
        })
        check.append(restore)
      }else check.append(node('span','Distances are recorded only. Coordinates were unavailable for replay.'))
      read.append(check)
      if(report.models.length===1&&m.contacts.length)table(read,'Protein contacts',['Address','Residue','Distance (Å)'],m.contacts.map(c=>[c.key,c.name,c.distance]))
    }
    if(report.models.length===2){
      const rows=comparison(report)
      if(rows.length)table(read,'Contact comparison',['Address','First (Å)','Second (Å)','Observed in'],rows.map(c=>[c.site,c.first,c.second,c.status]))
      else read.append(node('p','Neither structure had contacts at this cutoff.'))
    }
    if(report.campaign){
      const {stages,template}=report.campaign
      table(read,'Campaign methods',['Stage','Method','Recorded state','Depends on','Gate'],stages.map((s,i)=>{
        const t=template.plan.stages[i]
        return [s.id,t.kind,s.state,Array.isArray(t.depends)?t.depends.join(', '):'Unavailable',t.gate]
      }))
      read.append(node('p',template.slots.length+' inputs need new values. Import the saved template in Campaigns to review a draft. No tasks run on import.'))
    }
    const manifest=node('details')
    manifest.append(node('summary','Exact report fields and SHA-256 references'),node('pre',JSON.stringify(report,null,2)))
    if(value.data?.sources.some(Boolean)){
      const metadata=node('details')
      metadata.append(node('summary','Inspect coordinate attachments and edit history'))
      metadata.ontoggle=()=>{
        if(metadata.open&&!metadata.querySelector('pre'))metadata.append(node('pre',JSON.stringify(value.data.sources,null,2)))
      }
      read.append(metadata)
    }
    read.append(manifest,node('p','Report SHA-256 · '+sha256,'frvDigest'),
      node('small','Checksums detect changes to a copy. They cannot validate the original source, the selected biological relationship or the author.'))
    edit.hidden=$('Preview').hidden=true
    read.hidden=$('Back').hidden=$('Methods').hidden=false
    $('Save').hidden=!preview
    $('Template').hidden=!report.campaign
    $('Title').textContent=preview?'Review before sharing':'Offline report'
    message(preview?'Nothing saved yet. Check the fields and source choices.':'Report checksum verified. No changes made to your chart.')
    read.scrollTop=0;read.focus()
  }
  $('Record').textContent=chart.code+' · Local review'
  $('Include').disabled=!usable
  $('Entry').textContent=usable?doc.name+' · r'+revision+' · '+fullSite(site)+' · '+modelKind(doc):'No protein residue selected in Designer'
  choices.forEach((d,i)=>{if(d!==doc&&d?.model&&!d.preview)$('Compare').add(new Option(d.name+' · r'+d.cursor,String(i)))})
  $('Include').onchange=()=>{$('Structure').disabled=!$('Include').checked}
  $('Search').oninput=filter
  $('Row').onchange=()=>{row=all[+$('Row').value];draw()}
  $('Browse').onclick=safe(()=>{guard();dialog.close();return browse(row)})
  $('Runs').onclick=safe(async()=>{
    guard()
    message('Reading the local Scheduler…')
    const [catalog,list]=await Promise.all([io.compute('request',{action:'catalog'}),io.compute('request',{action:'plans',op:'list'})])
    guard()
    types=catalog.types;runs=list.runs
    if(!runs.length)return message('No runs available. You can continue without one.')
    runs.forEach((r,i)=>$('Run').add(new Option(r.name+' · '+r.state+' · '+new Date(r.created*1000).toLocaleString(),String(i))))
    $('Runs').hidden=true;$('Run').hidden=false;$('Run').focus()
    message('Choose a run. The association is your selection.')
  })
  $('Preview').onclick=safe(async()=>{
    guard()
    const linked=$('Include').checked
    if(linked&&(current()!==doc||doc.cursor!==revision||model!==doc.model||doc.options.selected!==selection))
      throw Error('The selected structure changed. Reopen this record.')
    const models=linked?[doc]:[]
    if(linked&&$('Compare').value){
      const other=choices[+$('Compare').value]
      if(!docs.includes(other))throw Error('The comparison tab closed.')
      models.push(other)
    }
    const run=$('Run').value?runs[+$('Run').value]:null
    message('Verifying the selected revision and report…')
    const data=await composeRecord({chart,row,models,details:$('Details').checked,radius:$('Radius').valueAsNumber,
      coordinates:$('Source').checked,run,types})
    const value=await readRecord(data)
    guard()
    readyToRead({...value,data},true)
  })
  $('Save').onclick=safe(async()=>{
    guard()
    if(!receipt?.data)throw Error('Preview this report before saving.')
    const saved=await io.write('json','Research finding',JSON.stringify(receipt.data),null)
    message(saved?'Saved the reviewed report.':'Save cancelled.')
  })
  $('Template').onclick=safe(async()=>{
    const template=reusableTemplate(receipt.report,(await io.compute('request',{action:'catalog'})).types)
    const saved=await io.campaignPortable('save',template)
    message(saved?'Template saved. Import it in Campaigns to choose new inputs.':'Save cancelled.')
  })
  $('Methods').onclick=safe(async()=>{
    const saved=await io.write('txt','Finding methods',methods(receipt.report).join('\n\n')+'\n\nReport SHA-256 · '+receipt.sha256+'\n',null)
    message(saved?'Methods saved.':'Save cancelled.')
  })
  $('Open').onclick=()=>{if(!busy)$('File').click()}
  $('File').onchange=safe(async()=>{
    const file=$('File').files[0]
    $('File').value=''
    if(!file)return
    // Keep an invalid new import from being mistaken for a previous success.
    receipt=null
    read.replaceChildren()
    edit.hidden=$('Save').hidden=$('Template').hidden=$('Methods').hidden=$('Preview').hidden=true
    read.hidden=$('Back').hidden=false
    $('Title').textContent='Open report'
    message('Checking report and coordinate attachments…')
    if(file.size>recordLimit)throw Error('Use a research report under 32 MiB.')
    let data
    try{data=JSON.parse(await file.text())}catch{throw Error('Choose a JSON research report.')}
    const value=await readRecord(data)
    if(dialog.open)readyToRead(value,false)
  })
  $('Back').onclick=()=>{
    if(busy)return
    receipt=null
    $('Back').hidden=read.hidden=$('Save').hidden=$('Template').hidden=$('Methods').hidden=true
    read.replaceChildren()
    edit.hidden=$('Preview').hidden=false
    $('Title').textContent='Research record'
    message('')
    $('Search').focus()
  }
  $('Close').onclick=()=>dialog.close()
  dialog.onclose=()=>dialog.remove()
  filter();dialog.showModal()
  return dialog
}
