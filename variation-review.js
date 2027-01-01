import {modes,readCatalog,variationParams,reviewVariations,queueParams,selectedGraph} from './variation-review-model.js'

const make=(tag,...children)=>{const el=document.createElement(tag);el.append(...children);return el}
const statusNames={accepted:'Accepted',duplicate:'Duplicate',invalid:'Invalid'}
const display=val=>val==null?'Unknown':typeof val==='number'?val.toLocaleString():typeof val==='object'?JSON.stringify(val):String(val)
const shell='<header><h2 id="varTitle">Structure variations</h2><small id="varVersion"></small>'+
  '<button id="varExample" class="outline">Local example</button><button id="varClose">Done</button></header>'+
  '<div id="varBody"><aside aria-label="Variation settings"><div id="varInputs">'+
    '<label for="varMode">Variation type</label><select id="varMode" aria-describedby="varHint"></select>'+
    '<p id="varHint"></p><div id="varRuleGroup" hidden><label id="varRuleLabel" for="varRule">Built-in rule</label><select id="varRule"></select></div>'+
    '<label for="varText" id="varTextLabel">Structure</label><textarea id="varText" rows="7" spellcheck="false" aria-describedby="varLimits"></textarea>'+
    '<div class="varLine"><button class="outline" id="varLoad">Open file…</button><small id="varName"></small></div>'+
    '<small id="varLimits"></small>'+
    '<label for="varLimit">Task attempt cap</label><input type="number" id="varLimit" min="1" max="1000" step="1" value="100" aria-describedby="varCapHint">'+
    '<small id="varCapHint">Choose 1–1,000 attempts. Invalid and duplicate rows count toward the cap.</small></div>'+
    '<div id="varActions"><button id="varRun" class="primary" aria-keyshortcuts="Control+Enter">Preview variations</button></div></aside>'+
    '<section id="varView" tabindex="0" aria-label="Structure preview and method">'+
    '<div id="varIntro"><h3 id="varHeading">Local structure preview</h3><p id="varMethod"></p>'+
    '<p>Try the local example for this method or enter a structure. RDKit checks up to six attempts here. The full task runs separately through Compute Scheduler.</p>'+
    '<small>The original structure stays unchanged. This review never starts a job.</small></div>'+
    '<div id="varResult" hidden><section id="varSummary"></section><div id="varWarnings"></div>'+
    '<div id="varGrid"><section><h3>Sample rows</h3><div id="varRows"></div></section>'+
    '<section id="varDetails" aria-label="Selected sample"></section></div>'+
    '<details id="varNotes"><summary>Method and provenance</summary><div id="varMetadata"></div></details>'+
    '<small>Accepted means the molecular graph passed the local checks. Binding, toxicity and synthetic feasibility remain untested.</small>'+
    '</div></section></div>'+
    '<footer><span role="status" aria-live="polite" id="varStatus"></span>'+
    '<button id="varDraw" class="outline">Open 2D copy</button>'+
    '<label for="varConfirm"><input id="varConfirm" type="checkbox">I reviewed the sample and limit</label>'+
    '<button id="varQueue" class="primary">Draft in Scheduler…</button></footer>'

