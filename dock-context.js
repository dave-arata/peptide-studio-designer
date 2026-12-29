import {checkGrid,flexSites,siteName,water} from './dock-model.js'
import {sidechains} from './quality.js'
import {csv} from './reports.js'
import {pointTransform} from './comparison.js'
import {receptorMatch} from './receptor-set.js'

const metals=new Set('LI NA K RB CS BE MG CA SR BA SC TI V CR MN FE CO NI CU ZN Y ZR MO RU RH PD AG CD W PT AU HG AL PB LA CE EU GD YB'.split(' '))
const cofactors=new Set('ADP ATP AMP GDP GTP GMP FAD FMN NAD NAH NAP NDP HEM HEC HEA HEO PLP PMP SAM SAH COA ACO TPP THP B12 CBL PQQ'.split(' '))
const heavy=a=>!['H','D','T'].includes(a.element)
const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const resolved=a=>!a.altloc&&a.occupancy>=.5&&a.occupancy<=1
const distance=(a,{center:[x,y,z]})=>Math.hypot(a.x-x,a.y-y,a.z-z)
// The rounded 4 Å margin is outside the nearest point of the search box.
// An atom near a corner must pass Euclidean distance, not three axis tests.
export function nearBox(a,{center:c,size:s}) {
  const x=Math.max(0,Math.abs(a.x-c[0])-s[0]/2)
  const y=Math.max(0,Math.abs(a.y-c[1])-s[1]/2)
  const z=Math.max(0,Math.abs(a.z-c[2])-s[2]/2)
  return x*x+y*y+z*z<=16
}

function category(r,atoms) {
  if(!r.hetero)return 'Protein'
  if(water(r)||['H2O','SOL','TIP','OH2'].includes(r.name))return 'Water'
  if(cofactors.has(r.name))return 'Possible cofactor'
  if(atoms.some(a=>metals.has(a.element)))return 'Metal'
  return 'Other component'
}

