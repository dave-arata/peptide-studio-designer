import {AA,toPDB} from './model.js'
import {D_NAMES} from './peptide.js'
import {csv} from './reports.js'

// Inspection mirrors the exact first-model record filter in studio_structure.py.
// Dynamics is an estimate of the PDB import path in studio_dynamics.py. It does
// not run OpenMM, resolve a force-field template, or rebuild any coordinates.
const standard=new Set(Object.values(AA))
const nucleic=new Set('A C G U I DA DC DG DT DI'.split(' '))
const waters=new Set('HOH WAT DOD H2O SOL TIP TIP3 OH2'.split(' '))
const caps=new Set('ACE NH2 NHE NMA NME'.split(' '))
const ions=new Set('NA K CA MG ZN FE MN CL BR I F LI CS CU CO CD NI HG SR BA RB AL CR AG AU PB PT YB'.split(' '))
const dResidues=new Set(Object.values(D_NAMES))
// Common replacement hints only. PDBFixer versions and MODRES can differ.
// A parent amino acid is a label, never a guarantee of stereochemistry.
const likelyParent=new Map(Object.entries({
  MSE:'MET',SEP:'SER',TPO:'THR',PTR:'TYR',HYP:'PRO',HID:'HIS',HIE:'HIS',HIP:'HIS',HSD:'HIS'
}))
for (const [letter,id] of Object.entries(D_NAMES))
  if (!['DSG','MED'].includes(id)) likelyParent.set(id,AA[letter])

function component(row) {
  const {name}=row
  if (standard.has(name)) return 'Amino acid'
  if (waters.has(name)) return 'Water'
  if (caps.has(name)) return 'Cap'
  if (dResidues.has(name)) return 'D residue'
  if (nucleic.has(name)) return 'Nucleic acid'
  if (row.singleAtom && ions.has(row.firstElement)) return 'Ion'
  if (row.parent || row.hasCA || row.record==='ATOM' || ['UNK','N'].includes(name)) return 'Nonstandard'
  return 'Ligand / other'
}

