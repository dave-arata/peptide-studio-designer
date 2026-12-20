import {mapNumbering,numberingCSV,sequences} from './engineering.js'
import {toPDB} from './model.js'
import {siteMap} from './reports.js'
import {change} from './project.js'
import {compareStructures,comparisonCSV} from './comparison.js'
import {preflightCSV} from './preflight.js'

export function toolAPI(doc,io,current,render,docs=[],focus) {
  const {model,cursor}=doc,ri=doc.options.selected
  const checked=()=>{
    if(doc!==current()||model!==doc.model||cursor!==doc.cursor||ri!==doc.options.selected)
      throw Error('The project or selection changed. Reopen the tool first.')
  }
  function commit(edit,status){
    checked()
    change(doc,{...edit,ri})
    doc.interfaceView=false
    if(edit.action==='chemistry'&&['acetyl','amide'].includes(edit.kind))doc.options.ligands=true
    render(status)
  }
  return {
    references(){
      const options=[{model:doc.original.model,label:doc.name+' · original (r0)'}]
      if(doc.reference&&doc.reference!==doc.original.model) {
        const i=doc.history.slice(0,cursor).findLastIndex(e=>!['annotate','number'].includes(e.action))
        options.push({model:doc.reference,label:doc.name+' · previous geometry (r'+i+')'})
      }
      docs.forEach((other,i)=>{
        if(other!==doc)options.push({model:other.model,label:'Tab '+(i+1)+' · '+other.name+' (r'+other.cursor+')'})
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
    async number() {
      checked()
      const chains=sequences(model)
      if(!chains.length)throw Error('No protein chains were found.')
      if(chains.length>32) throw Error('Use a structure with up to 32 protein chains.')
      const reply=await io.number({chains})
      checked()
      return mapNumbering(model,reply)
    },
    async exportNumbering(rows){
      checked()
      return io.write('csv',doc.name+' antibody numbering',numberingCSV(rows),null)
    },
    async applyNumbering(rows){
      if(!rows?.length||rows.some(row=>!row.ok))throw Error('Choose one or more numbered chains.')
      commit({action:'number',rows},'Assigned '+rows.length+' variable domain(s) · IMGT regions')
    },
    async chemistry(kind,rj) {
      commit({action:'chemistry',kind,rj},'Peptide chemistry edited · check geometry')
    },
    async relax(){
      checked()
      if(!model.residues[ri]||model.residues[ri].hetero)throw Error('Select a protein residue first.')
      const result=await io.relax({pdb:toPDB(model),ri})
      checked()
      return result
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
    async ticket(action,positions,radius){
      checked()
      const entries=String(positions).trim().split(',').map(s=>s.trim()).filter(Boolean)
      if(entries.length>32||entries.some(n=>! /^-?\d{1,4}$/.test(n))) throw Error('Enter up to 32 comma-separated PDB numbers.')
      if(!Number.isFinite(+radius)||radius<1||radius>10) throw Error('Choose a radius between 1 and 10 Å.')
      const pdb=toPDB(model)
      const result=await io.scheduler(action,{revision:cursor,pdb,positions:entries.join(','),radius:+radius,
        atoms:action==='submit'?siteMap(model):[]})
      checked()
      return result
    }
  }
}
