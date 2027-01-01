// Sidebar, command menu and expanded tool share one set of instructions.
const entry=(title,when,...options)=>({title,when,options})
const help={
  inspect:entry('Inspect','Pick a residue in the model or sequence to see its local environment.',
    ['Identity','Check the chain, residue number and insertion code. Pick an atom for its name and coordinates.'],
    ['Backbone angles','φ and ψ describe how the backbone turns. ω describes the peptide bond. A dash means the required atoms are unavailable.'],
    ['Contacts ≤ 4 Å','Each row gives the closest visible heavy-atom pair for a neighboring site. Click a row to inspect the other residue. Use Hydrogen bonds for a more specific check.']),
  edit:entry('Design','Choose a protein residue to try a substitution or adjust its geometry.',
    ['Amino acid and rotamer','Choose the replacement, then a starting side-chain orientation. Try another rotamer if atoms overlap. Fixed templates offer one starting pose.'],
    ['Preview and apply','Preview shows close atom pairs under 2 Å. Apply mutation records a revision. Undo reverses the edit.'],
    ['Side chain','Set χ₁ for a specific angle or pack the side chain to search orientations. Minimize local torsion fine-tunes the packed angle.'],
    ['Backbone','Changing φ or ψ can move later residues. Use Conformation for a live preview.']),
  review:entry('Structure review','Check geometry after importing a model or making an edit.',
    ['Findings','Filter by severity. Select a row to locate the affected site and examine nearby atoms.'],
    ['Checks and limitations','Read which geometry checks apply to the current model before treating a warning as an error.'],
    ['Repair or export','Open Repair geometry to preview corrections. Export findings CSV to keep the results for this revision.']),
  measure:entry('Measure','Use ordered atom picks for a precise geometric measurement.',
    ['Distance','Pick two atoms to measure their separation in ångströms (Å).'],
    ['Angle and dihedral','Three picks measure the angle at the second atom. Four measure rotation around the middle bond. Order affects the sign.'],
    ['Add atom','Use the chain, residue and atom lists when atoms overlap in the scene. Undo last removes one pick. Clear starts over.']),
  sites:entry('Find site','Jump to a known site or browse the components of a large structure.',
    ['Search','Enter a residue name or number. Add the chain to distinguish repeated numbers, for example H:10.'],
    ['Results','Choose a match to focus it. Keep the query open to step through additional hits.'],
    ['Selection','Check the chain and insertion code before editing. A ligand or water may have a residue number too.']),
  bookmarks:entry('Selections & views','Return to a group of sites or a camera angle later in this project.',
    ['Save selection','Select one or more residues, name the group and save it. Recall it to work on those sites again.'],
    ['Save view','Frame the model, then save the camera position. Use a view when you want to revisit the same angle.'],
    ['Names','Use names that distinguish the target site from the viewing angle, such as “Chain A contacts” and “Side view”.']),
  annotate:entry('Annotate chain','Describe the currently selected chain and mark its antibody loops.',
    ['Display name','Use the pencil in the Chains list to rename a chain. Clear the name to restore the original label. The chain ID stays the same.'],
    ['Chain role','Choose the role that matches the chain. Check the source when its identity is uncertain.'],
    ['CDR ranges','Enter the first and last residue of each known complementarity-determining region. Use the structure’s own numbers and insertion codes. Both endpoints count.'],
    ['Apply','Save the labels as a project revision. Leave unknown ranges empty. The coordinates stay unchanged.']),
  byProperty:entry('Select by property','Highlight groups of residues or components in the open model without changing its coordinates.',
    ['Property','Choose a residue class, secondary structure or component. Groups can overlap. Charged uses residue identity and does not calculate a pH-dependent charge.'],
    ['Search within','Use the whole structure, a single chain or just the sites you already selected. The count updates before you apply the filter.'],
    ['Selection','Replace, add to or subtract from the current selection. Selecting a hidden chain, ligand or water reveals it. The search includes sites outside an isolated pocket.'],
    ['Focus','After applying, center the view on the selection. Use Selections & views to save it for later.']),
  new:entry('New peptide','Build an idealized starting model in a separate tab.',
    ['Sequence','Enter one-letter codes for the 20 standard amino acids or paste one FASTA record. For modified residues or rings, check Peptide formats first.'],
    ['Starting conformation','Choose α helix for a compact coil, β strand for a strand-like backbone or Extended chain for an open starting shape. Building a model does not predict its fold.'],
    ['Name','Supply a project name or use the FASTA heading. Build peptide opens the new model.']),
  surface:entry('Molecular surface','Inspect the shape and chemical character of an exposed region.',
    ['Scope and color','Show all visible atoms, protein only or the current selection. Color by chain for interfaces, element for atom type or hydrophobicity for nonpolar patches.'],
    ['Probe and opacity','Use 1.4 Å for a water-sized probe or 0 for atom radii. Lower opacity to see the underlying model. Turn off Pick surface atoms to pick through it.'],
    ['Presets','Save display settings to reuse on another structure. Applying a preset keeps the current selection and visibility.'],
    ['Calculate area','Opens Surface area for a numerical measurement on the whole model. The preview itself queues no work.']),
  revisions:entry('Revision history','Trace a project change or return to an earlier model.',
    ['Changes','Read the edit description and revision number. Choose a revision to return to that state.'],
    ['Branching','Duplicate the project first if you want to keep both versions. Editing after stepping back can replace later history.'],
    ['Export changes CSV','Save the edit list for your records. Save the project as well to preserve its coordinates.']),
  peptideTools:entry('Peptide chemistry','Modify the selected residue, connect two sites or cap a chain end.',
    ['Invert stereochemistry','Change a standard L residue to D. Glycine has no chiral α carbon.'],
    ['Disulfide','Choose a cysteine partner and check the sulfur distance. Both sites must be unlinked and already close enough for suitable bond geometry.'],
    ['Cyclize','Connect the chain ends when the terminal carbon and nitrogen are already aligned. This tool does not fold the chain into a ring.'],
    ['Terminal caps','Acetylate the N terminus or amidate the C terminus of a chain built with New peptide. Review the geometry after applying.']),
  peptideFormats:entry('Peptide formats','Check one peptide before exporting it or creating a model.',
    ['Input','Paste a sequence, FASTA or HELM record. Use HELM for supported modifications and links. Choose the format explicitly if detection fails.'],
    ['Check structure','Press Ctrl+Enter to build the chemical graph. Read warnings and check any links or caps before converting.'],
    ['Output','Keep the original text for unsupported units. Build a linear model only when conversion preserves the sequence. Open the graph editor for bond-level changes.']),
  cifReview:entry('mmCIF & assemblies','Check what the deposited file contains and which coordinates to keep.',
    ['Source model','Choose an individual model from a multi-model mmCIF file. Source options depend on the deposited data.'],
    ['Coordinates','Use the deposited coordinates to inspect the original entry. Choose an assembly to see the reported partners or crystal contacts to examine nearby crystal copies.'],
    ['Contact residue and radius','For crystal neighbors, pick the site of interest and the search distance in Å. Open as new entry preserves the current tab.'],
    ['Export','Read the export limits first. Edited coordinates may lack source annotations. Save the project for history and task links.']),
  differences:entry('Compare structures','Locate changes relative to an earlier revision or a second entry.',
    ['Reference','Choose the structure to align against. Sites are matched by chain, residue number and insertion code.'],
    ['Fit range','Align on all matched Cα atoms for a global view. Choose a stable chain or range to examine motion elsewhere. All chains also offers saved selections.'],
    ['Changes','Cα shift measures backbone displacement. Side RMSD summarizes shared side-chain atom displacement. Gained and lost list changes in interchain contacts.'],
    ['Site list','Filter or page through the rows and click a site to focus it. CSV includes all sites.']),
  surfaceArea:entry('Surface area','Measure how much of each residue is exposed or buried by another chain.',
    ['Probe','Use 1.4 Å for a water-sized probe. A probe of 0 measures the surface at the atomic radii. Hidden chains and ligands count. Water and hydrogen are excluded.'],
    ['Points per atom','More points give a finer estimate and take longer. Use the same probe and point count for comparisons.'],
    ['CPU source','Select a device or allow automatic assignment. Queue held task saves a job for release in Compute. Check the destination before sharing coordinates.'],
    ['Results','Choose a saved calculation, sort by exposure or burial and select a site to locate it. Buried area compares the isolated chain with the full complex.']),
  layers:entry('Scene layers','Control the appearance of a region or overlay another open entry.',
    ['Active layer','Set visibility, labeling, style and color. Remove hides the layer from the scene. Delete removes the layer definition and keeps the source entry.'],
    ['Overlay entry','Add another entry in its original coordinates. Align the structures first if you need a meaningful overlap.'],
    ['Atom sets','Save atoms from a selection or one picked atom. Add combines sets, Intersect keeps shared atoms and Subtract removes matches. Expand follows bonds for the chosen number of steps.'],
    ['Clip depth','Move Front or Back to expose buried features. Reset restores the depth range.']),
  neighbors:entry('Contacts and neighbors','Explore the region around a selected residue or ligand.',
    ['Radius','Try 5 Å for nearby residues and 8 Å for more context. Choose a custom radius between 2 and 15 Å. Only visible neighbors count.'],
    ['Isolate','Hide distant sites. Use selection changes the center of the isolated region. Show full model restores the wider view.'],
    ['Contact lines','Draw the closest pairs from the current page. Select a row to inspect a single pair. A distance cutoff alone cannot identify a hydrogen bond.'],
    ['Select sites','Select the center and its neighbors to use them in another tool. Focus center returns the camera to the original site.']),
  conformation:entry('Conformation','Preview how rotating a bond changes the structure before committing the edit.',
    ['Axis','Choose χ₁ for a side chain, φ or ψ for the backbone, or ω for a peptide bond. Backbone changes can move many downstream atoms.'],
    ['Angle presets','Compare side-chain orientations at −60°, +60° or 180°. For ω, 180° is trans and 0° is cis. Use the slider to fine-tune the target.'],
    ['Original in amber','Compare the preview with the starting model. Check for new close atom pairs before accepting. The preview is unrelaxed.'],
    ['Apply or cancel','Apply keeps the rotation. Reset restores the initial angle. Changing the residue or cancelling discards the preview.']),
  pockets:entry('Find binding pockets','Locate cavities near a ligand or explore possible sites in the current structure.',
    ['Find pockets','Search by geometry. Compare the pocket volume, enclosure and number of lining residues. A cavity alone does not establish binding.'],
    ['Use selection','Start from known residues. Select lining sites to examine the surrounding residues in the model.'],
    ['Fit to source','Padding adds room around the reference. For a specific center, enable the next atom pick. Box sizes are full lengths in Å.'],
    ['Measure space','Estimate where a 1.4 Å probe can fit inside the box. This may include bulk solvent outside the cavity.'],
    ['Save or reuse','Save site keeps a named box. Use for next docking passes it to the next docking setup for this revision without starting a calculation.']),
  prepareCopy:entry('Preview preparation','Review proposed changes on a separate copy before preparing a calculation.',
    ['Scope','Choose the whole entry, the review site or the original selection. Compare Source with Preview copy before accepting changes.'],
    ['Water and hydrogen','Remove waters or strip H, D and T only when appropriate. Check nearby contacts first.'],
    ['Ligand bonds','Review the connectivity record and proposed bond order. Remove a record only after checking the source.'],
    ['Protonation and refinement','Record state and refinement proposals for review. These choices do not predict pKₐ, add hydrogens or run minimization.']),
  hydrogenBonds:entry('Hydrogen bonds','Look for candidate donor and acceptor pairs near the review site.',
    ['Distance','Set the maximum donor-to-acceptor separation in Å. A smaller cutoff keeps closer pairs.'],
    ['Angle','A higher minimum donor–hydrogen–acceptor angle favors straighter contacts. Require H angle excludes cases where this angle cannot be measured.'],
    ['Partner','Focus on backbone, side-chain or water partners. Use Other chains to look across interfaces. Inspect each candidate in the model.']),
  crystalContacts:entry('Crystal and assembly contacts','Check whether a nearby partner comes from crystal packing or a reported assembly.',
    ['Crystal mates','Inspect symmetry-related copies near the selected residue. A close crystal neighbor may be due to packing.'],
    ['Assembly contacts','Inspect partners from the reported assembly. Availability depends on the source file and its operators.'],
    ['Radius','Set the heavy-atom search distance in Å. Check copy and chain identifiers before assigning the contact to a partner.']),
  inspectStructure:entry('Atom and structure information','Check the identity and source of a site before interpreting its coordinates.',
    ['Review site','Choose a residue or pick an atom. Match the chain and author number. Select in entry transfers the pick back to the model.'],
    ['Labels','Occupancy describes modeled population. B factor describes displacement or disorder. Some predicted files reuse this field for confidence. Check the source.'],
    ['Representation','Use sticks for bonds, spheres for packing or a cartoon for overall shape. B-factor tubes help compare variation along a chain.'],
    ['Camera','Fit shows the whole structure. Focus centers a site. Principal axes reorients the preview. Rock reveals depth.']),
  interfaces:entry('Chain interfaces','Find contacts between different chains in the same model.',
    ['Partners','Choose two protein chains to isolate one interface. All chains includes hidden chains in the search.'],
    ['Contact lines','Rows report the closest heavy-atom pairs within 4 Å. Lines connect visible partners. Choose a row to see a single pair.'],
    ['Select sites','Collect both sides of the filtered interface for further review.'],
    ['Area and export','Export contacts CSV saves filtered pairs. Surface area measures burial in the whole model, including the other chains.']),
  repair:entry('Repair geometry','Review a geometry finding and preview a targeted correction.',
    ['Scope and protection','Work on the smallest relevant region. Protect sites you need to keep fixed. Linked and protected sites may be skipped.'],
    ['Missing atoms','Rebuild incomplete side chains or restore missing oxygen. Add OXT only at a true chain end.'],
    ['Alternates and packing','Keep major alternate positions to simplify a site. Repack clashing side chains to try other orientations.'],
    ['Twisted trans bonds','Straightening a peptide bond can rotate the downstream segment. Compare with the original and check contacts before applying. Recheck geometry afterward.'])
}
export function helpForTool(key){
  const id=key==='saveSelection'?'bookmarks':key
  return Object.hasOwn(help,id)?help[id]:undefined
}

