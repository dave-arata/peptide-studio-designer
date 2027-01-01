export const modes={
  'Positional variation':{
    input:'Annotated CXSMILES or MOL',
    help:'Compare the attachment positions recorded in one positional variation annotation.',
    method:'RDKit reads the attachment alternatives already marked on the molecule.'
  },
  'Link nodes':{
    input:'Annotated CXSMILES or MOL',
    help:'Use one linear link node between single bonds with a finite length range.',
    method:'RDKit expands the link lengths allowed by the annotation.'
  },
  'Repeating units':{
    input:'Annotated CXSMILES or MOL',
    help:'Use one head-to-tail unit with a finite repeat range, such as 1–3.',
    method:'The repeat annotation defines the structures to check. Keep the original file for its repeat information.'
  },
  Heterocycles:{
    input:'One connected SMILES or MOL',
    help:'Inspect one layer of changes to a heterocyclic ring.',
    method:'Built-in RDKit ring changes are applied once to the supplied structure.'
  },
  Deprotection:{
    input:'One connected SMILES or MOL',
    help:'Choose the built-in rule for the protecting group you want to inspect.',
    method:'Only the selected RDKit rule is used. A structural change cannot establish that a laboratory procedure will work.',
    ruleList:'rules'
  },
  'Reaction template':{
    input:'One reactant SMILES per line',
    help:'Up to 1,000 connected small molecules, one per line without titles. Protein inputs and custom reactions are unsupported.',
    method:'The selected template is applied once per matching site. A structure gives no information about reaction conditions or yield.',
    ruleList:'templates'
  }
}

export function readCatalog(data){
  const names=list=>Array.isArray(list)&&list.length>0&&list.every(s=>typeof s==='string'&&s.trim())&&new Set(list).size===list.length
  if(!names(data?.modes)||!data.modes.every(m=>Object.hasOwn(modes,m))||!data.examples||!data.rdkit)
    throw Error('Could not load supported variation types. Check the local RDKit installation.')
  for(const mode of data.modes){
    const key=modes[mode].ruleList
    if(key&&!names(data[key]))throw Error('The list of built-in rules for '+mode+' is unavailable.')
  }
  return data
}
export function variationParams(catalog,{mode,text,limit,rule=''}){
  if(!catalog?.modes.includes(mode)||!Object.hasOwn(modes,mode))throw Error('Select a variation type.')
  const key=modes[mode].ruleList
  if(key?!catalog[key].includes(rule):rule!=='')throw Error('Choose a supported rule for the selected variation type.')
  if(typeof text!=='string'||!text.trim()||text.includes('\0')||new TextEncoder().encode(text).length>1048576)
    throw Error('Provide a plain text record up to 1 MiB.')
  if(mode==='Reaction template'){
    const lines=text.trim().split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean)
    if(lines.length>1000||lines.some(s=>/[.\s>]/.test(s)))
      throw Error('Enter 1–1,000 connected reactant SMILES, one per line without names or reaction expressions.')
  }
  if(!Number.isInteger(limit)||limit<1||limit>1000)throw Error('Set a whole number of attempts from 1 to 1,000.')
  return {mode,text,limit,rule}
}

export function reviewVariations(params,data){
  if(!data||typeof data.sha256!=='string'||!/^[a-f\d]{64}$/.test(data.sha256)||
      !data.rdkit||['mode','rule','limit'].some(key=>Object.hasOwn(data,key)&&data[key]!==params[key])||
      !Array.isArray(data.warnings)||!data.warnings.every(message=>typeof message==='string')||
      !Array.isArray(data.rows)||data.rows.length>Math.min(6,params.limit)||data.count!==data.rows.length||
      typeof data.limited!=='boolean'||!(data.total===null||Number.isSafeInteger(data.total)&&data.total>=data.count))
    throw Error('The sample is incomplete or does not match the attempt cap. Check the input and preview again.')
  const totals={accepted:0,duplicate:0,invalid:0}
  for(const [index,row] of data.rows.entries()){
    if(!row||!Object.hasOwn(totals,row.status)||!row.parts||typeof row.parts!=='object'||
       (row.status!=='invalid'&&(typeof row.smiles!=='string'||!row.smiles.trim()||row.error)))
      throw Error('A sample row is missing its result or provenance. Preview again.')
    if(row.status==='duplicate'){
      const prior=data.rows[row.duplicate_of-1]
      if(!Number.isInteger(row.duplicate_of)||row.duplicate_of>index||prior?.status!=='accepted'||prior.smiles!==row.smiles)
        throw Error('A duplicate has no matching original in the sample.')
    }
    totals[row.status]++
  }
  return {data,totals,params:{...params,sha256:data.sha256}}
}
function current(review,now){
  if(!review||['mode','text','limit','rule'].some(k=>now[k]!==review.params[k]))
    throw Error('Settings changed. Review a new sample first.')
}
export function queueParams(review,now,acknowledged){
  current(review,now)
  if(!review.totals.accepted||acknowledged!==true)throw Error('Review the sample and acknowledge the draft before continuing.')
  return {...review.params}
}
export function selectedGraph(review,now,index){
  current(review,now)
  const row=review.data.rows[index]
  if(row?.status!=='accepted'||!row.smiles||row.error)throw Error('Select an accepted structure first.')
  return row.smiles
}
