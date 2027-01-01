import {parseSDF} from './ligand.js'
import {submitted} from './agent-effects.js'

const prefix='Peptide Studio state '
const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi
const valid=x=>{if(!x)throw Error('Ligand preparation provenance is invalid. Regenerate the states from the original record.')}
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
export function sanitizePreparation(p){
  if(p===undefined)return undefined
  valid(!!p&&typeof p==='object')
  const {version,kind,state,conformer,seed,charge,delta,ringRms,sourceSha256,atomMap,rdkit}=p
  const out={version,kind,state,conformer,seed,charge,delta,ringRms,sourceSha256,atomMap,rdkit}
  valid(Object.keys(out).length===Object.keys(p).length&&version==='rdkit-state-1'&&
    ['input','protonation','tautomer'].includes(kind)&&integer(state,1,8)&&(state===1)===(kind==='input')&&
    integer(conformer,1,5)&&integer(seed,1,2147483647)&&integer(charge,-96,96)&&
    Number.isFinite(delta)&&delta>=0&&delta<=8&&Number.isFinite(ringRms)&&ringRms>=0&&ringRms<100&&
    hex(sourceSha256)&&typeof rdkit==='string'&&/^\d{4}\.\d{1,2}\.\d{1,3}$/.test(rdkit)&&
    Array.isArray(atomMap)&&integer(atomMap.length,2,96)&&atomMap.every((x,i)=>integer(x,1,256)&&(!i||atomMap[i-1]<x)))
  return {...out,atomMap:atomMap.slice()}
}

export function preparationFromMol(mol){
  const line=mol?.split(/\r?\n/,3)[2]||''
  if(!line.startsWith(prefix))return undefined
  const p=sanitizePreparation(JSON.parse(line.slice(prefix.length)))
  const record=parseSDF(mol)[0]
  valid(p.atomMap.length===record.heavyAtoms&&p.charge===record.charge)
  return p
}

export const stateFields='<details id="dkStates" hidden><summary>Prepare ligand states &amp; ring conformers</summary>'+
  '<div class="dkStateControls"><p class="dkHint">Local CPU · Protonation and tautomer alternatives are hypotheses. No pH or population is predicted. Review charge and stereo before docking.</p>'+
  '<div class="dkRow dkTriple"><label>Max states<input id="dkStateCount" type="number" min="1" max="8" value="5"></label>'+
  '<label>Shapes per state<input id="dkShapeCount" type="number" min="1" max="5" value="3"></label>'+
  '<label>Seed<input id="dkStateSeed" type="number" min="1" max="2147483647" value="149"></label></div>'+
  '<div class="dkRow"><button id="dkStateSubmit" class="primary">Queue preparation</button><button id="dkStateRefresh">Refresh</button>'+
  '<button id="dkStateQueue" hidden>Scheduler</button></div><p id="dkStateStatus" role="status"></p>'+
  '<div id="dkStateResults" hidden><div id="dkStateList" tabindex="0" role="region" aria-label="Select ligand states"></div>'+
  '<p class="dkHint" id="dkStateInfo"></p><div class="dkRow"><button id="dkAddStates" class="outline">Add to library</button>'+
  '<button id="dkDockStates" class="primary">Review docking</button></div>'+
  '<p class="dkHint">ΔE in kcal/mol is relative to the lowest converged shape within each state. Ring Δ is the largest ring RMSD to the nearest retained shape. Preview shows the ligand in isolation.</p></div></div></details>'

export function stateCaption(p){
  return p.kind+' '+p.state+' · charge '+(p.charge>=0?'+':'')+p.charge+' · shape '+p.conformer+
    ' · seed '+p.seed+' · source '+p.sourceSha256.slice(0,8)
}

export function validateStates(result,source){
  valid(result.protocol==='rdkit-state-1'&&Array.isArray(result.rows)&&integer(result.rows.length,1,40)&&
    result.rows.length<=result.states*result.conformers)
  const seen=new Set()
  const heavy=source.atoms.flatMap((a,i)=>['H','D','T'].includes(a.element)?[]:[i+1])
  for(const row of result.rows){
    const p=preparationFromMol(row.mol)
    valid(p&&p.sourceSha256===result.source&&p.seed===result.seed&&p.rdkit===result.rdkit&&
          p.state<=result.states&&p.conformer<=result.conformers&&
          ['state','conformer','charge','kind','delta','ringRms'].every(k=>row[k]===p[k]))
    const id=p.state+':'+p.conformer
    valid(!seen.has(id))
    seen.add(id)
    const r=parseSDF(row.mol)[0]
    valid(r.is3D&&heavy.length===r.atoms.length&&heavy.every((j,i)=>p.atomMap[i]===j&&
      source.atoms[j-1].element===r.atoms[i].element))
  }
  return result.rows
}
const text=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value})
const stamp=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),
  x=>x.toString(16).padStart(2,'0')).join('')

