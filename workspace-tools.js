import {hasNameStep} from './chain-names.js'
const groups=[
  ['File','open new newMolecule peptideFormats molecules openWorkspace duplicate save saveAs saveWorkspace export cifReview image interface project-table investigator observation preferences roadmap'],
  ['Prepare','inspectStructure peptideReview chemAlerts prepareCopy conformers prepare repair stateReview'],
  ['Edit','chemEditor fragments reactionReview combinations variations workbench scaffold templates peptideTools variantBatch numbering fab antibodyLibrary layers undo redo'],
  ['Predict','boltzReview loops docking partner pockets pairReview'],
  ['Compare','proteinPanel poseCompare pharmacophore properties3d series assaySeries loopAnalysis correspondence differences compare interfaceView comparisonStudio motionStudio featureTrack variantReview residuePlots surfaceArea gridReview evidence review'],
  ['Run','campaigns queue scheduler relax'],
  ['Examples & validation','example recoveryReview dockingAudit flexReview contextReview geometryReview benchmark pairedReview portableCheck']
]
const section=new Map(groups.flatMap(([group,ids])=>ids.split(' ').map(id=>[id,group])))
export const registeredCommandIds=Object.freeze([...section.keys()])
const extras=[
  ['peptideReview','Peptide chemistry & topology…','peptide'],
  ['peptideFormats','Sequence, FASTA & HELM…','peptide'],
  ['properties3d','3D properties & charges…','compare'],
  ['pharmacophore','Pharmacophore builder…','compare'],
  ['poseCompare','Compare poses & shapes…','compare'],
  ['conformers','Conformer lab…','peptide'],
  ['variations','Structure variations…','peptide'],
  ['combinations','Multi-site library…','peptide'],
  ['reactionReview','Reaction editor & atom mapping…','peptide'],
  ['fragments','Fragments & R-groups…','peptide'],
  ['chemAlerts','Functional groups & structural alerts…','peptide'],
  ['proteinPanel','Compare proteins & antibodies…','antibody'],
  ['series','Search & compare compounds…','peptide'],
  ['assaySeries','Assay series…','compare'],
  ['loopAnalysis','CDR-H3 & interface results…','compare'],
  ['prepare','Prepare complex…','peptide'],
  ['newMolecule','New molecule…','peptide'],
  ['chemEditor','Edit selected ligand in 2D…','peptide'],
  ['cifReview','mmCIF & assemblies…','export']
]
const alias={
  save:'save share project', saveAs:'save share copy', saveWorkspace:'save share all entries tabs',
  image:'save share export png', interface:'save share export csv chain contacts',export:'save share pdb coordinates',
  peptideReview:'peptide stereochemistry disulfides rings closure termini amide caps residue definitions chemistry D L linker topology preparation',
  peptideFormats:'sequence converter rdkit fasta helm file peptide stereochemistry modified chain smiles links',
  pairedReview:'boltz physics compare paired pose recovery replay audit independent validation saved results psaudit failures',
  featureTrack:'dynamics trajectory plot playback features track pocket volume obstruction mask free space torsion dihedral angle distance RMSD shape overlap contacts time replicas frames',
  properties3d:'rdkit 3d properties ligands shape descriptors partial charges SASA surface area gasteiger MMFF94 RDF MORSE WHIM GETAWAY PMI PBF autocorrelation inertia',
  pharmacophore:'rdkit pharm2d 3d ligand fingerprint pharmacophore excluded volume donor acceptor hydrophobic aromatic charge features distance match easy-scaffold',
  poseCompare:'compare poses align ligand docking conformers 3d rmsd symmetry tfd torsion o3a features shape USR USRCAT tanimoto overlap protrusion maps',
  conformers:'ligand states protonation tautomers 3d conformers ensemble embedding etkdg minimization energy mmff94 uff restraints clustering shapes',
  variations:'rdkit variation positional isomer link nodes repeat units heterocycles deprotection reaction template enumerate library scheduler',
  combinations:'rdkit fragment combination enumerate multi site substitution capped library scheduler',
  reactionReview:'rdkit reactions rxn rsmi smarts smirks mapping compare stereo fingerprints bonds reagents',
  fragments:'rdkit cut join molzip brics recap pair matched change substitution ligand core r group comparison',
  chemAlerts:'rdkit smarts functional groups pains brenk zinc nih chembl flags ligand chemistry alerts',
  proteinPanel:'variant developability antigen mutations disulfide sequence coverage CDR framework alignment pairing heavy light germline',
  assaySeries:'assays SAR measured activity screening split training holdout scaffold family seed ROC AUC BEDROC enrichment labeled library series heatmap compound IC50 Kd offline replay',
  series:'rdkit compound library similarity diversity smarts substructure fingerprint Morgan Tanimoto scaffold descriptor ligand clustering properties',
  loopAnalysis:'antibody antigen docking cluster epitope paratope sampling ranking CDR H3 loop benchmark',
  newMolecule:'rdkit sketch chemistry draw small molecule smiles inchi sdf molfile v3000 2d chemical editor',
  chemEditor:'rdkit molecular editor chemistry ligand sketch stereo tautomer bonds',
  cifReview:'biological assembly mmcif pdbx crystal symmetry save coordinates export chains models',
  prepareCopy:'hydrate hydrogen protonation solvent water alternate metal inspect preparation copy clean',
  prepare:'complex chains water ions',
  repair:'missing residues fix geometry',
  molecules:'rcsb pdb find accession database archive protein structure search',
  'project-table':'tabs workspace entries list properties',
  boltzReview:'cofold fold complex structure ligand prediction physics affinity boltz 2',
  compare:'overlay before after previous revision',
  campaigns:'pipeline automate workflow branch stages',
  queue:'jobs tasks progress device history monitor',
  scheduler:'submit task settings jobs',
  docking:'vina ligand binding pocket receptor',
  residuePlots:'torsion ramachandran geometry',
  numbering:'antibody cdr',
  loops:'antibody cdr h3 loop conformations',
  conformation:'torsion rotate dihedral',
  scaffold:'block voxel grid',
  workbench:'residue mutation substitute amino acids sequence',
  contacts5:'neighbors neighbours contacts nearby residues',
  preferences:'settings defaults chain names camera navigation agent compute',
  roadmap:'checklist milestones release'
}
const keys={new:'Ctrl+N',open:'Ctrl+O',save:'Ctrl+S',saveAs:'Ctrl+Shift+S',undo:'Ctrl+Z',redo:'Ctrl+Y',
  molecules:'Ctrl+Shift+B',campaigns:'Ctrl+Shift+G',loops:'Ctrl+Shift+L',scaffold:'Ctrl+Shift+K',
  evidence:'Ctrl+Shift+E',observation:'Ctrl+Shift+O'}