export function pocketContext(m,chains,grid) {
  checkGrid(grid)
  const use=new Set(chains),restore=new Set(),rows=[],local=new Map(),previous=new Map()
  let count=0
  for(const [ri,r] of m.residues.entries()) {
    const atoms=r.atoms.map(i=>m.atoms[i]).filter(heavy)
    const prev=previous.get(r.chain)
    if(!r.hetero)previous.set(r.chain,{ri,r,atoms})
    const nearby=atoms.some(a=>nearBox(a,grid))
    if(!r.hetero&&prev&&(nearby||local.has(prev.ri))) {
      const c=prev.atoms.find(a=>a.name==='C'),n=atoms.find(a=>a.name==='N')
      // Report an observed break only. A number skip need not indicate a gap.
      if(c&&n&&prev.r.segment===r.segment){
        const d=Math.hypot(c.x-n.x,c.y-n.y,c.z-n.z)
        if(d<1||d>1.8){
          const i=nearby?ri:prev.ri,j=nearby?prev.ri:ri
          if(!local.has(i))local.set(i,[])
          local.get(i).push('C–N link to '+siteName(m.residues[j])+' measures '+d.toFixed(2)+' Å')
        }
      }
      const left=prev.atoms.find(a=>a.name==='CA'),right=atoms.find(a=>a.name==='CA')
      if(left&&right&&r.number-prev.r.number>1&&gap(left,right)>4.5){
        const i=nearby?ri:prev.ri,j=nearby?prev.ri:ri
        if(!local.has(i))local.set(i,[])
        local.get(i).push('Possible missing loop toward '+siteName(m.residues[j])+' · Cα gap '+gap(left,right).toFixed(2)+' Å')
      }
    }
    if(!nearby)continue
    if(!local.has(ri))local.set(ri,[])
    const issues=local.get(ri)
    const kept=!r.hetero&&use.has(r.chain),role=category(r,atoms)
    if(!r.hetero){
      if(!kept)restore.add(r.chain)
      else count++
      const names=new Set(atoms.map(a=>a.name))
      if(!sidechains.has(r.name))issues.push('Unsupported residue')
      else {
        const missing=['N','CA','C','O',...sidechains.get(r.name)].filter(n=>!names.has(n))
        if(missing.length)issues.push('Missing '+missing.join(', '))
      }
      if(names.size!==atoms.length||atoms.some(a=>a.altloc))issues.push('Resolve alternate or duplicate atoms')
    }
    if(atoms.some(a=>!(a.occupancy>0&&a.occupancy<=1)))issues.push('Check occupancy')
    const metal=[...new Set(atoms.map(a=>a.element).filter(el=>metals.has(el)))]
    if(metal.length)issues.push('Contains '+metal.join(', '))
    let nearest=Infinity
    for(const atom of atoms)nearest=Math.min(nearest,distance(atom,grid))
    rows.push({ri,chain:r.chain,site:siteName(r),kept,role,issues,metal,nearest})
  }
  rows.sort((a,b)=>a.nearest-b.nearest||a.ri-b.ri)
  for(const row of rows.filter(r=>r.role==='Metal')){
    const ion=m.residues[row.ri],atoms=ion.atoms.map(i=>m.atoms[i]).filter(heavy)
    if(atoms.length!==1||!['CA','ZN','MG'].includes(ion.name)||ion.name!==atoms[0].element||!resolved(atoms[0]))continue
    const contacts=[]
    for(const r of m.residues){
      if(r.hetero||!use.has(r.chain))continue
      for(const i of r.atoms){
        const a=m.atoms[i]
        if(!['N','O','S'].includes(a.element)||!resolved(a))continue
        const d=gap(atoms[0],a)
        if(d<=3)contacts.push({d,label:siteName(r)+' '+a.name+' '+d.toFixed(2)+' Å'})
      }
    }
    row.issues.push('Protein N/O/S within 3 Å · '+(contacts.sort((a,b)=>a.d-b.d).map(x=>x.label).join(', ')||'none'))
  }
  const breaks=rows.filter(v=>v.role==='Protein'&&v.issues.length)
  const excluded=rows.filter(v=>v.role!=='Protein')
  const plural=(n,word)=>n?n+' '+word+(n===1?'':'s'):''
  const summary=[
    restore.size?'Excluded chain'+(restore.size>1?'s ':' ')+[...restore].map(x=>x||'blank').join(', '):'',
    breaks.length?plural(breaks.length,'protein site')+' to check':'',
    plural(excluded.filter(v=>v.metal.length).length,'metal-bearing component'),
    plural(excluded.filter(v=>v.role==='Possible cofactor').length,'possible cofactor'),
    plural(excluded.filter(v=>v.role==='Water').length,'water'),
    plural(excluded.filter(v=>v.role==='Other component').length,'other component')
  ].filter(Boolean).join(' · ')
  return {rows,count,summary,restore:[...restore],breaks,excluded}
}

// No coordinate fitting. Match resolved oxygen positions one-to-one in the
// common box frame, with the active receptor as the reference in every tab.
export function compareSites(model,chains,grid,others,flex=[],context=m=>pocketContext(m,chains,grid)) {
  if(!others.length)return {waters:[],flags:[]}
  for(const other of others)receptorMatch(model,other,chains,grid,flex)
  const flags=[]
  const [base,...tabs]=[model,...others].map((m,index)=>{
    const water=[]
    for(const row of context(m).rows){
      if(row.role==='Metal'||row.kept&&row.issues.some(t=>t.startsWith('Possible missing loop')))
        flags.push({index,site:row.site,detail:row.issues.join(' · ')})
      if(row.role!=='Water')continue
      const atoms=m.residues[row.ri].atoms.map(i=>m.atoms[i]).filter(heavy)
      if(atoms.length===1&&atoms[0].element==='O'&&resolved(atoms[0]))
        water.push({site:row.site,atom:atoms[0]})
    }
    return water
  })
  const maps=tabs.map(tab=>{
    const pairs=[],matches=new Map(),used=new Set()
    const sorted=tab.sort((a,b)=>a.atom.x-b.atom.x)
    let start=0
    for(const a of [...base].sort((a,b)=>a.atom.x-b.atom.x)){
      while(start<sorted.length&&sorted[start].atom.x<a.atom.x-1)start++
      for(let i=start;i<sorted.length&&sorted[i].atom.x<=a.atom.x+1;i++){
        const b=sorted[i],distance=gap(a.atom,b.atom)
        if(distance<=1)pairs.push({a,b,distance})
      }
    }
    for(const {a,b,distance} of pairs.sort((a,b)=>a.distance-b.distance)){
      if(used.has(b)||matches.has(a))continue
      used.add(b)
      matches.set(a,{site:b.site,distance})
    }
    return matches
  })
  const waters=base.filter(a=>maps.every(map=>map.has(a))).map(a=>({site:a.site,matches:maps.map(map=>map.get(a))}))
  return {waters,flags}
}

