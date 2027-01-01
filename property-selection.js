// Residue classes are explicit sequence filters. They do not estimate protonation.
const water=r=>r.hetero&&/^(HOH|DOD|WAT|H2O)$/i.test(r.name)
const groups=[
  ['hydrophobic','Hydrophobic','Ala, Val, Ile, Leu, Met, Phe, Trp, Cys. Same group as the surface color scale.','ILVFWAMC'],
  ['charged','Charged','Asp, Glu, Lys, Arg. Histidine is excluded because its charge can vary.','DEKR'],
  ['positive','Basic','Lys and Arg. No charge state is calculated.','KR'],
  ['negative','Acidic','Asp and Glu. No charge state is calculated.','DE'],
  ['aromatic','Aromatic','Phe, Tyr, Trp and His.','FYWH'],
  ['polar','Polar, uncharged','Asn, Gln, Ser, Thr, Tyr and Cys.','NQSTYC'],
  ['protein','Protein residues','All sites classified as polymer residues in this model.',r=>!r.hetero],
  ['helix','Helix','Residues with a helix assignment in this model.',r=>!r.hetero&&r.ss==='helix'],
  ['sheet','Sheet','Residues with a sheet assignment in this model.',r=>!r.hetero&&r.ss==='sheet'],
  ['ligands','Ligands and ions','All nonwater hetero sites, including ions, cofactors and other components.',r=>r.hetero&&!water(r)],
  ['water','Water','Water sites explicitly present in this model.',water]
]
const selected=o=>o.marked?.length?o.marked:o.selected>=0?[o.selected]:[]
export function propertyMatches(doc,key,{chain,selectionOnly=false}={}){
  const rule=groups.find(g=>g[0]===key)?.[3]
  if(!rule)throw Error('Choose an available residue or component group.')
  const filter=selectionOnly?new Set(selected(doc.options)):null
  const matches=[]
  doc.model.residues.forEach((r,i)=>{
    if((chain!==undefined&&chain!==r.chain)||(filter&&!filter.has(i)))return
    const hit=typeof rule==='function'?rule(r):!r.hetero&&r.letter?.length===1&&rule.includes(r.letter)
    if(hit)matches.push(i)
  })
  return matches
}
export function propertyResult(doc,matches,op){
  const current=selected(doc.options)
  if(op==='replace')return matches.slice()
  if(op==='add')return [...new Set([...current,...matches])]
  if(op==='remove'){
    const remove=new Set(matches)
    return current.filter(i=>!remove.has(i))
  }
  throw Error('Choose how to change the selection.')
}
export function openPropertySelection({panel,doc,send}){
  if(panel.active?.id==='propertySelection')return
  const el=document.createElement('section')
  el.hidden=true
  el.id='propertySelection'
  el.dataset.panelKey='byProperty'
  el.innerHTML='<label for="psGroup">Property</label><select id="psGroup"></select>'+
    '<label for="psWithin">Search within</label><select id="psWithin"></select>'+
    '<label for="psMethod">Selection</label><select id="psMethod"><option value="replace">Replace selection</option><option value="add">Add to selection</option><option value="remove">Remove matches</option></select>'+
    '<output id="psCount" aria-live="polite"></output>'+
    '<div><button id="psSelect" type="button" class="primary">Select matches</button><button id="psFocus" type="button">Focus</button></div>'+
    '<p id="psDefinition"></p><p id="psExamples"></p>'
  const get=id=>el.querySelector('#ps'+id)
  const group=get('Group'),scope=get('Within'),method=get('Method')
  for(const [key,title] of groups)group.add(new Option(title,key))
  scope.add(new Option('Whole structure','all'))
  scope.add(new Option('Current selection','picked'))
  const ids=[...new Set(doc.model.residues.map(r=>r.chain))]
  for(const [i,id] of ids.entries())scope.add(new Option('Chain '+(id||'–'),String(i)))
  function selection(){
    const matches=propertyMatches(doc,group.value,{chain:ids[Number(scope.value)],selectionOnly:scope.value==='picked'})
    return {matches,sites:propertyResult(doc,matches,method.value)}
  }
  function update(){
    const {matches,sites}=selection()
    get('Definition').textContent=groups.find(g=>g[0]===group.value)[2]
    get('Count').textContent=matches.length.toLocaleString()+(matches.length===1?' match':' matches')+
      (method.value==='replace'?'':' · '+sites.length.toLocaleString()+' after selection')
    const examples=matches.slice(0,4).map(i=>{
      const r=doc.model.residues[i]
      return (r.chain||'–')+' '+r.name+' '+r.number+(r.icode||'')
    })
    get('Examples').textContent=examples.length?examples.join(', ')+(matches.length>4?' …':''):'Try another property or widen the search.'
    get('Select').disabled=!matches.length
    get('Select').textContent=({add:'Add matches',remove:'Remove matches',replace:'Select matches'})[method.value]
    get('Focus').disabled=!selected(doc.options).length
  }
  el.onchange=update
  get('Select').onclick=()=>{
    const {matches,sites}=selection()
    if(!matches.length)return
    if(!sites.length)return send('clearSelection')
    return send('highlightSites',{sites,revealComponents:true})
  }
  get('Focus').title='Center the view on the current selection'
  get('Focus').onclick=()=>send('focus')
  document.body.append(el)
  panel.open(el,{title:'Select by property',expandable:false,onClose:()=>el.remove(),onUpdate:update})
}
