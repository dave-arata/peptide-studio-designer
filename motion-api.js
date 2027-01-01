import {toPDB,parsePDB} from './model.js'
import {csv} from './reports.js'
const fixtures=()=>globalThis.location?.search==='?proof=1'&&globalThis.proof?.motionFixtures
const request=(io,op,args={})=>io.compute('request',{action:'motion',op,...args})
export async function listDynamics(io){return fixtures()?.dynamics??request(io,'dynamics')}
export async function listMotion(io){return fixtures()?.jobs??request(io,'list')}
export async function queueModes(io,doc,{count,cutoff}){
  if(!doc?.model||doc.preview)throw Error('Open a model and finish any preview before computing modes.')
  const pdb=toPDB(doc.model).split(/\r?\n/).filter(s=>/^(ATOM  |TER\b|END\b)/.test(s)).join('\n')+'\n'
  return request(io,'modes',{pdb,count,cutoff})
}
export async function queueHelicity(io,{id,token,runs,startPs,endPs,every}){
  return request(io,'helicity',{id,token,runs,startPs,endPs,every})
}
export async function readMotion(io,id){
  const test=fixtures()
  const report=test?test.jobs.find(j=>j.id===id)?.report:await request(io,'result',{id})
  return validateReport(report)
}
const digest=async obj=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(obj)))),b=>b.toString(16).padStart(2,'0')).join('')
export async function exportMotion(io,report,selection){
  const data={format:'peptide-studio/motion/1',report:validateReport(report),selection:validateSelection(report,selection)}
  return io.motionFile('save',JSON.stringify({data,sha256:await digest(data)}))
}
export async function importMotion(io){
  const raw=await io.motionFile('open')
  if(!raw)return null
  const {data,sha256}=JSON.parse(raw)
  if(data?.format!=='peptide-studio/motion/1'||await digest(data)!==sha256)throw Error('The motion report is incomplete or changed.')
  const report=validateReport(data.report)
  return {report,selection:validateSelection(report,data.selection)}
}
function validateSelection(report,{mode=0,replica=1,index=0}={}){
  if(report.kind==='modes'){
    if(!Number.isInteger(mode)||!report.modes[mode])throw Error('Saved mode unavailable.')
    return {mode,replica:1,index:0}
  }
  const run=report.runs.find(r=>r.replica===replica)
  if(!run||!Number.isInteger(index)||index<0||index>=Math.max(run.times.length,1))throw Error('Saved replica or frame unavailable.')
  return {mode:0,replica,index}
}
export function reportCSV(report){
  const rows=[]
  if(report.kind==='modes'){
    rows.push(['mode','eigenvalue','chain','position','residue','dx','dy','dz','input_sha256'])
    report.modes.forEach((m,i)=>m.vector.forEach((v,k)=>{
      const r=report.sites[k]
      rows.push([i+1,m.eigenvalue,r.chain,r.position,r.name,...v,report.digest])
    }))
  }else{
    rows.push(['record','replica','first_ps','last_ps','chain','position','residue','fraction','sample_sd','n','state_string','source_token'])
    rows.push(['ensemble','','','', '', '', '',report.mean,report.sd,report.runs.filter(r=>r.fraction!=null).length,'',report.token])
    report.sites.forEach((r,i)=>{
      const s=report.perSite[i]
      rows.push(['site','','','',r.chain,r.position,r.name,s.mean,s.sd,s.n,'',report.token])
    })
    for(const run of report.runs){
      rows.push(['replica',run.replica,report.startPs,report.endPs,'','','',run.fraction,'',run.times.length,'',report.token])
      run.perSite.forEach((f,i)=>{
        const r=report.sites[i]
        rows.push(['replica_site',run.replica,'','',r.chain,r.position,r.name,f,'','','',report.token])
      })
      run.times.forEach((t,i)=>rows.push(['frame',run.replica,t,t,'','','','','','',run.states[i].replaceAll('-','.'),report.token]))
      for(const m of run.missing)rows.push(['missing',run.replica,m.startPs,m.endPs,'','','','','','','',report.token])
    }
  }
  return csv(rows)
}

