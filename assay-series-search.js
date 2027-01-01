// A Scheduler report is context. Its score never replaces the supplied assay score.
import {csvRows,modes,metrics,pickers,fingerprintNames} from './series-model.js'
const assert=(ok,message='Check the Scheduler search summary.')=>{if(!ok)throw Error(message)}
// v2 used one optional 'search'. Keep that first entry and omit the extension
// on single-search reports so saved inventories still compare byte-for-byte.
export const SEARCH_LIMIT=8
export function searchHistory(data){
  const rest=data.additionalSearches
  assert(rest===undefined||(data.search&&Array.isArray(rest)&&rest.length>0&&rest.length<SEARCH_LIMIT),
    'Expected a first Scheduler search followed by at most seven additional searches.')
  const list=data.search?[data.search,...(rest??[])]:[]
  assert(list.every(item=>item&&hash(item.summaryHash)),'Invalid Scheduler summary checksum.')
  assert(new Set(list.map(item=>item.summaryHash)).size===list.length,
    'This Scheduler summary is already linked. Choose another task.')
  return list
}
function setHistory(data,list){
  if(list.length)data.search=list[0]
  else delete data.search
  if(list.length>1)data.additionalSearches=list.slice(1)
  else delete data.additionalSearches
}
export function addSearch(data,record){
  const list=searchHistory(data)
  assert(list.length<SEARCH_LIMIT,'This review already has eight searches. Remove one before adding another.')
  validateSearch(record,data.molecules)
  assert(!list.some(item=>item.summaryHash===record.summaryHash),
    'This Scheduler summary is already linked. Choose another task.')
  setHistory(data,[...list,record])
}
export function removeSearch(data,record){
  const list=searchHistory(data)
  assert(list.includes(record),'This review no longer contains the selected search.')
  setHistory(data,list.filter(item=>item!==record))
}

const hash=s=>typeof s==='string'&&/^[a-f\d]{64}$/.test(s)
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
  n=>n.toString(16).padStart(2,'0')).join('')
const whole=n=>Number.isSafeInteger(n)&&n>=0
const textKey=s=>typeof s==='string'&&s.length<8192&&/^[!-~]*$/.test(s)
const numeric=['seed','radius','bits','threshold','alpha','beta','cutoff','size','limit','timeout']
const flags=['chirality','generic','tautomer','counts','indexed']
const patterns=['query','core','exclude']
const ruleName=x=>typeof x==='string'&&/^[A-Za-z0-9_]{1,100}$/.test(x)
function selectedRules(s){
  const rules={}
  if(s.descriptors!==undefined){
    assert(Array.isArray(s.descriptors)&&s.descriptors.length<=48&&s.descriptors.every(ruleName),'Invalid Scheduler descriptor list.')
    rules.descriptors=[...s.descriptors]
  }
  if(s.filters!==undefined){
    assert(Array.isArray(s.filters)&&s.filters.length<=16,'Invalid Scheduler property filters.')
    rules.filters=s.filters.map(f=>{
      assert(f&&ruleName(f.name)&&[f.min,f.max].some(Number.isFinite)&&
        [f.min,f.max].every(x=>x===undefined||Number.isFinite(x))&&
        (f.min??-Infinity)<=(f.max??Infinity),'Invalid Scheduler property limit.')
      return {name:f.name,...(f.min!==undefined?{min:f.min}:{}),...(f.max!==undefined?{max:f.max}:{})}
    })
  }
  return rules
}
export async function verifyPatterns(search){
  const s=search.settings
  for(const key of patterns)if(s[key]!==undefined)
    assert(await digest(s[key])===s[key+'Hash'],'The saved search pattern does not match its recorded checksum.')
}

export function validateSearch(report,molecules){
  const {settings:s,matches}=report
  assert(hash(report.inputHash)&&hash(report.resultsHash)&&hash(report.summaryHash)&&
    typeof report.rdkit==='string'&&/^[\w.+-]{1,50}$/.test(report.rdkit)&&
    [report.total,report.invalid,report.returned].every(whole)&&report.returned<=512&&
    report.total>=report.invalid+report.returned&&typeof report.limited==='boolean'&&
    Object.hasOwn(modes,s.mode)&&metrics.includes(s.metric)&&fingerprintNames.includes(s.fingerprint)&&pickers.includes(s.pick)&&
    numeric.every(key=>Number.isFinite(s[key]))&&flags.every(key=>typeof s[key]==='boolean')&&
    patterns.every(key=>hash(s[key+'Hash'])&&(s[key]===undefined||textKey(s[key]))))
  selectedRules(s)
  const ids=new Set(molecules.map(m=>m.id))
  assert(Array.isArray(matches)&&matches.length&&matches.length<=report.returned&&
    matches.every(m=>Array.isArray(m.keys)&&m.keys.length<=64&&m.keys.length&&m.keys.every(k=>ids.has(k))&&
      Array.isArray(m.atoms)&&m.atoms.length<=512&&m.atoms.every(i=>whole(i)&&i<=511)&&
      whole(m.rank)&&m.rank>=1&&m.rank<=report.returned&&whole(m.source)&&m.source>=1&&
      (m.score===null||Number.isFinite(m.score))))
}

export function portableSearch(report,includePatterns=false){
  if(!report)return undefined
  const {inputHash,summaryHash,resultsHash,rdkit,total,invalid,limited,returned,matches,settings:s}=report
  const settings={mode:s.mode,metric:s.metric,fingerprint:s.fingerprint,pick:s.pick,...selectedRules(s)}
  for(const key of [...numeric,...flags])settings[key]=s[key]
  for(const key of patterns){
    settings[key+'Hash']=s[key+'Hash']
    if(includePatterns&&textKey(s[key]))settings[key]=s[key]
  }
  return {inputHash,summaryHash,resultsHash,rdkit,total,invalid,limited,returned,settings,
    matches:matches.map(({rank,source,score,keys,atoms})=>({rank,source,score,keys,atoms}))}
}

export async function linkSearch(molecules,summary,results){
  const parsed=JSON.parse(summary)
  assert(parsed?.schema==='series-1'&&hash(parsed.outputs?.['results.csv']),'Choose summary.json from Scheduler’s Compound search and comparison task.')
  const resultsHash=await digest(results)
  assert(parsed.outputs['results.csv']===resultsHash,'Results checksum mismatch. Use the original results.csv from the same task.')
  const [head=[],...rows]=csvRows(results.replace(/\r\n?/g,'\n'),512)
  const names=['source_record','smiles','score','match_atoms_zero_based']
  assert(rows.length===parsed.returned&&names.every(name=>head.includes(name)))
  const matches=[]
  for(const [i,row] of rows.entries()){
    const [source,smiles,score,atoms]=names.map(k=>row[head.indexOf(k)])
    const keys=molecules.filter(m=>m.smiles===smiles).map(m=>m.id)
    if(keys.length)matches.push({rank:i+1,source:+source,score:score===''?null:+score,keys,atoms:JSON.parse(atoms)})
  }
  assert(matches.length,'No exact canonical structures in common with this search result.')
  const settings={...parsed.settings}
  for(const key of patterns){
    assert(typeof settings[key]==='string')
    settings[key+'Hash']=await digest(settings[key])
  }
  const record=portableSearch({...parsed,summaryHash:await digest(summary),resultsHash,settings,matches},true)
  validateSearch(record,molecules)
  return record
}
