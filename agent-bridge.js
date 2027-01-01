import extra from './agent-catalog.json' with {type:'json'}
import {propertyMatches} from './property-selection.js'
import {parseChainRename,chainInfo,hasNameStep} from './chain-names.js'
import {structureFacts,directSelection} from './agent-structure.js'

const clean=x=>String(x??'').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,16)
const types={representation:['cartoon','sticks','spheres','backbone'],color:['chain','residue','element','secondary']}
const ref=r=>String(r.chain??'')+':'+r.number+(r.icode||'')
const snapshots=new WeakMap()
function summary(model){
  if(snapshots.has(model))return snapshots.get(model)
  const groups=new Map()
  for(const r of model.residues){
    if(r.hetero)continue
    const key=clean(r.chain)
    if(!groups.has(key))groups.set(key,[r.number,r.number])
    groups.get(key)[1]=r.number
  }
  const data={chains:[...groups.keys()].slice(0,120),ranges:[...groups].slice(0,25).map(([k,[a,b]])=>k+' '+a+'…'+b).join(', ')}
  snapshots.set(model,data)
  return data
}
export function extraCommands(d){
  if(d.preview)return []
  return extra.filter(({id})=>{
    switch(id){
      case 'view':return !!d.bookmarks.views.length
      case 'selection':return !!d.bookmarks.selections.length
      case 'undo':return d.cursor>0||hasNameStep(d,'undo')
      case 'redo':return d.cursor<d.history.length||hasNameStep(d,'redo')
      default:return true
    }
  })
}
export function agentContext(ctx,d,docs){
  const {model,options:o}=d,{chains,ranges}=summary(model)
  const byId=new Map(ctx.tools.map(t=>[t.id,{...t,auto:!['campaigns','boltzReview','chemEditor','peptideFormats','chemAlerts','fragments','reactionReview','combinations','variations','conformers','poseCompare','pharmacophore','properties3d','featureTrack','pairedReview','series','assaySeries'].includes(t.id)}]))
  for(const t of extraCommands(d))if(!byId.has(t.id))byId.set(t.id,t)
  const overview=docs.slice(0,12).map((tab,i)=>(i+1)+(tab===d?'*':'')+': '+tab.model.residues.length+' residues, '+summary(tab.model).chains.slice(0,6).join('/')).join(' | ')
  return {...ctx,tools:[...byId.values()],state:{
    structure:structureFacts(d),
    chains,residues:model.residues.length,atoms:model.atoms.length,tabs:docs.length,
    marked:o.marked?.length||0,preview:!!d.preview,representation:o.style,
    summary:('Active tab '+(docs.indexOf(d)+1)+'. '+overview+'. Ranges '+ranges+'. Color '+o.color+', '+o.mode+
      ', water '+!!o.water+', ligands '+!!o.ligands+', interface '+!!d.interfaceView+', shell '+(o.pocket?o.radius+' Å':'off')+
      ', saved views '+d.bookmarks.views.length+', saved selections '+d.bookmarks.selections.length+'.').slice(0,980),
    capabilities:['Use rename-chains for display names. Use original IDs for all commands. Use sidebar to open any available structure tool.',
      'See structure for chain roles and component addresses. Selection is separate from source identity.',
      'Saved view and selection numbers start at 1. Edit a copy via duplicate. Use differences to compare two tabs.',
      'The project table plots open entries. Use roadmap to look up release goals. Use evidence for observed and predicted results.',
      'A structure search is available via pdb-search. Fetch opens the archive. The browser also offers related entries.',
      'Use select-site with a chain ID, author number and optional insertion code. Chain IDs are case-sensitive.',
      'Open a tool first. Set one live control and inspect the next snapshot. A blocked control needs the user.',
      'Use ligand-contacts directly to find and highlight contacts. Use select-sites for explicit lists. Do not estimate from the display.',
      'Scheduler handles analysis, trajectories, task histories, devices, docking, dynamics and queued jobs.',
      'File writes, accounts and settings require the user. Chat and permissions stay outside automatic control.']
  }}
}
export function resolveSite(model,id,value){
  const term=value.trim()
  const found=[]
  for(const [ri,r] of model.residues.entries()){
    if(id==='select-site'?ref(r)===term:r.name===term.toUpperCase()||String(r.number)+(r.icode||'')===term){
      found.push(ri)
    }
  }
  if(found.length===1)return found[0]
  if(!found.length)throw Error('No matching residue. Check the chain ID and author number.')
  throw Error('Ambiguous residue. Use select-site with one of '+found.slice(0,10).map(i=>ref(model.residues[i])).join(', ')+'.')
}
export function commandBridge({docs,current,act,cad,close,document=globalThis.document}){
  const click=el=>{
    if(!el||el.disabled)throw Error('This feature is unavailable in the current view.')
    el.click()
  }
  const native=id=>click(document.querySelector('[data-action="'+id+'"]'))
  return async function execute(id,value){
    const d=current()
    if(!d||d.preview||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Finish the open dialog first.')
    if(cad.context().tools.some(t=>t.id===id))return cad.execute(id)
    const tool=extraCommands(d).find(t=>t.id===id)
    if(!tool)throw Error('This command is unavailable in the current project.')
    if(tool.argument&&(!value||typeof value!=='string'||value.length>(id==='rename-chains'?2048:120)))throw Error('Expected '+tool.argument)
    const index=n=>{
      const i=Number(value)-1
      if(!Number.isInteger(i)||i<0||i>=n)throw Error('Choose an existing item from 1 to '+n+'.')
      return i
    }
    switch(id){
      case 'select-and-focus':case 'select-sites':case 'ligand-contacts':{
        const result=directSelection(d,id==='select-and-focus'?'select-sites':id,value)
        await act('highlightSites',result)
        if(id==='select-and-focus')await act('focus')
        return result.detail
      }
      case 'select-site':case 'find-site':return act('select',resolveSite(d.model,id,value))
      case 'rename-chains':{
        const changes=parseChainRename(value)
        await act('renameChains',{changes})
        return changes.map(({chain})=>(chain||'blank')+' = '+chainInfo(d,chain).name).join(' · ')
      }
      case 'select-property':{
        const [key,chain,extra]=value.trim().split(/\s+/)
        if(extra)throw Error('Choose one property and optionally one chain ID.')
        const sites=propertyMatches(d,key,{chain:chain==='blank'?'':chain})
        if(!sites.length)throw Error('No matching sites in the requested scope. Selection preserved.')
        await act('highlightSites',{sites,revealComponents:true})
        return 'Selected '+sites.length+' matching sites.'
      }
      case 'sidebar':{
        const button=[...document.querySelectorAll('#inspectorGrid [data-panel-tool]')].find(b=>b.dataset.panelTool===value)
        if(!button||button.getAttribute('aria-disabled')==='true'||button.closest('[inert]'))throw Error(button?.getAttribute('aria-description')||'This tool is unavailable for the current entry.')
        if(document.getElementById('inspector').hidden)native('right')
        click(button)
        return
      }
      case 'chain':
        if(!summary(d.model).chains.includes(value))throw Error('Unknown chain.')
        return act('chain',value)
      case 'representation':case 'color':
        if(!types[id].includes(value))throw Error('Expected '+tool.argument)
        return act('options',{[id==='color'?'color':'style']:value})
      case 'show-water':case 'hide-water':case 'show-ligands':case 'hide-ligands':
        return act('options',{[id.split('-')[1]]:id.startsWith('show-')})
      case 'radius':return act('radius',Number(value))
      case 'example':
        if(!['protein','peptide','fab','antibody'].includes(value))throw Error('Choose a bundled example.')
        return act('example',value==='fab'?'antibody':value)
      case 'project':return act('tab',index(docs.length))
      case 'view':return act('recallView',index(d.bookmarks.views.length))
      case 'selection':return act('recallSelection',index(d.bookmarks.selections.length))
      case 'pdb-search':return act('molecules',value)
      case 'surface':case 'hide-surface':{
        const toggle=document.getElementById('surfaceToggle')
        if(toggle.checked!==(id==='surface'))click(toggle)
        if(id==='surface'&&document.getElementById('surfaceSettings').hidden)click(document.getElementById('surfaceExpand'))
        return
      }
      case 'new':case 'sequence':case 'bookmarks':case 'orbit':case 'fly':return native(id)
      case 'inspector':
        close()
        if(document.getElementById('inspector').hidden)native('right')
        return native('inspect')
      default:return act(id)
    }
  }
}