export function contextCSV(context,grid,chains) {
  return csv([['site','class','in_receptor','nearest_to_box_center_A','review','chains','center_A','size_A','margin_A'],
    ...context.rows.map(r=>[r.site,r.role,r.kept?'Yes':'No',r.nearest.toFixed(3),r.issues.join(' · '),
      chains.map(c=>c||'blank').join(','),grid.center.join(' '),grid.size.join(' '),4])])
}

// Compare like-for-like heavy atoms beyond Cβ. Fit the local backbone only,
// never the side chain. Treat an aromatic ring flip as one coupled permutation.
const swap={ASP:['OD'],GLU:['OE'],PHE:['CD','CE'],TYR:['CD','CE'],ARG:['NH'],LEU:['CD'],VAL:['CG']}
function localShift(m,site,other,match) {
  if(!match||site.name!==match.name)return null
  const group=(model,ri)=>new Map(model.residues[ri].atoms.map(i=>[model.atoms[i].name,model.atoms[i]]))
  const a=group(m,site.ri),b=group(other,match.ri)
  const fit=['N','CA','C'].map(name=>({reference:{ca:a.get(name)},current:{ca:b.get(name)}}))
  let transform
  try{transform=pointTransform(fit)}catch{return null}
  const names=sidechains.get(site.name).filter(n=>n!=='CB'),pairs=swap[site.name]
  function rmsd(flip){
    let sum=0
    for(const name of names) {
      const alt=flip&&pairs.includes(name.slice(0,-1))?name.slice(0,-1)+(name.endsWith('1')?'2':'1'):name
      const x=a.get(name),y=transform(b.get(alt))
      sum+=(x.x-y.x)**2+(x.y-y.y)**2+(x.z-y.z)**2
    }
    return Math.sqrt(sum/names.length)
  }
  return pairs?Math.min(rmsd(false),rmsd(true)):rmsd(false)
}

// Use the grid, never a known ligand pose. This is a convenience for
// manual inspection, not a prediction of flexibility.
export function flexByDistance(m,chains,grid,others=[]) {
  const warned=new Set(pocketContext(m,chains,grid).breaks.map(row=>row.ri))
  const sites=flexSites(m,chains,grid)
  const maps=others.map(other=>new Map(flexByDistance(other,chains,grid).map(s=>[s.key,s])))
  return sites.map(site=>{
    const movable=new Set(site.atoms.filter(name=>name!=='CB'))
    const positions=m.residues[site.ri].atoms.map(i=>m.atoms[i]).filter(a=>movable.has(a.name))
    const nearest=Math.min(...positions.map(a=>distance(a,grid)))
    const matches=maps.map(map=>map.get(site.key))
    const supported=matches.every(Boolean)
    const suggested=nearest<=6&&!warned.has(site.ri)&&matches.every(s=>s?.name===site.name&&s.suggested)
    const shifts=matches.map((s,i)=>localShift(m,site,others[i],s))
    const shift=shifts.length&&shifts.every(Number.isFinite)?Math.max(...shifts):null
    return {...site,nearest,suggested,supported,shift}
  }).sort((a,b)=>a.nearest-b.nearest||a.ri-b.ri)
}
