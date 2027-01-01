import {backboneAngles,setTorsion} from './model.js'
import {chi1Angle,setChi1} from './packing.js'

// The command registry contains review and preview actions only. No edit, file,
// queue submission or model-generation API is reachable by an arbitrary id.
const catalog={
  peptideReview:['Peptide chemistry','Inspect covalent links, stereochemistry and terminal groups.'],
  peptideFormats:['Sequence formats','Review a FASTA, sequence or HELM record before conversion.'],
  fragments:['Fragments & R-groups','Cut and rejoin a molecule or compare substituents across a series.'],
  chemAlerts:['Structural alerts','Inspect functional groups and alerts for the selected molecule.'],
  series:['Compare compounds','Search project ligands by substructure or similarity.'],
  proteinPanel:['Compare proteins','Align chains and compare variants or antibody pairs.'],
  loopAnalysis:['Loop and interface results','Inspect CDR-H3 sampling, ranking and partner contacts.'],
  chemEditor:['Edit molecule','Review this ligand on a separate RDKit drawing.'],
  boltzReview:['Predict complex','Review a protein and ligand for Boltz-2 prediction.'],
  inspectStructure:['Inspect structure','Check source records, hydrogen contacts and neighbors.'],
  correspondence:['Align and compare','Compare this entry with another structure.'],
  focus:['Focus selection','Frame the selected sites in the viewer.'],
  fit:['Fit model','Frame the visible structure.'],
  conformation:['Conformation','Adjust a dihedral and overlay the original coordinates.'],
  chiMinus60:['Preview χ1 at −60°','Rotate the side chain without applying an edit.'],
  phiHelix:['Preview φ at −60°','Try one backbone angle. This can move downstream residues.'],
  shell5:['5 Å shell','Show nearby residues as sticks around this site.'],
  shell8:['8 Å shell','Inspect the wider neighborhood around this site.'],
  contacts5:['Select 5 Å shell','Select the visible sites in a 5 Å neighborhood.'],
  isolate:['Show full model','Leave the isolated neighborhood.'],
  measure:['Measure','Pick 2–4 atoms for a distance, angle or dihedral.'],
  saveSelection:['Selections & views','Name this selection or recall a saved view.'],
  loops:['Loop models','Review a loop span and available sampling options.'],
  variantBatch:['Variant panel','Review settings for a batch of substitutions.'],
  edit:['Design inspector','Inspect side chains, substitutions and torsions.'],
  interfaceView:['Chain interface','Highlight interchain contacts within 4 Å.'],
  antibodyLibrary:['Antibody library','Compare paired frameworks, loop regions and reference numbering.'],
  pairReview:['Pair review','Inspect antibody–partner pairs.'],
  fab:['Fab review','Inspect antibody chains and their geometry.'],
  pockets:['Binding pockets','Review ligand or residue-centered pockets.'],
  partner:['Partner docking','Review partner and interface settings.'],
  docking:['Ligand docking','Review the receptor, search region and ligands.'],
  prepare:['Prepare complex','Review components and preparation settings.'],
  workbench:['Structure editor','Inspect sequence and residue editing tools.'],
  repair:['Repair review','Inspect geometry issues and available repairs.'],
  numbering:['Antibody numbering','Review chain roles and region assignments.'],
  review:['Structure review','Check geometry and browse revision history.'],
  compare:['Compare revision','Overlay the previous geometry.'],
  surfaceArea:['Surface area','Review surface analysis settings.'],
  campaigns:['Research Campaigns','Build or inspect a pipeline in Investigator.'],
  scaffold:['Easy-Scaffold','Design a block layout over a colored Å grid.'],
  evidence:['Evidence','Browse linked study records and results.'],
  queue:['Compute Scheduler','Show tasks and available compute devices.']
}

export const axes={
  chi1:{title:'χ1 · Side chain',presets:[-60,60,180]},
  phi:{title:'φ · Backbone',presets:[-60,-120,60]},
  psi:{title:'ψ · Backbone',presets:[-45,135,45]},
  omega:{title:'ω · Peptide bond',presets:[180,0]}
}

