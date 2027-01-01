import {schemes,sequence,newAntibody,collectionOptions,comparisonPair,demoAntibody} from './patient-antibody-model.js'

const node=(tag,text,cls)=>{
  const n=document.createElement(tag)
  if(text!==undefined)n.textContent=text
  if(cls)n.className=cls
  return n
}
function control(tag,id,text){
  const n=node(tag,text)
  n.id='pcAb'+id
  return n
}
function field(text,input){
  const l=node('label',text)
  l.htmlFor=input.id
  l.append(input)
  return l
}
const heading=record=>[record.specimen,record.date].filter(Boolean).join(' · ')
const summary=record=>'H '+record.heavy.length+' aa   ·   L '+record.light.length+' aa'
function properties(rows){
  const list=node('dl',undefined,'pcAbProps')
  for(const [key,val] of rows){
    const block=node('div')
    block.append(node('dt',key),node('dd',val||'Unknown'))
    list.append(block)
  }
  return list
}
function chainView(label,letters){
  const section=node('section',undefined,'pcAbSequence')
  const name=node('h4',label+' chain')
  const unknown=[...letters].filter(x=>x==='X').length
  name.append(node('span',letters.length+' aa'+(unknown?' · '+unknown+' unknown':'')))
  const sequence=node('code',letters.match(/.{1,10}/g).join(' '))
  sequence.tabIndex=0
  section.append(name,sequence)
  return section
}

