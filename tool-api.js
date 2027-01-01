import {mapNumbering,numberingCSV,sequences} from './engineering.js'
import {toPDB} from './model.js'
import {inspectionPDB,revisionLineage} from './observation-link.js'
import {siteMap} from './reports.js'
import {change,serialize,restore,makeProject} from './project.js'
import {readDocking,importRecords} from './dock-model.js'
import {compareStructures,comparisonCSV} from './comparison.js'
import {preflightCSV} from './preflight.js'
import {submitted} from './agent-effects.js'

export function toolAPI(doc,io,current,render,docs=[],focus,workspace={}) {
  const {model,cursor}=doc,ri=doc.options.selected
  // Comparison and area reports follow a revision, independent of the residue
  // under the cursor. Residue edits still require the exact displayed site.
  const checked=(site=ri)=>{
    if(doc!==current()||model!==doc.model||cursor!==doc.cursor||(!workspace.structureScope&&site!==doc.options.selected))
      throw Error('The project or selection changed. Reopen the tool first.')
  }
  function commit(edit,status,site=ri){
    checked(site)
    change(doc,{...edit,ri:site})
    doc.interfaceView=false
    if(edit.action==='chemistry'&&['acetyl','amide'].includes(edit.kind))doc.options.ligands=true
    render(status)
  }
  // Keep the structure immutable while a dialog is open. The lineage also
  // distinguishes metadata-only edits and same-number revisions on other branches.
  let frozen,target='local',fastest=false
  async function freeze(target) {
    const {cursor,model,name}=target
    const pdb=toPDB(model)
    const lineage=await revisionLineage(target)
    if(cursor!==target.cursor||model!==target.model)throw Error('The submitted receptor changed. Review it again.')
    return {pdb,revision:cursor,lineage,title:name}
  }
  async function snapshot() {
    checked()
    if(!frozen)frozen=await freeze(doc)
    checked()
    return frozen
  }
  async function job(kind,action,settings={},taskId,exactHistory=false) {
    await snapshot()
    if(kind==='relax'){
      if(!model.residues[ri]||model.residues[ri].hetero)throw Error('Select a protein residue first.')
      if(settings.ri!=null&&settings.ri!==ri)throw Error('Select the original residue before retrieving this result.')
      settings={ri}
    }
    const params={...frozen,kind,settings}
    if(kind==='inspect'&&settings.site){
      params.title='Site inspection'
      params.pdb=inspectionPDB(model)
    }
    if(taskId&&action==='status')params.taskId=taskId
    if(action==='submit'){
      params.atoms=siteMap(model)
      params.target=target
      params.fastest=fastest
      if(kind==='numbering')params.chains=sequences(model)
    }
    const pending=io.scheduler(action,params)
    const result=await (action==='submit'?submitted(pending,target):pending)
    checked()
    if(action==='history'&&!exactHistory)return result
    if(action==='history'){
      const filtered=inspectionPDB(model)
      if(filtered===params.pdb)return result
      const extra=await io.scheduler('history',{...params,pdb:filtered,title:'Site inspection'})
      checked()
      return [...extra.filter(job=>job.kind==='inspect'&&job.settings?.site),...result]
    }
    if(result.revision!==cursor||result.kind!==kind||(taskId&&action==='status'&&result.id!==taskId))throw Error('Unexpected task result. Reopen the tool.')
    if(kind==='numbering'&&result.payload)result.payload=mapNumbering(model,result.payload)
    return result
  }
  return {
    job,
    receptors() {
      checked()
      return docs.flatMap((other,i)=>{
        if(other===doc||other.preview)return []
        const {model,cursor}=other
        let source
        function assertCurrent(){
          checked()
          if(!docs.includes(other)||other.model!==model||other.cursor!==cursor||other.preview)
            throw Error('A selected receptor changed. Reopen Docking.')
        }
        async function request(action,params={}) {
          assertCurrent()
          source??=await freeze(other)
          assertCurrent()
          const pending=io.compute('docking',{...source,action,...params})
          const result=await (action==='submit'?submitted(pending,params.target):pending)
          assertCurrent()
          return result
        }
        return [{label:'Tab '+(i+1)+' · '+other.name+' · r'+cursor,model,assertCurrent,
          submit:(settings,target)=>request('submit',{settings,target}),
          list:()=>request('list'),result:job=>request('result',{job})}]
      })
    },
    replaySearch(pdb,mol,name,settings) {
      checked()
      const target=makeProject({kind:'pdb',text:pdb},{name,source:'Experimental benchmark · protein coordinates'})
      target.docking=importRecords(target.docking,mol).data
      target.docking.boxes=[{name:'Benchmark site',center:settings.center,size:settings.size,chains:settings.chains}]
      target.searchPreset=settings
      target.saved=-1
      target.dirty=true
      workspace.add(target)
      setTimeout(()=>{if(current()===target)workspace.send('docking')},0)
    },
    async dock(action,params={}) {
      const source=await snapshot()
      const pending=io.compute('docking',{...source,action,...params})
      const response=await (action==='submit'?submitted(pending,params.target):pending)
      checked()
      return response
    },
    async partner(action,params={}) {
      const source=await snapshot()
      const pending=io.compute('partner',{...source,action,...params})
      const response=await (action==='submit'?submitted(pending,params.target):pending)
      checked()
      return response
    },
    openComplex(text,name,source,groups=null,site=null) {
      checked()
      const target=makeProject({kind:'pdb',text},{name,source})
      target.dirty=true
      target.saved=-1
      if(groups)target.partnerGroups=groups
      if(site){
        target.docking=readDocking({library:doc.docking.library,boxes:[site]})
        target.ligandIndex=doc.ligandIndex
        target.inspectDockSite=true
      }
      workspace.add(target)
      if(site)setTimeout(()=>{if(current()===target)workspace.send('docking')},0)
    },
    reviseDocking(next) {
      checked()
      doc.docking=readDocking(next)
      doc.saved=-1
      doc.dirty=true
      render('Project library and binding sites updated')
    },
    showTool:(action,payload)=>workspace.send(action,payload),
    async place(edit,fork=false,clean=null) {
      checked()
      const target=clean?makeProject({kind:'pdb',text:clean},{name:doc.name,source:'Docking · receptor heavy atoms'}):fork?restore(serialize(doc)):doc
      change(target,{...edit,action:'ligand',ri:edit.remove??edit.replace})
      target.compare=target.interfaceView=target.measuring=false
      delete target.options.pocket
      const index=edit.remove!=null?target.model.residues.findIndex(r=>!r.hetero):edit.replace??(target.model.residues.length-1)
      Object.assign(target.options,{ligands:true,selected:index,marked:[],atom:-1,distance:[],hidden:[]})
      if(fork) {
        target.name=(doc.name+' · '+(edit.name||'Ligand')+' · '+edit.pose).slice(0,96)
        target.saved=-1
        target.dirty=true
        workspace.add(target)
        if(index>=0)workspace.send('isolate')
      } else {
        render('Ligand revision applied')
        if(index>=0)focus(index)
      }
    },
    antibodyTabs(){
      checked()
      return docs.flatMap((tab,i)=>tab===doc||tab.preview?[]:[{
        label:'Tab '+(i+1)+' · '+tab.name+' · r'+tab.cursor,model:tab.model,roles:tab.roles
      }])
    },
    forkLoop(edit,label){
      checked()
      if(edit.action!=='loopPrediction')throw Error('Choose a loop model.')
      const target=restore(structuredClone(serialize(doc)))
      change(target,edit)
      const marked=edit.candidate.sites.map(s=>s.ri)
      target.compare=true
      target.interfaceView=target.measuring=false
      delete target.options.pocket
      Object.assign(target.options,{selected:marked.at(-1),marked,atom:-1,distance:[],hidden:[],style:'cartoon'})
      target.name=(label+' · '+doc.name).slice(0,96)
      target.saved=-1
      target.dirty=true
      workspace.add(target)
      workspace.send('focus')
    },
    forkAntibody(changes,label) {
      checked()
      if(!changes.length||new Set(changes.map(c=>c.ri)).size!==changes.length)
        throw Error('Choose at least one distinct site.')
      const target=restore(structuredClone(serialize(doc)))
      for(const {ri,letter} of changes) change(target,{action:'mutate',ri,letter,rotamer:0})
      target.compare=target.interfaceView=target.measuring=false
      delete target.options.pocket
      Object.assign(target.options,{selected:changes.at(-1).ri,atom:-1,marked:changes.map(c=>c.ri),distance:[],hidden:[]})
      target.name=(label+' · '+doc.name).slice(0,96)
      target.saved=-1
      target.dirty=true
      workspace.add(target)
      workspace.send('focus')
    },
    forkVariant(index,letter,label) {
      checked()
      const target=restore(structuredClone(serialize(doc)))
      change(target,{action:'mutate',ri:index,letter,rotamer:0})
      target.compare=true
      target.interfaceView=target.measuring=false
      delete target.options.pocket
      Object.assign(target.options,{selected:index,atom:-1,marked:[],distance:[],hidden:[],ligands:true})
      target.name=(label+' · '+doc.name).slice(0,96)
      target.saved=-1
      target.dirty=true
      workspace.add(target)
      workspace.send('isolate')
    },
    highlightSites(sites) {
      checked()
      const indices=[...new Set(sites)].filter(i=>model.residues[i])
      if(!indices.length)throw Error('No protein sites selected.')
      delete doc.options.pocket
      Object.assign(doc.options,{selected:indices.at(-1),marked:indices,atom:-1,hidden:[],distance:[]})
      render('Selected '+indices.length+' residues')
      workspace.send('focus')
    },
    editStructure(edit,focusIndex) {
      checked()
      change(doc,{...edit,action:'workbench'})
      doc.options.selected=focusIndex
      doc.options.marked=[]
      delete doc.options.pocket
      doc.compare=doc.interfaceView=false
      render('Structure updated · unrelaxed · review geometry')
    },
    history:(exact=false)=>job(null,'history',{},null,exact),
    async devices(){return (await io.compute('queue',{})).devices},
    route(device,auto=false){target=device||'local';fastest=!!auto},
    references(){
      const options=[{model:doc.original.model,label:doc.name+' · original (r0)'}]
      if(doc.reference&&doc.reference!==doc.original.model) {
        const i=doc.history.slice(0,cursor).findLastIndex(e=>!['annotate','number'].includes(e.action))
        options.push({model:doc.reference,label:doc.name+' · previous geometry (r'+i+')'})
      }
      docs.forEach((other,i)=>{
        if(other!==doc)options.push({tabIndex:i,model:other.model,label:'Tab '+(i+1)+' · '+other.name+' (r'+other.cursor+')',
          selections:other.bookmarks?.selections})
      })
      return options
    },
    differences(reference,chain,range=null){
      checked()
      return compareStructures(reference.model,model,chain,range)
    },
    exportComparison(result,reference){
      checked()
      return io.write('csv',doc.name+' comparison',comparisonCSV(result,reference.label,doc.name+' (r'+cursor+')'),null)
    },
    inspect(index){
      checked()
      focus(index)
    },
    async exportNumbering(rows){
      checked()
      return io.write('csv',doc.name+' antibody numbering',numberingCSV(rows),null)
    },
    async applyNumbering(rows){
      if(!rows?.length||rows.some(row=>!row.ok))throw Error('Choose one or more numbered chains.')
      commit({action:'number',rows},'Assigned '+rows.length+' variable domain(s) · '+[...new Set(rows.map(r=>(r.definition||'imgt').toUpperCase()))].join(', ')+' regions')
    },
    async chemistry(kind,rj,site=ri) {
      commit({action:'chemistry',kind,rj},'Peptide chemistry edited · check geometry',site)
    },
    async applyRelax(result){
      commit({action:'relax',positions:result.positions,before:result.before,after:result.after,version:result.version},
             'OpenMM · local side-chain minimization')
    },
    exportPreflight(report,chain,positions){
      checked()
      return io.write('csv',doc.name+' r'+cursor+' components',preflightCSV(report,chain,positions),null)
    },
    async location(){return io.scheduler('location')},
    async connect(){return io.connect()},
    async ticket(action,positions,radius,site='',taskId=''){
      checked()
      const entries=String(positions).trim().split(',').map(s=>s.trim()).filter(Boolean)
      if(entries.length>32||entries.some(n=>! /^-?\d{1,4}$/.test(n))) throw Error('Enter up to 32 comma-separated PDB numbers.')
      if(!Number.isFinite(+radius)||radius<1||radius>10) throw Error('Choose a radius between 1 and 10 Å.')
      if(site&&!/^[!-9;-~]?:-?\d{1,4}:[!-9;-~]?$/.test(site))throw Error('Use chain:number:insertion, for example B:42: or B:42:A.')
      if(site&&entries.length)throw Error('Choose one exact site or a list of numbers.')
      return job('inspect',action,{positions:entries.join(','),radius:+radius,...(site?{site}:{})},taskId)
    }
  }
}
