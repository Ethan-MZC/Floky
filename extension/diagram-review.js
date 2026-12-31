// The review surface is owned by the extension, outside the mirrored Studio DOM.
// Only an explicit review/recheck requests a saved definition.
globalThis.flokyDiagramReview=(ui,{msg,element,button,navigate,readSaved,readExecution,readIncidents,codex,readConditions,interpretGoal,switchView,trace})=>{
  const {analyzeMap,compare}=globalThis.flokyFlowReview;
  // The persistent header is reconciled by the sidebar, outside the map.
  const reviewButton=()=>ui.getElementById('fk-flow-review');
  const onDiagram=()=>!!ui.querySelector('#panel-content:not([hidden]) #fk-diagram:not([hidden])');
  const panel=element('div'),bar=element('div'),menu=element('div'),list=element('div');
  panel.className='fk-review';panel.hidden=true;panel.id='fk-review';
  panel.setAttribute('role','region');panel.setAttribute('aria-label',msg('reviewStart'));
  bar.className='fk-review-bar';menu.className='fk-review-menu';list.className='fk-review-list';
  const status=element('span'),footer=element('details'),keys=element('small');
  footer.className='fk-review-help';footer.append(element('summary',msg('reviewShortcutHelp')),keys);
  status.setAttribute('role','status');
  const components=globalThis.flokyMapUI({element,button,msg});
  const again=components.control('fm-refresh','refresh',msg('reviewAgain')+' (R)',scan);
  again.setAttribute('aria-keyshortcuts','R');
  const resetBase=button(msg('reviewBaseline'),()=>{
    if(!report?.account) return;
    baseline=report;changes=[];overview.compare(baseline);select('changes');back.focus();
  });
  resetBase.hidden=true;
  bar.append(status,again);
  const modes={goal:'reviewGoalLabel',issues:'reviewIssues',links:'reviewLinks',run:'reviewRunLabel',changes:'reviewChanges'};
  const icons={
    goal:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
    issues:'M10 4 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L14 4a2.3 2.3 0 0 0-4 0zm2 5v4m0 3v.1',
    links:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5m2 6a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19',
    run:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
    changes:'M5 8h14l-4-4m4 12H5l4 4'
  };
  const home=element('div'),detail=element('div'),heading=element('h2'),description=element('div');
  const back=button('‹  '+msg('reviewAll'),()=>{
    select('home');(tools.open||overview.root.hidden?toolsHead:overview.focusTarget).focus();
  });
  back.className='fk-review-back';description.className='fk-review-description';
  const overview=globalThis.flokyFlowMapPanel({components,button,msg,codex,readConditions,interpretGoal,
    openStudio:step=>{
      // Keep the review and its playback position mounted while Studio opens the original card.
      const node=card(step);
      if(node && report && !panel.hidden)navigate(node,{open:!!card(step+'-open'),keepList:true});
    },
    jump:step=>showOnMap({step},false,true),showIssues:()=>{select('issues');focusFirst();}});
  bar.insertBefore(overview.heading,again);
  const tools=element('details'),toolsHead=element('summary');
  tools.className='fm-tools';
  toolsHead.append(components.icon('tools'),msg('reviewQuestion'),components.icon('chevron'));
  tools.append(toolsHead,menu);
  home.append(overview.root,tools);
  bar.prepend(back);detail.append(heading,description,resetBase);
  const buttons={};
  for(const [key,label] of Object.entries(modes)) {
    const entry=button('',()=>{select(key);focusFirst();});
    entry.dataset.task=key;
    entry.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[key]+'"/></svg>';
    const copy=element('span');
    copy.append(element('b',msg(label)));entry.title=msg(label+'Help');
    entry.append(copy,element('span'));buttons[key]=entry;menu.append(entry);
  }
  const host=element('div');host.hidden=true;
  const preview=button(msg('reviewPreview'),()=>showOnMap(rows()?.[index]));
  preview.className='fk-review-preview';
  panel.append(bar,home,detail,host,list,preview,footer);
  let url='',tree,signature='',generation=0,report,baseline,changes,mode='home',index=-1,previewing=false;
  const rows=()=>mode==='changes'?changes:mode==='issues' && report?[...report.issues,...report.evidence]:report?.[mode];
  const card=id=>id && ui.getElementById(id);
  const uncertain=i=>i.code==='reviewPartial' || i.code==='reviewUnresolved' || i.code.endsWith('Unknown');
  const label=id=>{
    const node=card(id);
    if(!node) return '';
    const number=node.querySelector('.fk-step-number')?.textContent;
    return (number?'#'+number+' · ':'')+(node.querySelector('.fk-node-title')?.textContent || '');
  };
  const checks=globalThis.flokyReviewChecks({host,msg,button,element,label,readSaved,readExecution,readIncidents,interpretGoal,
    selectCase:i=>{if(mode==='goal') focusRow(i,false);},
    refresh:(which,focus=false)=>{
      if(!report || mode!==which) return;
      select(mode);
      if(focus && !panel.hidden) focusFirst();
    }});
  function unmark() {
    for(const detail of ui.querySelectorAll('.fk-context')) detail.remove();
    for(const node of ui.querySelectorAll('[data-review-mark]')) {
      node.removeAttribute('data-review-mark');node.removeAttribute('data-review-caption');
    }
    for(const node of ui.querySelectorAll('[data-review-outcome]')) node.removeAttribute('data-review-outcome');
  }
  function decorate() {
    unmark();
    if(!previewing || !report) {trace();return;}
    for(const row of report.paths.items) {
      const node=card(row.step.id);
      if(!node) continue;
      let detail='';
      if(row.effect==='mail' && ['assigned','manager'].includes(row.recipient))
        detail=msg('diagramSendTo',msg(row.recipient==='assigned'?'checkAssigned':'checkManager'));
      else if(row.effect==='log' && !row.parent) detail=msg('diagramCommonLog');
      if(detail) {
        const context=element('span',detail);context.className='fk-context';node.append(context);
      }
    }
    for(const item of report.issues) {
      const node=card(item.step);
      if(node && !node.dataset.reviewMark) node.dataset.reviewMark=uncertain(item)?'partial':'warning';
    }
    const row=rows()?.[index];
    if(mode==='run') for(const item of report.run) {
      const node=card(item.step);
      if(node && (!node.dataset.reviewOutcome || node.dataset.reviewOutcome==='match')) node.dataset.reviewOutcome=item.status;
    }
    if(mode==='goal' && row?.facts) {
      const reach=row.route?null:globalThis.flokyReviewPaths.evaluate(report.paths,row.facts);
      const route=new Set(row.route),unknown=new Set(row.uncertain);
      for(const r of report.paths.items) {
        const node=card(r.step.id);
        if(node) {
          const state=reach?reach[r.index]:unknown.has(r.order)?2:Number(route.has(r.order));
          node.dataset.reviewOutcome=['skip','path','unknown'][state];
          const badge=element('span',msg(['diagramSkip','diagramTaken','diagramUnknown'][state]));
          badge.className='fk-context fk-route-badge';node.append(badge);
        }
      }
    }
    const from=card(row?.source),to=card(row?.step);
    if(from && to && from!==to) {
      from.dataset.reviewMark='source';from.dataset.reviewCaption=msg('reviewSource');
      to.dataset.reviewCaption=msg('reviewUse');
    }
    if(to) to.dataset.reviewMark='target';
    trace();
  }
  function focusRow(next,focus=true) {
    const item=list.children[next],row=rows()?.[next];
    if(!row || !item) return;
    list.children[index]?.removeAttribute('aria-current');
    index=next;item.setAttribute('aria-current','true');
    preview.hidden=!row.facts && !card(row.step);
    if(previewing) decorate();
    if(row.scenario) checks.syncCase(index);
    if(focus && !panel.hidden) {
      (item.querySelector('.fk-review-row') || item).focus({preventScroll:true});
      item.scrollIntoView({block:'nearest'});
    }
    if(previewing) locate(row);
  }
  function locate(row,source=false) {
    const node=card(source?row?.source:row?.step) || ui.querySelector('.fk-graph .fk-node');
    if(node) navigate(node,{locateOnly:true,source:source?null:card(row?.source)});
  }
  function switchTab(checking) {
    if(!checking)overview.pause();
    panel.hidden=!checking;
    switchView(checking);
  }
  function viewMap() {
    previewing=false;switchTab(false);unmark();trace();
  }
  function showReview() {
    if(!report && panel.hidden) return scan();
    previewing=false;switchTab(true);unmark();trace();
    if(report) focusFirst();
  }
  function showOnMap(row,source=false,open=false) {
    if(!row) return;
    previewing=true;switchTab(false);decorate();
    const node=card(source?row.source:row.step);
    if(open && node) navigate(node,{open:!!card(node.id+'-open')});
    else {
      locate(row,source);
      ui.querySelector('.fk-diagram-scroll')?.focus({preventScroll:true});
    }
  }
  function open(row) {
    const node=card(row?.step);
    if(!node) return;
    showOnMap(row,false,true);
  }
  function select(next) {
    if(next!=='home')overview.pause();
    const previous=mode;mode=next;index=-1;list.replaceChildren();preview.hidden=true;
    if(previous!==mode) panel.scrollTop=0;
    status.textContent=msg('reviewSummary',String(report.rows.size))+
      (report.partial?' · '+msg('reviewLimited'):'');
    checks.show(mode);
    for(const [key,btn] of Object.entries(buttons)) {
      const group=key==='changes'?changes:report[key];
      btn.lastElementChild.textContent=group?.length && key!=='goal' && key!=='run'?String(group.length):'';
    }
    home.hidden=mode!=='home';back.hidden=detail.hidden=list.hidden=!home.hidden;
    overview.heading.hidden=home.hidden||overview.root.hidden;
    status.hidden=home.hidden?!report.partial:!overview.root.hidden;
    if(!home.hidden){
      if(overview.root.hidden)tools.open=true;
      tools.append(footer);
    }else panel.append(footer);
    keys.textContent=msg('reviewKeys');
    if(!home.hidden) return;
    heading.textContent=msg(modes[mode]);description.textContent=msg(modes[mode]+'Help');
    if(mode==='issues' && report.evidence.length)
      description.textContent=msg('reviewEvidenceHelp',[String(report.issues.length),String(report.evidence.length)]);
    resetBase.hidden=mode!=='changes' || !changes?.length;
    const items=rows();
    list.hidden=!items?.length && ['goal','run'].includes(mode);
    if(!items?.length && !list.hidden) {
      const empty=mode==='issues'?(report.rows.size?'reviewClear':'reviewEmpty'):mode==='links'?'reviewNoLinks':
        !changes?'reviewNoAccount':baseline===report?'reviewFirst':'reviewNoChanges';
      list.append(element('div',msg(empty)));
    }
    const position=(parent,number)=>(parent?'#'+parent+' / ':'')+'#'+number;
    for(const [i,row] of (items || []).entries()) {
      const title=row.scenario || row.verification?row.title:row.step?label(row.step):row.title || (row.number?'#'+row.number+' · ':'')+row.old;
      const item=button('',()=>{focusRow(i);if(row.facts || card(row.step)) showOnMap(row);});
      item.className='fk-review-row';
      if(row.scenario) {
        item.classList.add('fk-scenario');
        item.title=msg('goalLimits');
      }
      if(row.status) item.dataset.verdict=row.status;
      const caption=element('span',msg(row.code));
      if(mode==='issues' && i>=report.issues.length) item.classList.add('fk-evidence');
      item.append(caption,element('b',title));
      const details=row.code==='reviewMoved'?position(row.oldParent,row.from)+' → '+position(row.newParent,row.to):
        [row.source && label(row.source),row.output].filter(Boolean).join(' · ')+(row.output?' → ':'')+(row.input || '');
      if(row.expression) item.append(element('small',row.expression+' · '+msg('reviewBranchCounts',[String(row.yes),String(row.no)])));
      else if(row.detail || details) item.append(element('small',row.detail || details));
      if(row.route && mode==='issues'){
        const follow=button(msg('mapReplay'),()=>{select('home');overview.showIssue(row);});
        const pair=element('div');pair.className='fk-review-pair';pair.append(item,follow);
        list.append(pair);
      } else if(row.source) {
        const go=button(msg('reviewSource'),()=>{focusRow(i);showOnMap(row,true);});
        go.className='fk-review-source';go.setAttribute('aria-keyshortcuts','G');
        const pair=element('div');pair.className='fk-review-pair';pair.append(item,go);
        list.append(pair);
      } else list.append(item);
      if(!row.step && !row.facts) item.setAttribute('aria-disabled','true');
    }
    keys.textContent=(mode==='changes' && baseline?.partial && baseline!==report?
      msg('reviewLimitedBase')+' · ':'')+msg('reviewKeys');
    if(items?.length) focusRow(0,false);
    else decorate();
  }
  function focusFirst() {
    const selected=list.querySelector('[aria-current=true]');
    const target=mode==='home'?(overview.root.hidden?toolsHead:overview.focusTarget):selected?.querySelector('button') || selected || checks.first() || back;
    target.focus({preventScroll:true});
    if(mode==='home')panel.scrollTop=0;else target.scrollIntoView({block:'nearest'});
  }
  function clear(message) {
    if(!panel.hidden && panel.contains(ui.activeElement)) reviewButton()?.focus({preventScroll:true});
    overview.reset();tools.open=false;checks.clear();report=null;changes=null;index=-1;unmark();trace();list.replaceChildren();
    status.hidden=false;status.textContent=message;keys.textContent='';footer.open=false;
    back.hidden=resetBase.hidden=home.hidden=detail.hidden=list.hidden=preview.hidden=footer.hidden=true;
    again.disabled=false;
  }
  function close() {
    generation++;previewing=false;switchTab(false);mode='home';
    baseline=null;checks.reset();clear('');
  }
  function reset() {
    close();tree=undefined;signature=url='';
  }
  async function scan() {
    const turn=++generation;
    if(onDiagram()) reviewButton()?.focus({preventScroll:true});
    previewing=false;switchTab(true);
    clear('');again.disabled=true;panel.scrollTop=0;
    globalThis.flokyLoading.show(status,msg('reviewReading'));
    let failure='reviewFailed';
    try {
      if(!tree) throw Object.assign(Error('reviewMismatch'),{reason:'diagramIncomplete'});
      const saved=await readSaved();
      if(turn!==generation) return;
      if(!saved?.steps){
        if(['reviewChangedDocument','reviewUnsupported','reviewDenied'].includes(saved?.reason))failure=saved.reason;
        throw Error('reviewFailed');
      }
      failure='reviewAnalysisFailed';
      report=analyzeMap(tree,saved);
      // The problem list and the map share the same localized explanation.
      for(const issue of report.issues)
        if(issue.code==='reviewPartial' && issue.inlineLog===true) issue.detail=msg('reviewInlineLog');
      if(readConditions)globalThis.flokyLoading.show(status,msg('mapReading'));
      await overview.bind(report);
      if(turn!==generation)return;
      report.issues.sort((a,b)=>Number(uncertain(a))-Number(uncertain(b)));
      checks.bind(report,tree);
      changes=compare(baseline,report);
      if(!changes) {baseline=report;changes=compare(baseline,report);}
      overview.compare(changes?baseline:null);
      again.disabled=false;footer.hidden=false;
      select(mode);
      if(onDiagram() && !panel.hidden && (ui.activeElement===reviewButton() || !ui.activeElement)) focusFirst();
      return turn;
    } catch(e) {
      if(turn===generation) clear(e.message==='reviewMismatch'?
        (e.reason?msg(e.reason,e.values)+' ':'')+msg('reviewMismatch'):(msg(failure)||msg('reviewFailed')));
    }
  }
  async function reviewChat(question,useAI) {
    mode=question?'goal':'issues';
    const turn=await scan();
    if(turn===undefined) return {text:status.textContent || msg('reviewMismatch')};
    if(turn!==generation) throw Error(msg('reviewMismatch'));
    if(!question) {
      const unknown=report.issues.filter(uncertain);
      const summary=msg('reviewTotals',[report.links.length,report.issues.length-unknown.length,unknown.length].map(String));
      const details=report.issues.slice(0,3).map(i=>{
        const name=label(i.step);
        return (name.length>54?name.slice(0,53)+'…':name)+' · '+msg(i.code);
      });
      if(!details.length) details.push(msg(report.rows.size?'reviewClear':'reviewEmpty'));
      if(report.simulation) {
        const {count,evaluated,repeats}=report.simulation;
        details.unshift(msg('reviewSimulated',[evaluated,count,repeats].map(String)),'');
      }
      if(report.evidence.length) details.push('',msg('reviewEvidenceLink',String(report.evidence.length)));
      return {text:[status.textContent,summary,'',...details].join('\n'),
        sample:globalThis.flokyReviewSample(report),valid:()=>turn===generation,open:()=>{
        if(turn===generation) select('issues');
        showReview();panel.scrollTop=0;
      }};
    }
    const result=await checks.fromChat(question,useAI);
    if(!result || turn!==generation) throw Error(msg('reviewMismatch'));
    return {text:status.textContent+' · '+(useAI || msg('chatLocal'))+'\n\n'+result,
      open:()=>{
        if(turn!==generation) return showReview();
        select('goal');showReview();panel.scrollTop=0;
      }};
  }
  function update(flow,tools,structure,changed) {
    if(flow!==url) {reset();url=flow;}
    if(panel.parentElement!==tools) tools.append(panel);
    if(structure!==undefined) {
      // Older content scripts also send decorative stage markers. Their
      // remounts must not invalidate a pending review of unchanged steps.
      structure=structure?.filter(n=>n.kind!=='stage') ?? null;
      const next=JSON.stringify(structure?.map(n=>[n.id,n.instance,n.parent,n.number,n.kind,n.error]));
      if((report || !panel.hidden) && signature!==next) {generation++;previewing=false;clear(msg('reviewMismatch'));}
      tree=structure;signature=next;
    }
    if(changed && previewing) decorate();
  }
  ui.addEventListener('click',e=>{
    const id=e.target.closest('button')?.id;
    if(!onDiagram()) return;
    if(id==='fk-flow-review') showReview();
    if(id==='diagram' && !panel.hidden) {
      // Keep the Studio diagram mounted, including its zoom and review baseline.
      e.stopImmediatePropagation();viewMap();
    }
  });
  ui.addEventListener('keydown',e=>{
    const toggle=reviewButton();
    if(!toggle || toggle.disabled || !onDiagram()) return;
    if(e.defaultPrevented || e.isComposing || e.keyCode===229 ||
       e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if(e.target.closest('input,textarea,select,[contenteditable]') &&
       (e.key!=='Escape' || !panel.contains(e.target) || e.target.matches('select'))) return;
    if(e.key.toLowerCase()==='v' && (e.target.closest('#fk-diagram') || e.target===toggle || e.target.id==='diagram')) {
      e.preventDefault();
      if(!e.repeat) {toggle.focus();if(panel.hidden) showReview();else viewMap();}
      return;
    }
    if(panel.hidden && !previewing && !(report && e.key.toLowerCase()==='r')) return;
    const node=e.target.closest('.fk-node');
    if(!node && !panel.contains(e.target) && e.target!==toggle && !e.target.matches('.fk-diagram-scroll')) return;
    const key=e.key.toLowerCase(),item=rows()?.[index];
    if(key==='r') {
      e.preventDefault();
      if(!e.repeat && !again.disabled) scan();
    } else if(report && mode==='home' && ['arrowdown','arrowup','n','p'].includes(key)) {
      e.preventDefault();
      const actions=Object.values(buttons),i=Math.max(0,actions.indexOf(e.target.closest('button')));
      tools.open=true;
      actions[(i+(['n','arrowdown'].includes(key)?1:-1)+actions.length)%actions.length].focus();
    } else if(report && mode!=='home' && (key==='arrowleft' || key==='arrowright')) {
      e.preventDefault();
      if(previewing) showReview();
      const keys=Object.keys(modes);
      select(keys[(keys.indexOf(mode)+(key==='arrowright'?1:-1)+keys.length)%keys.length]);
      focusFirst();
    } else if(key==='enter' && e.target.matches('.fk-review-row')) {
      e.preventDefault();
      if(!e.repeat && e.target.getAttribute('aria-disabled')!=='true') {
        if(item?.facts && !card(item.step)) showOnMap(item);else open(item);
      }
    } else if(key==='escape') {
      e.preventDefault();
      if(previewing) showReview();
      else if(report && mode!=='home') back.click();
      else if(report&&overview.dismiss(e.target))return;
      else {toggle.focus();close();}
    } else if(item && ['arrowdown','arrowup','n','p'].includes(key)) {
      e.preventDefault();
      focusRow((index+(['n','arrowdown'].includes(key)?1:-1)+rows().length)%rows().length);
    } else if(key==='g' && card(item?.source)) {
      e.preventDefault();showOnMap(item,true);
    }
  });
  list.addEventListener('focusin',event=>{
    const row=event.target.closest('.fk-review-pair') || event.target;
    const next=Array.prototype.indexOf.call(list.children,row);
    if(next>=0 && next!==index) focusRow(next,false);
  });
  return {update,viewMap,close,reset,reviewChat,get visible(){return !panel.hidden;},
    async resumeReview(id){
      const turn=await scan();
      if(turn===generation && onDiagram() && !panel.hidden && mode==='home' && ui.activeElement===overview.focusTarget)
        overview.followStudio(id,true);
    },
    followStudio(id){if(report && !panel.hidden && mode==='home')overview.followStudio(id);}};
};
