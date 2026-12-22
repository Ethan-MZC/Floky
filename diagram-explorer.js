// Read the same branch layout that the map displays, including saved call instances.
// Lists never infer hierarchy from step numbers or query Studio for a second copy.
globalThis.flokyDiagramExplorer=(ui,{navigate,toggleCall,readSaved,readExecution,readIncidents,codex,readConditions,interpretGoal,openConnections,updateReviewButton,trace})=>{
  const msg=(key,arg)=>chrome.i18n.getMessage(key,arg);
  const element=(tag,text)=>{
    const el=document.createElement(tag);
    if(text) el.textContent=text;
    return el;
  };
  function button(text,click) {
    const el=element('button',text);el.type='button';el.onclick=click;return el;
  }
  const modes={map:'flowDiagram',outline:'exploreOutline',path:'explorePath',calls:'exploreCalls',pills:'explorePills'};
  const controls=element('div');controls.className='fk-view-controls';
  const tools=element('div'),help=element('div');
  controls.setAttribute('role','group');controls.setAttribute('aria-label',msg('exploreView'));
  tools.className='fk-map-controls';help.className='fk-map-help';
  help.id='fk-map-help';help.hidden=true;help.textContent=msg('diagramHelp');
  const map=button(msg('diagramTab'),()=>{search.value='';change('map');review.viewMap();});
  map.className='fk-map-toggle';map.setAttribute('aria-pressed','true');
  const views=element('label');views.className='fk-map-views';
  views.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"/></svg>';
  const picker=element('select');
  views.append(picker);
  picker.setAttribute('aria-label',msg('exploreView'));
  for(const [value,key] of Object.entries(modes)) {
    const option=element('option',msg(key));option.value=value;picker.append(option);
  }
  const search=element('input');search.type='search';search.placeholder=msg('exploreSearch');
  search.setAttribute('aria-label',search.placeholder);
  const finder=element('label');finder.className='fk-step-search';finder.title=search.placeholder;
  finder.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></svg>';
  finder.append(search);
  const ai=button('AI',openConnections);
  ai.title=msg('aiConnect');ai.setAttribute('aria-label',ai.title);ai.className='fk-quick-ai';
  const legend=button('',()=>{help.hidden=!help.hidden;legend.setAttribute('aria-expanded',String(!help.hidden));});
  legend.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" style="stroke-width:3"><path d="M4.5 12h.1m7.4 0h.1m7.4 0h.1"/></svg>';
  legend.className='fk-key-toggle';legend.setAttribute('aria-expanded','false');
  legend.title=msg('diagramGuide');legend.setAttribute('aria-label',legend.title);legend.setAttribute('aria-controls',help.id);
  const review=globalThis.flokyDiagramReview(ui,{msg,element,button,navigate,readSaved,readExecution,readIncidents,codex,readConditions,interpretGoal,trace,
    switchView:checking=>{
      if(checking) {help.hidden=true;legend.setAttribute('aria-expanded','false');search.value='';change('map');}
      controls.hidden=tools.hidden=checking;
      updateReviewButton();
    }});
  tools.append(finder,views);controls.append(map,tools,ai,legend);
  const list=element('div');list.className='fk-view-list';list.hidden=true;
  const preferences=new Map(),groups=new Set(),byId=new Map();
  let flow='',root=null,items=[],selected='',selectedGroup=null,refs=[],mode='map';
  const query=()=>search.value.trim().toLocaleLowerCase();
  const childrenOf=(unit,selector)=>unit.querySelector(':scope > '+selector);
  const branchName=value=>value==='true'?msg('exploreTrue'):value==='false'?msg('exploreFalse'):value;
  function index(graph) {
    items=[];byId.clear();
    function visit(stack,ancestors,section) {
      for(const unit of stack.children) {
        const card=childrenOf(unit,'.fk-card-box > .fk-node');
        if(!card) continue;
        const text=selector=>card.querySelector(selector)?.textContent || '';
        const number=text('.fk-step-number'),title=text('.fk-node-title');
        const item={card,id:card.id,title,label:(number?'#'+number+' · ':'')+title,number,ancestors,section,stack,
          action:card.classList.contains('fk-action'),call:card.classList.contains('fk-subflow'),
          note:text('.fk-node-annotation'),conditions:[...card.querySelectorAll('.fk-node-note')].map(el=>el.textContent)};
        if(!item.conditions.length) item.conditions=[...card.parentElement.querySelectorAll('.fk-prop-condition')].map(el=>el.textContent);
        if(!item.conditions.length && card.matches('.fk-if,.fk-elseif') && !title.includes(':'))
          item.conditions.push(msg('exploreConditionUnknown'));
        items.push(item);byId.set(item.id,item);
        const split=childrenOf(unit,'.fk-split'),body=childrenOf(unit,'.fk-children');
        if(split) {
          let continuation;
          for(const lane of split.children) {
            const raw=lane.getAttribute('aria-label');
            const branch={item,branch:branchName(raw)};
            if(raw==='true' || raw==='false') {
              const text=msg(raw==='true'?'diagramYes':'diagramNo')+
                (lane.lastElementChild.childElementCount?'':' · '+msg('diagramNext'));
              lane.firstElementChild.textContent=text;
            }
            visit(lane.lastElementChild,[...ancestors,branch],section);
            if(lane.classList.contains('fk-continues')) continuation=branch;
          }
          if(continuation) ancestors=[...ancestors,continuation];
        }
        if(body?.lastElementChild?.matches('.fk-sequence')) {
          const branch=card.classList.contains('fk-loop')?msg('exploreLoop'):'';
          visit(body.lastElementChild,[...ancestors,{item,branch}],section);
        }
      }
    }
    for(const child of graph.children) if(child.matches('.fk-sequence')) {
      const section=child.previousElementSibling?.matches('.fk-lane-label')?child.previousElementSibling.textContent:'';
      visit(child,[],section);
    }
  }
  function context(item) {
    return [item.section,...item.ancestors.map(({item,branch})=>[item.label,branch].filter(Boolean).join(' · '))].filter(Boolean).join(' › ');
  }
  function showMap(item,open=false) {
    search.value='';change('map');
    if(item) navigate(item.card,{open});
  }
  function row(item,detail='',action,depth=0) {
    const el=button(item.label,action || (()=>showMap(item)));
    el.className='fk-view-row';el.dataset.step=item.id;
    el.style.setProperty('--depth',Math.min(depth,3));
    if(item.id===selected) el.setAttribute('aria-current','step');
    if(detail) el.append(element('small',detail));
    list.append(el);return el;
  }
  function actionGroup(item) {
    let first=items.indexOf(item);
    while(first>0 && items[first-1].action && items[first-1].stack===item.stack) first--;
    return items[first].id;
  }
  function outline() {
    let lastSection='';
    for(let i=0;i<items.length;) {
      const item=items[i];
      if(item.section!==lastSection && item.section) list.append(element('strong',item.section));
      lastSection=item.section;
      let end=i+1;
      if(item.action) while(end<items.length && items[end].action && items[end].stack===item.stack) end++;
      const chunk=items.slice(i,end);
      if(chunk.length>=3) {
        const toggle=button(msg('exploreGroup',String(chunk.length)),()=>{
          if(groups.has(item.id)) groups.delete(item.id);else groups.add(item.id);
          redraw();list.querySelector('[data-group="'+item.id+'"]')?.focus({preventScroll:true});
        });
        toggle.className='fk-action-group';toggle.dataset.group=item.id;
        const location=context(item);
        if(location) toggle.append(element('small',location));
        toggle.setAttribute('aria-expanded',String(groups.has(item.id)));list.append(toggle);
      }
      if(chunk.length<3 || groups.has(item.id)) for(const step of chunk) {
        const el=row(step,[context(step),step.note].filter(Boolean).join(' · '),()=>{
          if(step.card.classList.contains('fk-substep')) showMap(step);
          else if(step.id===selected && ui.getElementById(step.id+'-open')) showMap(step,true);
          else navigate(step.card,{keepList:true});
        },step.ancestors.length);
        if(step.call) el.append(element('small','Subflow'));
      }
      i=end;
    }
  }
  function redraw() {
    const focused=list.contains(ui.activeElement) ? ui.activeElement : null;
    list.replaceChildren();
    const term=query(),number=term.match(/^#\s*(\d+)$/);
    list.hidden=mode==='map' && !term;
    map.hidden=mode==='map';
    controls.classList.toggle('fk-map-dock',map.hidden);
    views.title=msg('exploreView')+' · '+msg(modes[mode]);
    map.textContent=msg(mode==='map'?'diagramTab':modes[mode]);
    if(list.hidden) return;
    if(term) {
      for(const item of items) if(number?item.number===number[1]:[item.label,item.note].some(t=>t.toLocaleLowerCase().includes(term)))
        row(item,context(item) || item.note);
    } else if(mode==='outline') outline();
    else if(mode==='path') {
      const item=byId.get(selected);
      if(item) {
        if(item.section) list.append(element('strong',item.section));
        for(const {item:owner,branch} of item.ancestors)
          row(owner,[branch,...owner.conditions].filter(Boolean).join(' · '));
        row(item,item.note);
      } else {
        const openOutline=button(msg('exploreOpenOutline'),()=>{
          change('outline');
          (list.querySelector('button') || picker).focus();
        });
        openOutline.className='fk-view-row';
        list.append(element('p',msg('exploreNoSelection')),openOutline);
      }
    } else if(mode==='calls') {
      for(const item of items.filter(item=>item.call)) {
        const open=item.card.getAttribute('aria-expanded')==='true';
        const el=row(item,[context(item),msg(open?'exploreCollapseCall':'exploreExpandCall')].filter(Boolean).join(' · '),
          ()=>toggleCall(item.card),item.ancestors.filter(({item})=>item.call).length);
        el.setAttribute('aria-expanded',String(open));
      }
    } else if(mode==='pills') {
      for(const ref of refs) {
        const source=byId.get(ref.source),consumer=byId.get(ref.consumer);
        if(source && consumer) row(source,[context(consumer),source.label+' · '+ref.output+' → '+consumer.label+' · '+ref.input].filter(Boolean).join('\n'));
      }
    }
    if(!list.childElementCount) list.append(element('p',msg(term?'exploreNoResults':
      mode==='pills'?'exploreNoPills':mode==='calls'?'exploreNoCalls':'diagramEmpty')));
    if(focused) {
      const {step,group}=focused.dataset;
      const sameRow=step ? list.querySelector('[data-step="'+step+'"]') :
        group && list.querySelector('[data-group="'+group+'"]');
      const next=sameRow || list.querySelector('[aria-current=step]') || list.querySelector('button') || picker;
      next.focus({preventScroll:true});
    }
  }
  function change(next) {
    if(next!=='map') review.viewMap();
    mode=next;picker.value=next;
    if(flow) preferences.set(flow,next);
    redraw();
  }
  picker.onchange=()=>{
    search.value='';change(picker.value);
    if(list.hidden && byId.has(selected)) navigate(byId.get(selected).card,{locateOnly:true});
  };
  search.oninput=()=>{if(query()) review.viewMap();redraw();};
  search.setAttribute('aria-keyshortcuts','/');
  ui.addEventListener('keydown',e=>{
    if(e.key!=='/' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
       e.target.closest('input,textarea,select,[contenteditable]') || !e.target.closest('#fk-diagram') ||
       !search.getClientRects().length) return;
    e.preventDefault();search.focus();search.select();
  });
  search.onkeydown=event=>{
    if(event.isComposing) return;
    if(event.key==='Escape') {
      event.preventDefault();search.value='';redraw();
      (map.hidden?ui.getElementById('diagram'):map)?.focus();return;
    }
    if(!query()) return;
    const first=list.querySelector('button');
    if(event.key==='Enter' && first) {event.preventDefault();first.click();}
    if(event.key==='ArrowDown' && first) {event.preventDefault();first.focus();}
  };
  list.onkeydown=event=>{
    const el=event.target;
    if(event.isComposing || event.keyCode===229) return;
    if(event.key==='Escape' && query()) {event.preventDefault();search.value='';redraw();search.focus();return;}
    if(event.key==='Enter' && mode==='outline' && !query() &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const step=byId.get(el.dataset.step);
      if(step && !step.card.classList.contains('fk-substep') && ui.getElementById(step.id+'-open')) {
        event.preventDefault();
        if(!event.repeat) navigate(step.card,{open:true,keepList:true});
        return;
      }
    }
    if(!el.matches('button') || !['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if(mode==='outline' && !query() && globalThis.flowKeysShortcuts.isStepMove(event)) {
      const direction=event.key==='ArrowDown'?1:-1;
      const start=byId.get(el.dataset.step || el.dataset.group);
      if(!start)return;
      // The group heading sits just before its first (possibly hidden) step.
      let i=items.indexOf(start)+(el.dataset.group && direction>0?0:direction);
      while(items[i] && (!items[i].number || items[i].card.matches('.fk-substep')))i+=direction;
      const next=items[i];
      if(!next)return;
      const group=next.action && actionGroup(next);
      if(group && !groups.has(group)){
        groups.add(group);redraw();
      }
      list.querySelector('[data-step="'+next.id+'"]')?.focus();
      navigate(next.card,{keepList:true});
      return;
    }
    const rows=[...list.querySelectorAll('button')];
    rows[rows.indexOf(el)+(event.key==='ArrowDown'?1:-1)]?.focus();
  };
  function update(url,graph,id,changed,dependencies,structure) {
    const newFlow=url!==flow;
    if(newFlow) {
      flow=url;mode=preferences.get(url) || 'map';picker.value=mode;groups.clear();search.value='';refs=[];
      help.hidden=true;legend.setAttribute('aria-expanded','false');
    }
    if(!graph) {review.reset();root=null;items=[];byId.clear();selected='';selectedGroup=null;refs=[];list.replaceChildren();return;}
    const tools=ui.querySelector('.fk-explorer-tools'),body=ui.querySelector('.fk-explorer-body');
    if(!tools || !body) return;
    if(controls.parentElement!==tools) tools.append(controls,help);
    map.title=ui.querySelector('.fk-diagram-heading')?.title || msg('flowDiagram');
    review.update(url,tools,structure,changed);
    if(list.parentElement!==body) body.append(list);
    if(dependencies) refs=dependencies;
    const rebuild=changed || root!==graph || newFlow;
    if(rebuild) {root=graph;index(graph);}
    if(!rebuild && selected===id) return;
    const moved=selected!==id;selected=id;
    if(byId.get(id)?.action) {
      const group=actionGroup(byId.get(id));
      if(moved || newFlow || selectedGroup!==group) groups.add(group);
      selectedGroup=group;
    } else selectedGroup=null;
    redraw();
    if(moved && mode==='outline' && !query()) list.querySelector('[aria-current=step]')?.scrollIntoView({block:'nearest'});
  }
  return {update,reviewChat:review.reviewChat,followStudio:review.followStudio,resumeReview:review.resumeReview,
    get mapVisible(){return list.hidden && !review.visible;}};
};
