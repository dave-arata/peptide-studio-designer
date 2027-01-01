// Chart metadata stays local. Only the two bare sequences and reference choices
// may cross into a Designer comparison. Archive searches never use these fields.
export const schemes=Object.freeze({imgt:'IMGT',kabat:'Kabat',chothia:'Chothia'})

export function sequence(text,label){
  const lines=String(text??'').trim().split(/\r?\n/)
  if(lines[0].startsWith('>'))lines.shift()
  if(lines.some(s=>s.includes('>')))throw Error('Use one FASTA record in the '+label+' field.')
  const raw=lines.join('').replace(/\s/g,'')
  if(raw.length<20||raw.length>800||!/^[ACDEFGHIKLMNPQRSTVWYX]+$/i.test(raw))
    throw Error('Use 20–800 one-letter amino acids for the '+label+' chain. X means unknown.')
  return raw.toUpperCase()
}
function label(text,name,limit=48){
  if(typeof text!=='string'||!text.trim()||text.trim().length>limit||/[\u0000-\u001f]/.test(text))
    throw Error('Enter a '+name+' of up to '+limit+' characters.')
  return text.trim()
}
export function comparisonPair(record){
  if(!Object.hasOwn(schemes,record.scheme))throw Error('Choose an available numbering scheme.')
  return {heavy:sequence(record.heavy,'heavy'),light:sequence(record.light,'light'),
    scheme:record.scheme,version:label(record.version,'reference version',120)}
}
export function newAntibody(input,existing=[]){
  const date=input.date||''
  if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
    new Date(date).toISOString().slice(0,10)!==date))throw Error('Use a valid collection date.')
  const pair={id:crypto.randomUUID(),specimen:label(input.specimen,'specimen code'),date,
    library:label(input.library,'sequencing library'),...comparisonPair(input)}
  if(existing.some(other=>['specimen','date','library','heavy','light','version','scheme'].every(k=>other[k]===pair[k])))
    throw Error('This pair and reference are already saved for this specimen and library.')
  return pair
}

export function collectionOptions(chart){
  const options=new Map()
  for(const row of [...chart.sites,...chart.labs,...(chart.antibodies||[])]){
    const {specimen,date=''}=row
    if(specimen)options.set(JSON.stringify([specimen,date]),{specimen,date})
  }
  return [...options.values()].sort((a,b)=>a.specimen.localeCompare(b.specimen)||a.date.localeCompare(b.date))
}

const demoCollection={id:'demo-1FDL',specimen:'Core A',date:'2025-01-12'}
export function pairedRecords(chart,source){
  const records=chart.demo?[demoCollection]:chart.antibodies||[]
  return records.filter(r=>r.specimen===source.specimen&&r.date===source.date)
}

export function demoAntibody(cache){
  const domain=role=>{
    const chain=cache?.['1FDL']?.chains.find(c=>c.ok&&c.role===role)
    return chain?.positions.map(p=>chain.sequence[p.index]).join('')
  }
  return {...demoCollection,library:'1FDL example',
    ...comparisonPair({heavy:domain('Heavy'),light:domain('Light'),scheme:'imgt',version:'v1'})}
}

export function publicTemplates(io,browse){
  // Do not prefill public searches with project terms, FASTA headers or chart identifiers.
  return browse(io,null,{archive:true,query:'antibody Fab',defer:true})
}