// Keep the actual controls mounted. In particular, opening help must never
// cancel a preview, empty a draft or change which model receives an edit.
export function mountToolHelp(grid){
  const doc=grid.ownerDocument
  const inspector=grid.parentElement
  const pane=doc.getElementById('workspacePanel')
  const bar=pane.querySelector('.wpBar')
  const base=doc.createElement('div')
  base.id='toolDockHeader'
  base.innerHTML='<h2></h2>'
  grid.after(base)
  const button=doc.createElement('button')
  button.id='toolHelp'
  button.type='button'
  button.setAttribute('aria-controls','toolHelpBody')
  button.setAttribute('aria-expanded','false')
  button.setAttribute('aria-keyshortcuts','F1')
  button.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M7.4 7.7c0-3.2 5.4-3.4 5.4-.2 0 2.3-2.8 1.9-2.8 4M10 14.35v.15"/></svg>'
  const fold=doc.createElement('button')
  fold.id='toolGridFold'
  fold.type='button'
  fold.setAttribute('aria-controls',grid.id)
  fold.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10 5-5 5 5M5 15l5-5 5 5"/></svg>'
  const body=doc.createElement('section')
  body.id='toolHelpBody'
  body.hidden=true
  body.tabIndex=0
  let active,info
  function name(el,text){
    el.title=text
    el.setAttribute('aria-label',text)
  }
  function showGrid(open){
    grid.hidden=!open
    fold.setAttribute('aria-expanded',String(open))
    name(fold,open?'Collapse tool grid':'Show tool grid')
  }
  showGrid(true)
  fold.onclick=()=>showGrid(grid.hidden)
  function close(restore=false){
    if(body.hidden)return
    body.hidden=true
    button.setAttribute('aria-expanded','false')
    name(button,'Help for '+info.title+' (F1)')
    if(restore)button.focus({preventScroll:true})
  }
  function toggle(){
    if(!body.hidden)return close(true)
    if(!info)return
    const description=doc.createElement('p')
    description.textContent=info.when
    const list=doc.createElement('dl')
    for(const [caption,explanation] of info.options){
      const dt=doc.createElement('dt'),dd=doc.createElement('dd')
      dt.textContent=caption
      dd.textContent=explanation
      list.append(dt,dd)
    }
    const back=doc.createElement('button')
    back.type='button'
    back.className='outline'
    back.textContent='Back to tool'
    back.onclick=()=>close(true)
    body.replaceChildren(description,list,back)
    body.setAttribute('aria-label',info.title+' help')
    body.hidden=false
    body.scrollTop=0
    button.setAttribute('aria-expanded','true')
    name(button,'Close help (Esc)')
    body.focus({preventScroll:true})
  }
  button.onclick=toggle
  function update(key){
    const header=pane.hidden?base:bar
    if(key===active&&button.parentElement===header)return
    close()
    active=key
    info=helpForTool(key)
    base.hidden=header!==base
    if(header===base)base.querySelector('h2').textContent=info?.title||'Structure tools'
    button.hidden=!info
    if(info)name(button,'Help for '+info.title+' (F1)')
    header.append(button,fold)
    if(header===base)base.after(body)
    else doc.getElementById('wpScope').after(body)
  }
  // Capture before the parent tool sees Escape. The first press dismisses
  // this guide, leaving the open editor and its keyboard shortcuts intact.
  const shortcuts=event=>{
    if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return
    if(event.key==='F1'||(event.key==='Escape'&&!body.hidden)){
      event.preventDefault()
      event.stopPropagation()
      if(!event.repeat)toggle()
    }
  }
  inspector.addEventListener('keydown',shortcuts,true)
  doc.getElementById('wpExpanded').addEventListener('keydown',shortcuts,true)
  return {update,close}
}
