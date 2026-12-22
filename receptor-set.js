import {flexSites,receptorReport} from './dock-model.js'

// The world-space box is shared, never silently fitted to a second tab.
export function receptorMatch(original,candidate,chains,grid,flex=[]) {
  const report=receptorReport(candidate,chains,grid)
  if(report.issues.length)throw Error(report.issues[0])
  const eligible=flexSites(candidate,chains,grid)
  if(flex.some(key=>!eligible.some(x=>x.key===key)))throw Error('A selected flexible residue is missing or outside this box.')
  function anchors(m,local) {
    const map=new Map()
    for(const r of m.residues){
      if(r.hetero||!chains.includes(r.chain))continue
      const ca=r.atoms.map(i=>m.atoms[i]).find(a=>a.name==='CA')
      if(!ca)continue
      if(local&&[ca.x,ca.y,ca.z].some((v,i)=>Math.abs(v-grid.center[i])>grid.size[i]/2+4))continue
      map.set(JSON.stringify([r.chain,r.number,r.icode]),ca)
    }
    return map
  }
  const ref=anchors(original,true),alt=anchors(candidate,false)
  let sum=0,count=0
  for(const [key,a] of ref){
    const b=alt.get(key)
    if(!b)continue
    sum+=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
    count++
  }
  if(count<3||count<.8*ref.size)throw Error('Fewer than three or under 80% of local Cα sites match.')
  const rmsd=Math.sqrt(sum/count)
  if(rmsd>3)throw Error('Local Cα displacement exceeds 3 Å. Align these structures first.')
  return {rmsd,count}
}
