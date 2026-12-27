import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePDB} from './model.js'
import {fabDomains} from './fab.js'
import {pairContacts,frameworkMatches,pairCSV} from './pair-review.js'

const read=file=>readFileSync(new URL('./examples/'+file,import.meta.url),'utf8')
const cache={...JSON.parse(read('fab-domains.json')),...JSON.parse(read('1JHL-domains.json')),...JSON.parse(read('1BVK-domains.json'))}
const panel=JSON.parse(read('germline-panel.json'))

function pair(code){
  const domains=fabDomains({model:parsePDB(read(code+'.pdb'))},cache)
  return ['Heavy','Light'].map(role=>domains.find(d=>d.role===role))
}

function exhaustive(h,l){
  const {model}=h
  const atoms=p=>model.residues[p.ri].atoms.map(i=>model.atoms[i]).filter(a=>a.occupancy>0&&!['H','D','T'].includes(a.element))
  const map=new Map()
  const light=l.positions.map(p=>[p.ri,atoms(p)])
  for(const p of h.positions){
    const heavy=atoms(p)
    for(const [j,group] of light){
      let minimum=Infinity
      for(const a of heavy)for(const b of group){
        assert.ok(!a.altloc&&!b.altloc,'Reference fixture must have unique locations')
        const d2=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
        if(d2<minimum)minimum=d2
      }
      if(minimum<=16)map.set(p.ri+'-'+j,Math.sqrt(minimum))
    }
  }
  return map
}

for(const [code,count] of [['1FDL',39],['3HFM',29],['1N8Z',32],['1JHL',28],['1BVK',29]]){
  test(code+' variable-domain pairing agrees with exhaustive heavy-atom distances',()=>{
    const [h,l]=pair(code)
    const pairs=pairContacts(h,l)
    const independent=exhaustive(h,l)
    assert.equal(pairs.length,count)
    assert.equal(independent.size,count)
    for(const c of pairs){
      assert.equal(independent.get(c.h.ri+'-'+c.l.ri),c.distance)
      assert.ok(independent.delete(c.h.ri+'-'+c.l.ri))
    }
    assert.equal(independent.size,0)
    assert.ok(pairContacts(h,l,3.5).length<count)
    assert.ok(pairContacts(h,l,5).length>count)
  })
}

test('Separating the held-out 1JHL chains eliminates all interface pairs',()=>{
  const [h,l]=pair('1JHL')
  const sites=new Set(l.positions.map(p=>p.ri))
  for(const atom of l.model.atoms)if(sites.has(atom.ri))atom.x+=500
  assert.deepEqual(pairContacts(h,l),[])
})

test('Pairing needs distinct domains in the same revision',()=>{
  const [h,l]=pair('1FDL')
  assert.throws(()=>pairContacts(h,h),/complex/)
  assert.throws(()=>pairContacts(l,h),/complex/)
  assert.throws(()=>pairContacts(h,pair('3HFM')[1]),/complex/)
  assert.throws(()=>pairContacts(h,l,Infinity),/cutoff/)
  assert.throws(()=>pairContacts({...h,positions:[{...h.positions[0],letter:'X'}]},l),/numbering/)
})

test('Human frameworks retain release IDs and match on IMGT FR1–3 only',()=>{
  const [h,l]=pair('1N8Z')
  const heavy=frameworkMatches(h,panel),light=frameworkMatches(l,panel)
  assert.deepEqual(panel.sets.map(s=>[s.release,s.rows.length]),[
    ['OGRDB:IGH_VDJ.10',194],['OGRDB:IGKappa_VJ.5',74],['OGRDB:IGLambda_VJ.4',86]
  ])
  assert.equal(new Set([...heavy,...light].map(m=>m.id)).size,354)
  assert.equal(heavy.length,194)
  assert.equal(light.length,160)
  assert.ok(heavy.every(row=>row.locus==='IGH'))
  assert.ok(light.every(row=>['IGL','IGK'].includes(row.locus)))
  const summary=m=>[m.allele,m.same,m.shared,m.observed,m.reference]
  assert.deepEqual(summary(heavy[0]),['IGHV3-23*04',72,80,80,80])
  assert.deepEqual(summary(light[0]),['IGKV1-12*01',74,79,79,79])
  const noCDR={...h,positions:h.positions.filter(p=>/^FR[123]$/.test(p.region))}
  assert.deepEqual(frameworkMatches(noCDR,panel).map(summary),heavy.map(summary))
  const missing={...h,positions:[{imgt:'26A',letter:'C'},{imgt:'112',letter:'D'},{imgt:'41',letter:'X'}]}
  assert.ok(frameworkMatches(missing,panel).every(m=>m.observed===1&&m.shared===0&&m.identity===null))
  assert.throws(()=>frameworkMatches({...h,positions:[h.positions[0],h.positions[0]]},panel),/Repeated/)
  assert.throws(()=>frameworkMatches(h,{...panel,version:2}),/panel/)
})

test('Pair CSV reports both loci, observed positions, release and safely quoted names',()=>{
  const [h,l]=pair('1FDL')
  const contacts=pairContacts(h,l)
  const comparisons=[h,l].map(domain=>({domain,matches:frameworkMatches(domain,panel)}))
  const text=pairCSV({name:'=unsafe',cursor:3},h,l,4,contacts,comparisons)
  const rows=text.trim().split('\r\n')
  assert.equal(rows.length,1+contacts.length+354)
  assert.ok(rows.every(row=>row.split('","').length===26))
  assert.match(rows[1],/^"'=unsafe","3","H","L","4","contact","98","[^"]+","E","OE1","96","[^"]+","R","NH2","2.7542"/)
  for(const s of panel.sets)assert.ok(text.includes(s.release))
})
