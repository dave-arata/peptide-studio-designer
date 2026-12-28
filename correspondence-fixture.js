// Synthetic rigid copy of bundled 1UBQ with different chain, author numbers,
// insertion code and an unrelated three-residue segment.
export function renumbered(text,offset=100,omitWater=false){
  const lines=[]
  for(const l of text.split(/\r?\n/)){
    if(!/^(ATOM  |HETATM)/.test(l))continue
    const n=Number(l.slice(22,26))
    if(omitWater&&n===77)continue
    const xyz=[30,38,46].map(i=>Number(l.slice(i,i+8)))
    const coords=[40-xyz[1],xyz[0]-8,xyz[2]+10].map(v=>v.toFixed(3).padStart(8)).join('')
    lines.push(l.slice(0,21)+(offset===100?'B':'D')+String(n+offset).padStart(4)+
      (n===9?'A':' ')+'   '+coords+l.slice(54))
  }
  lines.push('TER')
  for(let i=0;i<3;i++){
    const l=lines.find(row=>row.slice(12,16).trim()==='CA'&&Number(row.slice(22,26))===offset+i+1)
    lines.push('ATOM  '+String(900+i).padStart(5)+'  CA  TRP X'+String(i+1).padStart(4)+l.slice(26))
  }
  return lines.join('\n')+'\nEND\n'
}
