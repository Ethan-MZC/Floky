// The map owns only presentation state. No agent-supplied path, links or markup.
globalThis.flokyFlowMapPanel=({components,button,msg,codex,readConditions,interpretGoal,jump,openStudio,showIssues})=>{
  // Chrome caches i18n keys across updates to unpacked extensions. Resolve new
  // map messages from the same bundled catalog when the browser lacks them.
  const nativeMessage=msg;
  let catalog;
  if(!msg('mapEditKeys') && location.protocol==='chrome-extension:'){
    const lang=chrome.i18n.getUILanguage().startsWith('ko')?'ko':'en';
    fetch(chrome.runtime.getURL('_locales/'+lang+'/messages.json')).then(r=>r.json()).then(messages=>{
      catalog=messages;
      check.textContent=msg('mapCheck');check.title=msg('mapCheckHelp');
      reasonHead.textContent=msg('mapReasons');
      updateAction();
      if(map&&!request)refreshRoutes();
    }).catch(()=>{});
    msg=(key,arg)=>catalog?.[key]?.message?.replace(/\$(\d)/g,(_,i)=>[arg].flat()[i-1]??'')||nativeMessage(key,arg);
  }
  const M=globalThis.flokyFlowMap,C=globalThis.flokyContract;
  const {el,icon,label,control,disclosure,warning}=components;
  const root=el('div','fk-flow-map'),heading=el('div','fm-top');
  const title=el('h2','fm-title',msg('mapTitle')),stats=el('div','fm-stats');
  const summary=el('div','fm-summary'),notice=el('div','fm-notice');
  notice.setAttribute('role','status');
  const provider=()=>codex?.provider || 'Codex';
  function analysisLabel(){
    label(analysis.toggle,'spark',msg(semantic?'mapOverview':'mapAnalyze'),semantic?msg('mapSummaryButton'):provider());
  }
  const ai=button(msg('mapAsk'),()=>analyze(false)),privacy=el('small','fm-privacy');
  ai.className='fm-ai';
  const aiBox=el('div','fm-analysis'),analysis=disclosure('fm-codex','spark',msg('mapAnalyze'),aiBox);
  analysis.toggle.append(provider());
  aiBox.append(summary,privacy,ai);
  const delta=el('small','fm-delta');
  const issues=control('fm-alert','warning',msg('reviewIssues'),showIssues);
  const meta=el('div','fm-meta');meta.append(stats,issues);
  heading.append(title,analysis.toggle);
  const rail=el('div','fm-rail'),player=el('div','fm-player'),row=el('div','fm-controls');
  const paths=el('select','fm-path'),speed=el('select','fm-speed');
  paths.setAttribute('aria-label',msg('mapScenario'));speed.setAttribute('aria-label',msg('mapSpeed'));
  for(const value of [0.5,1,2,4])speed.add(new Option(value+'×',String(value)));
  speed.value='1';
  const play=control('fm-play','play',msg('mapPlay'),toggle);
  const prev=control('fm-prev','prev',msg('mapPrev'),()=>step(-1));
  const next=control('fm-next','next',msg('mapNext'),()=>step(1));
  const replay=control('fm-replay','replay',msg('mapRestart'),()=>{restart();tick();});
  const position=el('span','fm-position'),line=el('div','fm-caption');
  const editHint=el('div','fm-edit-hint');
  editHint.hidden=true;
  const chooser=el('label','fm-chooser'),choice=el('span','fm-choice');
  chooser.append(choice,icon('down'),paths);
  const transport=el('div','fm-transport'),progress=el('div','fm-progress');
  progress.setAttribute('aria-hidden','true');
  line.setAttribute('aria-live','polite');
  row.append(play,chooser,prev,position,next);
  transport.append(line,replay,speed);
  player.append(row,transport,editHint,progress);
  const reasons=el('details','fm-reasons'),reasonHead=el('summary','',msg('mapReasons'));
  const filter=el('div','fm-filter'),total=el('span','fm-total');
  const pending=button('',()=>{
    if(request)return;
    includeUnknown=!includeUnknown;
    refreshRoutes();
  });
  pending.className='fm-pending';
  const check=button(msg('mapCheck'),()=>analyze(true));
  check.className='fm-check';check.title=msg('mapCheckHelp');
  filter.append(total,pending,check);
  const schemaBox=el('details','fm-schema');
  schemaBox.hidden=true;
  root.append(meta,aiBox,notice,delta,schemaBox,filter,player,reasons,rail);
  const marker=components.tracker();
  let map,report,semantic,request,timer,at=-1,byCard,selected;
  const entries=new Map(),arms=new Map();
  let includeUnknown=false,visible=[],targets=[],fields=[];
  const current=()=>visible[paths.selectedIndex];
  const names={send_email:'checkMail',log:'checkLog',ask_for_approval:'checkApproval',
    look_up_record:'checkLookup',create_record:'checkCreate',update_record:'checkUpdate'};
  const types={if:'mapIf',elseif:'mapElseIf',else:'mapElse',loop:'mapLoop',parallel:'mapParallel',
    end:'mapEnd',exitloop:'mapBreak',subflow:'mapCall'};
  const name=n=>n.laneStart?msg('mapLane','#'+n.stepNumber):names[n.action]?msg(names[n.action]):types[n.type]?msg(types[n.type]):n.label||msg('mapAction');
  function condition(n,negate=false) {
    if(n.type==='else')return msg('mapElse');
    if(!M.guard(n))return '';
    if(n.decision){
      const {field,value,op}=n.decision;
      const effective=negate?({'=':'!=','!=':'=','>':'<=','<':'>=','>=':'<','<=':'>'})[op]:op;
      if(typeof value==='boolean' && ['=','!='].includes(effective))
        return field+' = '+msg((effective==='=')===value?'mapTrue':'mapFalse');
      return field+' '+(effective==='!='?'≠':effective)+' '+value;
    }
    if(!n.condition?.length)return msg('mapUnknown');
    return n.condition.map(({field,op,value})=>{
      if(negate)op=({'=':'!=','!=':'=','>':'<=','<':'>=','>=':'<','<=':'>'})[op];
      if(field==='approval_state'&&value==='approved')return msg(op==='='?'mapApproved':'mapNotApproved');
      if(field==='priority')return msg('goalPriority')+' '+op+' P'+value;
      if(['assigned_to','assignment_group','assignment_group.manager'].includes(field)){
        const yes=(op==='=')===value;
        const options=field==='assigned_to'?['withoutAssignee','withAssignee']:
          field==='assignment_group'?['withoutGroup','withGroup']:['withoutManager','withManager'];
        return msg(options[Number(yes)]);
      }
      return field+' '+op+' '+value;
    }).join(' ∧ ');
  }
  function stepNumber(n){
    const number=button('#'+n.stepNumber,event=>{
      event.preventDefault();
      seek(n,true);
    });
    number.className='fm-num';
    number.dataset.studioStep=n.card;
    number.title=msg('mapJump')+' · #'+n.stepNumber+' '+name(n);
    number.setAttribute('aria-label',number.title);
    return number;
  }
  function fork(n) {
    const box=el('div','fm-arms');
    for(const {kind,to} of map.out.get(n.id)||[]){
      const yes=kind==='true';
      const text=n.decision||n.condition?.length===1?condition(n,!yes):msg(yes?'mapTrue':'mapFalse');
      const target=map.byId.get(to);
      const pick=button('',()=>{
        const route=armRoute(n,yes);
        if(route)go(route,n);
      });
      pick.append(el('span','',text));
      pick.dataset.arm=String(yes);
      const arm=el('div','fm-arm');
      arm.append(pick);
      if(target)arm.append(stepNumber(target));
      else pick.append(el('small','',msg('mapEnd')));
      box.append(arm);
    }
    return box;
  }
  // When changing one decision, keep every earlier decision on the current path.
  function indexArms(){
    arms.clear();
    const route=current();
    if(!route)return;
    const chosen=new Set(route.frames.map(f=>f.n));
    for(const candidate of [route,...visible]){
      let matches=true;
      for(const [i,{n,taken}] of candidate.frames.entries()){
        const same=route.frames[i]?.n===n;
        if(M.guard(n) && (matches&&same || !chosen.has(n))){
          if(!arms.has(n))arms.set(n,new Map());
          const choices=arms.get(n);
          if(!choices.has(taken))choices.set(taken,candidate);
        }
        matches &&= same&&route.frames[i].taken===taken;
      }
    }
  }
  const armRoute=(n,yes)=>arms.get(n)?.get(yes);
  function updateArms(n,frame){
    for(const split of entries.get(n).arms)for(const pick of split.querySelectorAll('[data-arm]')){
      const yes=pick.dataset.arm==='true';
      pick.disabled=!armRoute(n,yes);
      pick.title=msg(pick.disabled?'mapNoSample':'mapReplay');
      pick.setAttribute('aria-pressed',String(frame?.taken===yes));
    }
  }
  function explain(n){
    if(n.decision)return branchDetail(n,true);
    if(M.guard(n))return n.condition?.length===1?'':condition(n);
    if(n.type==='else')return '';
    if(n.type==='parallel')return msg('mapTogether');
    if(n.type==='loop')return msg('mapIteration');
    return [n.label!==name(n)?n.label:'',n.recipient,n.partial?msg('reviewLimited'):''].filter(Boolean).join(' · ');
  }
  function localTitle(nodes){
    const first=nodes[0];
    const fork=nodes.find(n=>M.guard(n)&&nodes.some(other=>other.parentId===n.id));
    if(fork && nodes.some(n=>n.type==='else'||n.type==='elseif'))return condition(fork)===msg('mapUnknown')?msg('mapDecision'):condition(fork);
    if(M.guard(first)){
      const actions=[...new Set(nodes.filter(n=>n.action).map(name))];
      if(actions.length===1)return actions[0];
      return condition(first)===msg('mapUnknown')?msg('mapDecision'):condition(first);
    }
    const here=nodes.filter(n=>n.parentId===first.parentId&&!M.branches(n));
    const labels=[...new Set(here.map(name))];
    return labels.slice(0,2).join(' → ')||name(first);
  }
  function structuralDetails(n,content){
    const fact=map.structure.evidence.get(n.id);
    function links(key,ids){
      const row=el('div','fm-structure',msg(key));
      for(const id of ids)row.append(stepNumber(map.byId.get(id)));
      content.append(row);
    }
    if(fact.sources.length)links('mapInputsFrom',fact.sources);
    if(M.guard(n)&&fact.join!=null)links('mapConvergence',[fact.join]);
    if(fact.cyclic)content.append(el('div','fm-structure',msg('mapCycle')));
    if(fact.scope){
      const code=fact.scope.relaxed?'mapSimilarShape':'mapSameShape';
      content.append(el('div','fm-structure',msg(code,String(fact.scope.hits))));
    }
  }
  // Keep AI summaries tied to their evidence. Split oversized AI groups on
  // local section boundaries without duplicating the title on unrelated steps.
  function displayGroups(){
    if(!semantic)return map.groups;
    const local=new Map(map.groups.flatMap(g=>g.nodes.map(n=>[n,g])));
    return semantic.groups.flatMap(g=>{
      if(g.nodes.length<=8)return [g];
      const parts=[];
      for(const n of g.nodes){
        if(!parts.length||local.get(n)!==local.get(parts.at(-1).nodes[0]))parts.push({nodes:[]});
        const part=parts.at(-1);
        part.nodes.push(n);
        if(n.stepNumber===g.evidence)Object.assign(part,{title:g.title,purpose:g.purpose,evidence:g.evidence});
      }
      return parts;
    });
  }
  function draw(){
    marker.clear();entries.clear();rail.replaceChildren();
    const groups=displayGroups();
    const warnings=new Map();
    for(const issue of report.issues) {
      if(!warnings.has(issue.step))warnings.set(issue.step,[]);
      warnings.get(issue.step).push(issue);
    }
    stats.textContent=msg('mapCompact',[String(map.flow.nodes.length),String(groups.length)])+
      (report.partial?' · '+msg('reviewLimited'):'');
    stats.title=msg('mapStats',[groups.length,map.branches.length,visible.length].map(String));
    summary.textContent=semantic?msg('mapInference',provider())+' · '+semantic.summary:'';
    analysisLabel();
    const table={incident:'Incident',change_request:'Change Request',sc_req_item:'Requested Item'}[map.flow.table];
    const start=el('div','fm-terminal');
    const origin=report.trigger?.screenOnly?
      [report.trigger.step.name||msg('mapOrigin'),msg('mapTriggerUnknown')||msg('reviewGuardUnknown')].join(' · '):
      table&&map.flow.trigger?.created?msg('mapCreated',table):msg('mapOrigin');
    start.append(icon('start'),origin);
    rail.append(start);
    for(const g of groups)rail.append(group(g,warnings));
    const end=el('div','fm-terminal');end.append(icon('end'),msg('mapFinish'));rail.append(end);
    if(at>=0)highlight(false);
    if(selected)markSelected(selected);
  }
  function group(g,warnings){
    const block=el('div','fm-block'),detail=el('details','fm-group'),head=el('summary','fm-head');
    const first=g.nodes[0],last=g.nodes.at(-1);
    const count=g.nodes.reduce((total,n)=>total+(warnings.get(n.card)?.length||0),0);
    const guards=g.nodes.filter(M.guard);
    const actions=new Set(g.nodes.map(n=>n.action));
    const key=['ask_for_approval','send_email','update_record','create_record','look_up_record','log'].find(k=>actions.has(k))
      ||(guards.length?'fork':'action');
    const symbol=el('span','fm-symbol');symbol.append(icon(key));symbol.dataset.kind=key;
    const body=el('span','fm-group-name');
    const range=el('small','fm-range');
    range.append(stepNumber(first));
    if(first!==last)range.append(' – ',stepNumber(last));
    if(first.parentId)range.append(' · '+msg('mapInside'),stepNumber(map.byId.get(first.parentId)));
    body.append(el('b','',g.title||localTitle(g.nodes)),range);
    head.append(symbol,body);
    if(count)head.append(warning(count));
    head.append(icon('chevron'));detail.append(head);block.append(detail);
    if(g.purpose){
      const why=el('details','fm-purpose'),more=el('summary','');
      more.append(icon('spark'),msg('mapInference',provider()),icon('down'));
      why.append(more,el('div','',g.purpose+' · '+msg('mapEvidence',String(g.evidence))));
      detail.append(why);
    }
    // A single top-level decision can be shown at group scale without
    // flattening nested conditions or giving siblings an invented order.
    const preview=guards.length===1&&guards[0].depth===0?fork(guards[0]):null;
    if(preview){
      preview.classList.add('fm-preview');
      block.append(preview);
    }
    for(const n of g.nodes){
      const entry=el('div','fm-entry'),stepRow=el('div','fm-step-row');
      entry.style.setProperty('--depth',String(Math.min(n.depth,4)));
      const open=control('fm-jump','jump',msg('mapJump')+' · #'+n.stepNumber,()=>{pause();jump(n.card);});
      const notes=warnings.get(n.card)||[];
      const info=explain(n),description=semantic?.branches.get(n.stepNumber);
      const content=el('div','fm-more');
      if(info)content.append(el('div','fm-condition',info));
      if(description)content.append(el('div','fm-meaning',description));
      structuralDetails(n,content);
      for(const note of notes){
        const route=visible.includes(note.route)?note.route:visible.find(r=>r.frames.some(f=>f.n===n));
        const reason=msg(note.code)+(note.detail?' · '+note.detail:'');
        const hint=route?button(reason+'  ›',()=>go(route,n)):el('div','',reason);
        hint.className='fm-hint';content.append(hint);
      }
      const step=button('',()=>{
        pause();
        if(!content.childElementCount)return jump(n.card);
        reveal(content.hidden);
      });
      function reveal(on){
        content.hidden=!on;
        if(content.childElementCount)step.setAttribute('aria-expanded',String(on));
      }
      reveal(false);
      step.className='fm-step';
      step.append(el('span','fm-name',name(n)));
      if(notes.length)step.append(warning(notes.length));
      if(content.childElementCount)step.append(icon('chevron'));
      step.title=msg(content.childElementCount?'mapDetails':'mapJump');
      const number=stepNumber(n);
      stepRow.append(number,step);
      if(content.childElementCount){
        open.append(msg('mapJump'));
        content.append(open);
      }else step.append(icon('jump'));
      entry.append(stepRow);
      const arms=[];
      if(M.guard(n)){
        const split=fork(n);
        entry.append(split);arms.push(split);
        if(preview&&n===guards[0])arms.push(preview);
      }
      entry.append(content);detail.append(entry);
      entries.set(n,{entry,detail,arms,reveal,number});
      if(arms.length)updateArms(n);
    }
    return block;
  }
  function pause(){
    marker.clear();clearTimeout(timer);timer=null;label(play,'play',msg('mapPlay'));
  }
  function markSelected(n){
    const active=entries.get(n);
    entries.get(selected)?.number.removeAttribute('aria-current');
    selected=n;
    if(!active)return;
    if(current()?.frames[at]?.n!==n){
      rail.querySelector('[data-play=now]')?.removeAttribute('data-play');
      rail.querySelector('[data-current]')?.removeAttribute('data-current');
      transport.hidden=true;
    }
    active.detail.open=true;
    active.number.setAttribute('aria-current','step');
    return active;
  }
  // Groups can be taller than the viewport. Follow just the title row,
  // allowing for the actual wrapped height of the sticky player.
  function follow(n,focus=false){
    const active=markSelected(n);
    if(!active)return;
    if(focus)active.number.focus({preventScroll:true});
    const pane=root.closest('.fk-review');
    if(!pane?.clientHeight)return;
    const bounds=pane.getBoundingClientRect(),rect=active.number.parentElement.getBoundingClientRect();
    const top=bounds.top+player.offsetHeight+8,bottom=bounds.bottom-8;
    if(rect.top<top || rect.bottom>bottom || focus){
      const center=top+Math.max(0,bottom-top-rect.height)/2;
      pane.scrollBy({top:rect.top-center,behavior:focus||Number(speed.value)>1||
        matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
  }
  function readyToEdit(n,focus=true){
    if(!n)return;
    const ui=root.getRootNode();
    const key=ui.querySelector('[data-tool=field]')?.getAttribute('aria-keyshortcuts')||'F';
    const studio=ui.querySelector('#layout')?.dataset.studioKey||globalThis.flowKeysShortcuts.display('Mod+Enter');
    editHint.textContent=msg('mapEditKeys',['#'+n.stepNumber,key,studio]);
    editHint.hidden=false;
    follow(n,focus);
  }
  function seek(n,open,focus=open||rail.contains(root.getRootNode().activeElement)){
    if(!n)return;
    pause();
    // An off-route selection is still editable. Keep the chosen path and
    // its resume position instead of substituting a different scenario.
    const i=current()?.frames.findIndex(frame=>frame.n===n)??-1;
    if(i>=0){at=i;highlight(false);}
    readyToEdit(n,focus);
    if(open)openStudio(n.card);
  }
  function reset(){
    pause();request?.abort();request=null;semantic=report=map=byCard=selected=null;editHint.hidden=true;
    includeUnknown=false;visible=[];targets=[];fields=[];schemaBox.hidden=true;schemaBox.replaceChildren();pending.disabled=check.disabled=false;
    arms.clear();entries.clear();paths.replaceChildren();rail.replaceChildren();reasons.replaceChildren();reasons.open=false;
    summary.textContent=notice.textContent=line.textContent='';at=-1;root.hidden=heading.hidden=true;analysis.set(false);
  }
  function branchDetail(n,taken){
    const d=n.decision;
    if(!d && n.condition?.length!==1){
      const label=n.condition?.length?condition(n):n.label||msg('mapUnknown');
      return label+' · '+msg(taken?'mapTrue':'mapFalse');
    }
    const from=d?.source?msg('mapSourceStep',String(d.source)):d?.variable?msg('mapFlowVariable'):'';
    return [condition(n,!taken),from,d?.studio?'Studio':''].filter(Boolean).join(' · ');
  }
  function distinguish(route){
    const facts=route.contrast.map(({n,taken})=>{
      if(n.decision || n.condition?.length===1){
        const text=condition(n,!taken);
        if(route.caption.includes(text))return '';
        return text;
      }
      return n.label&&n.label!==name(n)?branchDetail(n,taken):'#'+n.stepNumber+' '+msg(taken?'mapTrue':'mapFalse');
    }).filter(Boolean);
    return [...new Set(facts)].join(' · ');
  }
  // Name only the actions in the chosen trace. A skipped email is never a send.
  // Preserve conditions even when Codex is offline or regrouping the same steps.
  function routePrefix(route){
    if(route.lanes.length)return msg('mapLane',route.lanes.map(n=>'#'+n).join(' → '))+' · ';
    return route.runtime.length&&!route.unknown.length?msg('mapRuntime')+' · ':route.uncertain?msg('mapAssumed')+' · ':'';
  }
  function describeRoutes(){
    const selected=paths.selectedIndex;
    paths.replaceChildren();
    const common=new Set(map.flow.nodes);
    for(const route of visible){
      const visited=new Set(route.frames.map(f=>f.n));
      for(const n of common)if(!visited.has(n))common.delete(n);
    }
    const sharedByEnd=new Map();
    for(const r of map.routes){
      const last=r.frames.at(-1).n,visited=new Set(r.frames.map(f=>f.n));
      if(!sharedByEnd.has(last))sharedByEnd.set(last,visited);
      else for(const n of sharedByEnd.get(last))if(!visited.has(n))sharedByEnd.get(last).delete(n);
    }
    const counts=new Map();
    for(const route of visible){
      const actions=route.frames.map(f=>f.n).filter(n=>n.type==='action');
      const mail=actions.find(n=>n.action==='send_email'&&!common.has(n));
      const names=[];
      for(const {n,taken} of route.frames){
        if(taken===undefined)continue;
        const test=n.condition?.length===1?n.condition[0]:null;
        if(test?.field==='assigned_to' && mail?.recipient==='assigned_to.email' &&
           ((test.op==='=')===test.value)===taken)continue;
        if(n.type==='loop')names.push(msg(taken?'mapOnce':'mapSkip'));
        else if(n.decision)names.push('#'+n.stepNumber+' '+condition(n,!taken));
        else if(test)names.push(condition(n,!taken));
        else names.push((n.condition?.length?condition(n):'#'+n.stepNumber)+' · '+msg(taken?'mapTrue':'mapFalse'));
      }
      const last=route.frames.at(-1)?.n;
      const distinct=actions.filter(n=>!sharedByEnd.get(last).has(n));
      const effect=mail||distinct.at(-1)||actions.findLast(n=>!common.has(n)&&n.action!=='log')||
        actions.findLast(n=>!common.has(n))||actions.at(-1);
      const repeated=effect?.hint && distinct.filter(n=>n.hint===effect.hint);
      const repeatedName=effect?.hint==='wait_for_condition'?msg('mapWait'):effect?.hint==='create_catalog_task'?msg('mapCreateTask'):'';
      const outcome=repeated?.length>1&&repeatedName?repeatedName+' ×'+repeated.length:effect?.recipient==='assigned_to.email'?msg('routeMailAssigned'):
        effect?.recipient==='assignment_group.manager.email'?msg('routeMailManager'):effect?name(effect):'';
      const parts=[...new Set(names)];
      if(outcome)parts.push(outcome);
      if(last?.type==='end')parts.push('#'+last.stepNumber+' '+msg('mapEnd'));
      if(last && M.guard(last) && !actions.length && last.decision)parts.push(msg('mapNoNext'));
      if(!parts.length)parts.push(last?name(last):msg('mapLinear'));
      const contrast=route.contrast.filter(f=>f.n.decision).map(f=>condition(f.n,!f.taken));
      const short=contrast.length&&outcome?[...contrast.slice(0,2),outcome]:parts.length>3?[parts[0],'…',...parts.slice(-2)]:parts;
      const title=semantic?.routes.get(route);
      const prefix=routePrefix(route);
      const caption=title?(contrast.length?contrast.slice(0,2).join(' · '):title.situation)+' → '+title.action:short.join(' → ');
      route.caption=prefix+caption;
      route.description=parts.join(' → ');
      counts.set(route.caption,(counts.get(route.caption)||0)+1);
    }
    for(const r of visible){
      if(counts.get(r.caption)<2)continue;
      const difference=distinguish(r);
      if(difference)r.caption+=' · '+difference;
    }
    counts.clear();
    for(const r of visible)counts.set(r.caption,(counts.get(r.caption)||0)+1);
    for(const [i,r] of visible.entries()){
      if(counts.get(r.caption)>1)r.caption=msg('routeUnique',[r.caption,String(i+1)]);
      if(r.warnings?.length)r.caption='⚠ '+r.caption;
      paths.add(new Option(r.caption,String(i)));
    }
    if(selected>=0 && selected<visible.length)paths.selectedIndex=selected;
  }
  function showRouteName(){
    const route=current(),title=semantic?.routes.get(route);
    const guards=route?.frames.filter(f=>M.guard(f.n))||[];
    reasons.hidden=!guards.length&&!route?.lanes.length;
    reasons.replaceChildren(reasonHead);
    if(route?.lanes.length)reasons.append(el('div','fm-reason',msg('mapTogether')));
    for(const f of guards){
      const row=el('div','fm-reason');
      row.classList.toggle('fm-distinct',route.contrast.includes(f));
      const from=f.writers?.length?msg('mapWriters',f.writers.map(i=>'#'+i).join(', ')):'';
      row.append(stepNumber(f.n),el('span','',[branchDetail(f.n,f.taken),from].filter(Boolean).join(' · ')));
      reasons.append(row);
    }
    if(route?.warnings?.length){
      reasons.hidden=false;
      reasons.append(el('div','fm-reason',msg('mapRouteWarning',route.warnings.map(n=>'#'+n).join(', '))));
    }
    if(route?.runtime.length){
      reasons.hidden=false;
      reasons.append(el('div','fm-reason',msg('mapRuntimeSteps',route.runtime.map(i=>'#'+i).join(', '))));
    }
    if(route?.unknown.length){
      reasons.hidden=false;
      const steps=route.unknown.map(i=>i?'#'+i:msg('mapOrigin')).join(', ');
      reasons.append(el('div','fm-reason',msg('mapUnknownSteps',steps)));
    }
    choice.textContent=route?.caption||'';
    chooser.title=[title&&msg('mapInference',provider())+' · '+msg('mapEvidence',String(title.evidence)),
      route?.description,msg('mapVirtual')].filter(Boolean).join('\n');
    paths.title=chooser.title;
    paths.setAttribute('aria-label',msg('mapScenario')+' · '+msg('mapVirtual'));
  }
  async function bind(data) {
    reset();report=data;map=M.build(data);byCard=new Map(map.flow.nodes.map(n=>[n.card,n]));
    report.issues.push(...M.lint(report,map));
    if(!map.blocks.length)return;
    root.hidden=false;updateAction();ai.disabled=false;
    if(readConditions)({targets,fields}=M.studioTargets(map,report));
    refreshRoutes();
    // Local verification is the only automatic operation. The reader refuses
    // editable or hidden documents and aborts on trusted user interaction.
    if(readConditions)await analyze(true);
  }
  function showSchema(){
    const rows=map.flow.nodes.flatMap(n=>(n.schema||[]).map(c=>({n,c})));
    schemaBox.replaceChildren();schemaBox.hidden=!rows.length;
    if(!rows.length)return;
    const warned=rows.filter(r=>r.c.status==='warning').length;
    const ok=rows.filter(r=>r.c.status==='verified').length;
    schemaBox.dataset.warn=String(!!warned);
    const head=el('summary','',msg('mapSchema',[warned,ok,rows.length-ok-warned].map(String)));
    schemaBox.append(head);
    for(const {n,c} of rows.sort((a,b)=>Number(b.c.missing)-Number(a.c.missing))){
      const row=el('div','fm-structure');
      const key=c.missing?'mapMissingColumn':c.type?'mapFieldVerified':'mapFieldUnknown';
      const meta=c.type?[c.type,c.owner!==c.table?c.owner:''].filter(Boolean).join(' · '):
        c.absent?msg('mapDictionaryEmpty'):'';
      row.append(stepNumber(n),el('span','',[[c.table,c.field].filter(Boolean).join('.'),msg(key),meta].filter(Boolean).join(' · ')));
      schemaBox.append(row);
    }
  }
  function refreshRoutes(){
    issues.hidden=!report.issues.length;
    label(issues,'warning',msg('mapIssues',String(report.issues.length)),msg('mapBadge',String(report.issues.length)));
    showSchema();
    pause();
    const checked=map.routes.filter(r=>!r.uncertain),count=map.routes.length-checked.length;
    visible=includeUnknown?map.routes:checked;
    total.textContent=msg('mapChecked',String(checked.length));
    if(map.bounds.bounded)total.textContent+=' · '+msg('mapSampleOnly');
    if(map.flow.nodes.some(n=>n.type==='loop'))total.textContent+=' · '+msg('mapOnce');
    if(!map.routes.length && map.bounds.repeat.length)
      total.textContent=msg('mapRepeatAt',map.bounds.repeat.map(i=>'#'+i).join(', '));
    filter.title=msg('mapScope')+(map.bounds.bounded?' '+msg('mapBounded'):'');
    if(map.bounds.repeat.length)filter.title+=' '+msg('mapRepeatAt',map.bounds.repeat.map(i=>'#'+i).join(', '));
    pending.hidden=!count;
    const runtimeOnly=map.routes.every(r=>!r.uncertain||!r.unknown.length);
    pending.textContent=msg(runtimeOnly?(includeUnknown?'mapHideRuntime':'mapShowRuntime'):
      (includeUnknown?'mapHideUnknown':'mapShowUnknown'),String(count));
    pending.setAttribute('aria-pressed',String(includeUnknown));
    check.hidden=!targets.length;
    paths.replaceChildren();
    describeRoutes();
    if((visible[0]?.frames.length===1 && visible[0].frames[0].taken===false && visible.length>1) ||
       visible[0]?.frames.at(-1).n.type==='end' && visible.every(r=>r.uncertain)){
      for(const [i,r] of visible.entries()){
        if(!r.truncated && r.frames.length>current().frames.length)paths.selectedIndex=i;
      }
    }
    player.hidden=!visible.length;
    restart();draw();
  }
  function restart(){
    pause();at=-1;indexArms();
    markSelected(null);editHint.hidden=true;
    rail.lastElementChild?.removeAttribute('data-finished');
    showRouteName();
    transport.hidden=true;progress.style.width='0%';
    line.textContent=msg('mapVirtual');position.textContent='0 / '+(current()?.frames.length||0);
    prev.disabled=true;next.disabled=false;
    for(const [n,{entry,detail}] of entries){
      if(M.guard(n))updateArms(n);
      entry.removeAttribute('data-play');detail.removeAttribute('data-current');
    }
  }
  function highlight(scroll=true,previousIndex=-1,editing=false){
    const route=current(),frame=route?.frames[at];
    if(!frame)return;
    const {n,taken}=frame;
    const active=entries.get(n);
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.lastElementChild.removeAttribute('data-finished');
    const indexes=new Map(route.frames.map((f,i)=>[f.n,i]));
    for(const [node,{entry,detail}] of entries){
      const i=indexes.get(node);
      if(M.guard(node))updateArms(node,i<=at?route.frames[i]:null);
      entry.dataset.play=i===undefined?'skip':i===at?'now':i<at?'done':'later';
      detail.toggleAttribute('data-current',active.detail===detail);
    }
    active.detail.open=true;
    transport.hidden=false;
    progress.style.width=(at+1)*100/route.frames.length+'%';
    position.textContent=(at+1)+' / '+route.frames.length;
    prev.disabled=at===0;next.disabled=at===route.frames.length-1;
    const simple=M.guard(n)&&(n.decision||n.condition?.length===1);
    const decision=taken===undefined||simple?'':n.type==='loop'?msg(taken?'mapOnce':'mapSkip'):msg(taken?'mapTrue':'mapFalse');
    const description=next.disabled&&route.truncated?msg('mapPlaybackStopped')||msg('reviewControlUnknown'):
      condition(n,simple&&!taken)||name(n);
    line.replaceChildren(routePrefix(route)||msg('routeEffect')+' · ',stepNumber(n),
      ' · '+[description,decision].filter(Boolean).join(' · '));
    const source=previousIndex<0?(at===0?rail.firstElementChild:null):
      entries.get(route.frames[previousIndex].n).detail.parentElement;
    marker.move(source,active.detail.parentElement,active.arms,scroll&&!reduced?Number(speed.value):0);
    // Only follow playback and explicit navigation, never a redraw after grouping.
    if(scroll){
      if(editing)readyToEdit(n);else follow(n);
      openStudio(n.card);
    }
  }
  function step(delta){
    pause();
    const before=at;
    at=Math.min(current().frames.length-1,Math.max(0,at+delta));highlight(true,before,true);
  }
  function go(route,n){
    if(!visible.includes(route))return;
    paths.selectedIndex=visible.indexOf(route);restart();
    at=route.frames.findIndex(f=>f.n===n);highlight(true,-1,true);
  }
  function tick(){
    if(!root.getClientRects().length||document.hidden||!current())return pause();
    if(next.disabled){
      pause();
      const last=entries.get(current().frames[at].n),end=rail.lastElementChild;
      last.entry.dataset.play='done';
      markSelected(null);
      last.detail.removeAttribute('data-current');
      end.setAttribute('data-finished','');
      marker.move(last.detail.parentElement,end,[],matchMedia('(prefers-reduced-motion: reduce)').matches?0:Number(speed.value));
      end.scrollIntoView({block:'nearest'});
      return;
    }
    editHint.hidden=true;
    at++;highlight(true,at-1);
    if(next.disabled&&current().truncated){pause();readyToEdit(selected,false);return;}
    label(play,'pause',msg('mapPause'));
    timer=setTimeout(tick,1500/Number(speed.value));
  }
  function toggle(){
    if(timer){pause();readyToEdit(selected);return;}
    if(at===current().frames.length-1)restart();
    tick();
  }
  root.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.altKey||e.shiftKey||
       e.target.closest('input,select,textarea,[contenteditable]'))return;
    const number=e.target.closest('.fm-num')||e.target.closest('.fm-step-row')?.querySelector('.fm-num');
    const here=byCard?.get(number?.dataset.studioStep);
    if(map && globalThis.flowKeysShortcuts.isStepMove(e)){
      const nodes=map.flow.nodes,index=nodes.indexOf(here||selected);
      e.preventDefault();
      seek(nodes[index<0?0:index+(e.key==='ArrowDown'?1:-1)],true);
      return;
    }
    if(!current()||e.metaKey||e.ctrlKey||!here||here!==selected||e.target!==entries.get(here)?.number)return;
    if(e.key===' '){
      e.preventDefault();
      if(!e.repeat){play.focus({preventScroll:true});toggle();}
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const forward=e.key==='ArrowDown';
      if(!(forward?next:prev).disabled)step(forward?1:-1);
    }
  });
  paths.onchange=restart;
  speed.onchange=()=>{if(timer){clearTimeout(timer);timer=setTimeout(tick,1500/Number(speed.value));}};
  function updateAction(){
    analysisLabel();
    privacy.textContent=msg('mapDestination',provider());
    if(request)return;
    ai.textContent=msg(codex && !codex.ready ? codex.available?'agentConnect':'aiConnect':'mapAsk');
  }
  let session=codex?.session;
  codex?.addEventListener('change',()=>{
    if(session!==codex.session){
      session=codex.session;
      // A provider switch invalidates AI output, never a local Studio read.
      if(request && !ai.disabled){
        request.abort();request=null;pending.disabled=check.disabled=false;
        notice.textContent='';
      }
      if(semantic){semantic=null;pause();refreshRoutes();}
    }
    updateAction();
  });
  async function analyze(local=false){
    if(!local && !request && codex && !codex.ready)return codex.connect();
    if(request){
      request.abort();request=null;updateAction();notice.textContent='';pending.disabled=check.disabled=false;return;
    }
    const active=request=new AbortController();
    if(local)ai.disabled=true;
    pending.disabled=check.disabled=true;
    ai.textContent=msg('goalAiStop');
    try{
      if(local){
        pause();globalThis.flokyLoading.show(notice,msg('mapReading'));
        const context=map.flow.nodes.map(n=>({id:n.id,number:n.stepNumber}));
        const result=await readConditions(targets,active.signal,context,fields);
        if(active!==request)return;
        const {facts,checks=[]}=Array.isArray(result)?{facts:result}:result;
        if(facts.length)M.applyConditions(map,facts);
        M.applySchema(map,report,checks);
        semantic=null;
        includeUnknown=map.routes.some(r=>r.uncertain&&!r.unknown.length);
        const complete=targets.every(t=>t.predicate||facts.some(f=>f.id===t.id&&(f.expression||f.writes)));
        if(complete)targets=[];
        notice.textContent=complete?'':msg('mapReadFailed');
        refreshRoutes();
        return;
      }
      globalThis.flokyLoading.show(notice,msg('mapWorking',provider()));
      const input={...map,routes:map.routes};
      const raw=await interpretGoal(M.project(input,chrome.i18n.getUILanguage().split('-')[0]),active.signal,'map');
      if(active!==request)return;
      semantic=C.parseMap(raw,input);
      const focus=ai.matches(':focus');
      pause();describeRoutes();showRouteName();draw();analysis.set(false);notice.textContent='';
      if(focus)analysis.toggle.focus({preventScroll:true});
    }catch(e){
      if(active===request){
        const known=['mapConnect','goalAiUpdate','goalAiBusy','verifyBudget'].includes(e.message) ||
          globalThis.flokyProvider?.errorCode(e)===e.message;
        notice.textContent=msg(local?'mapReadFailed':known?e.message:'mapFailed');
      }
    }finally{
      if(active===request){request=null;ai.disabled=false;pending.disabled=check.disabled=false;updateAction();}
    }
  }
  function compare(baseline){
    delta.textContent='';
    if(!baseline||baseline===report)return;
    const {added,removed}=M.changes(baseline,report);
    delta.textContent=msg('mapDelta',[String(added),String(removed)]);
  }
  function dismiss(target){
    if(!aiBox.hidden){analysis.set(false);analysis.toggle.focus();return true;}
    const opened=target.closest('.fm-entry')?.querySelector('.fm-step[aria-expanded=true]');
    if(opened){opened.click();opened.focus();return true;}
    return false;
  }
  return {root,heading,bind,reset,pause,focusTarget:analysis.toggle,compare,dismiss,
    followStudio(id,focus){seek(byCard?.get(id),false,focus);},
    showIssue(issue){
    const n=byCard?.get(issue.step);
    const route=visible.includes(issue.route)?issue.route:visible.find(r=>r.frames.some(f=>f.n===n));
    if(route&&n){
      entries.get(n).reveal(true);
      go(route,n);
    }
  }};
};
