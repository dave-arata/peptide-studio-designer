// Use each definition on its own native numbering, never on the display column.
// IMGT V-domain chart https://www.imgt.org/IMGTScientificChart/Numbering/IMGTIGVLsuperfamily.html
// Kabat and Chothia conventions match the AbNumber region definitions
// https://github.com/prihoda/AbNumber/blob/master/abnumber/common.py#L97-L110
// "Chothia" here means the short H2 convention (52–56), not later extensions.
// IMGT gap positions are absent in observed chains. Insertions, including those
// ordered in reverse around IMGT 112, stay in coordinate-file sequence order.
const light=[[24,34],[50,56],[89,97]]
const imgt=[[27,38],[56,65],[105,117]]
const limits={
  imgt:{Heavy:imgt,Light:imgt},
  kabat:{Heavy:[[31,35],[50,65],[95,102]],Light:light},
  chothia:{Heavy:[[26,32],[52,56],[95,102]],Light:light}
}
const domains=['FR1','CDR1','FR2','CDR2','FR3','CDR3','FR4']
export const schemeNames=Object.freeze({author:'Author',imgt:'IMGT',kabat:'Kabat',chothia:'Chothia',manual:'Manual'})

function validColumn(positions,key){
  if(!Array.isArray(positions)||!positions.length)return false
  const seen=new Set()
  let prior=0
  for(const p of positions){
    const s=p?.[key]
    if(typeof s!=='string'||seen.has(s))return false
    if(key==='author'){
      if(!/^-?\d{1,4}[A-Za-z0-9]?$/.test(s))return false
    }else{
      if(!/^[1-9]\d{0,2}[A-Z]*$/.test(s)||parseInt(s,10)<prior)return false
      prior=parseInt(s,10)
    }
    seen.add(s)
  }
  return true
}

export function availableLabels(row) {
  if(row?.numberingStale)return []
  return ['author','imgt','kabat','chothia'].filter(k=>validColumn(row?.positions,k))
}

function manualSpans(row){
  if(!Array.isArray(row.cdrs)||row.cdrs.length!==3)throw Error('Mark all three CDRs on the observed domain.')
  const positions=row.positions.map(p=>p.author)
  let last=-1
  return row.cdrs.map((range,i)=>{
    const start=positions.indexOf(range.start),end=positions.indexOf(range.end)
    if(range.name!=='CDR'+(i+1)||start<=last||end<start)
      throw Error('Choose ordered, non-overlapping CDRs within the observed domain.')
    last=end
    return [start,end]
  })
}

function intervals(row,definition){
  if(definition==='manual')return manualSpans(row)
  if(!Object.hasOwn(limits,definition)||!validColumn(row.positions,definition))
    throw Error('The selected CDR numbering is incomplete or ambiguous.')
  return limits[definition][row.role].map(([a,b])=>{
    const start=row.positions.findIndex(p=>parseInt(p[definition],10)>=a)
    const end=row.positions.findLastIndex(p=>parseInt(p[definition],10)<=b)
    if(start<0||end<start)throw Error('A complete CDR could not be identified. Check the observed positions.')
    return [start,end]
  })
}

export function defineRegions(row,definition='imgt',display='author'){
  if(row?.numberingStale||!['Heavy','Light'].includes(row?.role)||!validColumn(row.positions,'author')||
     !availableLabels(row).includes(display))throw Error('Select a numbered antibody domain with unique position labels.')
  let previous=-1
  for(const p of row.positions){
    if(!Number.isInteger(p.index)||p.index<=previous)throw Error('Unexpected observed sequence order.')
    previous=p.index
  }
  const spans=intervals(row,definition)
  const cdrs=spans.map(([start,end],i)=>({
    name:'CDR'+(i+1),start:row.positions[start].author,end:row.positions[end].author
  }))
  const positions=row.positions.map((p,i)=>{
    const n=spans.findIndex(([,last])=>i<=last)
    const region=n<0?'FR4':domains[2*n+Number(i>=spans[n][0])]
    return {...p,region,displayLabel:p[display]}
  })
  return {...row,definition,display,cdrs,positions}
}

export function availableDefinitions(row){
  return ['imgt','kabat','chothia','manual'].filter(key=>{
    try {defineRegions(row,key);return true}
    catch{return false}
  })
}
