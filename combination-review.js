import {exampleCore,exampleCSV,combinationParams,checkSample,reviewedPlan,selectedSmiles} from './combination-review-model.js'

const make=(tag,...children)=>{const el=document.createElement(tag);el.append(...children);return el}
const number=n=>n.toLocaleString()
const verdict={accepted:'Accepted',duplicate:'Duplicate',invalid:'Invalid'}
const shell='<header><h2 id="comboTitle">Multi-site combinations</h2>'+
  '<button id="comboVariations">Structure variations…</button><button id="comboExample" class="outline">Local example</button><button id="comboClose">Done</button></header>'+
  '<div id="comboBody"><aside aria-label="Library inputs"><div id="comboInputs">'+
    '<label for="comboCore">Core SMILES</label><textarea id="comboCore" rows="3" spellcheck="false" placeholder="[*:1]c1ccc([*:2])cc1"></textarea>'+
    '<small>Mark two to four sites with unique numbers. Each fragment needs the matching attachment label.</small>'+
    '<label for="comboFile">Fragment CSV</label><div class="comboLine"><input type="text" id="comboFile" spellcheck="false" placeholder="Choose a local file">'+
    '<button class="outline" id="comboPick">Browse…</button></div>'+
    '<details id="comboTemplate"><summary>CSV format and example</summary><small>Use UTF-8 text with up to 1,000 rows and 5 MiB. Give each fragment a short ID.</small>'+
    '<pre id="comboCSV"></pre><small>The local example pairs two choices at each site. Swapping methyl and chlorine gives the same structure on this symmetric core.</small></details>'+
    '<label for="comboLimit">Attempt limit</label><input type="number" min="1" max="10000" step="1" id="comboLimit" value="100">'+
    '<small>Set a cap from 1 to 10,000 before duplicate and invalid structures are filtered. Each product can have up to 128 atoms.</small></div>'+
    '<div id="comboActions"><button id="comboRun" class="primary" aria-keyshortcuts="Control+Enter">Preview combinations</button></div></aside>'+
    '<section id="comboView" tabindex="0" aria-label="Combination preview"><div id="comboWelcome"><h3>Preview a library before scheduling</h3>'+
    '<p>Choose a core and one file of fragments. Each combination takes one fragment per site. Preview the first few results and see how many attempts the full task would make.</p>'+
    '<small>Try Local example to explore four combinations. This creates a small CSV on this computer.</small></div>'+
    '<div id="comboResult" hidden><div id="comboSummary"></div><div id="comboGrid">'+
    '<section aria-label="Sample rows"><h3 id="comboCount"></h3><div id="comboRows"></div></section>'+
    '<section id="comboDetail" aria-label="Selected combination"></section></div>'+
    '<details id="comboProvenance"><summary>Inputs and preview method</summary><div id="comboSource"></div></details>'+
    '<small>Accepted structures passed a graph check. Synthesis, activity and binding remain untested. Only the sample is reviewed here.</small></div>'+
    '</section></div><footer><span id="comboStatus" role="status" aria-live="polite"></span>'+
    '<button id="comboDraw" class="outline">Open copy in editor</button><button id="comboQueue" class="primary">Review in Scheduler…</button></footer>'

