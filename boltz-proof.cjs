module.exports=async({win,run,idClick,capture,wait,assert})=>{
  win.setContentSize(1200,800)
  const show=async options=>{
    for(let i=0;i<60&&await run('!!document.querySelector("#boltzReview")');i++)await wait(50)
    assert.equal(await run('!!document.querySelector("#boltzReview")'),false)
    await run("import('./boltz-review.js').then(m=>{m.boltzReview("+JSON.stringify(options)+");return true})")
    await wait(240)
    assert.equal(await run('document.querySelectorAll("#boltzReview progress").length'),0)
  }
  const done=async()=>{
    await idClick('bzClose')
    for(let i=0;i<50;i++){
      if(await run('!document.querySelector("#boltzReview")'))return
      await wait(35)
    }
    throw Error(await run('boltzReview.outerHTML.slice(-480)'))
  }
  const id='a'.repeat(32),source='b'.repeat(32),item={id,job:source,state:'Complete',name:'Ligand comparison',platform:'CPU'}
  const report={engine:'Boltz-2',rankings:{plain:{id:source,name:'Reference search',chain:'A',fit:0.8,warnings:[],note:'Example',poses:[{overallRank:1,seed:43,rank:4,score:-4.03,agreement:1.23}]}}}
  const search={id:source,name:'Reference search',chains:['A','B']}
  const catalog={jobs:[{...item,id:'c'.repeat(32),state:'Running'},item],docking:[search],report,cpu:true}
  const sequence='MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG'
  const preview={sequence,smiles:'CC(=O)O',heavyAtoms:4,charge:0,warnings:[],chain:'A'}
  const directFixture={jobs:[],preview,cpu:true,preflight:{CPU:{ready:true,diskGiB:45,ramGiB:12,cached:true,cache:'Local model library',issues:[]}}}
  await show({fixture:{jobs:[]}})
  assert.ok(await run("bzDock.disabled&&bzRun.disabled&&!bzOptions.hidden&&!bzQueue.hidden&&bzPick.hidden&&bzArm.value==='With potentials'"))
  await idClick('bzCheck')
  assert.ok(await run("bzStatus.innerText.includes('amino acids')"))
  await done()
  await run("import('./boltz-review.js').then(m=>{m.boltzReview({fixture:"+JSON.stringify(directFixture)+",project:{name:'Ubiquitin',cursor:0,model:{residues:[..."+JSON.stringify(sequence)+"].map((letter,i)=>({letter,chain:'A',number:i+1,name:({A:'ALA',R:'ARG',N:'ASN',D:'ASP',C:'CYS',Q:'GLN',E:'GLU',G:'GLY',H:'HIS',I:'ILE',L:'LEU',K:'LYS',M:'MET',F:'PHE',P:'PRO',S:'SER',T:'THR',W:'TRP',Y:'TYR',V:'VAL'})[letter]}))}},addToCampaign:p=>{window.bzSaved=p}});return true})")
  await wait(150)
  assert.equal(await run('bzSequence.value'),sequence)
  await run("bzSmiles.value='CC(=O)O';bzSmiles.dispatchEvent(new Event('input'))")
  await idClick('bzCheck')
  assert.ok(await run("!bzRun.disabled&&!bzCampaign.disabled&&bzPreview.textContent.includes('4 heavy atoms')"),await run("boltzReview.innerText"))
  await capture('boltz-predict')
  await run("bzDevice.value='CUDA';bzDevice.dispatchEvent(new Event('change'))")
  assert.ok(await run("bzRun.disabled&&bzCampaign.disabled&&bzArm.value==='With potentials'"))
  await idClick('bzCheck')
  assert.ok(await run("bzRun.disabled&&!bzCampaign.disabled"))
  await idClick('bzCampaign')
  await wait(130)
  const saved=await run("window.bzSaved")
  assert.equal(saved.platform,'CUDA')
  assert.equal(saved.physics,'With potentials')
  assert.equal(saved.smiles,preview.smiles)
  assert.equal(saved.chain,'A')
  assert.ok(!('job'in saved))
  const model={tag:'complex_potentials',sha256:'expected',minDistance:2.45,contacts:3,clashes:0,confidence:null,
     reference:{alignment:'All receptor Cα',fit:1.3,rmsd:2.18,recovered:false,cutoff:2,contacts:6,retained:6,transferClashes:1,
      transferMinDistance:1.8,atomErrors:[{atom:'C1',distance:0.3,percent:3}]}}
  const direct={...preview,models:{potentials:model}}
  await run("import('./boltz-review.js').then(m=>{m.boltzReview({jobId:'"+id+"',fixture:{report:{direct:"+JSON.stringify(direct)+"}},open:(txt,title)=>{window.bzOpened=[txt,title]},io:{compute:async(op,p)=>({model:p.model,sha256:'expected'})}});return true})")
  await wait(150)
  assert.ok(await run("!bzCSV.hidden&&bzBody.innerText.includes('2.18')&&bzBody.innerText.includes('outside cutoff')&&bzBody.innerText.includes('6 / 6')"))
  await run("bzBody.querySelector('button').click()")
  await wait(150)
  assert.equal(await run('window.bzOpened[0]'),'complex_potentials')
  await show({fixture:{jobs:[]}})
  await idClick('bzRank')
  assert.ok(await run("bzDock.disabled&&bzRun.disabled&&bzOptions.hidden&&!bzQueue.hidden"),await run("JSON.stringify([bzDock.disabled,bzRun.disabled,bzOptions.hidden,bzQueue.hidden,bzStatus.innerText,boltzReview.innerText])"))
  await done()
  await show({fixture:catalog})
  assert.equal(await run("bzJobs.options.length"),2,await run('boltzReview.innerText+bzJobs.innerHTML'))
  await idClick('bzRank')
  assert.equal(await run("bzDock.options.length"),2)
  await run("bzDock.selectedIndex=1;bzDock.dispatchEvent(new Event('change'))")
  assert.ok(await run("!bzRun.disabled&&!bzCSV.hidden&&bzChain.options.length===2&&bzBody.innerText.includes('1.23')"))
  assert.equal(await run('bzArm.value'),'With potentials')
  await capture('boltz-review')
  await run("bzDevice.value='Import Boltz-2 model';bzDevice.dispatchEvent(new Event('change'))")
  assert.ok(await run("bzRun.disabled&&!bzChoose.hidden&&bzBudget.hidden"))
  await run("bzDock.selectedIndex=0;bzDock.dispatchEvent(new Event('change'))")
  assert.ok(await run('bzRun.disabled&&bzOptions.hidden'))
  await done()
  await show({job:{id:source,settings:search},fixture:catalog})
  assert.ok(await run("bzPick.hidden&&!bzOptions.hidden&&!bzCSV.hidden&&!bzRun.disabled"))
  await done()
  const comparison={orders:'hash',summary:[{seed:31,group:'all',n:1,vina:0,reranked:1,gains:1,losses:0}],
    rows:[{seed:31,code:'AAAA',vinaError:4,selectedError:1.32,originalRank:3,usable:true},
      {seed:57,code:'BBBB',count:0,issue:'No poses',usable:false}]}
  const data={report:{name:'Comparison',comparison}}
  await run("import('./boltz-review.js').then(m=>{m.boltzReview({io:{compute:async(op,p)=>{window.bzRequest=p;return "+JSON.stringify(data)+"}},jobId:'tracked:sample'});return true})")
  await wait(180)
  assert.equal(await run('window.bzRequest.tracked'),'tracked:sample')
  assert.ok(await run("!bzCSV.hidden&&bzSetup.hidden&&bzList.hidden&&bzBody.innerText.includes('1.32')"))
  await run("const seeds=bzBody.querySelector('select');seeds.selectedIndex=1;seeds.dispatchEvent(new Event('change'))")
  assert.ok(await run("bzBody.innerText.includes('No poses')&&!bzBody.innerText.includes('1.32')"))
  await done()
  const validation={summary:{plain:{hits:1,n:1,failed:0,mean:1.18},potentials:{hits:0,n:1,failed:1,mean:null}},
    rows:[{code:'AAAA',title:'Ligand',arms:{plain:{status:'ok',rmsd:1.18,hit:true},potentials:{status:'failed'}}}]}
  await show({jobId:id,fixture:{report:{validation}}})
  assert.ok(await run("bzSetup.hidden&&!bzCSV.hidden&&bzBody.innerText.includes('1.18')&&bzBody.innerText.includes('Failed')"))
  await done()
}
