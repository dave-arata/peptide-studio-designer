import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {scopeInfo,suggestions,menuRows,projectRows,indexResidues,findResidues,categoryGroups,stripItems} from './suite-shell.js'
import {selectionContext} from './cad-model.js'
import {commandRows,organizeTools,registeredCommandIds} from './workspace-tools.js'
import {helpForCommand} from './menu-help.js'
import {makeProject} from './project.js'
const project=()=>makeProject({kind:'sequence',sequence:'MALKSYV',shape:'helix'},{name:'Protein A'})
function choices(d){
  const ctx=selectionContext(d)
  return suggestions(scopeInfo(d,ctx),ctx).map(t=>t.id)
}
test('The linked strip offers contextual registered commands and no options for a pending edit',()=>{
  const d=project()
  d.options.selected=-1
  assert.deepEqual(choices(d),['fit','review','prepare'])
  d.options.selected=2
  assert.deepEqual(choices(d),['inspect','shell5','edit'])
  d.options.marked=[1,2]
  const scope=scopeInfo(d,selectionContext(d))
  assert.equal(scope.address,'A LEU 3')
  assert.equal(scope.count,2)
  assert.match(scope.title,/Protein A.*r0.*Chain A.*2 selected/)
  assert.deepEqual(choices(d),['focus','saveSelection','variantBatch'])
  d.options.marked=[]
  d.model.residues[2]={...d.model.residues[2],hetero:true,name:'ATP'}
  assert.deepEqual(choices(d),['contacts5','boltzReview','series'])
  d.model.residues[2].name='HOH'
  assert.deepEqual(choices(d),['shell5','focus','measure'])
  d.preview={}
  assert.deepEqual(choices(d),[])
})
test('Command groups retain disabled reasons and pick up new catalog entries',()=>{
  const d=project(),ctx=selectionContext(d)
  const menus={fileMenu:[],toolsMenu:organizeTools([['inspectStructure','Inspect'],['boltzReview','Predict'],['scheduler','Create task']])}
  const rows=commandRows(menus,ctx,d)
  assert.ok(menuRows('predict',rows).find(r=>r.id==='boltzReview'))
  assert.ok(menuRows('prepare',rows).find(r=>r.id==='inspectStructure'))
  assert.match(menuRows('edit',rows).find(r=>r.id==='chemEditor').why,/ligand/)
  assert.match(menuRows('compare',rows).find(r=>r.id==='compare').why,/previous geometry/)
  assert.ok(menuRows('compare',rows).find(r=>r.id==='assaySeries'))
  assert.ok(menuRows('run',rows).find(r=>r.id==='scheduler'))
  assert.equal(menuRows('compare',rows).filter(r=>r.id==='series').length,1)
})
test('Category toolbar covers every registered action once, including extensions and examples',()=>{
  const d=project()
  const registered=organizeTools([['inspectStructure','Inspect'],['boltzReview','Predict'],['scheduler','Create task'],
    ['unassigned','Unassigned tool'],['pairedReview','Review paired results']])
  const menus={toolsMenu:[...registered,'New category',['extraAction','Custom action']],fileMenu:[['save','Save'],['pairedReview','Review paired results']]}
  const rows=commandRows(menus,selectionContext(d),d)
  const categories=categoryGroups(menus,rows)
  const keys=categories.map(c=>c.key)
  assert.deepEqual(keys.slice(0,7),['file','edit','prepare','predict','compare','run','examples'])
  const actions=categories.flatMap(c=>menuRows(c.key,rows,c).map(r=>r.id))
  for(const record of menus.toolsMenu.filter(Array.isArray)){
    assert.equal(actions.filter(id=>id===record[0]).length,1,record[0])
  }
  assert.ok(categories.find(c=>c.key==='examples').ids.has('pairedReview'))
  assert.ok(categories.find(c=>c.label==='New category').ids.has('extraAction'))
  assert.ok(categories.find(c=>c.key==='other').ids.has('unassigned'))
  assert.ok(categories.find(c=>c.key==='compare').ids.has('assaySeries'))
  assert.equal(new Set(keys).size,keys.length)
})
test('One toolbar includes file, research and export actions without a catch-all or duplicate example entries',()=>{
  const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8')
  const nav=html.match(/<nav [^>]*id="suiteBar">([\s\S]*?)<\/nav>/)[1]
  assert.doesNotMatch(nav,/data-menu|suiteCategoriesToggle|suiteOverflow|data-action="(?:open|save|molecules)"/)
  assert.match(nav,/id="suiteCategories" role="toolbar"/)
  const d=project(),registry={
    fileMenu:[['open','Open'],['new','New peptide'],['fetch','Fetch from PDB'],['molecules','Database'],
      ['example','First','icon','one'],['example','Second','icon','two'],['save','Save'],['image','Save image']],
    toolsMenu:organizeTools([['boltzReview','Predict']]),
    exportMenu:[['cifReview','mmCIF'],['image','Save image'],['export','Export PDB']]}
  const rows=projectRows(registry,selectionContext(d),d)
  const categories=categoryGroups(registry,rows)
  const actions=group=>menuRows(group,rows,categories.find(c=>c.key===group))
  assert.ok(!actions('file').some(r=>r.id==='fetch'))
  assert.equal(actions('file').find(r=>r.id==='molecules').label,'Browse PDB & peptide database')
  assert.deepEqual(actions('examples').map(r=>r.value),['one','two'])
  assert.deepEqual(actions('file').map(r=>r.id),['open','molecules','new','newMolecule','peptideFormats','save','export','cifReview','image'])
  assert.ok(!categories.some(({key})=>key==='open'||key==='save'))
  assert.ok(!actions('prepare').some(r=>r.id==='cifReview'))
})
test('Every built-in toolbar command has specific usage and option help',()=>{
  for(const id of [...registeredCommandIds,'fetch']){
    const guide=helpForCommand(id)
    assert.ok(guide?.title&&guide.when.length>15,id)
    assert.ok(guide.options.length>0&&guide.options.every(([caption,text])=>caption&&text.length>10),id)
  }
  assert.equal(helpForCommand('constructor'),undefined)
})
test('Locate site distinguishes residues, hetero components and solvent and retains original indices',()=>{
  const d=project(),r=d.model.residues[0]
  d.model.residues.push({...r,name:'ATP',number:50,chain:'B',icode:'G',hetero:true},{...r,name:'HOH',hetero:true})
  const {counts,residues}=indexResidues(d.model)
  assert.deepEqual(counts,{polymer:7,hetero:1,water:1})
  assert.deepEqual(findResidues(residues,'hetero','b:50g AtP').map(c=>c.ri),[7])
  assert.equal(findResidues(residues,'water','ATP').length,0)
  assert.deepEqual(findResidues(residues,'all','LEU').map(c=>c.address),['A:3'])
})
test('The shell retains unique workspace and roadmap control IDs',()=>{
  const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8')
  const ids=Array.from(html.matchAll(/\sid="([^"]+)"/g),m=>m[1])
  assert.equal(ids.length,new Set(ids).size)
  for(const id of ['suiteCount','suiteMarkedCount','suiteScope','suiteNext','suiteActions','commandBrowser','queueToggle','computeMark','suiteInspect','suiteDesign','patientToggle','projectTableButton'])assert.ok(ids.includes(id))
  for(const action of ['inspect','edit'])assert.equal(html.split('data-action="'+action+'"').length-1,1)
})
test('The grid owns Inspect and Design while the strip keeps distinct recommendations',()=>{
  const d=project()
  d.options.selected=2
  function suggested(){
    const ctx=selectionContext(d)
    return stripItems(suggestions(scopeInfo(d,ctx),ctx)).map(item=>item.id)
  }
  assert.deepEqual(suggested(),['shell5'])
  d.model.residues[2]={...d.model.residues[2],hetero:true,name:'ATP'}
  assert.deepEqual(suggested(),['contacts5','boltzReview','series'])
})
