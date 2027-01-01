import {groupInput,groupText,fragmentInput,copyText,reviewCSV,pairCSV,makeReport,siteCatalog} from './fragment-review-model.js'
import {importSeries,sample} from './series-model.js'

const node=(tag,text='',props={})=>Object.assign(document.createElement(tag),{textContent:text},props)
const block=(cls,...items)=>{const el=node('div','',{className:cls});el.append(...items);return el}
function picture(svg,alt){
  if(!svg?.includes('<svg'))return node('small','Drawing unavailable')
  return node('img','',{src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),alt})
}
const positions=items=>(items||[]).map(n=>n+1).join(', ')
const short=r=>r.name||r.id
const shell='<header><h2 id="frTitle">Fragment review</h2>'+
 '<div class="frModes" role="group" aria-label="Choose review"><button id="frSingle">Cut &amp; rejoin</button><button id="frSeries">R-groups</button></div>'+
 '<span id="frOrigin"></span><button id="frRestore">Originals</button><button id="frOpen">Open file…</button><button id="frDemo">Example</button><button id="frClose" class="outline">Done</button></header>'+
 '<div id="frBody"><aside aria-label="Input and settings">'+
 '<section id="frMol"><label>Source compound<select id="frRecord"></select></label><label>SMILES, MOL or SDF<textarea rows="3" id="frText" spellcheck="false"></textarea></label>'+
 '<label>Cut method<select id="frMethod"><option value="manual">Choose bonds</option><option value="brics">BRICS · automatic</option><option value="recap">RECAP · inspect fragments</option></select></label>'+
 '<small id="frHint"></small><div id="frBonds"></div></section>'+
 '<section id="frR"><label>Core structures<textarea id="frCores" rows="3" placeholder="One core SMILES per line" spellcheck="false"></textarea></label>'+
 '<small>Give up to four cores, most specific first. Use [*:1] to mark a particular site or let RDKit find the changing positions.</small>'+
 '<button id="frBenzene">Use benzene core</button><h3 id="frTotal"></h3>'+
 '<details id="frPasteBox"><summary>Paste a collection</summary><textarea id="frPaste" aria-label="SMILES and names, CSV or SDF records" placeholder="SMILES and names, CSV or SDF" rows="5" spellcheck="false"></textarea><button id="frReplace">Use pasted records</button></details>'+
 '<div class="frRow"><button id="frAll">All</button><button id="frNone">None</button></div><div id="frRecords"></div></section>'+
 '<div id="frActions"><button class="primary" aria-keyshortcuts="Control+Enter" id="frRun">Inspect bonds</button><button id="frClear">Clear cuts</button></div></aside>'+
 '<section id="frPane" aria-label="Analysis" tabindex="0"><div id="frMain"></div><div id="frDetails"></div><div id="frWarnings"></div></section></div>'+
 '<footer><div id="frStatus" role="status" aria-live="polite"></div><button id="frCSV">Table CSV</button><button id="frPairs">Pairs CSV</button>'+
 '<button id="frJSON">Review JSON</button><button id="frDraw" class="primary">Open copy in editor</button></footer>'

