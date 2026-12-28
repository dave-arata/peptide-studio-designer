import {buildPeptide,setTorsion,toPDB} from './model.js'

// A and B carry the same author numbering and insertion. Only B:42A is
// outside the reference contours. Its side chain is intentionally incomplete.
export function plotFixture(){
  const lines=[]
  for(const chain of ['A','B']){
    let m=buildPeptide('GAPRL','helix')
    if(chain==='B'){
      m=setTorsion(setTorsion(m,3,'phi',95),3,'psi',-111)
      for(const a of m.atoms){a.x+=18;a.serial+=100}
    }
    for(const [i,r] of m.residues.entries()){
      r.chain=chain
      r.number=[40,41,42,42,43][i]
      if(i===3)r.icode='A'
    }
    const atoms=toPDB(m).split('\n').filter(s=>s.startsWith('ATOM  ')&&
      !(chain==='B'&&s.slice(12,16).trim()==='NH2'))
    lines.push(...atoms,'TER')
  }
  return [...lines,'END',''].join('\n')
}