export function openVariationReview({io,queue,notify,draw,load,initial}){
  const dlg=make('dialog')
  dlg.id='variationReview'
  dlg.setAttribute('aria-labelledby','varTitle')
  dlg.innerHTML=shell
  document.body.append(dlg)
  const get=key=>dlg.querySelector('#var'+key)
  let catalog=null,review=null,mode='',selected=-1,busy=false,serial=0
  const drafts=new Map()
  const say=(msg,bad=false)=>{
    get('Status').textContent=msg
    get('Status').classList.toggle('varError',bad)
  }
  const guard=fn=>async()=>{try{await fn()}catch(e){if(dlg.open)say(e.message,true);else notify?.(e.message,true)}}
  const click=(id,fn)=>get(id).onclick=guard(fn)
  const request=(op,params)=>io.compute('request',{action:'chemistry',op,params})
  const values=()=>({mode:get('Mode').value,rule:get('Rule').value,text:get('Text').value,limit:get('Limit').valueAsNumber})
  const input=()=>variationParams(catalog,values())
  function controls(){
    const loaded=!!catalog
    get('Body').setAttribute('aria-busy',String(busy))
    get('Intro').hidden=!!review
    get('Result').hidden=!review
    get('Example').disabled=busy||!catalog?.examples[mode]?.text
    get('Load').disabled=busy||!loaded||!load
    for(const key of ['Mode','Text','Rule','Limit'])get(key).disabled=!loaded
    get('Run').disabled=busy||(loaded&&(!get('Text').value.trim()||(modes[mode]?.ruleList&&!get('Rule').value)))
    get('Run').textContent=loaded?'Preview variations':busy?'Loading…':'Retry catalog'
    get('Draw').disabled=busy||!draw||review?.data.rows[selected]?.status!=='accepted'
    get('Confirm').disabled=busy||!queue||!review?.totals.accepted
    get('Queue').disabled=get('Confirm').disabled||!get('Confirm').checked
  }
  function reset(){
    serial++;review=null;selected=-1;busy=false
    get('Confirm').checked=false
    for(const id of ['Summary','Rows','Details','Warnings','Metadata'])get(id).replaceChildren()
    say('Ctrl+Enter to preview · No automatic submission')
    controls()
  }
  function changeMode(){
    if(mode)drafts.set(mode,{...values(),name:get('Name').textContent})
    mode=get('Mode').value
    const desc=modes[mode],draft=drafts.get(mode)||{}
    const ruleLabel=desc.ruleList==='templates'?'Reaction template':'Deprotection rule'
    get('Heading').textContent=mode
    get('TextLabel').textContent=desc.input
    get('Hint').textContent=desc.help
    get('Limits').textContent=mode==='Reaction template'?
      'Up to 1 MiB. Use unmapped inputs up to 128 atoms without radicals or separate hydrogen atoms.':
      'One MOL up to 1 MiB or one line up to 8,192 characters. Up to 128 atoms. Use unmapped structures without isotopes, radicals or specified stereo.'
    get('Method').textContent=desc.method
    get('RuleGroup').hidden=!desc.ruleList
    get('RuleLabel').textContent=ruleLabel
    get('Rule').replaceChildren(new Option('Select a rule…',''))
    for(const name of catalog[desc.ruleList]||[])get('Rule').append(new Option(name,name))
    get('Rule').value=draft.rule||''
    get('Name').textContent=draft.name||''
    get('Text').value=draft.text||''
    get('Limit').value=String(draft.limit??100)
    reset()
  }
  async function init(){
    busy=true;controls();say('Reading local RDKit methods…')
    try{
      const result=await request('variationCatalog',{})
      if(!dlg.open)return
      catalog=readCatalog(result)
      get('Version').textContent='RDKit '+catalog.rdkit
      get('Mode').replaceChildren(...catalog.modes.map(s=>new Option(s,s)))
      const start=initial?.mode||catalog.modes[0]
      if(catalog.modes.includes(start)){
        get('Mode').value=start
        if(initial)drafts.set(start,initial)
      }
      changeMode()
      if(!catalog.modes.includes(start))say('The supplied method is unavailable in this RDKit installation.',true)
    }finally{busy=false;controls()}
  }
  function select(index){
    const row=review.data.rows[index],box=get('Details')
    selected=index
    box.replaceChildren(make('h3',row.id+' · '+statusNames[row.status]))
    const svg=row.status==='duplicate'?review.data.rows[row.duplicate_of-1].svg:row.svg
    if(svg?.includes('<svg')){
      const img=make('img')
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      img.alt='Structure for '+row.id+'. The SMILES string follows.'
      box.append(img)
    }
    if(row.error)box.append(make('p',row.error))
    if(row.status==='duplicate')box.append(make('p','Same structure as row '+row.duplicate_of+'. Both source records remain traceable.'))
    if(row.smiles)box.append(make('code',row.smiles))
    const dl=make('dl')
    for(const [key,value] of Object.entries(row.parts)){
      const label=key.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ')
      dl.append(make('dt',label==='rdkit'?'RDKit':label.charAt(0).toUpperCase()+label.slice(1)),make('dd',display(value)))
    }
    box.append(dl)
    Array.from(get('Rows').children).forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)))
    controls()
  }
  function show(){
    const {data,totals,params}=review
    const stats=make('div',...[[data.total,'Possible attempts'],[params.limit,'Task cap'],[data.count,'Previewed']].map(
      ([value,name])=>make('div',make('strong',display(value)),make('span',name))))
    stats.className='varStats'
    get('Summary').replaceChildren(make('h3',params.mode+(params.rule?' · '+params.rule:'')),stats,
      make('p','Sample only · '+totals.accepted+' accepted · '+totals.duplicate+' duplicate · '+totals.invalid+' invalid'))
    const warnings=[...data.warnings]
    if(data.limited)warnings.unshift('The preview reached a limit. Additional attempts may have different results.')
    if(!totals.accepted)warnings.unshift('No accepted structures in this sample. Check the input or rule before drafting a task.')
    get('Warnings').replaceChildren(...warnings.map(s=>make('p',s)))
    get('Grid').hidden=!data.rows.length
    for(const [i,row] of data.rows.entries()){
      const b=make('button',make('strong',(i+1)+' · '+row.id),make('small',statusNames[row.status]))
      b.className='var'+row.status
      b.onclick=()=>select(i)
      b.setAttribute('aria-controls','varDetails')
      b.onkeydown=e=>{
        const dest={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:data.rows.length-1}[e.key]
        if(!Number.isInteger(dest))return
        e.preventDefault()
        const index=Math.max(0,Math.min(data.rows.length-1,dest))
        select(index);get('Rows').children[index].focus()
      }
      get('Rows').append(b)
    }
    get('Metadata').replaceChildren(make('p',modes[params.mode].method),
      make('p','Atom and input line numbers start at one. Duplicate detection compares canonical isomeric SMILES within this sample.'),
      make('p','RDKit '+data.rdkit+' · '+(get('Name').textContent||'Pasted text')),
      make('code','Review SHA-256 · '+params.sha256),
      make('p','The review is tied to the input, method, rule, cap and engine. A task draft still needs submission in Compute Scheduler.'))
    if(data.rows.length)select(Math.max(0,data.rows.findIndex(row=>row.status==='accepted')))
    get('View').scrollTop=0
    say(totals.accepted?'Check the sample before opening a draft. No job has started.':'No accepted sample. The task draft is unavailable.')
  }
  async function inspect(){
    if(busy)return
    if(!catalog)return init()
    reset()
    const params=input(),current=serial
    busy=true;controls();say('Checking the local sample…')
    try{
      const data=await request('variationPreview',params)
      if(!dlg.open||current!==serial)return
      review=reviewVariations(params,data)
      show()
    }catch(e){if(current===serial){review=null;say(e.message,true)}}
    finally{if(current===serial){busy=false;controls()}}
  }
  const leave=fn=>{dlg.addEventListener('close',guard(fn),{once:true});dlg.close()}
  get('Mode').onchange=changeMode
  get('Rule').onchange=get('Limit').oninput=reset
  get('Text').oninput=()=>{get('Name').textContent='';reset()}
  get('Confirm').onchange=controls
  click('Run',inspect)
  click('Example',()=>{
    const demo=catalog.examples[mode]
    get('Rule').value=demo.rule||''
    get('Text').value=demo.text
    get('Name').textContent='Local example'
    return inspect()
  })
  click('Load',async()=>{
    const current=serial,file=await load()
    if(!file||!dlg.open||current!==serial)return
    get('Text').value=file.text
    get('Name').textContent=file.name||'Local record'
    reset()
  })
  click('Draw',()=>{
    const smiles=selectedGraph(review,input(),selected)
    leave(()=>draw(smiles))
  })
  click('Queue',()=>{
    const plan=queueParams(review,input(),get('Confirm').checked)
    leave(()=>queue(plan))
  })
  click('Close',()=>dlg.close())
  dlg.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();get('Run').click()}
  }
  dlg.onclose=()=>{serial++;dlg.remove()}
  dlg.showModal()
  guard(init)()
  return dlg
}
