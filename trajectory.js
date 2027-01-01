import {parsePDB} from './model.js'

// No operation here touches project geometry. Only a playback copy changes.
export function timeAt(meta,index) {
  const boundary=meta.eq/meta.eqStride
  return index<=boundary?index*meta.eqStride:meta.eq+(index-boundary)*meta.stride
}

function unpack(text,count) {
  if(typeof text!=='string'||text.length!==4*Math.ceil(count*4/3)) throw Error('Unexpected coordinate size.')
  const bytes=atob(text)
  if(bytes.length!==count*4) throw Error('Truncated coordinates.')
  const xyz=new Float32Array(count)
  const u8=new Uint8Array(xyz.buffer)
  for(let i=0;i<bytes.length;i++) u8[i]=bytes.charCodeAt(i)
  if(!xyz.every(Number.isFinite)) throw Error('Invalid frame coordinates.')
  return xyz
}

function setPositions(atoms,xyz,offset) {
  for(const a of atoms) {
    a.x=xyz[offset++]
    a.y=xyz[offset++]
    a.z=xyz[offset++]
  }
}

export function createSession(meta) {
  if(meta.units!=='angstrom'||!Number.isSafeInteger(meta.sites)||meta.sites<1||meta.sites>48000||
    !Number.isSafeInteger(meta.chunk)||meta.chunk<1||meta.chunk>160||meta.chunk*meta.sites>100000||
    ![meta.eq,meta.production,meta.eqStride,meta.stride,meta.frames].every(Number.isSafeInteger)||
    meta.eq<0||meta.production<1||meta.eqStride<1||meta.stride<1||
    meta.eq%meta.eqStride||meta.production%meta.stride||
    meta.frames!==1+meta.eq/meta.eqStride+meta.production/meta.stride||
    !Array.isArray(meta.replicas)||!meta.replicas.length||meta.replicas.length>32||
    !meta.replicas.every(r=>Number.isSafeInteger(r)&&r>0)||new Set(meta.replicas).size!==meta.replicas.length||
    !/^[a-f0-9]{64}$/.test(meta.digest)||!/^[a-f0-9]{64}$/.test(meta.token))
    throw Error('The trajectory metadata is incomplete or unsupported.')
  const source=parsePDB(meta.pdb)
  if(source.atoms.length!==meta.sites) throw Error('Cannot match the prepared protein to the submitted atoms.')
  const xyz=unpack(meta.source,meta.sites*3)
  setPositions(source.atoms,xyz,0)
  return {source,model:{...source,atoms:source.atoms.map(a=>({...a}))}}
}

export function decodePage(meta,request,data) {
  const {start,replica,align}=request
  if(request.token!==meta.token||!Number.isSafeInteger(start)||start<0||start>=meta.frames||
    !meta.replicas.includes(replica)||typeof align!=='boolean')
    throw Error('Invalid trajectory page request. Reopen the simulation.')
  const count=request.block?1:Math.min(meta.chunk,meta.frames-start)
  if(request.block&&data.block!==request.block)throw Error('Trajectory block identity could not be verified.')
  if(data.token!==meta.token||data.replica!==replica||data.align!==align||data.start!==start||
     !Array.isArray(data.rmsd)||data.rmsd.length!==count||!data.rmsd.every(r=>Number.isFinite(r)&&r>=0))
    throw Error('The trajectory changed. Reopen it from Compute Scheduler.')
  const xyz=unpack(data.xyz,count*meta.sites*3)
  return {apply(model,index) {
    const i=index-start
    if(!Number.isSafeInteger(i)||i<0||i>=count||model.atoms.length!==meta.sites) throw Error('Frame outside the loaded range.')
    setPositions(model.atoms,xyz,i*meta.sites*3)
    return data.rmsd[i]
  }}
}
