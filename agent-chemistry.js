// A pin is a private, read-only sample. Only a numeric summary enters provider context.
// No control accepts model-supplied files, queries, identifiers, atom maps or records.
import methods from './agent-methods.json' with {type:'json'}
import {selectedSites,resolveBookmark} from './bookmarks.js'
import {ligandAt,toSDF} from './ligand.js'

const nmax=8
export const isChemistry=id=>methods.some(m=>m.id===id)
const wanted=r=>r?.hetero&&!/^(HOH|DOD|WAT|H2O|SOL|TIP)$/.test(r.name)&&(r.ligand||r.atoms.length>1)
function clean(text){
  if(typeof text!=='string'||!text.trim()||text.length>131072)throw Error('Use one molecule per record, up to 128 KiB.')
  const s=text.replace(/\r\n?/g,'\n'),lines=s.split('\n')
  if(/V2000\s*$/.test(lines[3]||'')){
    const end=lines.findIndex((l,i)=>i>3&&/^M  END\s*$/.test(l))
    if(end<4||!Number.isInteger(+lines[3].slice(0,3))||+lines[3].slice(0,3)>512)throw Error('Check the molecule and its size. Use up to 512 atoms per record.')
    const graph=lines.slice(3,end+1)
    // Names, comments and SD property blocks are never needed. Reject aliases and S-groups
    // instead of silently changing polymer or attachment chemistry.
    if(graph.some(l=>!/^\s*[-+\d. ]/.test(l)&&!/^M  (CHG|ISO|RAD|END)(\s|$)/.test(l)))
      throw Error('Use an ordinary V2000 molecule without atom aliases or custom data fields.')
    return ['Compound','  Studio','',...graph].join('\n')+'\n'
  }
  const token=s.trim()
  if(token.length>2048||/[\s|]/.test(token))throw Error('Use plain SMILES without names, or a V2000 record.')
  return token
}
export function pinRecords(doc,type,detail={}){
  if(!doc||doc.preview)throw Error('Finish the current preview before pinning molecules.')
  let raw=[],source='',query='',approximate=false,library,labels=[]
  if(type==='search'){
    if(!Array.isArray(detail.records))throw Error('Select compounds in a search first.')
    raw=detail.records
    labels=raw.map((r,i)=>'Source row '+(Number.isSafeInteger(r.position)&&r.position>0?r.position:i+1))
    source='Search results'
    const short=String(detail.query||'').trim()
    query=String(detail.method||'all')+(short?' · '+(short.includes('\n')?'molecular graph':short.slice(0,64)):'')
  }else if(type==='library'){
    library=doc.docking?.library||[]
    raw=library.map(r=>({text:r.mol}))
    labels=raw.map((_,i)=>'Library row '+(i+1))
    source='Project library'
  }else{
    let indices
    if(type==='selection'){indices=selectedSites(doc.options);source='Selection'}
    else{
      const mark=doc.bookmarks.selections[Number(type)]
      if(!mark)throw Error('Choose an existing saved selection.')
      const resolved=resolveBookmark(doc.model,mark)
      if(resolved.missing)throw Error('Saved sites are missing. Check this selection before pinning.')
      indices=resolved.sites
      source='Saved set '+(Number(type)+1)
    }
    const sites=indices.filter(i=>wanted(doc.model.residues[i]))
    if(sites.length<=nmax){
      raw=sites.map(i=>{
        const r=doc.model.residues[i],ligand=ligandAt(doc.model,i)
        approximate ||= !r.ligand||!!ligand.approximate
        return {text:toSDF(ligand)}
      })
      labels=sites.map(i=>{const r=doc.model.residues[i];return r.name+' '+r.chain+':'+r.number+(r.icode||'')})
      if(indices.length>sites.length)query=(indices.length-sites.length)+' non-ligand sites skipped'
    }else throw Error('Choose at most eight ligands.')
  }
  if(!raw.length||raw.length>nmax)throw Error('Pin 1–8 ligands. For a larger library, check a subset in Compound search.')
  const records=raw.map((r,i)=>({id:'C'+(i+1),text:clean(r.text)}))
  return bindPin(doc,{records,source,query,approximate,labels},library)
}
export function bindPin(doc,value,library){
  return {...value,model:doc.model,revision:doc.cursor,library:library?.slice()}
}
export function livePin(doc,pin){
  if(!pin||!doc||doc.model!==pin.model||doc.cursor!==pin.revision||doc.preview)return false
  return !pin.library||pin.library.length===doc.docking?.library?.length&&pin.library.every((r,i)=>r===doc.docking.library[i])
}
export function copyPin(pin){
  return pin?{records:pin.records.map(({id,text})=>({id,text})),approximate:pin.approximate}:null
}
export function chemistryTools(pin){
  return pin?methods.filter(m=>m.id==='chem-properties'||pin.records.length>1):[]
}
export function focusedContext(ctx,pin,key){
  if(!pin)return ctx
  const count=pin.records.length
  const line=count+' pinned molecule'+(count===1?'':'s')+' C1'+(count>1?'–C'+count:'')+'. Local RDKit preview, 5 s scan budget.'+(pin.approximate?' Verify estimated bond orders.':'')
  return {...ctx,pinKey:key,tools:[...ctx.tools,...chemistryTools(pin)],
    state:{...ctx.state,capabilities:[...ctx.state.capabilities,line]}}
}
function display(value,places=2){return Number.isFinite(value)?String(+value.toFixed(places)):'missing'}
export function receipt(id,pin,result,includeTable=false){
  if(!isChemistry(id)||!Array.isArray(result?.rows))throw Error('No valid local preview returned.')
  const rows=new Map(result.rows.map((r,i)=>[r.id,i])),groups=new Map()
  const first=rows.get('C1')
  const header={'chem-properties':'MW g/mol, TPSA Å², estimated log P, HBD, HBA',
    'chem-similarity':'Tanimoto vs C1, Morgan radius 2, chiral, 2048 bits',
    'chem-scaffolds':'Murcko groups by identical framework'}[id]
  const cells=pin.records.map(({id:key})=>{
    const i=rows.get(key),row=result.rows[i]
    if(!row)return [key,'unavailable']
    if(id==='chem-properties'){
      return [key,...['MolWt','TPSA','MolLogP','NumHDonors','NumHAcceptors'].map(k=>display(row.properties?.[k]))]
    }
    if(id==='chem-similarity')return [key,display(result.matrix?.[first]?.[i],3)]
    if(row.scaffoldError||typeof row.scaffold!=='string')return [key,'unavailable']
    if(!row.scaffold)return [key,'acyclic']
    if(!groups.has(row.scaffold))groups.set(row.scaffold,groups.size+1)
    return [key,'group '+groups.get(row.scaffold)]
  })
  const values=cells.map(([k,...v])=>k+' '+v.join(', '))
  const version=/^[0-9.]{1,24}$/.test(result.rdkit)?result.rdkit:'unknown'
  const notes=[result.limited?'Incomplete scan':'',pin.approximate?'Verify estimated bond orders.':'','Calculated values only.'].filter(Boolean)
  const summary=['RDKit '+version,header,...values,...notes].join(' · ')
  if(!includeTable)return summary
  const columns=id==='chem-properties'?['ID','MW','TPSA','log P','HBD','HBA']:
    ['ID',id==='chem-similarity'?'Tanimoto':'Framework']
  return {summary,table:{columns,cells,header,caption:'RDKit '+version+' · '+notes.join(' ')}}
}
export async function measure(io,id,pin,valid,includeTable=false){
  if(!valid()||!chemistryTools(pin).some(t=>t.id===id))throw Error('The pin changed or this method is unavailable.')
  let result
  try{
    result=await io.compute('request',{action:'chemistry',op:'series',params:{
      op:'search',mode:'all',records:copyPin(pin).records,fingerprint:'Morgan',metric:'Tanimoto',timeout:5,
      radius:2,bits:2048,chirality:true,counts:false,cache:false}})
  }catch{
    throw Error('RDKit preview unavailable. Check the local chemistry runtime and pinned records in Compound search.')
  }
  if(!valid())throw Error('Stopped or source changed. The preview was discarded.')
  return receipt(id,pin,result,includeTable)
}