export function openFragmentReview({io,save,records=[],omitted=0,mode='fragments',draw,drawLabel,notify,combine}){
  const dlg=node('dialog','',{id:'fragmentReview'})
  dlg.innerHTML=shell
  dlg.setAttribute('aria-labelledby','frTitle')
  document.body.append(dlg)
  const get=id=>dlg.querySelector('#fr'+id)
  const main=get('Main'),detail=get('Details'),text=get('Text'),method=get('Method'),cores=get('Cores')
  const groupMode=()=>mode==='rgroups'
  let source=[],chosen=new Set(),current=0,answer=null,input=null,origin='',cuts=[],draft=[],dirty=false
  let row=0,serial=0,busy=false,valid=false
  function say(message,bad=false){
    get('Status').textContent=message
    get('Status').classList.toggle('frError',bad)
  }
  const safe=fn=>async e=>{
    try{await fn(e)}catch(err){
      if(dlg.open)say(err.message,true)
      else notify?.(err.message,true)
    }
  }
  const click=(id,fn)=>get(id).onclick=safe(fn)
  const button=(label,fn,id='')=>node('button',label,{id,onclick:safe(fn)})
  const label=(input,caption)=>{const l=node('label');l.append(input,caption);return l}
  function controls(){
    const ready=!busy&&valid&&!!answer
    get('Run').disabled=busy||(groupMode()?(!chosen.size||chosen.size>32||!cores.value.trim()):!text.value.trim())
    get('Run').textContent=busy?'Checking…':dirty?'Verify join':groupMode()?'Compare groups':method.value==='recap'?'Inspect catalog':method.value==='brics'?'Cut with BRICS':cuts.length?'Cut '+cuts.length+' & verify':'Inspect bonds'
    get('Clear').hidden=groupMode()||!cuts.length||method.value!=='manual'
    get('Restore').disabled=!records.length
    get('Draw').disabled=!draw||!ready||!copyText(answer,row)
    get('Draw').title=get('Draw').disabled?'Verify a joined molecule or select a verified row first.':'Review a separate 2D graph. Original coordinates are unchanged.'
    get('CSV').disabled=!save||!ready||!(answer.rows||answer.pieces)?.length
    get('JSON').disabled=!save||!ready
    get('Pairs').hidden=!groupMode()
    get('Pairs').disabled=!ready||!answer.pairs?.length||!save
    get('Total').textContent=chosen.size+' of '+source.length+' selected · limit 32'
    get('Origin').textContent=groupMode()?origin:(source[current]?.source||'Pasted structure')
    get('Origin').title=get('Origin').textContent
    get('Body').setAttribute('aria-busy',String(busy))
    if(get('Pair'))get('Pair').disabled=busy
    const verify=get('Verify')
    if(verify)verify.disabled=busy
  }
  function invalidate(message){
    ++serial;busy=valid=false
    say(message);controls()
  }
  function reset(){
    answer=input=null;row=0;cuts=[];draft=[];dirty=false
    get('Bonds').replaceChildren()
    get('Warnings').replaceChildren()
    detail.replaceChildren()
    main.replaceChildren(node('h3',groupMode()?'Which parts differ across the series?':'Where should the molecule split?'),
      node('p',groupMode()?'Select the structures and specify a common core. The comparison keeps unmatched records and checks whether each core and its side groups can rebuild the original.':
      'Inspect a molecule to see its numbered atoms. Choose cut positions on the drawing or from the bond list. Rejoin the labeled pieces to check the result.'),
      node('small','Use Example for a short walkthrough with local data.'))
    invalidate(groupMode()?'Choose a core and up to 32 records.':'Inspect a source of up to 128 atoms. Check estimated bond orders on imported structures.')
  }
  function fillRecords(){
    const boxes=source.map((r,i)=>{
      const cb=node('input','',{type:'checkbox',checked:chosen.has(i)})
      cb.onchange=()=>{
        if(cb.checked)chosen.add(i);else chosen.delete(i)
        reset()
        if(chosen.size>32)say('Reduce the selection to 32 records or fewer.',true)
      }
      const line=label(cb,short(r));line.title=r.source||r.id
      return line
    })
    get('Records').replaceChildren(...boxes)
    get('Record').replaceChildren(...source.map((r,i)=>new Option(short(r),i)),new Option('Paste a molecule…',-1))
    get('Record').value=current
    text.value=source[current]?.text||''
  }
  function load(list,title){
    source=list;origin=title;current=list.length?0:-1
    chosen=new Set(list.map((_,i)=>i))
    fillRecords();reset()
    if(omitted&&list===records)say(omitted+' unavailable or over the project preview limit. Review which records are present.',true)
    if(groupMode()&&chosen.size>32)say('Select up to 32 of the loaded compounds for comparison.',true)
  }
  function changeMode(next){
    mode=next
    get('Single').setAttribute('aria-pressed',String(!groupMode()))
    get('Series').setAttribute('aria-pressed',String(groupMode()))
    get('R').hidden=!groupMode();get('Mol').hidden=groupMode()
    reset()
  }
  function hint(){
    get('Hint').textContent=({manual:'Choose up to 12 bonds. The order you select them sets the attachment labels.',brics:'Split at supported BRICS sites, then verify the labeled pieces together.',recap:'Inspect the first RECAP cuts. These are alternative fragments and cannot be joined as a single set.'})[method.value]
  }
  const selected=()=>source.filter((_,i)=>chosen.has(i))
  function query(pair=0,edit=false){
    return groupMode()?groupInput(selected(),cores.value,pair):fragmentInput(text.value,method.value,cuts,answer,edit?draft:null)
  }
  async function check(pair=0,edit=false){
    if(busy)return
    const params=query(pair,edit)
    const token=++serial
    busy=true;valid=false;controls()
    say('Checking with local RDKit…')
    try{
      const data=await io.compute('request',{action:'chemistry',op:mode,params})
      if(token!==serial||!dlg.open)return
      input=params;answer=data;valid=true;dirty=false
      if(groupMode())renderGroups()
      else renderPieces()
      get('Warnings').replaceChildren(...(data.warnings||[]).map(s=>node('p',s)))
      if(!groupMode()||!data.pairs.length)get('Pane').scrollTop=0
    }catch(e){
      if(token===serial&&dlg.open)say(e.message,true)
    }finally{if(token===serial&&dlg.open){busy=false;controls()}}
  }
  function toggleBond(index,on){
    if(!retain())return false
    if(on&&cuts.length>=12){say('Choose up to 12 bonds.',true);return false}
    if(on)cuts.push(index);else cuts=cuts.filter(i=>i!==index)
    dirty=false
    for(const n of dlg.querySelectorAll('[data-bond]')){
      const k=cuts.indexOf(+n.dataset.bond)
      if(n.type==='checkbox')n.checked=k>=0
      else{
        n.setAttribute('aria-pressed',String(k>=0))
        n.textContent=k>=0?k+1:'+'
      }
    }
    detail.replaceChildren(node('p',cuts.length?'Cut bonds in this order: '+positions(cuts)+'. Run the check to see labeled pieces.':'Choose a bond to split the structure.'))
    get('Warnings').replaceChildren()
    invalidate('Cut selection changed. Check the new pieces before exporting.')
    return true
  }
  function drawParent(data){
    const frame=block('frSource',picture(data.svg,'Numbered parent structure '+data.smiles))
    const list=block('frBondList')
    for(const bond of data.bonds){
      const on=cuts.includes(bond.index)
      const cb=node('input','',{type:'checkbox',checked:on,disabled:method.value!=='manual'||!bond.eligible})
      cb.dataset.bond=bond.index
      cb.onchange=()=>{if(!toggleBond(bond.index,cb.checked))cb.checked=!cb.checked}
      const line=label(cb,bond.description)
      if(!bond.eligible)line.append(node('small',bond.reason))
      line.title=bond.reason||bond.description
      list.append(line)
      if(cb.disabled||!bond.midpoint)continue
      const mark=button(on?String(cuts.indexOf(bond.index)+1):'+',()=>toggleBond(bond.index,!cuts.includes(bond.index)))
      mark.dataset.bond=bond.index
      mark.setAttribute('aria-label','Cut '+bond.description)
      mark.setAttribute('aria-pressed',String(on));mark.title=bond.description
      mark.style.left=(100*bond.midpoint[0])+'%'
      mark.style.top=(100*bond.midpoint[1])+'%'
      frame.append(mark)
    }
    get('Bonds').replaceChildren(node('h3','Bonds · '+data.bonds.filter(b=>b.eligible).length+' available'),list)
    main.replaceChildren(node('h3','Source · '+(short(source[current]||{})||'Pasted molecule')),frame,node('code',data.smiles))
  }
  function renderPieces(){
    const data=answer
    cuts=[...data.cuts];draft=data.pieces.map(p=>p.smiles)
    drawParent(data)
    const catalog=data.method==='recap'
    const list=block('frPieces')
    for(const [i,p] of data.pieces.entries()){
      const card=block('frPiece',node('strong',p.id+(p.edited?' · Edited':'')),picture(p.svg,p.smiles))
      if(!catalog&&data.joined){
        const box=node('textarea','',{value:p.smiles,rows:2,spellcheck:false})
        box.setAttribute('aria-label','Mapped SMILES for '+p.id)
        box.oninput=()=>{
          draft[i]=box.value;dirty=true
          const result=get('Product')
          if(result)result.hidden=true
          invalidate('Piece changed. Verify to refresh the drawings and joined molecule.')
        }
        const l=node('label','Mapped SMILES');l.append(box);card.append(l)
      }else card.append(node('code',p.smiles))
      if(p.labels.length)card.append(node('small','Labels '+p.labels.join(', ')))
      if(combine&&!catalog&&p.labels.length>=2&&p.labels.length<=4)
        card.append(coreTools(p.smiles))
      if(p.atoms.length)card.append(node('small','Source atoms '+positions(p.atoms)))
      list.append(card)
    }
    const group=block('frRow',node('h3',data.pieces.length+(catalog?' catalog entries':' pieces')))
    detail.replaceChildren()
    if(data.pieces.length){
      detail.append(group)
      if(!catalog&&data.joined)detail.append(node('small','Edit the mapped SMILES to replace a piece. Keep each numbered attachment once in its original field.'))
      detail.append(list)
    }
    if(!data.joined){
      say(catalog?'First-level RECAP products · review only.':'Select a bond on the drawing or in the list to begin.')
      return
    }
    group.append(button('Reset pieces',()=>retain()&&check(),'frOriginal'),button('Verify join',()=>check(0,true),'frVerify'))
    const joined=data.joined
    const heading=joined.identical?'Original graph recovered':'Edited graph · verified join'
    const result=block('frProduct',node('h3',heading),picture(joined.svg,joined.smiles),node('code',joined.smiles))
    result.id='frProduct'
    detail.append(result)
    say(heading+' · '+data.pieces.length+' pieces · RDKit '+data.rdkit+'.')
  }
  function coreTools(core){
    const actions=block('frRow',button('Use as library core',()=>libraryCore(core)))
    const table=siteCatalog(answer,core)
    if(table&&save){
      const exportSites=button('Save site CSV',async()=>{
        if(!valid||busy)throw Error('Check the current structure before exporting.')
        if(await save('fragment-sites.csv',table))say('Saved the matching branches. Choose Use as library core, then open this CSV.')
      })
      exportSites.title='Export the single-ended fragments matching this core. Source rows and repeated choices stay distinct.'
      actions.append(exportSites)
    }
    return actions
  }
  function libraryCore(core){
    if(!valid||busy)throw Error('Check the current structure before using it as a core.')
    dlg.addEventListener('close',safe(()=>combine(core)),{once:true})
    dlg.close()
  }
  function renderGroups(){
    const data=answer
    const matched=data.rows.filter(r=>r.verified).length
    const grid=node('table'),head=grid.createTHead().insertRow(),body=grid.createTBody()
    for(const name of ['Compound','Rebuild','Core',...data.labels])head.append(node('th',name,{scope:'col'}))
    const selectRow=i=>{
      row=i
      const r=data.rows[i]
      for(const [n,b] of [...body.querySelectorAll('button')].entries())b.setAttribute('aria-pressed',String(n===i))
      const items=[node('h3',short(r)+' · '+(r.verified?'verified':r.status)),node('small',[r.id,r.source].filter(Boolean).join(' · '))]
      if(r.reason)items.push(node('p',r.reason))
      if(r.core)items.push(node('p','Labeled core'),node('code',r.core),node('small','Matching cores '+positions(r.coreMatches)+' · '+r.mappingCount+' possible placements'))
      const labels=r.core?.match(/\[\*:\d+\]/g)||[]
      if(combine&&r.verified&&labels.length>=2&&labels.length<=4)items.push(coreTools(r.core))
      if(r.smiles)items.push(node('p','Source'),node('code',r.smiles))
      if(r.verified&&r.rebuilt)items.push(node('p','Rebuilt molecule'),node('code',r.rebuilt))
      const groupAtoms=Object.entries(r.groupAtoms||{}).map(([key,ids])=>key+' → '+(positions(ids)||'H')).join(' · ')
      if(groupAtoms)items.push(node('small','Source atom numbers · '+groupAtoms))
      inspect.replaceChildren(...items)
      controls()
    }
    const inspect=block('frRowInfo')
    inspect.setAttribute('aria-live','polite')
    for(const [i,r] of data.rows.entries()){
      const tr=body.insertRow()
      tr.insertCell().append(button(short(r),()=>selectRow(i)))
      tr.insertCell().textContent=r.verified?'Verified':r.status
      tr.insertCell().textContent=r.coreIndex>=0?'#'+(r.coreIndex+1)+(r.coreMatches.length>1?' *':''):'—'
      for(const key of data.labels)tr.insertCell().append(node('code',r.groups[key]||'—'))
      if(!r.verified)tr.className='frUnmatched'
    }
    const scroller=block('frTable',grid)
    scroller.tabIndex=0
    main.replaceChildren(node('h3',matched+' of '+data.rows.length+' original graphs recovered'),scroller,inspect)
    detail.replaceChildren(node('h3','Single-position changes'))
    if(data.pairs.length){
      const picker=node('select','',{id:'frPair'})
      picker.setAttribute('aria-label','Compare a matched pair')
      for(const [i,p] of data.pairs.entries())picker.append(new Option(p.label+' · '+short(data.rows[p.left])+' / '+short(data.rows[p.right]),i))
      picker.value=data.selectedPair
      picker.onchange=safe(()=>{if(!busy)return check(+picker.value)})
      const p=data.pairs[data.selectedPair]
      const images=block('frPair')
      for(const side of ['left','right']){
        const r=data.rows[p[side]]
        const atoms=positions(p[side+'Atoms'])
        const select=button(short(r),()=>selectRow(p[side]))
        select.title='Select this row for inspection or export to the editor'
        images.append(block('frMember',select,picture(data[side+'Svg'],short(r)+' · '+p.label+' '+r.groups[p.label]),
          node('code',r.groups[p.label]),node('small',atoms?'Changed atoms '+atoms:'Hydrogen position')))
      }
      detail.append(picker,images,node('small','Highlights show the changed group on each molecule. Only verified rows with one changing site on the same labeled core are paired.'))
      selectRow(p.left)
    }else{
      detail.append(node('p','No verified pair differs at just one site. Review the unmatched rows or try a different core.'))
      selectRow(Math.max(0,data.rows.findIndex(r=>r.verified)))
    }
    say(matched+' verified · '+(data.rows.length-matched)+' other rows · '+data.pairs.length+' pairs · RDKit '+data.rdkit)
  }
  function chooseSource(index){
    current=index
    text.value=source[index]?.text||''
    reset()
    if(index<0)text.focus()
    else return check()
  }
  const retain=()=>!dirty||confirm('Discard unverified fragment edits?')
  const activate=next=>{
    if(mode===next||!retain())return
    changeMode(next)
    if(!groupMode()&&text.value.trim())return check()
  }
  click('Single',()=>activate('fragments'))
  click('Series',()=>activate('rgroups'))
  click('Demo',async()=>{
    if(!retain())return
    if(groupMode()){
      cores.value='c1ccccc1'
      load(sample(),'Example series')
    }else{
      method.value=lastMethod='manual';hint()
      load([{id:'example',name:'Ethyl phenylcarbamate',source:'Local example',text:'CCOC(=O)Nc1ccccc1'}],'Example')
      cuts=[1,5]
    }
    await check()
  })
  click('Restore',()=>{if(retain()){load(records,'Original records');if(!groupMode()&&text.value)return check()}})
  click('Open',async()=>{
    const file=await io.open('series')
    if(!file||!dlg.open||!retain())return
    load(importSeries({...file,name:file.name+file.ext}),file.name)
    if(!groupMode())await check()
  })
  click('Replace',()=>{load(groupText(get('Paste').value),'Pasted collection');get('PasteBox').open=false})
  click('Benzene',()=>{cores.value='c1ccccc1';reset()})
  click('All',()=>{chosen=new Set(source.map((_,i)=>i));fillRecords();reset()})
  click('None',()=>{chosen.clear();fillRecords();reset()})
  click('Clear',()=>{if(retain()){reset();return check()}})
  click('Run',()=>dirty?check(0,true):check())
  get('Record').onchange=safe(()=>{
    if(!retain()){get('Record').value=current;return}
    return chooseSource(+get('Record').value)
  })
  let lastMethod=method.value
  method.onchange=safe(()=>{
    if(!retain()){method.value=lastMethod;return}
    lastMethod=method.value
    reset();hint()
    if(text.value.trim())return check()
  })
  cores.oninput=()=>reset()
  text.onbeforeinput=e=>{if(!retain())e.preventDefault()}
  text.oninput=()=>{current=-1;get('Record').value=-1;reset()}
  async function exportReview(kind){
    if(!answer||!valid||busy)return
    const file=kind==='json'?mode+'.json':kind==='pairs'?'matched-pairs.csv':mode+'.csv'
    const src=groupMode()?origin:current<0?'Pasted structure':{id:source[current].id,name:source[current].name,source:source[current].source}
    const contents=kind==='json'?JSON.stringify(makeReport(input,answer,src),null,2):kind==='pairs'?pairCSV(answer):reviewCSV(answer)
    if(await save(file,contents))say('Saved '+file+'.')
  }
  for(const [id,type] of [['CSV','csv'],['Pairs','pairs'],['JSON','json']])click(id,()=>exportReview(type))
  if(drawLabel)get('Draw').textContent=drawLabel
  click('Draw',()=>{
    const smiles=copyText(answer,row)
    if(!valid||!smiles||busy)return
    dlg.addEventListener('close',safe(()=>draw(smiles)),{once:true})
    dlg.close()
  })
  click('Close',()=>{if(retain())dlg.close()})
  dlg.oncancel=e=>{if(!retain())e.preventDefault()}
  dlg.onclose=()=>{++serial;dlg.remove()}
  dlg.onkeydown=e=>{
    e.stopPropagation()
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();get('Run').click()}
  }
  changeMode(mode);hint()
  load(records,'Original records')
  dlg.showModal()
  if(groupMode())cores.focus()
  else if(text.value.trim())safe(()=>check())()
  else text.focus()
  return dlg
}
