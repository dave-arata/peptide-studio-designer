import {parsePDB} from './model.js'
import {chainInfo,suggest,mapping,pairedRows,shiftedControl} from './patient-contacts-model.js'

const node=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(cls)n.className=cls
  return n
}
const chainName=id=>id||'–'
const select=(label,opts)=>{
  const n=node('select')
  n.setAttribute('aria-label',label)
  for(const [value,text] of opts)n.add(new Option(text,value))
  return n
}
const warn=(el,message,warning)=>{
  el.textContent=message
  el.classList.toggle('warning',!!warning)
}

export async function contactPanel({panel,io,docs,current,linked,active,safe,navigate}){
  panel.id='pcComplex'
  const $=id=>panel.querySelector('#cx'+id)
  panel.innerHTML=`
    <div class="cxSources">
      <label>Experimental reference<select id="cxReference"></select><small id="cxRefSource"></small></label>
      <label>Modeled complex<select id="cxModel"></select><small id="cxModelSource"></small></label>
    </div>
    <section class="cxSetup">
      <h4>Partner assignment</h4>
      <p>Assign chains to opposite sides of the interface.</p>
      <div class="cxMap"><b>Reference</b><b>Group</b><b>Model</b></div>
      <div id="cxChains"></div>
      <div id="cxCheck" role="status">Loading local structures…</div>
      <label id="cxReview" hidden><input id="cxConfirm" type="checkbox">I reviewed the partner assignments</label>
      <label class="cxCut">Cutoff (Å) <input id="cxCutoff" type="number" min="2" max="8" step="0.1" value="5"></label>
      <button id="cxCompare" class="primary" disabled>Compare contacts</button>
      <p id="cxNote"></p>
    </section>
    <section class="cxReview">
      <div id="cxSummary" role="group" aria-label="Filter contacts"></div>
      <div id="cxDetail" role="status"></div>
      <div id="cxScroll">
        <table aria-label="Minimum interatomic distances in angstroms">
          <thead><tr><th>Contact</th><th>Partners A · B</th><th>Ref. (Å)</th><th>Model (Å)</th><th class="cxGraph">Distance</th><th>Locate</th></tr></thead>
          <tbody id="cxResults"></tbody>
        </table>
      </div>
      <div class="cxPages"><button id="cxBack" aria-label="Previous contact page">←</button><span id="cxRange"></span>
        <button id="cxNext" aria-label="Next contact page">→</button>
        <span class="flex"></span><span class="cxGraph">○ Reference &nbsp; ● Model &nbsp; ┊ Cutoff</span>
      </div>
    </section>
    <div class="cxFoot">Nearest heavy atoms across groups A and B. Waters, ligands and zero-occupancy atoms are excluded. Results stay local and do not change the chart.</div>`
  const snapshots=docs.flatMap((doc,i)=>{
    if(doc.preview||new Set(doc.model.residues.filter(r=>!r.hetero).map(r=>r.chain)).size<2)return []
    return [{doc,model:doc.model,revision:doc.cursor,name:'Tab '+(i+1)+' · '+doc.name,
      source:(linked.has(doc.entryId)?'Linked · ':'')+doc.source+' · r'+doc.cursor}]
  })
  let samples=[]
  try{
    const text=await io.example('antibody'),shift=shiftedControl(text)
    samples=[{name:'1FDL · Fab and lysozyme',source:'PDB 1FDL · X-ray structure',text,model:parsePDB(text)},
      {name:'1FDL · Shifted control',source:'Synthetic offset · chain Y +3 Å along X',text:shift,model:parsePDB(shift)}]
  }catch{ /* Open tabs remain available without the optional example. */ }
  if(!active())return
  const entries=[...snapshots,...samples]
  let ref,pose,refs,poses,selectors=[],worker,report,filter,page
  const PAGE=60
  const alive=entry=>!entry.doc||docs.includes(entry.doc)&&entry.doc.model===entry.model&&entry.doc.cursor===entry.revision&&!entry.doc.preview
  function clear(message='Choose Compare contacts to update the table.'){
    worker?.terminate();worker=null;report=null
    $('Detail').textContent=message
    $('Summary').replaceChildren()
    $('Results').replaceChildren()
    $('Range').textContent=''
    $('Back').disabled=$('Next').disabled=true
    $('Scroll').hidden=true
    $('Compare').disabled=true
  }
  panel.closest('dialog').addEventListener('close',()=>{worker?.terminate();worker=null},{once:true})
  function read(){
    if(!alive(ref)||!alive(pose))throw Error('A structure changed. Reopen Complex contacts to refresh the entries.')
    return mapping(refs,poses,selectors.map(({role,target})=>({side:role.value,id:poses[+target.value]?.id??null})))
  }
  function check(){
    clear()
    $('Review').hidden=true
    try{
      if(!selectors.length)throw Error('Choose two different multichain structures.')
      const solution=read(),notes=[...solution.warnings]
      const omitted=refs.length-solution.matches.length,unused=poses.length-solution.matches.length
      if(omitted||unused)notes.push('Excluded chains · '+omitted+' reference, '+unused+' model.')
      if(ref.doc)notes.push('Check experimental provenance for this tab.')
      if(!Number.isFinite($('Cutoff').valueAsNumber)||!$('Cutoff').validity.valid)throw Error('Use a cutoff from 2 to 8 Å in 0.1 Å steps.')
      $('Review').hidden=!notes.length
      warn($('Check'),notes.join(' ')||'Unique sequence matches for all assigned chains.',notes.length)
      $('Compare').disabled=!!notes.length&&!$('Confirm').checked
      return solution
    }catch(e){warn($('Check'),e.message,true)}
  }
  function configure(){
    clear()
    selectors=[]
    $('Chains').replaceChildren()
    $('Confirm').checked=false
    $('Review').hidden=true
    ref=entries[+$('Reference').value]
    pose=entries[+$('Model').value]
    $('RefSource').textContent=ref?.source||''
    $('ModelSource').textContent=pose?.source||''
    const control=!!pose&&pose===samples[1]&&ref===samples[0]
    $('Note').textContent=control?'The shifted control illustrates distances. No docking was performed.':'Open structures in Designer to add them here. Only compatible chains are listed.'
    try{
      if(!ref||!pose||pose===ref)throw Error('Choose two different multichain structures.')
      refs=chainInfo(ref.model);poses=chainInfo(pose.model)
      const choices=suggest(refs,poses)
      for(const [i,a] of refs.entries()){
        const name=chainName(a.id),row=node('div',null,'cxMap')
        const role=select('Group for chain '+name,[['A','A'],['B','B'],['omit','Omit']])
        role.value=ref===samples[0]?(a.id==='Y'?'B':'A'):refs.length===2?(i?'B':'A'):'omit'
        const target=select('Model chain for '+name,[[-1,'Choose…'],...choices[i].options.map(id=>[poses.findIndex(c=>c.id===id),chainName(id)])])
        target.value=String(poses.findIndex(c=>c.id===choices[i].id))
        target.disabled=role.value==='omit'
        role.onchange=target.onchange=()=>{
          target.disabled=role.value==='omit'
          $('Confirm').checked=false
          check()
        }
        const source=node('span',name)
        source.append(node('small',a.rows.length+' aa'))
        row.append(source,role,target)
        $('Chains').append(row)
        selectors.push({role,target})
      }
      check()
    }catch(e){warn($('Check'),e.message,true)}
  }
  function compare(){
    const info=check()
    if(!info||$('Compare').disabled)return
    clear('Measuring interfacial distances…')
    try{
      const rows=pairedRows(ref.model,pose.model,info.matches)
      const w=new Worker(new URL('./patient-contacts-worker.js',import.meta.url),{type:'module'})
      worker=w
      const finish=data=>{
        if(worker!==w)return
        w.terminate();worker=null
        if(!active())return
        $('Compare').disabled=false
        if(data.error){warn($('Check'),data.error,true);$('Detail').textContent='No comparison available.';return}
        if(!alive(ref)||!alive(pose)){clear('The model changed. Reopen Complex contacts.');return}
        report=data
        filter='All'
        page=0
        for(const [key,total] of Object.entries({All:data.contacts.length,...data.counts})){
          if(!total&&key==='Uncertain')continue
          const btn=node('button')
          btn.append(node('span',key),node('strong',total))
          btn.dataset.category=key
          btn.onclick=()=>{filter=key;page=0;draw()}
          $('Summary').append(btn)
        }
        draw()
      }
      w.onmessage=e=>finish(e.data)
      w.onerror=()=>finish({error:'Contact reader failed. Try smaller groups.'})
      w.postMessage({rows,cutoff:$('Cutoff').valueAsNumber})
    }catch(e){clear('No comparison available.');warn($('Check'),e.message,true)}
  }
  const jump=(source,sites)=>safe(async()=>{
    if(!active()||!alive(ref)||!alive(pose))throw Error('A source changed. Reopen Complex contacts.')
    await navigate(source,sites)
  })
  function draw(){
    const {counts,contacts,cutoff}=report
    const visible=contacts.filter(r=>filter==='All'||r.state===filter)
    for(const b of $('Summary').children)b.setAttribute('aria-pressed',b.dataset.category===filter)
    const observed=counts.Retained+counts.Lost
    const close=contacts.filter(r=>r.pose.distance<2.2).length
    if(ref===samples[0]&&pose===samples[1])$('Note').textContent='Synthetic shift. Close contacts can include clashes.'
    $('Detail').textContent=(observed?counts.Retained+' of '+observed+' reference contacts retained at '+cutoff+' Å':'No comparable reference contacts at '+cutoff+' Å')+
      (close?' · '+close+' model pairs below 2.2 Å':'')+
      (counts.Uncertain?' · Uncertain pairs have unequal atom coverage.':'')
    $('Back').disabled=page===0
    $('Next').disabled=(page+1)*PAGE>=visible.length
    $('Range').textContent=visible.length?(page*PAGE+1)+'–'+Math.min((page+1)*PAGE,visible.length)+' of '+visible.length:'No matching pairs'
    $('Scroll').hidden=!visible.length
    $('Results').replaceChildren()
    const scale=Math.max(8,Math.ceil(contacts.reduce((max,r)=>Math.max(max,r.ref.distance,r.pose.distance),cutoff)))
    for(const pair of visible.slice(page*PAGE,(page+1)*PAGE)){
      const tr=node('tr'),labels=node('td',pair.ref.labels.join(' · '))
      tr.dataset.category=pair.state
      if(pair.ref.labels.join()!==pair.pose.labels.join())labels.append(node('small',pair.pose.labels.join(' · ')))
      tr.append(node('td',pair.state),labels)
      for(const item of [pair.ref,pair.pose]){
        const cell=node('td',item.distance.toFixed(2));cell.title='Closest atoms · '+item.names;tr.append(cell)
      }
      if(pair.pose.distance<2.2){
        tr.lastChild.className='cxOverlap'
        tr.lastChild.title+=' · Possible overlap below 2.2 Å'
      }
      const plot=node('td',null,'cxGraph')
      const line=node('div',null,'cxLine')
      line.title='0–'+scale+' Å'
      for(const [cls,d] of [['cxThreshold',cutoff],['cxPoint',pair.ref.distance],['cxPoint model',pair.pose.distance]]){
        const dot=node('i',null,cls);dot.style.left=(100*d/scale)+'%';line.append(dot)
      }
      plot.append(line)
      const actions=node('td')
      for(const [label,item,entry] of [['Ref.',pair.ref,ref],['Model',pair.pose,pose]]){
        const b=node('button',label)
        b.onclick=jump(entry,item.sites)
        b.title='Locate '+item.labels.join(' and ')+' in Designer'
        b.setAttribute('aria-label',label+' · '+b.title)
        actions.append(b)
      }
      tr.append(plot,actions)
      $('Results').append(tr)
    }
    $('Scroll').scrollTop=0
  }
  $('Next').onclick=()=>{page++;draw()}
  $('Back').onclick=()=>{page--;draw()}
  $('Compare').onclick=compare
  $('Cutoff').oninput=check
  $('Confirm').onchange=check
  for(const name of ['Reference','Model']){
    const field=$(name)
    entries.forEach((d,i)=>{
      const option=new Option(d.name,i)
      if(name==='Reference'&&d===samples[1])option.disabled=true
      field.add(option)
    })
    field.onchange=configure
  }
  const chosen=snapshots.find(d=>d.doc===current())
  const original=snapshots.find(d=>linked.has(d.doc.entryId)&&d!==chosen)
  const useTabs=snapshots.length>1||!samples.length
  const candidate=useTabs?(chosen??snapshots.at(-1)):samples[1]
  $('Reference').value=String(entries.indexOf(useTabs?(original??snapshots.find(d=>d!==candidate)):samples[0]))
  $('Model').value=String(entries.indexOf(candidate))
  configure()
  if(!useTabs)compare()
}
