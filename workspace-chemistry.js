import {toSDF,ligandAt} from './ligand.js'
import {importRecords} from './dock-model.js'

export function editorInput(doc,option={}) {
  const {model,options,docking}=doc
  if(typeof option?.text==='string')return {text:option.text,title:option.name||'Chemical record'}
  if(option?.blank)return {text:'',title:'New molecule'}
  if(Number.isInteger(option?.library)){
    const record=docking.library[option.library]
    if(!record)throw Error('This library record is no longer available.')
    return {text:toSDF(record),title:record.mol.split('\n')[0]||'Library molecule'}
  }
  const site=option?.site??options.selected,r=model.residues[site]
  if(!r?.hetero||/^(HOH|WAT|DOD|H2O)$/.test(r.name))throw Error('Select a bound ligand or choose File → New molecule.')
  const ligand=ligandAt(model,site)
  return {text:toSDF(ligand),title:[r.name,r.chain,r.number+r.icode].join(' '),site,
    source3d:{atoms:r.atoms.map(i=>{const {x,y,z,element,name}=model.atoms[i];return {x,y,z,element,name}}),
      bonds:ligand.bonds.map(([a,b])=>[a,b])},
    approximate:!!ligand.approximate||!r.ligand,indices:r.atoms.slice()}
}

export function addLibraryCopy(doc,text,name) {
  if(typeof text!=='string'||!text.includes('V2000'))throw Error('This project library accepts V2000 copies. Save the complete record from the editor first.')
  const label=String(name||'Molecule').replace(/[\r\n\t]/g,' ').slice(0,70)
  const result=importRecords(doc.docking,text.replace(/^[^\r\n]*/,()=>label))
  if(result.added>1)throw Error('Add one record at a time. Use Molecular library for a collection.')
  if(result.added){
    doc.docking=result.data
    doc.saved=-1
    doc.dirty=true
  }
  doc.ligandIndex=result.first
  return result.added
}

export function saveRecord(io,filename,text) {
  const dot=filename.lastIndexOf('.'),ext=filename.slice(dot+1).toLowerCase()
  if(dot<1||!['csv','psscaffold','rxn','rdf','rd','rsmi','smarts','fasta','helm','smi','smiles','cxsmiles','mol','sdf','txt','inchi','inchikey','json','svg','png','cif'].includes(ext))
    throw Error('Choose a supported chemistry or coordinate format.')
  return io.write(ext,filename.slice(0,dot),text,null)
}

export async function chemistryWorkspace({doc,current,render,io,view,host,option,search,alerts}){
  const {openChemEditor}=await import('./chem-editor.js')
  const input=editorInput(doc,option)
  const model=doc.model,rev=doc.cursor
  const fresh=()=>doc===current()&&model===doc.model&&rev===doc.cursor&&!doc.preview
  if(!fresh()||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Reopen the editor on the intended entry.')
  view.release()
  const original={atom:doc.options.atom,selected:doc.options.selected,ligands:doc.options.ligands}
  const highlight=index=>{
    if(!fresh()||!input.indices)return
    const id=Number.isInteger(index)?input.indices[index]:null
    Object.assign(doc.options,id==null?original:{atom:id,selected:input.site,ligands:true})
    render()
  }
  if(input.source3d){
    const {boundContext}=await import('./ligand-notes.js')
    input.source3d=await boundContext(doc,input)
    if(!fresh()||document.querySelector('dialog[open]:not([data-workspace-docked])'))throw Error('Reopen this ligand on its source revision.')
  }
  const dialog=await openChemEditor({
    fragments:async(text,draw)=>{
      const {openFragmentReview}=await import('./fragment-review.js')
      if(!fresh()||!dialog.open)throw Error('Reopen the editor on the current structure.')
      return openFragmentReview({io,records:[{id:'editor',name:input.title,source:'2D editor',text}],
        save:(file,data)=>saveRecord(io,file,data),draw,drawLabel:'Preview in draft'})
    },
    ...input,search,alerts,title:input.title+' · '+doc.name+' · r'+rev+(input.approximate?' · Verify source bond orders':''),
    request:async params=>{
      const check=args=>io.compute('request',{action:'chemistry',op:'editor',params:args})
      if(params.op==='inspect'&&(params.format==='inchikey'||/^[A-Z]{14}-[A-Z]{10}-[A-Z]$/i.test(params.text.trim()))){
        const library=doc.docking.library
        const {index}=await check({op:'lookup',text:params.text,records:library.map(r=>r.mol)})
        if(!fresh()||library!==doc.docking.library||!library[index])throw Error('The project library changed. Try again.')
        const result=await check({op:'inspect',format:'sdf',text:toSDF(library[index])})
        result.warnings.unshift('Matched project library record '+(index+1)+' by standard InChIKey.')
        return result
      }
      return check(params)
    },
    save:(filename,text)=>saveRecord(io,filename,text),
    load:()=>io.open('chemistry'),highlight,
    add:async(text,name)=>{
      if(!fresh())throw Error('The target changed. Export the drawing and reopen the intended entry.')
      if(input.approximate&&!confirm('A PDB component may have estimated bond orders or external links. Have you checked the isolated copy before adding it to the library?'))return false
      const added=addLibraryCopy(doc,text,name)
      render(added?'Added a ligand copy. Open Docking to view the project library.':'This molecule is already in the project library.')
      return true
    }
  })
  dialog.addEventListener('close',()=>{
    highlight(null)
    view.release()
    if(!document.querySelector('dialog[open]:not([data-workspace-docked])'))host.focus({preventScroll:true})
  },{once:true})
}
