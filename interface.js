// Contact = the closest occupied, non-hydrogen atom pair per residue pair
// on different chains. No bond-type or interaction-energy interpretation.
function majorLocation(m,r) {
  // Choose one conformer for the whole residue. Include shared blank-location
  // atoms as well. Mean occupancy avoids favoring more complete conformers.
  const scores = new Map()
  for (const i of r.atoms) {
    const {altloc,occupancy=1} = m.atoms[i]
    if (!altloc) continue
    const s = scores.get(altloc) || {sum:0,n:0}
    s.sum+=occupancy
    s.n++
    scores.set(altloc,s)
  }
  let major = '', best = -1
  for (const key of [...scores.keys()].sort()) {
    const {sum,n} = scores.get(key)
    if (sum/n>best+1e-8) { major=key; best=sum/n }
  }
  return major
}

export function interfaceContacts(model,cutoff=4) {
  if (!Number.isFinite(cutoff) || cutoff<=0) throw Error('Enter a positive contact distance in Å.')
  const grid = new Map(), pairs = new Map()
  const cell = (x,y,z)=>x+','+y+','+z
  const maxSq = cutoff*cutoff
  // Process in residue order, so the earlier residue always owns atomA.
  model.residues.forEach((r,rj)=>{
    if (r.hetero) return
    const major = majorLocation(model,r)
    for (const atomB of r.atoms) {
      const b = model.atoms[atomB]
      if (b.occupancy<=0 || (b.altloc && b.altloc!==major) || /^(H|D|T)$/i.test(b.element)) continue
      const x = Math.floor(b.x/cutoff), y = Math.floor(b.y/cutoff), z = Math.floor(b.z/cutoff)
      for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) for (let k=-1;k<=1;k++) {
        const neighbors = grid.get(cell(x+i,y+j,z+k))
        if (!neighbors) continue
        for (const atomA of neighbors) {
          const a = model.atoms[atomA], ri = a.ri
          if (model.residues[ri].chain===r.chain) continue
          const d2 = (a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
          if (d2>maxSq) continue
          const key = ri*model.residues.length+rj, distance = Math.sqrt(d2)
          if (distance<(pairs.get(key)?.distance??Infinity)) pairs.set(key,{ri,rj,distance,atomA,atomB})
        }
      }
      const key = cell(x,y,z)
      if (!grid.has(key)) grid.set(key,[])
      grid.get(key).push(atomB)
    }
  })
  return [...pairs.values()].sort((a,b)=>a.distance-b.distance || a.ri-b.ri || a.rj-b.rj)
}

const position = r=>String(r.number)+(r.icode||'')
function manualLabels(model,roles) {
  const ranges = new Map()
  model.residues.forEach((r,i)=>{
    if (r.hetero) return
    if (!ranges.has(r.chain)) ranges.set(r.chain,new Map())
    ranges.get(r.chain).set(position(r),i)
  })
  const labels = new Map()
  for (const [chain,indices] of ranges) {
    for (const span of roles?.[chain]?.cdrs??[]) {
      const start = indices.get(String(span.start).trim())
      const end = indices.get(String(span.end).trim())
      if (start==null || end==null || start>end || !span.name) continue
      for (const i of indices.values()) if (i>=start && i<=end) {
        const existing = labels.get(i)
        labels.set(i,existing?existing+' / '+span.name:span.name)
      }
    }
  }
  return labels
}

function csvField(value) {
  // Quote CSV metacharacters and neutralize spreadsheet formulas, including
  // formulas disguised with leading spaces, control characters or full-width signs.
  let s = String(value??'').replace(/[\x00-\x1f\x7f]/g,' ')
  if (/^[\s\u200b-\u200f]*[=+\-@＝＋－＠]/u.test(s)) s="'"+s
  return /[",]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}

export function interfaceCSV(model,roles,contacts) {
  const labels = manualLabels(model,roles)
  const fields = side=>['chain','role','manual_cdr','residue','position','atom','serial'].map(name=>name+'_'+side)
  const columns = (ri,i)=>{
    const r = model.residues[ri], a = model.atoms[i]
    return [r.chain,roles?.[r.chain]?.role||'Other',labels.get(ri),r.name,position(r),a.name,a.serial]
  }
  const rows = [[...fields('i'),...fields('j'),'distance_A']]
  for (const {ri,rj,distance,atomA,atomB} of contacts)
    rows.push([...columns(ri,atomA),...columns(rj,atomB),distance.toFixed(3)])
  return rows.map(row=>row.map(csvField).join(',')).join('\r\n')+'\r\n'
}
