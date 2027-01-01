import {plotModelId,locatePlotTarget} from './residue-plots-model.js'
import {split} from './assays.js'
import {hashText,inspectionPDB,revisionLineage} from './observation-link.js'
const letters='ACDEFGHIKLMNPQRSTVWY'
const three='Ala Cys Asp Glu Phe Gly His Ile Lys Leu Met Asn Pro Gln Arg Ser Thr Val Trp Tyr'.split(' ')
export const geneOK=s=>/^[A-Z][A-Z0-9-]{0,30}$/.test(s)
export const mutation=s=>String(s||'').replace(/^p\./,'').replace(/[A-Z][a-z]{2}/g,t=>letters[three.indexOf(t)]||t)
export function classify(row,gene,change){
  const target=(row.constructs||[]).filter(c=>c.genes.some(g=>g.toUpperCase()===gene))
  const exact=!!change&&target.some(c=>c.changes.split(/[^A-Za-z0-9]+/).some(m=>mutation(m)===change))
  const reference=target.length>0&&target.every(c=>c.count===0&&!c.changes)
  const changes=target.map(c=>c.changes).filter(Boolean).join(', ')
  const label=exact?'Reported '+change:reference?'WT-like · 0 reported changes':changes||'Variant status uncertain'
  const compounds=(row.compounds||[]).filter(c=>c.weight>=150)
  return {target,exact,reference,label,compounds,drug:compounds.some(c=>c.drugbank)}
}
export function matchingSites(text,doc,model,change,accession=''){
  const parts=/^([ACDEFGHIKLMNPQRSTVWY])(\d+)([ACDEFGHIKLMNPQRSTVWY])$/.exec(change)
  if(!parts)return []
  const [,from,pos,to]=parts
  const chains=model.target.flatMap(c=>(c.chains||'').split(/,\s*/))
  const aligned=new Set(),ambiguous=new Set()
  for(const line of text.split(/\r?\n/)){
    if(!line.startsWith('DBREF ')||line.slice(26,32).trim()!=='UNP')continue
    const chain=line[12],start=+line.slice(14,18),end=+line.slice(20,24)
    if(+pos>=start&&+pos<=end&&accession&&line.slice(33,41).trim()!==accession){
      ambiguous.add(chain)
      continue
    }
    if(chains.includes(chain)&&+pos>=start&&+pos<=end&&start===+line.slice(55,60)&&end===+line.slice(62,67))aligned.add(chain)
  }
  // An author number is only a candidate address. Never commit an edit on this evidence.
  return doc.model.residues.flatMap((r,ri)=>!r.hetero&&!r.icode&&aligned.has(r.chain)&&!ambiguous.has(r.chain)&&
    +r.number===+pos&&[from,to].includes(r.letter)?[{ri,label:r.chain+' '+r.name+' '+pos,letter:r.letter,to}]:[])
}
export async function verifyPoint(d,p){
  if(!d||d.preview||d.entryId!==p.entryId||d.cursor!==p.revision)return false
  const r=d.model.residues[p.site.ri]
  if(p.modelId!=null&&plotModelId(d)!==p.modelId)return false
  if(p.target){
    try{
      const resolved=locatePlotTarget([d],p.target)
      if(resolved.changed||resolved.ri!==p.site.ri||p.target.metric!==p.metric)return false
    }catch{return false}
  }
  return !!r&&['chain','number','icode','name'].every(k=>String(r[k]??'')===String(p.site[k]??''))&&
    p.structureHash===await hashText(inspectionPDB(d.model))&&p.lineage===await revisionLineage(d)
}
export const blank=(code,id=crypto.randomUUID())=>({code,id,sites:[],labs:[],pins:[],notes:'',source:'Local research chart'})
export function demo(){
  const record=blank('SIM-01','example')
  record.demo=true
  record.source='Synthetic case · training phantom'
  record.notes='Simulated biopsy sites and lab values. Switch patients for independent public datasets.'
  record.sites=[
    ['Core A','NTRK3','G696A',2.8,.63,.56,.53],
    ['Core B','EGFR','L858R',1.3,.49,.46,.51],
    ['Margin','BRAF','V600E',-1.6,.37,.61,.55],
    ['Reference','TP53','',0.2,.33,.39,.49]
  ].map(([label,gene,mutation,expression,x,y,z],i)=>({id:String(i),label,gene,mutation,expression,unit:'log2FC',x,y,z}))
  record.labs=[{test:'Hemoglobin',value:'13.2',unit:'g/dL',date:'Day 1'},{test:'Platelets',value:'251',unit:'10⁹/L',date:'Day 1'}]
  return record
}
export function sample(s,record=blank(s.sample||s.code)){
  const rna=s.rna||s.expression
  record.source=[s.label,s.study||s.source,s.tissue,s.variants?.build,rna?.unit].filter(Boolean).join(' · ')
  record.notes=[s.description,s.caveat,s.license,...(s.sources||[]).map(x=>x.title+' '+x.url),rna?.method,s.variants?.method].filter(Boolean).join('\n')
  record.sites=[...(s.variants?.rows||[]).map(v=>({gene:v.gene,mutation:mutation(v.protein),label:[v.chrom,v.pos,v.ref+'→'+v.alt,v.consequence].join(' ')})),
    ...(rna?.rows||[]).map(r=>({gene:r.gene,value:r.value,unit:rna.unit,label:'RNA-seq'}))]
    .map((v,i)=>({...v,id:'s'+i}))
  return record
}
export function parseRows(text,hasImage,defaults={}){
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim()&&!l.startsWith('##'))
  const vcf=lines[0]?.startsWith('#CHROM\t')
  const sep=lines[0]?.includes('\t')?'\t':','
  const fields=split(lines.shift()||'',sep).map(s=>s.toLowerCase())
  if(!lines.length||lines.length>30000||new Set(fields).size!==fields.length)throw Error('Include a unique header and 1–30,000 data rows.')
  const labs=[],sites=[]
  lines.forEach((line,i)=>{
    const fail=msg=>{throw Error('Row '+(i+2)+' · '+msg)}
    const values=split(line,sep)
    if(values.length!==fields.length)fail('Unexpected column count.')
    const row=Object.fromEntries(fields.map((k,j)=>[k,values[j].trim()]))
    const specimen=row.specimen||defaults.specimen?.trim()||''
    const date=row.date||defaults.date||''
    const assay=row.assay||''
    if(specimen.length>48||date.length>48||assay.length>48||/[\x00-\x1f]/.test(specimen+date+assay))fail('Use short specimen, date and assay labels.')
    if(specimen&&date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date))fail('Use an actual specimen date in YYYY-MM-DD format.')
    const meta={date,specimen,assay}
    if(row.test){
      if(!row.value&&!specimen)fail('Missing test value.')
      if([row.test,row.unit,row.value].some(x=>x?.length>180))fail('Use shorter lab fields.')
      labs.push({test:row.test,value:row.value||'',unit:row.unit,...meta})
      return
    }
    if(vcf){
      if(!/^[ACGT]+$/i.test(row.ref)||!/^[ACGT]+$/i.test(row.alt)||!(+row.pos>0)||!Number.isInteger(+row.pos)||!row['#chrom'])fail('Use biallelic SNVs or short literal alleles.')
      const info=Object.fromEntries((row.info||'').split(';').map(s=>s.split('=')))
      row.gene=info.GENE||info.SYMBOL||'—'
      row.protein=info.HGVSp||info.PROTEIN||'—'
      // INFO/DP may cover all samples. Only a sites-only file or the sole
      // genotype supplies a specimen-specific read depth.
      if(fields.length===8)row.depth=info.DP
      if(fields.length===10&&fields[8]==='format'){
        const token=values[9].split(':')
        const parts=values[8].split(':')
        row.depth=token[parts.indexOf('DP')]
        row.alt_depth=token[parts.indexOf('AD')]?.split(',')[1]
      }
      row.label=[row['#chrom'],row.pos,row.ref+'→'+row.alt,row.filter].join(' ')
    }
    const gene=row.gene?.toUpperCase()
    if((gene?.length||0)>100||[row.mutation,row.protein,row.site,row.label,row.date,row.unit].some(t=>t&&t.length>180))fail('Use short gene, annotation and label fields.')
    if(!gene)fail('A gene symbol or lab test is required.')
    const s={id:crypto.randomUUID(),gene,mutation:mutation(row.mutation||row.protein),label:row.label||row.site||'Assay',...meta}
    if(row.accession){
      s.accession=row.accession.toUpperCase()
      if(!/^[A-Z0-9]{6}(?:[A-Z0-9]{4})?(?:-\d+)?$/.test(s.accession))fail('Use a UniProt accession, e.g. P62988.')
    }
    for(const [key,v] of [['depth',row.depth||row.coverage],['altDepth',row.alt_depth]]){
      if(v&&v!=='.'){
        if(!/^\d+$/.test(v)||!Number.isSafeInteger(+v))fail('Depth and alt_depth must be nonnegative whole read counts.')
        s[key]=+v
      }
    }
    if(s.altDepth>s.depth)fail('Alternate reads exceed the reported depth.')
    if(row.unit)s.unit=row.unit
    if(row.log2fc&&row.value)fail('Use either log2fc or value per row.')
    const val=row.log2fc||row.value
    if(val){
      if(!Number.isFinite(+val))fail('Invalid expression value.')
      s.unit=row.log2fc?'log2FC':row.unit
      if(!s.unit)fail('Specify a unit for expression values.')
      if(s.unit.toLowerCase()==='log2fc')s.expression=+val
      else s.value=+val
    }
    if(row.x||row.y||row.z){
      if(!hasImage)fail('Load the matching image before adding spatial coordinates.')
      for(const k of ['x','y','z']){
        if(!row[k]||!(+row[k]>=0&&+row[k]<=1))fail('Use all three native grid fractions from 0 to 1.')
        s[k]=+row[k]
      }
    }
    if(row.uncertainty_mm){
      const mm=Number(row.uncertainty_mm)
      if(s.x==null||!Number.isFinite(mm)||mm<=0||mm>10000)
        fail('Supply native coordinates and a positive specimen uncertainty in mm.')
      s.uncertaintyMm=mm
    }
    sites.push(s)
  })
  return {labs,sites}
}