export function preflight(model) {
  // Parse the actual export, including rounded occupancies, TER breaks and
  // atom record types. Hidden objects in the viewer still go into this file.
  const pdb=toPDB(model)
  const segments=[],groups=new Map(),modres=new Map()
  const inspected=new Map(),numbers=new Map(),authorChains=new Set(),altlocs=new Map()
  let segment=null,atoms=0,kept=0,zero=0,zeroKept=0,invalidNumbers=0,hetero=0,excludedAlt=0,excludedHD=0
  for (const line of pdb.split('\n')) {
    if (line.startsWith('ENDMDL')) break
    const record=line.slice(0,6).trim()
    if (record==='TER') {segment=null;continue}
    if (record==='MODRES') {
      // PDBFixer's annotation key uses chain, number and residue name.
      const key=[line.slice(16,17).trim(),line.slice(18,22).trim(),line.slice(12,15).trim()]
      modres.set(JSON.stringify(key),line.slice(24,27).trim())
      continue
    }
    if (record!=='ATOM' && record!=='HETATM') continue
    const chain=line[21].trim(),name=line.slice(17,20).trim(),num=line.slice(22,26).trim()
    const icode=line[26].trim(),atom=line.slice(12,16).trim(),element=line.slice(76,78).trim()
    const alt=line[16].trim(),occ=Number(line.slice(54,60))
    const key=JSON.stringify([chain,num,icode,name])
    if (!segment || segment.chain!==chain) {
      segment={index:segments.length,chain,hasCA:false}
      segments.push(segment)
    }
    authorChains.add(chain)
    const componentKey=JSON.stringify([segment.index,key,record])
    if (!groups.has(componentKey)) groups.set(componentKey,{
      chain,num,icode,site:num+icode,name,record,segment:segment.index,hasCA:false,
      atoms:0,included:0,zero:0,zeroIncluded:0,altlocs:new Map(),excludedAlt:0,excludedHD:0,
      firstAtom:atom,firstElement:element,singleAtom:true,invalid:false,
      firstCharge:line.slice(78,80).trim(),fullOccupancy:true,waterElements:true,linked:false,serials:[]
    })
    const row=groups.get(componentKey)
    atoms++
    row.atoms++
    if(occ!==1)row.fullOccupancy=false
    if(!['H','D','O'].includes(element))row.waterElements=false
    if(record==='HETATM')row.serials.push(line.slice(6,11).trim())
    if (row.firstAtom!==atom || row.firstElement!==element) row.singleAtom=false
    if (atom==='CA' && element==='C') row.hasCA=segment.hasCA=true
    if (alt) {
      row.altlocs.set(alt,(row.altlocs.get(alt)||0)+1)
      altlocs.set(alt,(altlocs.get(alt)||0)+1)
    }
    if (occ===0) {zero++;row.zero++}
    // These three exclusion counts are disjoint, in the same order as the
    // Scheduler's checks. Only rejected ATOM records reach the last two.
    if (!line.startsWith('ATOM  ')) {hetero++;continue}
    if (alt && alt!=='A') {excludedAlt++;row.excludedAlt++;continue}
    if (element==='H' || element==='D') {excludedHD++;row.excludedHD++;continue}
    if (!/^[+-]?\d+$/.test(num)) {invalidNumbers++;row.invalid=true;continue}
    if (occ===0) {zeroKept++;row.zeroIncluded++}
    kept++
    row.included++
    inspected.set(key,row)
    if (!numbers.has(chain)) numbers.set(chain,new Set())
    numbers.get(chain).add(Number(num))
  }
  const rows=[...groups.values()],counts={}
  for (const row of rows) {
    row.parent=modres.get(JSON.stringify([row.chain,row.num,row.name])) || likelyParent.get(row.name)
    row.kind=component(row)
    counts[row.kind]=(counts[row.kind]||0)+1
  }
  const connected=new Set()
  let links=false
  for(const line of pdb.split('\n')) {
    if(line.startsWith('LINK  ')||line.startsWith('MODRES'))links=true
    if(line.startsWith('CONECT'))for(let i=6;i<line.length;i+=5)connected.add(line.slice(i,i+5).trim())
  }
  for(const row of rows)row.linked=row.serials.some(id=>connected.has(id))
  const candidates=segments.filter(s=>s.hasCA)
  return {
    rows,counts,candidates,chains:[...authorChains],segments,atoms,altlocs,zero,links,
    inspection:{atoms:kept,residues:[...inspected.values()],numbers,zero:zeroKept,
      invalidNumbers,excludedAlt,excludedHD,hetero}
  }
}

// Check the exported identity and charge before scheduling. OpenMM verifies
// the actual particle parameters after solvent has been added.
export function complexPreview(report) {
  const issues=[],ions=[],chains=new Set(),positions=new Map()
  let waters=0
  const key=r=>JSON.stringify([r.chain,Number(r.num),r.icode])
  for(const r of report.rows)positions.set(key(r),(positions.get(key(r))||0)+1)
  for(const r of report.rows) {
    const label=(r.chain||'–')+':'+r.site+' '+r.name
    if(r.record==='ATOM') {
      chains.add(r.chain)
      if(!standard.has(r.name))issues.push(label+' · no standard amino acid template')
      else if(r.altlocs.size||r.zero)issues.push(label+' · resolve alternate locations or zero occupancy')
    } else if(['HOH','WAT'].includes(r.name)&&r.waterElements)waters++
    else if(['NA','CL'].includes(r.name)) {
      const charge=r.name==='NA'?'1+':'1-'
      if(r.atoms!==1||r.firstAtom!==r.name||r.firstElement!==r.name||positions.get(key(r))!==1||
         r.altlocs.size||!r.fullOccupancy||r.linked||r.firstCharge!==charge)
        issues.push(label+' · requires one unlinked atom at a unique site, matching name and element, full occupancy and explicit '+charge+' charge')
      else ions.push(label+' ('+charge+')')
    } else issues.push(label+' · '+r.kind+' has no validated template in intact mode')
  }
  if(chains.size<2||chains.has('')||chains.has('*'))issues.unshift('Select a complex with at least two distinct, named protein chains.')
  if(report.links)issues.push('LINK or MODRES records require separate preparation.')
  return {issues,ions,waters,chains:chains.size}
}