export async function antibodyPanel({panel,chart,io,readOnly,selected,onNew,onSave,onReview,onBrowse,safe,active}){
  panel.id='pcAntibody'
  panel.setAttribute('aria-label','Antibody pairs on this chart')
  const loading=node('p','Reading local references…')
  loading.setAttribute('role','status')
  panel.append(loading)
  let versions=[],versionWarning=''
  try{
    const {openVault}=await import('./antibody-vault.js')
    versions=(await (await openVault(io)).versions()).filter(v=>!v.unavailable)
    if(!versions.length)versionWarning='No local reference versions available.'
  }catch{versionWarning='The local reference library could not be read. Reopen this view after restoring the library.'}
  const pairs=chart.demo?[demoAntibody(JSON.parse(await io.example('fab-domains')))]:chart.antibodies||[]
  if(!active())return
  const version=id=>versions.find(v=>v.id===id)
  const rail=node('section',undefined,'pcAbRail'),detail=control('section','Detail')
  rail.setAttribute('aria-label','Pair list')
  const title=node('h4',chart.demo?'Training pair':'Saved pairs · '+pairs.length)
  const list=node('div',undefined,'pcAbList')
  function button(id,text,fn,cls='outline'){
    const b=control('button',id,text)
    b.type='button'
    b.className=cls
    b.onclick=safe(fn)
    return b
  }
  function show(record,focus=false){
    panel.closest('dialog').querySelector('#pcError').textContent=''
    for(const row of list.children)row.setAttribute('aria-pressed',String(row.dataset.id===record?.id))
    detail.replaceChildren()
    if(!record){
      if(readOnly){
        detail.append(node('h3','No antibody sequences on file'),node('p','Public samples retain their original records. Create a local chart to add paired sequences.'),
          button('Create','New chart…',onNew,'primary'))
        return
      }
      return edit(focus)
    }
    const v=version(record.version)
    const actions=node('div',undefined,'pcAbActions')
    const review=button('Review','Review in Designer',()=>onReview(comparisonPair(record)),'primary')
    review.disabled=!v
    if(!readOnly){
      const remove=button('Remove','Remove pair…',()=>{
        const confirm=button('Confirm','Remove pair',()=>onSave(pairs.filter(p=>p.id!==record.id)),'outline')
        const cancel=button('Cancel','Cancel',()=>{show(record);detail.querySelector('#pcAbRemove').focus()})
        actions.replaceChildren(node('small','Remove this pair from the chart?'),cancel,confirm)
        cancel.focus()
      },'')
      actions.append(remove)
    }
    actions.append(review)
    const lead=node('div',undefined,'pcAbLead')
    lead.append(node('h3',record.library),node('small',chart.demo?'Synthetic link · public sequences from PDB 1FDL':'Saved on this device'))
    detail.append(lead,properties([['Specimen',heading(record)],['Numbering',schemes[record.scheme]],
      ['Reference version',v?.label||'Unavailable']]))
    if(!v)detail.append(node('p',versionWarning||'Reference version unavailable. Restore the original version to compare this pair.','pcAbWarning'))
    const ref=node('small','Reference ID · '+record.version)
    detail.append(ref,chainView('Heavy',record.heavy),chainView('Light',record.light),
      node('small','Designer receives the two sequences, numbering scheme and reference version. Specimen and sequencing library labels stay in this chart.'),
      actions)
  }
  let editor
  function edit(focus){
    if(editor){detail.append(editor);if(focus)editor.querySelector('input,select')?.focus();return}
    const form=editor=node('form')
    form.autocomplete='off'
    form.oninput=()=>{panel.closest('dialog').querySelector('#pcError').textContent=''}
    const select=control('select','Collection'),specimen=control('input','Specimen'),date=control('input','Date')
    const library=control('input','Library'),scheme=control('select','Scheme'),reference=control('select','Reference')
    const heavy=control('textarea','Heavy'),light=control('textarea','Light')
    const source=node('div',undefined,'pcAbFields'),custom=node('div',undefined,'pcAbFields')
    const options=collectionOptions(chart)
    for(const [i,option] of options.entries())select.append(new Option(heading(option),String(i)))
    select.append(new Option('New specimen…',''))
    for(const [k,v] of Object.entries(schemes))scheme.append(new Option(v,k))
    for(const v of versions)reference.append(new Option(v.label+' · '+v.id,v.id))
    specimen.maxLength=library.maxLength=48
    specimen.placeholder='Local code'
    library.placeholder='Library code'
    date.type='date'
    if(options.length)source.append(field('Specimen',select))
    else source.classList.add('pcAbSolo')
    source.append(field('Sequencing library',library))
    custom.append(field('Specimen code',specimen),field('Collection date (optional)',date))
    select.onchange=()=>{custom.hidden=!!select.value}
    select.onchange()
    const prefs=node('div',undefined,'pcAbFields')
    prefs.append(field('Numbering scheme',scheme),field('Reference version',reference))
    form.append(node('h3','Add paired sequences'),source,custom,prefs)
    if(versionWarning)form.append(node('p',versionWarning,'pcAbWarning'))
    for(const [input,name] of [[heavy,'Heavy'],[light,'Light']]){
      input.maxLength=5000
      input.rows=3
      input.spellcheck=false
      input.placeholder='One-letter sequence or one FASTA record'
      const hint=node('small')
      const title=node('span',name+' chain')
      title.append(hint)
      const label=field('',input)
      label.prepend(title)
      form.append(label)
      input.oninput=()=>{
        try{
          const seq=sequence(input.value,name.toLowerCase())
          hint.textContent=seq.length+' aa'
        }catch{hint.textContent=input.value?'Check sequence':''}
      }
    }
    const submit=control('button','Save','Save pair')
    submit.type='submit';submit.className='primary';submit.disabled=!versions.length
    const actions=node('div',undefined,'pcAbActions')
    actions.append(node('small','Use de-identified codes. Each chain accepts 20–800 residues, including X for unknowns. FASTA headers are discarded.'),submit)
    form.append(actions)
    const send=safe(async()=>{
      const chosen=select.value?options[+select.value]:{specimen:specimen.value,date:date.value}
      if(!version(reference.value))throw Error('Choose a local reference version.')
      const pair=newAntibody({...chosen,library:library.value,scheme:scheme.value,
        version:reference.value,heavy:heavy.value,light:light.value},pairs)
      submit.disabled=true
      try{await onSave([...pairs,pair],pair.id)}finally{submit.disabled=false}
    })
    form.onsubmit=e=>{e.preventDefault();void send()}
    detail.append(form)
    if(focus)(options.length?select:library).focus()
  }

  rail.append(title)
  if(!readOnly)rail.append(button('Add','+ Add pair',()=>show(null,true)))
  for(const [i,record] of [...pairs].reverse().entries()){
    const item=button('Pair'+i,'',()=>show(record),'pcAbChoice')
    item.dataset.id=record.id
    item.append(node('strong',record.library),node('span',heading(record)),node('small',summary(record)+' · '+schemes[record.scheme]))
    list.append(item)
  }
  if(!pairs.length)list.append(node('small','No pairs saved yet.'))
  const pdb=node('div',undefined,'pcAbLookup')
  pdb.append(button('Browse','Public templates…',onBrowse),node('small','Peptide Explorer starts with “antibody Fab”. Chart identifiers and sequences stay here.'))
  rail.append(list,pdb)
  panel.replaceChildren(rail,detail)
  show(pairs.find(p=>p.id===selected)||pairs.at(-1))
}
