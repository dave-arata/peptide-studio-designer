import {analyzeStructure,atomKey} from './quality.js'
export function csv(rows) {
  const field=value=>{
    let text=String(value??'').replace(/[\x00-\x1f]/g,' ')
    if(typeof value!=='number'&&/^[\s\u200b]*[=+@\-＝＋＠－]/u.test(text)) text="'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  return rows.map(row=>row.map(field).join(',')).join('\r\n')+'\r\n'
}
export function qualityCSV(model){
  const report=analyzeStructure(model,{maxIssues:10000})
  const position=i=>{const r=model.residues[i];return r?[r.chain,r.number+r.icode,r.name].join(' '):''}
  return csv([['severity','category','site','other_site','distance_A','message','angle_deg','phi_deg','psi_deg'],
    ...report.issues.map(i=>[i.level,i.code,position(i.ri),position(i.rj),i.distance,i.message,i.angle,i.phi,i.psi]),
    ...report.notes.map(t=>['note','','','','',t]),
    ...(report.truncated?[['note','','','','','Truncated report. '+report.total+' total issues.']]:[])])
}
export function changesCSV(doc) {
  return csv([['revision','applied','operation','summary'],
    ...doc.history.map((e,i)=>[i+1,i<doc.cursor,e.action,e.summary||e.action])])
}
export function siteMap(model){
  return model.atoms.map((a,i)=>({key:atomKey(model,i),serial:a.serial,position:[a.x,a.y,a.z]}))
}
