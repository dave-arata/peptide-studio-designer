import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sidebarRows,gridDestination} from './inspector-grid.js'
import {helpForTool} from './tool-help.js'
import {surfacePresetSpec} from './surface-controls.js'
import {settingsOnly} from './task-presets.js'

const html=readFileSync(new URL('./index.html',import.meta.url),'utf8')
const keys=[...html.matchAll(/data-panel-tool="([^"]+)"/g)].map(m=>m[1])
const thirdRow=['peptideTools','peptideFormats','cifReview','differences','surfaceArea']
const additions=['layers','neighbors','conformation','pockets','prepareCopy','hydrogenBonds','crystalContacts','inspectStructure','interfaces','repair']
test('One grid hosts five rows with names and a single initial focus stop',()=>{
  assert.deepEqual(keys,['inspect','edit','review','measure','sites','bookmarks','annotate','byProperty','surface','revisions',...thirdRow,...additions])
  const nav=html.match(/<nav [^>]*id="suiteBar">([\s\S]*?)<\/nav>/)[1]
  assert.doesNotMatch(nav,/suiteInspect|suiteDesign/)
  const buttons=[...html.matchAll(/<button [^>]*data-panel-tool=[^>]*>/g)].map(m=>m[0])
  assert.ok(buttons.every(b=>b.includes('aria-label="')))
  assert.deepEqual(buttons.slice(10,15).map(b=>b.match(/aria-label="([^"]+)"/)[1]),
    ['Peptide chemistry','Peptide formats','mmCIF &amp; assemblies','Compare structures','Surface area'])
  assert.equal(buttons.filter(b=>!b.includes('tabindex="-1"')).length,1)
  assert.equal(buttons.filter(b=>b.includes('aria-pressed="true"')).length,1)
})
test('Keyboard traversal wraps in each row and column without activating tools',()=>{
  for(const [start,key,end] of [
    [4,'ArrowRight',0],[5,'ArrowLeft',9],[10,'ArrowLeft',14],[14,'ArrowRight',10],
    [3,'ArrowUp',23],[9,'ArrowDown',14],[14,'ArrowDown',19],[11,'ArrowUp',6],
    [24,'ArrowDown',4],[22,'ArrowUp',17],[19,'ArrowRight',15],
    [8,'Home',0],[0,'End',24],[0,'Enter',null]
  ]){
    assert.equal(gridDestination(start,key,keys.length),end)
  }
})
test('Every sidebar command has its own guide with a use case and explained controls',()=>{
  const guides=keys.map(helpForTool)
  assert.equal(new Set(guides.map(h=>h.title)).size,keys.length)
  guides.forEach(({when,options})=>{
    assert.ok(when.length>20)
    assert.ok(options.length>=3)
    for(const [caption,explanation] of options)assert.ok(caption.length&&explanation.length>25)
  })
  assert.equal(helpForTool('saveSelection'),helpForTool('bookmarks'))
  assert.equal(helpForTool('constructor'),undefined)
})
test('New workflows are searchable by task terms, including abbreviated measurements',()=>{
  const terms=['clipping','shell','chi','cavity','protonation','donor','symmetry','occupancy','interchain','repack']
  const rows=sidebarRows([],additions.map(key=>({key,label:key})))
  rows.forEach(({search},i)=>assert.ok(search.includes(terms[i])))
})
test('Commands merges the same grid actions with existing shortcuts and disabled reasons',()=>{
  const rows=sidebarRows([{id:'saveSelection',label:'Selections',search:'camera'},{id:'new',shortcut:'Ctrl+N',group:'Open',search:'create'}],
    keys.map(key=>({key,label:key,why:key==='review'?'Finish the preview.':''})))
  assert.equal(rows.length,keys.length+1)
  assert.equal(rows.find(r=>r.id==='new').panelTool,undefined)
  assert.equal(rows.find(r=>r.id==='new').shortcut,'Ctrl+N')
  assert.equal(rows.find(r=>r.panelTool==='bookmarks').id,'saveSelection')
  assert.equal(rows.find(r=>r.id==='review').why,'Finish the preview.')
  assert.match(rows.find(r=>r.id==='sites').search,/residue/)
})
test('Docked tools reuse existing command IDs, context, category and search terms',()=>{
  const terms=['disulfide','helm','crystal','rmsd','sasa']
  const commands=thirdRow.map(id=>({id,key:id,context:true,group:'Tools',search:'original'}))
  const rows=sidebarRows(commands,thirdRow.map(key=>({key,label:key})))
  assert.deepEqual(rows.map(r=>r.id),thirdRow)
  rows.forEach((r,i)=>{
    assert.equal(r.key,r.panelTool)
    assert.equal(r.group,'Tools')
    assert.equal(r.context,true)
    assert.ok(r.search.includes('original')&&r.search.includes(terms[i]))
  })
})
test('Surface presets exclude molecular, personal and scheduling data and cannot enable a preview',()=>{
  assert.deepEqual(settingsOnly(surfacePresetSpec,{enabled:true,probe:1.4,opacity:.75,color:'element',scope:'selection',pick:true,
    name:'private file',atoms:[2,4],target:'server',submit:true}),{probe:1.4,opacity:.75,color:'element',scope:'selection',pick:true})
  assert.deepEqual(settingsOnly(surfacePresetSpec,{probe:9,opacity:0,color:'no',scope:'other',pick:'true'}),{})
})