export function statePicker({dialog,get,on,submit,showQueue,preview,add}){
  let record,token=0,clock,selected=[],job
  const detail=get('States')
  const status=msg=>{get('StateStatus').textContent=msg}
  const busy=flag=>{for(const id of ['StateSubmit','StateRefresh','StateCount','ShapeCount','StateSeed'])get(id).disabled=flag}
  const reset=()=>{
    clearTimeout(clock)
    ++token
    job=null
    selected=[]
    get('StateResults').hidden=get('StateQueue').hidden=true
    get('StateList').replaceChildren()
    status('')
    busy(false)
    preview(null)
  }
  function table(report){
    const rows=validateStates(report,record)
    const table=document.createElement('table'),heading=table.createTHead().insertRow()
    for(const label of ['Use','State · shape','Charge','ΔE','Ring Δ Å']){
      const th=text('th',label)
      th.scope='col'
      heading.append(th)
    }
    const body=table.createTBody()
    const checks=[],pick=[]
    function choose(i){
      const item=rows[i]
      pick.forEach((b,j)=>b.setAttribute('aria-pressed',i===j?'true':'false'))
      get('StateInfo').textContent=item.reason+' · '+item.smiles
      preview(parseSDF(item.mol)[0])
    }
    const review=()=>{
      selected=rows.filter((_,i)=>checks[i].checked)
      get('AddStates').disabled=!selected.length
      get('DockStates').disabled=!selected.length||selected.length>32
      get('DockStates').textContent='Review docking'+(selected.length?' ('+selected.length+')':'')
    }
    for(const [i,row] of rows.entries()){
      const tr=body.insertRow(),box=document.createElement('input')
      const label=row.kind+' '+row.state+'.'+row.conformer
      const b=text('button',label)
      box.type='checkbox'
      box.checked=i===0
      box.setAttribute('aria-label','Include '+label)
      box.onchange=review
      b.type='button'
      b.title='Preview '+label+' in isolation'
      b.onclick=()=>choose(i)
      checks.push(box)
      pick.push(b)
      tr.insertCell().append(box)
      tr.insertCell().append(b)
      for(const field of [(row.charge>=0?'+':'')+row.charge,row.delta.toFixed(2),row.conformer===1?'—':row.ringRms.toFixed(2)])tr.insertCell().textContent=field
    }
    get('StateList').replaceChildren(table)
    get('StateResults').hidden=false
    choose(0)
    review()
    status([...new Set(rows.map(r=>r.state))].length+' states · '+rows.length+' shapes · seed '+report.seed+' · RDKit '+report.rdkit)
  }
  async function refresh(start=false,id=null){
    if(!record||!detail.open||detail.hidden)return
    clearTimeout(clock)
    const n=++token,source=record
    const current=()=>n===token&&dialog.open&&detail.open&&record===source
    const options={states:get('StateCount').valueAsNumber,conformers:get('ShapeCount').valueAsNumber,seed:get('StateSeed').valueAsNumber}
    if(start&&!(integer(options.states,1,8)&&integer(options.conformers,1,5)&&integer(options.seed,1,2147483647))){
      status('Use 1–8 states, 1–5 shapes per state and a positive 32-bit seed.')
      return
    }
    busy(true)
    get('StateResults').hidden=true
    selected=[]
    preview(null)
    status(start?'Submitting preparation…':'Checking Scheduler…')
    try{
      if(start){
        const receipt=await submitted(submit('states-submit',{mol:source.mol,options}),'local')
        if(!current())return
        id=receipt.id
      }
      const result=await submit('states-status',{mol:source.mol,job:id})
      if(!current())return
      job=result.id
      get('StateQueue').hidden=!job
      if(result.state==='Complete'){
        const hash=await stamp(source.mol)
        if(!current())return
        valid(hash===result.report.source)
        table(result.report)
      }else if(result.state==='None')status('No previous preparation for this ligand.')
      else{
        status(result.state+' · '+(result.message||''))
        if(['Queued','Starting','Running','Pausing','Cancelling'].includes(result.state)){
          clock=setTimeout(()=>refresh(false,job),5000)
          get('StateRefresh').disabled=false
          return
        }
      }
    }catch(e){
      if(current())status(e.message||'Could not check preparation.')
    }
    if(current())busy(false)
  }
  function apply(dock){
    if(!selected.length)throw Error('Choose at least one ligand state.')
    add(selected.map(s=>s.mol),dock)
  }
  on('StateSubmit',()=>refresh(true))
  on('StateRefresh',()=>refresh())
  on('StateQueue',()=>showQueue(job))
  on('AddStates',()=>apply(false))
  on('DockStates',()=>apply(true))
  detail.ontoggle=()=>detail.open?refresh():reset()
  dialog.addEventListener('close',()=>{++token;clearTimeout(clock)},{once:true})
  return source=>{
    reset()
    record=source
    detail.hidden=!record||record.approximate||record.heavyAtoms<2||record.heavyAtoms>96||record.atoms.length>256
    if(detail.open&&!detail.hidden)refresh()
  }
}
