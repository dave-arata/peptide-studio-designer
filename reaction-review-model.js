import {csv} from './reports.js'

export const examples={
  text:'[CH3:1][CH2:2][OH:3]>>[CH3:1][CH:2]=[O:3]',
  compare:'[CH3:1][OH:2]>>[CH2:1]=[O:2]'
}
export const formats={smiles:'Reaction SMILES',smarts:'Reaction SMARTS',rxn:'RXN',rdf:'RD file'}
export const suffixes={smiles:'rsmi',smarts:'smarts',rxn:'rxn',rdf:'rdf'}
export const fields=['Reactants','Agents','Products']
export const scope='Only the supplied records are reviewed. A map check or fingerprint similarity cannot establish feasibility or yield.'
export function fileFormat(name){
  return ({smi:'smiles',rsmi:'smiles',smiles:'smiles',smarts:'smarts',rxn:'rxn',rdf:'rdf',rd:'rdf'})[String(name).toLowerCase().split('.').pop()]||'auto'
}
export function requestFor(input){
  const params={}
  for(const compare of [false,true]){
    const [raw,format,pos]=compare?['compare','compareFormat','compareRecord']:['text','format','record']
    const text=input[raw]??''
    if(typeof text!=='string'||text.includes('\0')||new TextEncoder().encode(text).length>1048576)
      throw Error('Each input must be plain text up to 1 MiB.')
    if(!text.trim()){
      if(compare)break
      throw Error('Enter a reaction or open an example.')
    }
    const fmt=input[format]||'auto',record=input[pos]??1
    if(fmt!=='auto'&&!Object.hasOwn(formats,fmt))throw Error('Choose a supported reaction format.')
    if(!Number.isInteger(record)||record<1||record>16)throw Error('Use a record number from 1 to 16.')
    params[raw]=text
    params[format]=fmt
    params[pos]=record-1
  }
  return params
}
export function compose(roles){
  return fields.map(key=>{
    const part=roles[key].trim()
    if(!part&&key!=='Agents')throw Error('Include at least one reactant and one product.')
    if(/\s|[<>]|^\.|\.\.|\.$/.test(part))throw Error('Separate components with a single dot. Use one line per field.')
    return part
  }).join('>')
}
export function roleText(data){
  if(data.query||!data.exports?.smiles)throw Error('Edit this template in the original text to preserve query features.')
  const roles=Object.fromEntries(fields.map(key=>[key,[]]))
  for(const c of data.components){
    const group=roles[c.role+'s']
    if(!group||group.length!==c.index||c.format==='smarts'||!c.text||/[.<>\s]/.test(c.text))
      throw Error('This record needs the original text editor to preserve component grouping.')
    group.push(c.text)
  }
  return Object.fromEntries(fields.map(k=>[k,roles[k].join('.')]))
}
export function reviewReport(input,answer){
  const okRecord=(r,n)=>r?.record===n&&Number.isInteger(r.recordCount)&&r.recordCount>n&&r.recordCount<=16
  if(!okRecord(answer,input.record)||!Array.isArray(answer.changes)||!Array.isArray(answer.components)||
     !answer.validation||!answer.exports||!Array.isArray(answer.warnings)||
     (input.compare?!okRecord(answer.comparison,input.compareRecord):!!answer.comparison))
    throw Error('Reaction review returned a different record. Check the selected inputs.')
  const {svg,...analysis}=answer
  return {format:'ps-reaction-review/1',scope,indexing:'Source records, role indices and component atoms in JSON start at zero. Atom map numbers follow the input.',input,analysis}
}
export function reviewCSV({analysis:r}){
  const v=r.validation
  return csv([
    ['RDKit','Source SHA-256','Record','Mapping complete','Error count','Unmapped atoms','Duplicate maps','Reactant only','Product only','Change','Site','Before','After','Warnings','Scope'],
    ...(r.changes.length?r.changes:[{}]).map(c=>[r.rdkit,r.sourceDigest,r.record+1,v.complete,v.errors,v.missing,
      v.duplicates.join(' '),v.leftOnly.join(' '),v.rightOnly.join(' '),c.kind,c.site,c.before,c.after,r.warnings.join(' | '),scope])
  ])
}
