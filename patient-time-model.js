import {hashText} from './observation-link.js'
import {training} from './patient-pairs.js'

export const calendar=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!d.startsWith('0000')&&
  Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
const testName=s=>s.test||[s.gene,s.mutation!=='—'?s.mutation:''].filter(Boolean).join(' ')
const assay=s=>s.assay||(s.test?'Lab':s.mutation&&s.mutation!=='—'?'NGS':'Expression')
export const seriesKey=s=>JSON.stringify([s.test?'lab':'site',s.test||s.gene,s.mutation||'',assay(s),s.accession||'',s.unit||''])
const measured=s=>s.expression??s.value
const numeric=s=>s.depth!==0&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(measured(s))&&Number.isFinite(+measured(s))
const collection=s=>JSON.stringify([s.date,s.specimen||''])

// Series differ by unit, assay, variant and accession. No implicit conversion,
// interpolation, replicate averaging or inference of absent variant calls.
export function observations(chart){
  const data=chart.demo?training():chart
  const groups=new Map(),collections=new Map()
  for(const set of [data.sites,data.labs])for(const row of set){
    const key=seriesKey(row)
    if(!groups.has(key)){
      const label=[testName(row),assay(row),row.accession,row.unit].filter(Boolean).join(' · ')
      groups.set(key,{key,label,unit:row.unit||'',rows:[],first:'',last:''})
    }
    const g=groups.get(key)
    g.rows.push(row)
    if(calendar(row.date)){
      if(!g.first||row.date<g.first)g.first=row.date
      if(row.date>g.last)g.last=row.date
      collections.set(collection(row),row.date)
    }
  }
  const all=[...groups.values()].sort((a,b)=>b.rows.length-a.rows.length||a.label.localeCompare(b.label))
  return {all,groups,collections}
}

export function dateRange(series,collections,start,end){
  if(!series)throw Error('Observation unavailable. Choose another series.')
  if(series.first&&(!calendar(start)||!calendar(end)||start>end))throw Error('Choose valid collection dates in order.')
  if(!series.first&&(start||end))throw Error('This observation has no calendar date.')
  const rows=series.rows.filter(s=>!series.first||calendar(s.date)&&s.date>=start&&s.date<=end)
    .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')))
  const measuredDates=new Set(),dates=new Set(),found=new Set(),warnings=[]
  const points=rows.map(s=>{
    const value=measured(s)
    const reason=s.depth===0?'Zero depth':value==null||value===''?'No value':!numeric(s)?'Qualitative':!s.unit?'Unit unknown':''
    const y=!reason?+value:null
    if(start){
      dates.add(s.date)
      if(y!=null)measuredDates.add(s.date)
      found.add(collection(s))
    }
    return {row:s,y,value,reason}
  })
  const missing=points.filter(p=>p.y==null).length
  const undated=series.first?series.rows.filter(s=>!calendar(s.date)).length:0
  let absent=0
  if(start)for(const [k,date] of collections)if(date>=start&&date<=end&&!found.has(k))absent++
  if(!start)warnings.push('Collection dates are unknown. Rows cannot be placed on a calendar.')
  else if(!rows.length)warnings.push('No observations in these dates.')
  else if(measuredDates.size<3)warnings.push('Sparse sampling · fewer than three dated measurements. No trend inferred.')
  if(undated)warnings.push(undated+' undated row'+(undated===1?'':'s')+' excluded.')
  if(absent)warnings.push(absent+' other collection'+(absent===1?' has':'s have')+' no matching result.')
  if(missing)warnings.push(missing+' row'+(missing===1?'':'s')+' without a plottable value.')
  if(dates.size&&dates.size<points.length)warnings.push('Same-day measurements are kept separate.')
  if(start&&rows.length&&(rows[0].date>start||rows.at(-1).date<end))warnings.push('The range extends beyond the observed dates.')
  return {series,start,end,points,dates:dates.size,measuredDates:measuredDates.size,absent,missing,undated,warnings}
}

// Hash the exact selected records locally. No chart identifier, sample data,
// calendar dates or notes are sent to Scheduler or written to its reports.
export const fingerprint=range=>hashText(JSON.stringify([range.series.key,range.start,range.end,
  range.points.map(p=>p.row)]))

export function frameRange(job,replica,startPs,endPs){
  if(!job||typeof job.id!=='string'||!/^[0-9a-f]{32}$/.test(job.id)||
     !/^[0-9a-f]{64}$/.test(job.token)||!Number.isSafeInteger(job.stride)||job.stride<1||
     !Number.isSafeInteger(job.production)||job.production<job.stride||!Array.isArray(job.replicas))
    throw Error('Trajectory unavailable. Refresh the completed runs.')
  if(!Number.isSafeInteger(replica)||!job.replicas.includes(replica))throw Error('Choose an available replica.')
  if(!Number.isSafeInteger(startPs)||!Number.isSafeInteger(endPs)||startPs<0||startPs>endPs||endPs>job.production)
    throw Error('Use whole picoseconds within 0–'+job.production+' ps in ascending order.')
  const {stride,production,id,token}=job
  const first=Math.max(1,Math.ceil(startPs/stride))*stride,last=Math.floor(endPs/stride)*stride
  if(first>last)throw Error('No saved frame in this interval. Frames start at '+stride+' ps and repeat every '+stride+' ps.')
  const count=1+(last-first)/stride
  return {first,last,count,link:{id,token,replica,startPs,endPs,production,stride}}
}

export function verifyRun(link,runs){
  const job=runs.find(j=>j.id===link.id)
  if(!job)throw Error('Linked run unavailable. Restore the original Scheduler workspace and completed trajectory.')
  if(job.token!==link.token||job.production!==link.production||job.stride!==link.stride)
    throw Error('Trajectory changed. The original link cannot be replayed.')
  return frameRange(job,link.replica,link.startPs,link.endPs)
}

export function destination(range,timePs){
  const {id,token,replica,startPs,endPs}=range.link
  if(timePs==null)return {tab:'helicity',id,token,replica,startPs,endPs}
  if(!Number.isSafeInteger(timePs)||timePs<range.first||timePs>range.last||timePs%range.link.stride)
    throw Error('Select a saved production frame.')
  return {id,token,replica,timePs}
}

export async function timeRecord(range,simulation,records){
  if(!range?.points.length)throw Error('Include at least one chart observation.')
  const {series,start,end,points,dates,measuredDates,missing,absent,undated}=range
  const hash=await fingerprint(range)
  const link=simulation?.link
  if(records.some(r=>r.hash===hash&&r.absent===absent&&r.undated===undated&&JSON.stringify(r.link)===JSON.stringify(link)))
    throw Error('This window is already saved.')
  if(records.length>=256)throw Error('Keep at most 256 windows on a chart. Remove an unused window first.')
  return {id:crypto.randomUUID(),key:series.key,label:series.label,hash,start,end,rows:points.length,dates,measuredDates,
    missing,absent,undated,warnings:range.warnings,...(link?{link,frameCount:simulation.count}:{})}
}
