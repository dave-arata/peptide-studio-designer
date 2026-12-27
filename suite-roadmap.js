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
  function render(){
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
  search.value=state.value=''
  search.oninput=state.onchange=render
  find('Close').onclick=()=>dialog.close()
  render()
  dialog.showModal()
  search.focus()
}
