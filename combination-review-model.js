export const exampleCore='[*:1]c1ccc([*:2])cc1'
export const exampleCSV=[
  'site,id,smiles','1,Me1,C[*:1]','1,Cl1,Cl[*:1]','2,Me2,C[*:2]','2,Cl2,Cl[*:2]'
].join('\r\n')+'\r\n'

function siteLabels(core){
  return [...core.matchAll(/\[\*:(\d+)\]/g)].map(match=>Number(match[1])).sort((a,b)=>a-b)
}

export function combinationParams({file,core,limit}){
  if(typeof file!=='string'||!file.trim()||!/^.+\.csv$/i.test(file.trim())||/[\r\n\0]/.test(file)||
     /^(?:@|\\|\/\/)/.test(file.trim()))
    throw Error('Choose a local CSV with site, id and smiles columns.')
  if(typeof core!=='string'||!core.trim()||/[\s\0]/.test(core.trim())||core.trim().length>4096)
    throw Error('Enter a single mapped core SMILES without spaces.')
  const labels=siteLabels(core)
  if(labels.length<2||labels.length>4||new Set(labels).size!==labels.length||
    labels.some(n=>!Number.isSafeInteger(n)||n<=0))
    throw Error('Mark two to four distinct sites on the core, for example [*:1] and [*:2].')
  if(!Number.isInteger(limit)||limit<1||limit>10000)
    throw Error('Use a whole number from 1 to 10,000 as the attempt limit.')
  return {file:file.trim(),core:core.trim(),limit}
}

export function checkSample(input,data){
  const expected=siteLabels(input.core)
  if(!data||typeof data.sha256!=='string'||!/^[a-f\d]{64}$/i.test(data.sha256)||
     !Number.isSafeInteger(data.total)||data.total<1||data.count!==Math.min(data.total,input.limit)||
     !Array.isArray(data.sites)||data.sites.length!==expected.length||!expected.every(n=>data.sites.includes(n))||
     !Array.isArray(data.rows)||data.rows.length!==Math.min(6,data.count))
    throw Error('The returned sample does not match these sites and limit. Preview again.')
  const totals={accepted:0,duplicate:0,invalid:0}
  for(const [index,row] of data.rows.entries()){
    if(!row||!Object.hasOwn(totals,row.status)||!Array.isArray(row.parts)||row.parts.length!==expected.length||
      !expected.every(n=>row.parts.some(p=>p?.site===n&&typeof p.id==='string'&&Number.isInteger(p.row)&&p.row>=2))||
      (row.status!=='invalid'&&(typeof row.smiles!=='string'||!row.smiles.trim()||row.error)))
      throw Error('Incomplete sample row. Check the CSV and preview again.')
    if(row.status==='duplicate'){
      const first=data.rows[row.duplicate_of-1]
      if(!Number.isInteger(row.duplicate_of)||row.duplicate_of>index||first?.status!=='accepted'||first.smiles!==row.smiles)
        throw Error('A duplicate has no matching accepted source. Preview again.')
    }
    totals[row.status]++
  }
  return {data,totals,params:{...input,sha256:data.sha256}}
}

export function reviewedPlan(review,now){
  if(!review||['file','core','limit'].some(k=>now[k]!==review.params[k]))
    throw Error('Inputs changed. Review a fresh sample first.')
  return {...review.params}
}

export function selectedSmiles(review,now,index){
  reviewedPlan(review,now)
  const row=review.data.rows[index]
  if(row?.status!=='accepted'||row.error||!row.smiles)throw Error('Choose an accepted sample to open a separate copy.')
  return row.smiles
}
