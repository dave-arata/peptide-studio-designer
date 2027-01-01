// The installed Markdown checklist is the single source for both release views.
const plain=s=>s.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replaceAll('**','').replace(/\x60/g,'')
export function checklist(markdown){
  const groups=[]
  let section='',group
  for(const line of markdown.split(/\r?\n/)){
    if(line.startsWith('## ')){section=line.slice(3);group=null}
    if(line.startsWith('### ')){
      group={section,title:line.slice(4),items:[]}
      groups.push(group)
    }
    const item=line.match(/^- \[([ x])\] (.+)$/)
    if(group&&item)group.items.push({done:item[1]==='x',text:plain(item[2])})
  }
  return groups.filter(group=>group.items.length)
}
export async function suiteRoadmap(io){
  const groups=checklist(await io.roadmap())
  const dialog=document.getElementById('suiteRoadmap')
  const find=id=>dialog.querySelector('#suite'+id)
  const search=find('Search'),state=find('State'),list=find('Items')
  const el=(tag,label)=>{const n=document.createElement(tag);n.textContent=label;return n}
  const tour=find('Tour')
  let guide=null
  function render(){
    if(guide){
      list.replaceChildren()
      let section
      for(const row of guide.split(/\r?\n/)){
        if(row.startsWith('## ')){
          section=el('section','')
          section.dataset.tour=''
          section.append(el('h3',plain(row.slice(3))))
          list.append(section)
        }else if(section&&row.trim()){
          const p=el('p','')
          for(const [i,part] of row.split('**').entries()){
            p.append(i%2?el('strong',plain(part)):plain(part))
          }
          section.append(p)
        }
      }
      list.scrollTop=0
      return
    }
    const terms=search.value.toLowerCase().trim().split(/\s+/)
    let completed=0,total=0
    list.replaceChildren()
    for(const {section,title,items} of groups){
      const rows=items.filter(item=>(!state.value||(item.done?'done':'open')===state.value)&&
        terms.every(term=>(title+' '+item.text).toLowerCase().includes(term)))
      if(!rows.length)continue
      const block=document.createElement('section')
      block.append(el('small',section),el('h3',title))
      for(const item of rows){
        const p=document.createElement('p')
        p.append(el('b',item.done?'Done':'Open'),el('span',item.text))
        p.className=item.done?'done':'open'
        block.append(p)
        total++
        if(item.done)completed++
      }
      list.append(block)
    }
    find('Count').textContent=total?completed+' done · '+(total-completed)+' open':'No matches'
    list.scrollTop=0
  }
  function setPage(contents){
    guide=contents
    dialog.querySelector('.suiteControls').hidden=!!guide
    find('Title').textContent=guide?'Peptide Studio in five minutes':'Peptide Studio suite roadmap'
    tour.textContent=guide?'Back to checklist':'Five-minute tour'
    tour.setAttribute('aria-pressed',String(!!guide))
    list.setAttribute('aria-label',guide?'Offline tour':'Development checklist')
    render()
  }
  const instance=Symbol()
  dialog.tourInstance=instance
  tour.onclick=async()=>{
    if(guide){setPage(null);search.focus();return}
    tour.disabled=true
    try{
      const contents=await io.tour()
      if(!dialog.open||dialog.tourInstance!==instance)return
      setPage(contents)
      list.focus()
    }catch{
      if(dialog.tourInstance===instance)find('Count').textContent='Tour unavailable. Verify the installation.'
    }finally{if(dialog.tourInstance===instance)tour.disabled=false}
  }
  tour.disabled=false
  search.value=state.value=''
  search.oninput=state.onchange=render
  find('Close').onclick=()=>dialog.close()
  setPage(null)
  dialog.showModal()
  search.focus()
}
