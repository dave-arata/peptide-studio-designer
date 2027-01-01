// Isolated desktop and unit tests only. No Scheduler database or worker.
import {toPDB} from './model.js'
import {hashText,revisionLineage} from './observation-link.js'

const encode=values=>btoa(String.fromCharCode(...new Uint8Array(new Float32Array(values).buffer)))
export async function sketchMotionFixture(doc){
  const records=[]
  for(const [i,model] of [doc.original.model,doc.model].entries()){
    const revision=i?doc.cursor:0
    if(i&&!revision)continue
    const lineage=await revisionLineage({...doc,cursor:revision,roles:i?doc.roles:doc.original.roles})
    const pdb=toPDB(model),digest=await hashText(pdb),id=String(i+1).repeat(32),token=String(i+1).repeat(64)
    const trajectory=String(i+3).repeat(64),job=String(i+3).repeat(32)
    const name='Synthetic motion · r'+revision
    const meta={id,name,token,digest,revision,sites:model.atoms.length,units:'angstrom',chunk:1,frames:9,fit:'Cα',
      production:16,eq:0,eqStride:1,stride:2,replicas:[1,2],pdb,source:encode(model.atoms.flatMap(({x,y,z})=>[x,y,z]))}
    const sites=model.residues.map(r=>({site:r.chain+':'+r.number+(r.icode||''),residue:r.name}))
    const ca=model.residues.map(r=>model.atoms[r.atoms.find(n=>model.atoms[n].name==='CA')])
    const center=['x','y','z'].map(k=>ca.reduce((sum,a)=>sum+a[k],0)/ca.length)
    // Alternate contractions/expansions around the Cα centroid. These
    // coordinates are already in least-squares orientation.
    const replicas=[1,2].map(replica=>{
      const xyz=Array.from({length:8},(_,t)=>ca.map(a=>['x','y','z'].map((k,j)=>
        center[j]+(a[k]-center[j])*(1+(t%2?1:-1)*.02*(i+1)*replica))))
      const rmsf=ca.map((_,s)=>Math.sqrt(['x','y','z'].reduce((sum,k,j)=>{
        const values=xyz.map(frame=>frame[s][j])
        const mean=values.reduce((a,b)=>a+b,0)/values.length
        return sum+values.reduce((a,b)=>a+(b-mean)**2,0)/values.length
      },0)))
      return {replica,count:8,first:2,last:16,rmsf,hits:null,blocks:[0,1].map(k=>({first:2+8*k,last:8+8*k,count:4,rmsf,hits:null}))}
    })
    const params={parent:id,runs:'all',fit:'all',region:'all',partner:'',blocks:2,every:1,skip:0,end:0,cutoff:4}
    const rmsf={mean:ca.map((_,j)=>(replicas[0].rmsf[j]+replicas[1].rmsf[j])/2),
      sd:ca.map((_,j)=>Math.abs(replicas[0].rmsf[j]-replicas[1].rmsf[j])/Math.sqrt(2))}
    const result={version:1,kind:'analysis_replicas',params,token,digest,revision,trajectory,fitSites:sites.map(s=>s.site),
      fitCount:sites.length,partnerSites:[],stepPs:2,sites,replicas,rmsf,warnings:['Synthetic coordinate fixture for interface testing.']}
    const dynamics={id,kind:'dynamics',state:'Complete',revision,digest,settings:{chain:'A',ph:7,temp:300,replicas:2,seed:500+i,production_ns:.016}}
    const ensemble={id:job,kind:'ensemble',state:'Complete',digest,revision,settings:params}
    const history=[dynamics,ensemble,{...ensemble,id:String(i+7).repeat(32),state:'Running'}]
    if(!i)history.push({...dynamics,id:'5'.repeat(32),state:'Running'})
    records.push({lineage,meta,result,history,ensemble,job})
  }
  return {
    records,calls:[],
    async scheduler(action,params){
      if(action!=='history')throw Error('Unexpected fixture request.')
      return structuredClone(records.find(r=>r.lineage===params.lineage&&r.meta.pdb===params.pdb)?.history||[])
    },
    async compute(name,p){
      this.calls.push([name,p])
      const record=records.find(r=>r.meta.id===p.id)
      if(!record)throw Error('Unknown fixture parent.')
      if(name==='playback')return structuredClone(record.meta)
      if(name!=='ensemble'||p.token!==record.meta.token)throw Error('Stale fixture.')
      if(p.action==='result'&&p.job===record.job)return structuredClone(record.result)
      if(p.action==='list')return {jobs:structuredClone(record.history.filter(r=>r.kind==='ensemble'))}
      if(p.action==='submit')return structuredClone({...record.ensemble,created:false})
      if(p.action==='match'&&p.job===record.job){
        const other=records.find(r=>r.meta.id===p.other)
        return {state:'Complete',id:other.job,result:structuredClone(other.result)}
      }
      throw Error('Unexpected fixture action.')
    }
  }
}