export function rotateSite(model,ri,key,degrees) {
  return key==='chi1'?setChi1(model,ri,degrees):setTorsion(model,ri,key,degrees)
}

// Models are immutable revisions. Reuse the availability check while hovering
// or changing view options, without retaining copies of rotated structures.
const availability=new WeakMap()
export function anglesFor(model,ri) {
  const r=model.residues[ri]
  if(!r||r.hetero)return {}
  let entries=availability.get(model)
  if(!entries)availability.set(model,entries=new Map())
  if(!entries.has(ri)){
    const angles={chi1:chi1Angle(model,ri),...backboneAngles(model,ri)}
    for(const [key,value] of Object.entries(angles)){
      if(!Number.isFinite(value)){delete angles[key];continue}
      // Ring closure, alternate locations and crosslinks can prevent rotation
      // even when a dihedral is measurable.
      try {rotateSite(model,ri,key,value)} catch {delete angles[key]}
    }
    entries.set(ri,angles)
  }
  return entries.get(ri)
}

const clean=value=>String(value??'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,6)
const number=r=>String(r.number)+(r.icode||'')
function loopAt(d,r,ri){
  const cdrs=d.roles[r.chain]?.cdrs||[]
  if(!cdrs.length)return ''
  const at=id=>d.model.residues.findIndex(x=>x.chain===r.chain&&!x.hetero&&number(x)===String(id))
  const region=cdrs.find(c=>{const a=at(c.start);return a>=0&&a<=ri&&at(c.end)>=ri})
  return /^CDR[123]$/.test(region?.name)?region.name:''
}

export function selectionContext(d){
  const {model,options:o}=d, ri=o.selected, r=model.residues[ri]
  const multi=o.marked.length>1
  const antibody=!!r&&!r.hetero&&['Heavy','Light'].includes(d.roles[r.chain]?.role)
  const region=antibody?loopAt(d,r,ri):''
  const kind=!r?'any':multi?'multiple':r.hetero?'ligand':antibody?'antibody':'protein'
  const label=r?[clean(r.chain),clean(r.name)+' '+clean(r.number)+clean(r.icode),region].filter(Boolean).join(' · '):''
  const selection=multi?o.marked.length+' sites · '+label:label
  const recommended=[], ids=new Set()
  const add=(...keys)=>keys.forEach(key=>ids.add(key))
  if(!d.preview){
    const angles=multi?{}:anglesFor(model,ri)
    const flexible=!!Object.keys(angles).length
    const chains=Object.keys(d.roles).length
    if(o.pocket)add('isolate')
    if(multi)add('focus','saveSelection','variantBatch')
    if(region&&!multi)add('loops','antibodyLibrary')
    if(r?.hetero&&!/^(HOH|WAT|H2O|DOD)$/.test(r.name))add('pockets','chemEditor','chemAlerts','fragments','series','boltzReview','contacts5','correspondence')
    if(flexible)add('conformation')
    if(r)add('shell5','focus','shell8','contacts5','measure','saveSelection')
    else add('fit','review','prepare')
    if(Number.isFinite(angles.chi1))add('chiMinus60')
    if(Number.isFinite(angles.phi))add('phiHelix')
    if(d.reference)add('compare')
    if(chains>1)add('interfaceView','partner')
    if(antibody)add('antibodyLibrary','loops','fab','pairReview','numbering')
    if(r&&!r.hetero)add('inspectStructure','edit','peptideReview','proteinPanel','variantBatch')
    add('proteinPanel','series','loopAnalysis','pockets','docking','prepare','surfaceArea','workbench','repair','review','fit','measure','campaigns','queue','evidence','scaffold')
    recommended.push(...[...ids].slice(0,3))
  }
  const tools=[...ids].map(id=>{
    const [label,description]=catalog[id]
    return {id,label,description}
  })
  return {selection,kind,revision:d.cursor,recommended,tools}
}
