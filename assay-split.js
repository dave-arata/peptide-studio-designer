// Group observations using only canonical identities and supplied metadata.
// Structure keys are case-sensitive. Family and target names are free text.
const unknown=new Set(['','?','-','.','N/A','NA','NONE','NULL','UNKNOWN','UNSPECIFIED','NOT AVAILABLE'])
export function normalizeGroup(text){
  const key=typeof text==='string'?text.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase():''
  return unknown.has(key)?'':key
}
const dimensions=['identity','scaffold','family','target']
const key=text=>typeof text==='string'?text.trim():''
function identifiers(rows,manual){
  if(!Array.isArray(rows)||rows.length>512)throw Error('Use a table of up to 512 observations.')
  const seen=new Set()
  return rows.map(r=>{
    const row=r?.row
    if(!Number.isSafeInteger(row)||row<1||seen.has(row))throw Error('Give each observation a unique positive row number.')
    seen.add(row)
    const split=manual?r.split||'explore':'explore'
    if(!['train','test','explore'].includes(split))throw Error('Use train, test or explore for split.')
    const identity=key(r.mol?.smiles),scaffold=key(r.mol?.scaffold)
    const family=normalizeGroup(r.family),target=normalizeGroup(r.target)
    const missing=[]
    if(!identity)missing.push('Unresolved split membership')
    else if(!scaffold)missing.push('Unknown scaffold')
    if(!family)missing.push('Unknown family')
    if(!target)missing.push('Unknown target')
    return {row,split,identity,scaffold,family,target,missing}
  }).sort((a,b)=>a.row-b.row)
}

// A compound can connect two distinct targets and a family can connect two
// distinct scaffolds. Traverse all such links before assigning either side.
function components(rows){
  const links=dimensions.map(field=>{
    const groups=new Map()
    for(const r of rows){
      const value=r[field]
      if(!value)continue
      if(!groups.has(value))groups.set(value,[])
      groups.get(value).push(r)
    }
    return {field,groups}
  })
  const blocks=[]
  for(const start of rows){
    if(start.block)continue
    const members=[start],id='B'+(blocks.length+1)
    start.block=id
    for(const member of members){
      for(const {field,groups} of links){
        const list=groups.get(member[field])
        if(!list)continue
        for(const neighbor of list){
          if(neighbor.block)continue
          neighbor.block=id
          members.push(neighbor)
        }
        // Each list represents one shared key. It only needs to be visited once.
        groups.delete(member[field])
      }
    }
    blocks.push({id,members,compounds:new Set(members.map(r=>r.identity).filter(Boolean)).size})
  }
  return blocks
}

function report(rows,groups,reason,issues=[]){
  const train=rows.filter(r=>r.split==='train').length
  const test=rows.filter(r=>r.split==='test').length
  const blocks=groups.map(({id,members,compounds})=>{
    const side=members[0].split
    const split=members.every(r=>r.split===side)?side:'mixed'
    return {id,split,count:members.length,compounds}
  })
  const assignments=rows.map(r=>({
    row:r.row,split:r.split,block:r.block??null,
    reason:r.split==='explore'?(r.missing.join(' · ')||reason||'Outside the supplied split.'):
      issues.filter(issue=>issue.rows.includes(r.row)).map(issue=>issue.kind).join(' · ')
  }))
  return {ok:!reason,reason,assignments,blocks,train,test,omitted:rows.length-train-test,issues}
}

// Existing labels are inspected without repair. Each issue lists only rows
// participating in that direct conflict, even in a larger connected block.
export function auditSplit(rows){
  const records=identifiers(rows,true)
  const used=records.filter(r=>r.split!=='explore')
  const train=used.filter(r=>r.split==='train'),test=used.filter(r=>r.split==='test')
  const issues=[]
  const flag=(kind,affected)=>{
    if(affected.length)issues.push({kind,rows:affected.map(r=>r.row)})
  }
  for(const field of dimensions){
    if(field!=='identity')flag('Unknown '+field,used.filter(r=>r.missing.includes('Unknown '+field)))
    const a=new Set(train.map(r=>r[field])),b=new Set(test.map(r=>r[field]))
    flag('Shared '+field,used.filter(r=>r[field]&&a.has(r[field])&&b.has(r[field])))
  }
  flag('Unresolved split membership',used.filter(r=>!r.identity))
  const reason=!train.length||!test.length?
    'Both training and test rows are needed to check separation. External training data remain unknown.':
    issues.length?'Check shared groups and incomplete assignments before evaluating this split.':''
  return report(records,components(used),reason,issues)
}

// Stable source row order fixes block IDs. Seeded shuffling only breaks ties
// between partitions at the same distance from the requested compound count.
function holdout(blocks,fraction,seed){
  const order=blocks.slice()
  for(let i=order.length-1;i>0;i--){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const j=seed%(i+1)
    ;[order[i],order[j]]=[order[j],order[i]]
  }
  const total=blocks.reduce((n,b)=>n+b.compounds,0),goal=total*fraction
  // Exact subset sums at the local table limit. Each reachable count has
  // one predecessor, so a block cannot enter the same split twice.
  const paths=new Map([[0,null]])
  for(const block of order)for(const [count,previous] of [...paths]){
    const n=count+block.compounds
    if(n<total&&!paths.has(n))paths.set(n,{block,previous})
  }
  let best=null,distance=Infinity
  for(const [count,path] of paths){
    const gap=Math.abs(count-goal)
    if(count&&gap<distance){best=path;distance=gap}
  }
  const ids=new Set()
  for(let node=best;node;node=node.previous)ids.add(node.block.id)
  return ids
}

export function proposeSplit(rows,{fraction=.25,seed=1}={}){
  if(!Number.isFinite(fraction)||fraction<=0||fraction>=1)throw Error('Choose a test fraction strictly between 0 and 1.')
  if(!Number.isInteger(seed)||seed<0||seed>4294967295)throw Error('Choose an integer seed from 0 to 4294967295.')
  const records=identifiers(rows,false)
  const eligible=records.filter(r=>!r.missing.length)
  const blocks=components(eligible)
  if(blocks.length<2)return report(records,blocks,blocks.length?
    'All eligible observations are connected. Add an unrelated target family with distinct compounds and scaffolds.':
    'No eligible rows. Check structure matches, ring scaffolds, targets and family names.')
  const test=holdout(blocks,fraction,seed)
  for(const r of eligible)r.split=test.has(r.block)?'test':'train'
  return report(records,blocks,'')
}