const integer=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
function requireValid(ok){
  if(!ok)throw Error('Motion data do not match the saved sites, frames or summary. Reopen the original report.')
}
function equal(a,b){
  return a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8
}
function stats(values){
  const a=values.filter(Number.isFinite),n=a.length
  const mean=n?a.reduce((u,v)=>u+v,0)/n:null
  return {n,mean,sd:n>1?Math.sqrt(a.reduce((u,v)=>u+(v-mean)**2,0)/(n-1)):null}
}
function checkStats(summary,values,sites=false){
  const {n,mean,sd}=stats(values)
  requireValid(equal(mean,summary.mean)&&equal(sd,summary.sd)&&(!sites||n===summary.n))
}
export function validateReport(r){
  requireValid(r?.version===1&&hex(r.digest)&&Array.isArray(r.sites)&&r.sites.length>=4&&r.sites.length<=5000&&
    typeof r.name==='string'&&r.name.length<=140&&Array.isArray(r.warnings)&&r.warnings.length<=120&&
    r.warnings.every(w=>typeof w==='string'&&w.length<=1000))
  const n=r.sites.length
  requireValid(r.sites.every(s=>typeof s.chain==='string'&&s.chain.length<=1&&typeof s.position==='string'&&
    /^-?\d{1,5}[A-Za-z0-9]?$/.test(s.position)&&/^[A-Z0-9]{1,3}$/.test(s.name))&&
    new Set(r.sites.map(s=>s.chain+':'+s.position)).size===n)
  if(r.kind==='modes'){
    requireValid(n<=1000&&Number.isFinite(r.cutoff)&&r.cutoff>=6&&r.cutoff<=20&&integer(r.count,1,20)&&
      integer(r.zeroModes,6,n*3-1)&&typeof r.pdb==='string'&&r.pdb.length<160000&&Array.isArray(r.modes)&&
      r.modes.length===Math.min(r.count,n*3-r.zeroModes))
    const model=parsePDB(r.pdb)
    requireValid(model.atoms.length===n&&model.residues.length===n&&model.atoms.every((a,i)=>{
      const site=r.sites[i],res=model.residues[i]
      return a.name==='CA'&&a.ri===i&&res.name===site.name&&res.chain===site.chain&&
        String(res.number)+(res.icode||'')===site.position&&[a.x,a.y,a.z].every(Number.isFinite)
    }))
    let last=0
    for(const m of r.modes){
      requireValid(Number.isFinite(m.eigenvalue)&&m.eigenvalue>0&&m.eigenvalue>=last&&Array.isArray(m.vector)&&
        m.vector.length===n&&m.vector.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)))
      last=m.eigenvalue
      requireValid(Math.abs(m.vector.reduce((s,[x,y,z])=>s+x*x+y*y+z*z,0)/n-1)<1e-5)
    }
  }else{
    requireValid(r.kind==='helicity'&&hex(r.token)&&/^[a-f0-9]{32}$/.test(r.parent)&&integer(r.startPs,0,1e9)&&
      integer(r.endPs,Math.max(1,r.startPs),1e9)&&integer(r.every,1,1e6)&&integer(r.stride,1,1e6)&&
      Array.isArray(r.runs)&&integer(r.runs.length,1,32)&&r.perSite?.length===n)
    const first=Math.max(1,Math.ceil(r.startPs/r.stride))*r.stride,delta=r.every*r.stride
    const frames=Math.floor((r.endPs-first)/delta)+1
    requireValid(frames>=1&&frames*r.runs.length*n<=5000000&&new Set(r.runs.map(a=>a.replica)).size===r.runs.length)
    for(const run of r.runs){
      requireValid(integer(run.replica,1,1e6)&&Array.isArray(run.times)&&Array.isArray(run.states)&&
        run.times.length===run.states.length&&Array.isArray(run.missing)&&run.perSite?.length===n)
      let index=0,gap=0,yes=0,known=0
      const counts=new Uint32Array(n),hits=new Uint32Array(n)
      for(let t=first;t<=r.endPs;t+=delta){
        if(run.times[index]!==t){
          const range=run.missing[gap++]
          requireValid(range?.startPs===t&&integer(range.endPs,t,r.endPs)&&(range.endPs-t)%delta===0)
          t=range.endPs
          continue
        }
        const states=run.states[index++]
        requireValid(typeof states==='string'&&states.length===n&&/^[01-]+$/.test(states))
        for(let i=0;i<n;i++)if(states[i]!=='-'){
          known++;counts[i]++
          if(states[i]==='1'){yes++;hits[i]++}
        }
      }
      requireValid(index===run.times.length&&gap===run.missing.length&&equal(run.fraction,known?yes/known:null))
      for(let i=0;i<n;i++)requireValid(equal(run.perSite[i],counts[i]?hits[i]/counts[i]:null))
    }
    checkStats(r,r.runs.map(s=>s.fraction))
    for(let i=0;i<n;i++)checkStats(r.perSite[i],r.runs.map(s=>s.perSite[i]),true)
  }
  return r
}