export function openCombinationReview({io,save,notify,queue,initial,draw,variations}){
  const dlg=make('dialog')
  dlg.id='combinationReview'
  dlg.setAttribute('aria-labelledby','comboTitle')
  dlg.innerHTML=shell
  document.body.append(dlg)
  const el=id=>dlg.querySelector('#combo'+id)
  let review=null,selected=-1,busy=false,serial=0
  const say=(text,bad=false)=>{
    el('Status').textContent=text
    el('Status').classList.toggle('comboError',bad)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dlg.open)say(e.message,true);else notify?.(e.message,true)}}
  const click=(id,fn)=>el(id).onclick=guard(fn)
  const input=()=>combinationParams({core:el('Core').value,file:el('File').value,limit:el('Limit').valueAsNumber})
  function controls(){
    el('Body').setAttribute('aria-busy',String(busy))
    el('Welcome').hidden=!!review
    el('Result').hidden=!review
    el('Example').disabled=busy||!save
    el('Pick').disabled=busy
    el('Run').disabled=busy||!el('File').value.trim()||!el('Core').value.trim()
    el('Draw').disabled=busy||!draw||review?.data.rows[selected]?.status!=='accepted'
    el('Queue').disabled=busy||!queue||!review
  }
  function reset(){
    serial++;review=null;selected=-1;busy=false
    for(const key of ['Rows','Detail','Summary','Source'])el(key).replaceChildren()
    el('File').title=el('File').value
    say('Local preview · Ctrl+Enter to check. No job will start here.')
    controls()
  }
  function select(index){
    const row=review.data.rows[index],box=el('Detail')
    selected=index
    const heading=make('h3','Combination '+(index+1)+' · '+verdict[row.status])
    box.replaceChildren(heading)
    const svg=row.status==='duplicate'?review.data.rows[row.duplicate_of-1].svg:row.svg
    if(svg?.includes('<svg')){
      const img=make('img')
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      img.alt='Sample structure with '+row.parts.map(p=>p.id+' at site '+p.site).join(', ')
      box.append(img)
    }
    if(row.error)box.append(make('p',row.error))
    if(row.status==='duplicate')box.append(make('p','Same structure as combination '+row.duplicate_of+'. The duplicate remains traceable to its input rows.'))
    if(row.smiles)box.append(make('code',row.smiles))
    const table=make('table')
    table.createTHead().insertRow().append(make('th','Site'),make('th','Fragment ID'),make('th','CSV row'))
    const body=table.createTBody()
    for(const part of row.parts){
      const tr=body.insertRow()
      for(const v of [part.site,part.id,part.row])tr.insertCell().textContent=v
    }
    box.append(table,make('small','Sample ID · '+row.id))
    Array.from(el('Rows').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
    controls()
  }
  function show(){
    const {data,totals,params}=review
    const stats=make('div',...[[data.total,'Possible'],[data.count,'Within cap'],[data.total-data.count,'Beyond cap']].map(
      ([n,label])=>make('div',make('strong',number(n)),make('span',label))))
    stats.className='comboStats'
    el('Summary').replaceChildren(stats,make('p','Sample only · '+totals.accepted+' accepted · '+totals.duplicate+' duplicate · '+totals.invalid+' invalid'))
    el('Count').textContent='First '+data.rows.length+' of '+number(data.count)+' attempts'
    for(const [i,row] of data.rows.entries()){
      const b=make('button',make('strong',(i+1)+' · '+row.parts.map(p=>p.id).join(' + ')),make('small',verdict[row.status]))
      b.className='combo'+row.status
      b.onclick=()=>select(i)
      b.setAttribute('aria-controls','comboDetail')
      b.onkeydown=e=>{
        const next={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:data.rows.length-1}[e.key]
        if(!Number.isInteger(next))return
        e.preventDefault()
        const index=Math.max(0,Math.min(data.rows.length-1,next))
        select(index);el('Rows').children[index].focus()
      }
      el('Rows').append(b)
    }
    el('Source').replaceChildren(make('p','RDKit '+data.rdkit+' · Sites '+data.sites.join(', ')+' · Limit '+number(params.limit)),
      make('code',params.core),make('p',params.file),make('code','CSV SHA-256 · '+params.sha256),
      make('p','The preview checks at most six combinations. Duplicate rows count toward the cap. The Scheduler form receives this file checksum so the input can be verified.'))
    select(Math.max(0,data.rows.findIndex(row=>row.status==='accepted')))
    el('View').scrollTop=0
    say('Review in Scheduler opens an editable task. Nothing has been submitted.')
  }
  async function run(){
    if(busy)return
    reset()
    const params=input(),token=serial
    busy=true;controls();say('Checking the local CSV and sample structures…')
    try{
      const data=await io.compute('request',{action:'chemistry',op:'combinationPreview',params})
      if(!dlg.open||token!==serial)return
      review=checkSample(params,data)
      show()
    }catch(e){
      if(token===serial){review=null;say(e.message,true)}
    }finally{if(token===serial){busy=false;controls()}}
  }
  async function pick(example){
    if(busy)return
    const token=serial
    busy=true;controls()
    try{
      const file=example?await save('fragments.csv',exampleCSV):await io.compute('pick',{kind:'file',extensions:['csv'],title:'Choose fragment CSV'})
      if(!dlg.open||token!==serial||!file)return
      if(typeof file!=='string')throw Error('Choose the saved CSV using Browse.')
      el('File').value=file
      if(example){
        el('Core').value=exampleCore;el('Limit').value='4'
      }
      reset()
      if(example)await run()
    }finally{if(token===serial){busy=false;controls()}}
  }
  const leave=fn=>{dlg.addEventListener('close',guard(fn),{once:true});dlg.close()}
  for(const key of ['File','Core','Limit'])el(key).oninput=reset
  el('CSV').textContent=exampleCSV
  el('Queue').title='Choose the task settings in Compute Scheduler before submitting.'
  el('Draw').title='Open an accepted sample as a separate 2D copy.'
  el('Variations').hidden=!variations
  click('Variations',()=>leave(variations))
  click('Close',()=>dlg.close())
  click('Pick',()=>pick(false))
  click('Example',()=>pick(true))
  click('Run',run)
  click('Draw',()=>{
    const smiles=selectedSmiles(review,input(),selected)
    leave(()=>draw(smiles))
  })
  click('Queue',()=>{
    const plan=reviewedPlan(review,input())
    leave(()=>queue(plan))
  })
  dlg.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();el('Run').click()}
  }
  dlg.onclose=()=>{serial++;dlg.remove()}
  el('File').value=initial?.file||''
  el('Core').value=initial?.core||''
  el('Limit').value=String(initial?.limit??100)
  reset();dlg.showModal()
  el(el('Core').value?'Pick':'Core').focus()
  return dlg
}
