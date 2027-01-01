import {mountToolHelp} from './tool-help.js'

// Each row has five fixed slots. Disabled tools stay in the same place and
// remain reachable so keyboard users can find out what is missing.
const columns=5
export function gridDestination(index,key,count){
  const row=Math.floor(index/columns)*columns
  const last=Math.min(row+columns,count)-1
  switch(key){
    case 'ArrowRight':return index===last?row:index+1
    case 'ArrowLeft':return index===row?last:index-1
    case 'ArrowDown':return index+columns<count?index+columns:index%columns
    case 'ArrowUp':return index>=columns?index-columns:index+Math.floor((count-1-index)/columns)*columns
    case 'Home':return 0
    case 'End':return count-1
    default:return null
  }
}

// Keep existing shortcut, context and category metadata when the palette
// already contains a tool. Row aliases still find the original command.
const aliases={
  inspect:'details contacts angles geometry', edit:'design substitution torsion rotamer',
  measure:'distance angle dihedral ruler', sites:'locate site residue number chain ligand search',
  review:'geometry quality checks errors warnings', revisions:'history changes undo edits',
  bookmarks:'selection bookmarks camera views', annotate:'chain roles cdr ranges',
  byProperty:'filter hydrophobic aromatic charged acidic basic polar helix sheet ligands ions waters select by property',surface:'molecular surface probe opacity hydrophobicity',
  peptideTools:'invert stereochemistry disulfide cyclize cyclic head to tail acetylate amidate termini caps',
  peptideFormats:'sequence fasta helm convert conversion smiles mol export rdkit',
  cifReview:'pdbx biological assembly crystal contacts coordinates symmetry source model export',
  differences:'align fit reference rmsd displacement shift gained lost contacts csv',
  surfaceArea:'sasa solvent accessible area exposed buried interface probe radius points per atom csv',
  layers:'overlays visibility clipping color style saved atom sets bond steps',
  neighbors:'neighbours radius shell distance select isolate nearby residues',
  conformation:'torsion preview angle backbone side chain rotate slider preset chi phi psi',
  pockets:'binding cavity site search box ligand lining volume docking',
  prepareCopy:'copy preview structure preparation waters ligand connectivity protonation tautomer',
  hydrogenBonds:'hydrogen bond h-bond donor acceptor polar angle distance',
  crystalContacts:'symmetry assembly mates operator crystal packing copies',
  inspectStructure:'source serial occupancy metadata labels b factor atom coordinates information',
  interfaces:'partner pair chains contact interchain interface csv',
  repair:'fix geometry side chains carbonyl alternate positions repack clash OXT'
}
export function sidebarRows(rows,tools){
  const byId=new Map(rows.map(row=>[row.id,row]))
  for(const {key,label,why} of tools){
    const id=key==='bookmarks'?'saveSelection':key
    const old=byId.get(id)
    const search=[old?.search,'sidebar',label,aliases[key]].join(' ').toLowerCase()
    const fields={id,key:id,group:'Sidebar',shortcut:'',detail:'',...old,search,panelTool:key,label,why:why||''}
    if(old)Object.assign(old,fields)
    else rows.push(fields)
  }
  return rows
}

export function mountInspectorGrid({activate,grid=document.getElementById('inspectorGrid')}){
  const tools=[...grid.querySelectorAll('button[data-panel-tool]')]
  const tip=grid.querySelector('#inspectorGridTip')
  const help=mountToolHelp(grid)
  let shown=null,active=null
  const rove=target=>{
    for(const b of tools)b.tabIndex=b===target?0:-1
  }
  function hide(){
    shown=null
    tip.hidden=true
  }
  function show(button){
    shown=button
    tip.textContent=button.getAttribute('aria-label')
    const why=button.getAttribute('aria-description')
    if(why){
      const help=grid.ownerDocument.createElement('small')
      help.textContent=why
      tip.append(help)
    }
    tip.hidden=false
    const center=button.offsetLeft+(button.offsetWidth-tip.offsetWidth)/2
    tip.style.left=Math.max(6,Math.min(center,grid.clientWidth-tip.offsetWidth-6))+'px'
  }
  tools.forEach((button,index)=>{
    button.addEventListener('pointerenter',()=>show(button))
    button.addEventListener('pointerleave',()=>{
      if(shown===button&&!button.matches(':focus-visible'))hide()
    })
    button.addEventListener('focus',()=>{
      rove(button)
      if(button.matches(':focus-visible'))show(button)
    })
    button.addEventListener('blur',event=>{
      if(shown===button)hide()
      if(active&&!grid.contains(event.relatedTarget))rove(active)
    })
    button.addEventListener('keydown',event=>{
      if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey)return
      if(event.key==='Escape'&&shown){
        event.preventDefault()
        event.stopPropagation()
        return hide()
      }
      const next=gridDestination(index,event.key,tools.length)
      if(next===null)return
      event.preventDefault()
      event.stopPropagation()
      tools[next].focus()
    })
    button.addEventListener('click',()=>{
      if(button.getAttribute('aria-disabled')==='true')return show(button)
      hide()
      help.close()
      activate(button.dataset.panelTool)
    })
  })
  function update(key,disabled={}){
    active=tools.find(b=>b.dataset.panelTool===key)
    help.update(key)
    for(const button of tools){
      const why=disabled[button.dataset.panelTool]||''
      const selected=String(button===active)
      if(button.getAttribute('aria-pressed')!==selected)button.setAttribute('aria-pressed',selected)
      if((button.getAttribute('aria-description')||'')===why)continue
      if(why){
        button.setAttribute('aria-disabled','true')
        button.setAttribute('aria-description',why)
      }else{
        button.removeAttribute('aria-disabled')
        button.removeAttribute('aria-description')
      }
      if(button===shown)show(button)
    }
    if(!grid.contains(grid.ownerDocument.activeElement))rove(active||tools[0])
  }
  function commands(rows){
    return sidebarRows(rows,tools.map(b=>({key:b.dataset.panelTool,label:b.getAttribute('aria-label'),why:b.getAttribute('aria-description')})))
  }
  return {update,commands}
}
