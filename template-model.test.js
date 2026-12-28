import test from 'node:test'
import assert from 'node:assert/strict'
import {alignment,chains,buildTemplate,defineFragment,previewSwap,editedCopy,queueReview,reviewResult} from './template-model.js'
import {makeProject,goTo,restore,serialize} from './project.js'
import {toPDB,parsePDB} from './model.js'
import {createHash} from 'node:crypto'
const project=()=>makeProject({kind:'sequence',sequence:'ALKQQAAAAGAALK',shape:'helix'})
const span=(start,count)=>({start,count,chain:'A'})
function unchanged(reference,edited,exception){
  const lookup=new Map(edited.atoms.map(a=>[a.serial,a]))
  for(const a of reference.atoms){
    if(exception(a))continue
    const b=lookup.get(a.serial)
    assert.ok(b,'Missing serial '+a.serial)
    for(const k of ['x','y','z','name','element'])assert.equal(a[k],b[k])
  }
}

test('template alignment keeps a real target gap, annotates the uncertain site and omits unmapped coordinates',()=>{
  const {model}=project()
  const a=alignment('ALKQQAAAAGAALK','>copy\nALWQQAAAAGAAALK')
  assert.equal(a.changes,1)
  assert.equal(a.gaps,1)
  assert.equal(a.paired,14)
  assert.equal(a.coverage,14/15)
  assert.equal(a.identity,13/14)
  const out=buildTemplate(model,'A',a.target)
  assert.equal(out.model.residues.length,14)
  assert.ok(out.sites.includes(2))
  assert.equal(out.model.residues[2].name,'TRP')
  assert.equal(out.model.residues[10].number,12)
  assert.ok(out.notes.some(s=>s.includes('11')))
  assert.equal(new Set(parsePDB(toPDB(out.model)).residues.map(r=>r.segment)).size,2)
  assert.ok(Number.isInteger(out.quality.errors))
  assert.equal(model.residues[2].name,'LYS')
})
test('template uses just the requested chain, with breaks at omitted source residues',()=>{
  const {model}=project()
  const joined=parsePDB(toPDB(model).replace('END\n','TER\n')+
    toPDB(model).split('\n').filter(s=>s.startsWith('ATOM')).map(s=>'ATOM  '+String(+s.slice(6,11)+400).padStart(5)+s.slice(11,21)+'B'+s.slice(22)).join('\n')+'\nEND\n')
  const r=buildTemplate(joined,'B','ALKAAAAGAALK')
  assert.equal(chains(r.model).length,1)
  assert.equal(chains(r.model)[0].sequence,'ALKAAAAGAALK')
  assert.equal(r.model.residues.at(-1).segment,1)
  assert.equal(r.alignment.coverage,1)
  assert.throws(()=>alignment('ACDE','>a\nACD\n>b\nCD'))
  assert.throws(()=>alignment('A'.repeat(1501),'ACD'))
  assert.throws(()=>buildTemplate(model,'Z','ALK'))
})
test('custom side chain stores donor atoms in a reusable local frame and keeps parent heavy coordinates outside the side chain',()=>{
  const d=project(),pdb=toPDB(d.model)
  const fragment=defineFragment(d.model,{...span(2,1),name:'Lysine test',code:'XK1'})
  const {edit,model,notes}=previewSwap(d.model,{...span(7,1),fragment})
  assert.equal(model.residues[7].name,'XK1')
  assert.ok(notes.some(s=>s.includes('force-field')))
  unchanged(d.model,model,a=>a.ri===7&&!['N','CA','C','O'].includes(a.name))
  const check=parsePDB(toPDB(model))
  assert.equal(check.residues[7].name,'XK1')
  assert.equal(check.conect.length,2)
  const copy=editedCopy(d,edit)
  assert.notEqual(d.entryId,copy.entryId)
  assert.equal(d.cursor,0)
  assert.equal(toPDB(d.model),pdb)
  assert.equal(toPDB(copy.model),toPDB(model))
  goTo(copy,0)
  assert.equal(toPDB(copy.model),pdb)
  assert.throws(()=>defineFragment(d.model,{...span(2,1),name:'bad',code:'CYS'}))
})
test('unequal donor loop preserves both outside regions through replay, undo and redo',()=>{
  const d=project(),parent=toPDB(d.model)
  const f=defineFragment(d.model,{...span(2,5),name:'five'})
  const out=previewSwap(d.model,{...span(3,4),fragment:f})
  assert.equal(out.model.residues.length,15)
  assert.match(out.notes.join(' '),/donor φ\/ψ difference/)
  assert.equal(chains(out.model)[0].sequence.slice(3,8),f.sequence)
  const copy=editedCopy(d,out.edit)
  const reopened=restore(JSON.parse(JSON.stringify(serialize(copy))))
  assert.equal(toPDB(out.model),toPDB(reopened.model))
  unchanged(d.model,reopened.model,a=>a.ri>=3&&a.ri<7)
  goTo(reopened,0)
  assert.equal(toPDB(reopened.model),parent)
  goTo(reopened,1)
  assert.equal(toPDB(reopened.model),toPDB(out.model))
  assert.equal(toPDB(d.model),parent)
  assert.throws(()=>previewSwap(d.model,{...span(0,4),fragment:f}),/anchor/)
  assert.throws(()=>defineFragment(d.model,{...span(0,4),name:'no anchors'}))
})
test('refinement rejects nonlocal edits, altered input, noncontiguous loops, and foreign jobs',async()=>{
  const d=project(),pdb=toPDB(d.model),a=d.model.atoms.find(a=>a.name==='CB'&&a.ri===4)
  const p={i:d.model.atoms.indexOf(a),serial:a.serial,name:a.name,x:a.x+.01,y:a.y,z:a.z}
  let req
  const io={compute:async(op,q)=>{assert.equal(op,'request');req=q;return {id:'sample'}}}
  await assert.rejects(queueReview(io,d,[1,3],true),/internal/)
  await queueReview(io,d,[4],false)
  assert.equal(req.action,'siteRefine')
  const result={...req,id:'sample',state:'Complete',coordinates:[p],digest:createHash('sha256').update(pdb).digest('hex'),before:4,after:2}
  io.compute=async()=>result
  const review=await reviewResult(io,d,'sample')
  assert.equal(editedCopy(d,review.edit).model.atoms[p.i].x,p.x)
  await assert.rejects(reviewResult(io,d,'other'),/original/)
  result.sites=[5]
  await assert.rejects(reviewResult(io,d,'sample'),/region/)
  result.digest='bad'
  await assert.rejects(reviewResult(io,d,'sample'),/original/)
  assert.equal(toPDB(d.model),pdb)
})