// Position requests are integer filters on all chains. Retain the full
// insertion code and residue name in matches even though coverage merges them.
export function inspectionTargets(report,positions='') {
  const input=String(positions).split(',').map(token=>token.trim()).filter(Boolean)
  if (input.length>32 || input.some(t=>! /^-?\d{1,4}$/.test(t)))
    throw Error('Use up to 32 integer residue numbers without insertion codes.')
  const wanted=new Set(input.map(Number))
  const matches=report.inspection.residues.filter(r=>wanted.has(Number(r.num)))
  const found=new Set(matches.map(r=>Number(r.num)))
  return {wanted,matches,missing:[...wanted].filter(n=>!found.has(n))}
}

function estimate(row,segment) {
  if (!segment) return ['Unavailable','No chain has a carbon atom named CA']
  if (row.segment!==segment.index) return ['Drop','Outside the first matching chain segment']
  if (row.parent && row.parent!==row.name) return ['Replace','Possible replacement by '+row.parent]
  switch (row.kind) {
    case 'Amino acid': return ['Retain','Standard residue, subject to atom repair']
    case 'Water': return ['Drop','Original water removed before solvation']
    case 'Cap': return ['Drop','Cap outside the standard residue list']
    case 'Ion': return ['Drop','Input ion removed before solvation']
    case 'Ligand / other': return ['Drop','Unrecognized heterogens removed']
    case 'Nucleic acid': return ['Check','Nucleic acid may remain. Check force-field support.']
    default: return ['Check','May be replaced or removed. Check templates and stereochemistry.']
  }
}

export function dynamicsPreview(report,chain='') {
  // Blank means automatic. Repeated chain IDs separated by TER are separate
  // topology chains. Only the first matching segment with a carbon CA is used.
  const segment=report.candidates.find(s=>!chain || s.chain===chain)
  const totals={Retain:0,Replace:0,Drop:0,Check:0,Unavailable:0}
  const groups=new Map()
  const rows=report.rows.map(component=>{
    const [action,reason]=estimate(component,segment)
    const {chain,record,kind}=component
    totals[action]++
    const key=JSON.stringify([chain,record,kind,action])
    if (!groups.has(key)) groups.set(key,{chain,record,kind,action,residues:0,included:0,atoms:0})
    const group=groups.get(key)
    group.residues++
    group.included+=component.included
    group.atoms+=component.atoms
    return {component,action,reason}
  })
  return {segment,totals,groups:[...groups.values()],rows}
}

export function preflightCSV(report,chain='',positions='') {
  const {segment,rows}=dynamicsPreview(report,chain)
  const {wanted}=inspectionTargets(report,positions)
  return csv([
    ['pdb_segment','chain','author_number','insertion','residue','record','component','atom_records',
      'alternate_records','zero_occupancy','inspection_atom_records','inspection_zero_occupancy',
      'inspection_target','excluded_alt_after_record','excluded_H_D_after_alt','inspection_error',
      'dynamics_preview_segment','dynamics_preview_chain','estimated_action','reason'],
    ...rows.map(({component:r,action,reason})=>[
      r.segment+1,r.chain,r.num,r.icode,r.name,r.record,r.kind,r.atoms,
      [...r.altlocs].map(([alt,n])=>alt+' × '+n).join(', '),r.zero,r.included,r.zeroIncluded,
      r.included && wanted.has(Number(r.num))?'yes':'no',r.excludedAlt,r.excludedHD,
      r.invalid?'Nondecimal ATOM residue number':'',segment?segment.index+1:'',segment?.chain,action,reason
    ])
  ])
}