export function organizeTools(items){
  const records=new Map([...items,...extras].filter(Array.isArray).map(v=>[v[0],v]))
  const result=[]
  for(const [group,ids] of groups){
    const next=ids.split(' ').filter(k=>records.has(k))
    if(next.length)result.push(group,...next.map(k=>{const v=records.get(k);records.delete(k);return v}))
  }
  if(records.size)result.push('Other tools',...records.values())
  return result
}
export function scopeLabel(d){
  const {selected,marked}=d.options
  const indices=marked.length?marked:selected>=0?[selected]:[]
  const names=new Set(indices.map(i=>d.model.residues[i]?.chain||'–'))
  const group=names.size>3?names.size+' chains':names.size?'Chain '+[...names].join(', '):'All chains'
  return d.name+' · r'+d.cursor+' · '+group+' · '+indices.length+' selected'
}
export function unavailable(id,d) {
  if(d.preview&&id!=='roadmap')return 'Apply or cancel the current preview first.'
  if(id==='chemEditor'){
    const r=d.model.residues[d.options.selected]
    if(!r?.hetero||/^(HOH|WAT|DOD|H2O)$/.test(r.name))return 'Select a ligand or use New molecule.'
  }
  if(id==='undo'&&!d.cursor&&!hasNameStep(d,'undo'))return 'No edits to undo.'
  if(id==='redo'&&d.history.length<=d.cursor&&!hasNameStep(d,'redo'))return 'No later edit to restore.'
  if(id==='compare'&&!d.reference)return 'Make an edit with a previous geometry to compare.'
  return ''
}
export function commandRows(menus,ctx,d){
  const items=new Map()
  const append=(id,title,value,detail='',context=false)=>{
    const key=id+(value==null?'':'/'+value)
    if(items.has(key))return
    const group=section.get(id)||(context?'Selection':'Other tools')
    const shortcut=keys[id]||''
    const why=unavailable(id,d)
    const label=title.replace(/…$/,'')
    items.set(key,{key,id,value,label,context,group,shortcut,why,detail,
      search:[id,group,label,shortcut,detail,alias[id]].join(' ').toLowerCase()})
  }
  for(const item of [...menus.toolsMenu,...menus.fileMenu]){
    if(!Array.isArray(item)||item[0]==='fetch')continue
    append(item[0],item[1],item[3]??undefined)
  }
  for(const [id,label] of [['undo','Undo'],['redo','Redo'],['compare','Compare revision'],['review','Review structure'],['interfaceView','Show chain interfaces']])append(id,label)
  for(const t of ctx.tools)append(t.id,t.label,undefined,t.description,true)
  return [...items.values()].sort((a,b)=>{
    const rank=t=>ctx.recommended.includes(t.id)?ctx.recommended.indexOf(t.id)-4:
      groups.findIndex(([s])=>s===t.group)+1
    return rank(a)-rank(b)
  })
}
export function matchRows(rows,txt,group='All'){
  const words=txt.toLowerCase().trim().split(/\s+/)
  return rows.filter(r=>(group==='All'||r.group===group)&&words.every(w=>r.search.includes(w)))
}
function el(tag,text,attrs={}){return Object.assign(document.createElement(tag),{textContent:text},attrs)}
export function mountCommands({current,context,execute,menus,closeMenu,send,report,review,newPeptide,queue,sidebar,activateTool}){
  const open=document.getElementById('commandBrowser')
  function show(){
    if(document.querySelector('dialog[open]:not([data-workspace-docked])')||!current())return
    closeMenu()
    const d=current(), model=d.model,cursor=d.cursor,ctx=context(),rows=commandRows(menus,ctx,d)
    sidebar?.(rows)
    const dlg=el('dialog','',{id:'wsCommands'})
    dlg.setAttribute('aria-labelledby','wsHeading')
    const header=el('div','',{className:'wsHeader'})
    const close=el('button','Close',{type:'button',className:'outline'})
    close.onclick=()=>dlg.close()
    header.append(el('h2','Commands',{id:'wsHeading'}),close)
    const input=el('input','',{type:'search',id:'wsQuery',placeholder:'Find tools, shortcuts or tasks',autocomplete:'off'})
    input.setAttribute('aria-label','Find commands')
    const filters=el('div','',{className:'wsFilters'})
    const list=el('div','',{id:'wsResults'})
    const count=el('span','',{className:'wsCount'})
    count.setAttribute('role','status')
    let group='All'
    const run=r=>{
      if(r.why)return
      if(d!==current()||d.model!==model||d.cursor!==cursor||ctx.selection!==context().selection){
        dlg.close();report(Error('Selection changed. Open Commands again.'));return
      }
      dlg.close()
      if(r.panelTool)return activateTool(r.panelTool)
      if(r.context)return execute(r.id).catch(report)
      if(r.id==='queue')return queue.show()
      if(r.id==='new')return newPeptide()
      if(r.id==='review')return review()
      if(r.id==='compare'||r.id==='interfaceView')return send(r.id,!d[r.id])
      return send(r.id,r.value)
    }
    const refresh=()=>{
      const visible=group==='Sidebar'?matchRows(rows.filter(r=>r.panelTool),input.value):matchRows(rows,input.value,group)
      count.textContent=visible.length+' commands'
      for(const b of filters.children)b.setAttribute('aria-pressed',String(group===b.textContent))
      list.replaceChildren()
      for(const r of visible){
        const b=el('button','',{type:'button',disabled:!!r.why})
        b.dataset.command=r.id
        const name=el('span',r.label)
        if(r.why||r.detail)name.append(el('small',r.why||r.detail))
        b.append(name,el('span',r.shortcut||r.group))
        b.onclick=()=>run(r)
        list.append(b)
      }
      if(!visible.length)list.append(el('p','No matching commands. Try All or a shorter search.'))
      list.scrollTop=0
    }
    for(const name of ['All',...(sidebar?['Sidebar']:[]),...groups.map(g=>g[0]),'Selection',...(rows.some(r=>r.group==='Other tools')?['Other tools']:[])]){
      const b=el('button',name,{type:'button'})
      b.onclick=()=>{group=name;refresh();input.focus()}
      filters.append(b)
    }
    input.oninput=()=>{group='All';refresh()}
    dlg.onkeydown=e=>{
      if(e.key==='Enter'&&e.target===input){
        e.preventDefault()
        list.querySelector('button:not(:disabled)')?.click()
      }
      if(['ArrowDown','ArrowUp'].includes(e.key)){
        e.preventDefault()
        const all=[input,...list.querySelectorAll('button:not(:disabled)')]
        all[(all.indexOf(e.target)+(e.key==='ArrowUp'?-1:1)+all.length)%all.length].focus()
      }
    }
    dlg.append(header,el('p',scopeLabel(d),{className:'wsScope'}),input,filters,count,list)
    document.body.append(dlg)
    dlg.onclose=()=>dlg.remove()
    refresh();dlg.showModal();input.focus()
  }
  open.onclick=show
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey&&e.code==='KeyP'&&!e.repeat){
      e.preventDefault();show()
    }
  },true)
}
