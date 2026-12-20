// A one-hop selection measured from the chosen residue, including heterogens.
// Model indices keep repeated author numbers, insertion codes and chains distinct.
const eligible=a=>a && (a.occupancy??1)>0 && !/^(H|D|T)$/i.test(a.element)
  && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)
const cell=(x,y,z)=>x+','+y+','+z

/** Return the center first, then matching residue indices in model order. */
export function pocketSites(model,ri,radius) {
  if (!Number.isInteger(ri) || !model?.residues?.[ri]) throw Error('Select a residue first.')
  if (!Number.isFinite(radius) || radius<2 || radius>15) throw Error('Choose a radius from 2 to 15 Å.')
  const result=[ri], grid=new Map(), limit=radius*radius
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  // Index only the center. A distant solvent atom costs one bounds check,
  // regardless of the number of atoms in a large central ligand.
  for (const i of model.residues[ri].atoms) {
    const a=model.atoms[i]
    if (!eligible(a)) continue
    x0=Math.min(x0,a.x-radius); x1=Math.max(x1,a.x+radius)
    y0=Math.min(y0,a.y-radius); y1=Math.max(y1,a.y+radius)
    z0=Math.min(z0,a.z-radius); z1=Math.max(z1,a.z+radius)
    const key=cell(Math.floor(a.x/radius),Math.floor(a.y/radius),Math.floor(a.z/radius))
    if (!grid.has(key)) grid.set(key,[])
    grid.get(key).push(a)
  }
  if (!grid.size) return result
  function near(i) {
    const b=model.atoms[i]
    if (!eligible(b) || b.x<x0 || b.x>x1 || b.y<y0 || b.y>y1 || b.z<z0 || b.z>z1) return false
    const x=Math.floor(b.x/radius), y=Math.floor(b.y/radius), z=Math.floor(b.z/radius)
    for (let dx=-1;dx<=1;dx++) for (let dy=-1;dy<=1;dy++) for (let dz=-1;dz<=1;dz++) {
      const atoms=grid.get(cell(x+dx,y+dy,z+dz))
      if (!atoms) continue
      for (const a of atoms) {
        if (a.altloc && b.altloc && a.altloc!==b.altloc) continue
        if ((a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2<=limit) return true
      }
    }
    return false
  }
  model.residues.forEach((residue,j)=>{
    if (j!==ri && residue.atoms.some(near)) result.push(j)
  })
  return result
}
