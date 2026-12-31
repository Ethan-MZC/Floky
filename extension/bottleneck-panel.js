// The panel owns a single short-lived result. Navigation drops it and cancels work.
globalThis.flokyBottleneckPanel=(ui,content,tabId,refreshToolbar)=>{
  const ko=document.documentElement.lang.startsWith('ko'),t=(k,e)=>ko?k:e;
  const icon=globalThis.flokyLucide,model=globalThis.flokyBottleneckModel;
  const el=(tag,cls='',text)=>{
    const e=document.createElement(tag);e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  };
  const button=(cls,label,fn)=>{
    const b=el('button',cls,label);b.type='button';b.onclick=fn;return b;
  };
  const nav=button('',null,()=>page.hidden?open():close());
  nav.id='fk-bottleneck';nav.disabled=true;
  const integrated=globalThis.flokySecurityConfig;
  if(integrated)nav.hidden=true;
  nav.append(icon('chart-no-axes-column'));
  nav.title=t('병목 분석 · admin 전용','Bottleneck · admin only');
  nav.setAttribute('aria-label',nav.title);
  nav.setAttribute('aria-controls','fk-bottleneck-panel');
  nav.setAttribute('aria-pressed','false');
  const bar=ui.querySelector('header');
  bar.insertBefore(nav,ui.getElementById('off'));
  const page=el('div','bn'),head=el('div','bn-head'),title=el('h2','','Bottleneck');
  page.id='fk-bottleneck-panel';page.hidden=true;
  page.setAttribute('role','region');page.setAttribute('aria-label',nav.title);
  const x=button('bn-icon',null,()=>{close();nav.focus();});
  x.title=t('분석 닫기','Close analysis');x.setAttribute('aria-label',x.title);x.append(icon('x'));
  head.append(title,el('span','bn-read',t('admin 전용 · 읽기 전용','Admin only · Read only')),x);
  const form=el('form','bn-search'),input=el('input'),go=el('button','bn-primary');
  const label=el('label','bn-label',t('조회 범위','Scope')),flowName=el('span','bn-scope');
  input.id='bn-reference';input.type='text';input.autocomplete='off';input.spellcheck=false;
  input.placeholder=t('REQ · RITM · SCTASK 번호','REQ · RITM · SCTASK number');input.maxLength=48;
  input.setAttribute('aria-label',input.placeholder);label.htmlFor=input.id;
  go.type='submit';go.append(icon('search'),el('span','',t('분석','Analyze')));
  const line=el('div','bn-line');line.append(input,go);
  const source=el('div','bn-source');
  source.append(label,flowName);
  const stats=globalThis.flokyStepBottlenecks;
  function select(label,choices,start){
    const box=el('label','bn-option',label),field=el('select');
    field.setAttribute('aria-label',label);
    for(const [key,text] of choices)field.add(new Option(text,key));
    field.value=String(start);box.append(field);return {box,field};
  }
  const range=select(t('요청·실행 생성일','Created'),[[7,t('7일','7 days')],[30,t('30일','30 days')],
    [90,t('90일','90 days')],[0,t('전체 기간','All time')]],30);
  const threshold=select(t('지연 기준','Delay'),[[5,t('5분','5 min')],[60,t('1시간','1 hour')],
    [1440,t('24시간','24 hours')],[10080,t('7일','7 days')]],1440);
  const opts=el('div','bn-options');opts.append(range.box,threshold.box);
  const settings=el('details','bn-codes'),caption=el('summary'),fields=[];
  const defaults=model.catalogStates();
  const standard=t('카탈로그 상태 코드','Catalog state codes');
  settings.append(caption,el('div','bn-caption',t('현재 Flow에서만 사용해요. 기타 종료 코드는 쉼표로 구분하세요.',
    'Applies to this flow only. Separate other closed states with commas.')));
  for(const [kind,label] of [['item','RITM'],['task','SCTASK']]){
    const row=el('div','bn-code-row');
    row.append(el('b','',label));
    for(const [key,name] of [['done',t('완료','Complete')],['other',t('기타 종료','Other closed')],['hold',t('보류','On hold')]]){
      const box=el('label','',name),control=el('input');
      control.autocomplete='off';control.spellcheck=false;control.maxLength=key==='other'?409:40;
      control.setAttribute('aria-label',label+' '+name);
      control.value=defaults[kind][key];
      control.oninput=()=>{home();stateCaption();};
      fields.push({kind,key,control});box.append(control);row.append(box);
    }
    settings.append(row);
  }
  function stateCaption(){
    const changed=fields.some(({kind,key,control})=>control.value!==defaults[kind][key]);
    caption.textContent=standard+(changed?t(' · 사용자 설정',' · Custom'):'');
  }
  function restoreStates(){
    for(const {kind,key,control} of fields)control.value=defaults[kind][key];
    stateCaption();
  }
  function readStates(){
    const profile={item:{},task:{}};
    for(const {kind,key,control} of fields)profile[kind][key]=control.value.trim();
    return model.catalogStates(profile);
  }
  stateCaption();
  settings.append(button('bn-code-reset',t('기본값 복원','Restore defaults'),()=>{restoreStates();home();}));
  form.append(source,line,opts,settings);
  const legend=el('div','bn-legend');legend.hidden=true;content.before(legend);
  let overview=null,target=null,selection="",sessionKey,steps=[],structure=[],overlay=false,pick=null,affected=new Map(),origins=new Map();
  const sources={step:t('실행','Execution'),task:t('연결 Task','Linked task'),hint:t('Task 추정','Task hint'),
    mixed:t('Task 추정 포함','Task incl. hints'),approval:t('승인 추정','Approval hint')};
  const reasons={slow:t('지연','Slow'),slowTask:t('처리 지연','Long duration'),agedTask:t('장기 미종료','Long open'),
    waiting:t('대기 중','Waiting'),error:t('실행 오류','Error'),rejected:t('반려','Rejected')};
  const since=()=>Number(threshold.field.value)*60000;
  range.field.onchange=()=>home();
  threshold.field.onchange=()=>{if(overview)home();else if(sample){pick=null;render();}};

  const info=el('div','bn-status'),result=el('div','bn-results');
  info.setAttribute('role','status');
  const checking=el('div','bn-status',t('ServiceNow admin 권한 확인 중…','Checking ServiceNow admin access…'));
  checking.hidden=true;checking.setAttribute('role','status');
  page.append(head,checking,form,info,result);content.before(page);
  let context=null,job=null,filter='open',selectedGroup=null,report=null,sample=null;
  const labels={
    issues:t('주의 요청','Flagged'),open:t('미종료','Open'),residual:t('완료 후 잔여','Residual'),free:t('개인 미배정','Unassigned'),
    approval:t('승인 대기','Approval'),aged:t('7일 이상','7+ days'),breached:t('SLA 위반','SLA breached'),
    imminent:t('SLA 24시간 이내','SLA within 24h'),soon:t('기한 24시간 이내','Due in 24h'),
    late:t('기한 초과','Past due'),bounce:t('그룹 복귀','Returned'),reopened:t('재오픈','Reopened'),
    hold:t('보류','Pending'),incomplete:t('일부 미확인','Partial'),unknown:t('미확인','Unknown'),
    done:t('완료','Complete'),cancelled:t('미완료·건너뜀','Incomplete / skipped'),
    all:t('전체','All'),history:t('인계 이력','Handoffs'),held:t('보류 이력','Hold history'),
    rejected:t('반려 이력','Rejection history'),doneItems:t('종료된 요청','Closed items')
  };
  Object.assign(labels,reasons,{ungrouped:t('그룹 미지정','No group')});
  const clock=ms=>ms==null?'—':new Date(ms).toLocaleString(ko?'ko-KR':'en-GB',{hour12:false});
  const elapsed=ms=>{
    if(ms==null)return '—';
    if(ms>0&&ms<1000)return ms+' ms';
    const v=Math.floor(ms/1000),d=Math.floor(v/86400),h=Math.floor(v/3600)%24,m=Math.floor(v/60)%60,s=v%60;
    const part=(n,k,e)=>n+t(k,e);
    return d?part(d,'일','d')+' '+part(h,'시간','h'):h?part(h,'시간','h')+' '+part(m,'분','m'):
      m?part(m,'분','m')+' '+part(s,'초','s'):part(s,'초','s');
  };
  const groupLabel=name=>name===''?t('그룹 미지정','No group'):name==='?'||!name?t('그룹 미확인','Unknown group'):name;
  const reviewNote=el('div','bn-handoff');reviewNote.hidden=true;content.before(reviewNote);
  let history=null,historyTab='links',historyStep=null;
  let dependencies=[];
  const insights=globalThis.flokyBottleneckInsights({t,el,button,elapsed,diagram:()=>ui.getElementById('diagram').click()});
  function evidence(data){
    const {group,rows}=insights.view(data);
    dependencies=rows;
    return group;
  }
  function verify(label,advice){
    const line=el('div','bn-suggestion'),go=button('bn-verify',t('Verify 열기','Open Verify'),()=>{
      const review=ui.getElementById('fk-flow-review');
      if(!review||review.disabled){info.append(el('div','bn-warn',t('지금은 Verify를 열 수 없어요.','Verify is unavailable.')));return;}
      overlay=false;clearMarks();reveal();
      const back=button('bn-back',t('← 병목 분석','← Bottleneck'),open);
      reviewNote.replaceChildren(back,el('b','',label),el('span','',advice));
      reviewNote.hidden=false;
      if(!content.querySelector('.fk-review:not([hidden])'))review.click();
    });
    line.append(el('b','',label),el('span','',advice),go);return line;
  }
  const openLink=(table,key,label)=>{
    const a=el('a','bn-link',label);
    if(/^[a-z][a-z0-9_]{1,79}$/.test(table)&&/^[a-f0-9]{32}$/.test(key)){
      a.href=new URL('/'+table+'.do?sys_id='+key,context.url).href;
      a.target='_blank';a.rel='noopener noreferrer';a.append(icon('external-link'));
    }
    return a;
  };
  const patterns=globalThis.flokyPatterns({t,el,button,openLink,since,elapsed,targetFor,groupLabel});
  const explorer=globalThis.flokyBottleneckExplorer({t,el,button,metric,clock,elapsed,labels,stats,verify,openLink,
    diagram:()=>button('bn-map',t('Diagram에 표시','Show on diagram'),()=>ui.getElementById('diagram').click()),
    load:(mode,version)=>load(mode,null,null,version),back:showOverview});
  function historyButton(){
    const b=button('bn-history',t('실행·버전 분석','Runs & versions'),()=>load('history'));
    b.append(icon('chevron-down'));return b;
  }
  function paintHistory(tab=historyTab,key=null){
    historyTab=tab;historyStep=key;
    const h=history;
    info.replaceChildren(el('b','',h.table+' · GET '+h.calls+' · '+h.seconds.toFixed(2)+'s'),
      el('div','bn-clock',clock(h.until)));
    if(h.notices.length)info.append(el('div','bn-warn',t('일부 근거 미확인 · ','Incomplete · ')+h.notices.join(', ')));
    steps=explorer.paint(result,h,since(),tab,paintHistory,key);
    const saved=overview.summary.design;
    const design=h.steps?h:saved?.version&&saved.version===h.latest&&saved.updated===h.updated?saved:null;
    result.firstElementChild.after(evidence({history:h,design,notices:h.notices}));
    if(steps.some(s=>s.buckets.length))result.firstElementChild.after(patterns.details(
      h.records.map(item=>({item,children:[]})),steps,h.table,t('실행 상세 조회분','Inspected runs')));
    page.scrollTop=0;
  }
  function acceptHistory(data,mode,options){
    if(mode==='measure'){
      if(history.steps&&JSON.stringify(history.steps)!==JSON.stringify(data.steps))throw Error('stale');
      const selected=options.measure.ids;
      if(data.facts.some(f=>!selected.includes(f.context)))throw Error('stale');
      const next={...history,steps:data.steps,checked:[...(history.checked||[]),...selected],
        facts:[...(history.facts||[]),...data.facts]};
      stats.measuredSteps(next,since());history=next;
    }else if(mode==='nextHistory'){
      const next=data.history;
      if(['table','total','size','version','latest','updated','until'].some(k=>next[k]!==history[k])||
          JSON.stringify(next.groups)!==JSON.stringify(history.groups))throw Error('stale');
      const sources=new Map(history.records.map(r=>[r.id,r]));
      for(const r of next.records){
        if(sources.has(r.id)&&JSON.stringify(sources.get(r.id))!==JSON.stringify(r))throw Error('stale');
        sources.set(r.id,r);
      }
      const merged={...history,runs:[...history.runs,...next.runs],records:[...sources.values()],cursor:next.cursor};
      stats.summarize(merged,since());history=merged;
    }else{
      stats.summarize(data.history,since());
      historyTab=options.history.version?'versions':'links';historyStep=null;
      history={...data.history,calls:0,notices:[]};
    }
    history.calls+=data.calls;history.seconds=(history.seconds||0)+Number(data.seconds);
    history.notices=[...new Set([...history.notices,...data.notices])];
    paintHistory(historyTab,historyStep);
  }
  function scope(){
    range.field.disabled=!!input.value.trim();
    flowName.textContent=input.value.trim()?t('직접 조회','Direct lookup'):context?.title||t('현재 Flow','Current flow');
    flowName.title=flowName.textContent;
  }
  function reset(){
    const old=job;job=null;
    if(old)chrome.scripting.executeScript({target:{tabId,documentIds:[old.doc]},world:'MAIN',
      func:key=>window.dispatchEvent(new Event(key)),args:[old.key]}).catch(()=>{});
    history=null;historyTab='links';historyStep=null;dependencies=[];reviewNote.hidden=true;reviewNote.replaceChildren();
    overview=target=sample=report=pick=sessionKey=null;steps=[];overlay=false;origins.clear();affected.clear();clearMarks();busy(false);
    info.replaceChildren();result.replaceChildren();
    checking.hidden=true;info.hidden=result.hidden=false;
    go.disabled=input.disabled=false;
    filter='open';selectedGroup=null;page.removeAttribute('aria-busy');
  }
  function home(){
    reset();scope();
    const box=el('div','bn-start');
    box.append(icon('chart-no-axes-column'),el('h3','',t('이 Flow에서 어디가 지연될까?','Where does this flow slow down?')),
      el('p','',t('번호를 비우면 선택 기간 전체의 요청·작업·실행을 먼저 집계해요. 숫자를 누르면 해당 조건의 상세만 조회해요.',
        'Leave the field blank for period totals. Select a count to inspect only matching records.')),
      el('small','bn-caption',t('Aggregate API · 상세 조회는 한 번에 최대 25건',
        'Aggregate API · up to 25 matches per drill-down')),
      el('p','',t('번호 또는 RITM·SCTASK sys_id로 조회하면 기간 제한 없이 해당 요청을 확인해요.',
        'Enter a number or RITM / SCTASK sys_id to check a specific request regardless of date.')));
    if(/^https:\/\/dev\d+\.service-now\.com\//.test(context.url))
      box.append(el('small','bn-note',t('PDI에서는 FLKBN으로 시작하는 테스트 배치 코드도 입력할 수 있어요.',
        'On a PDI you can also enter a test batch code starting with FLKBN.')));
    if(!input.value.trim())box.append(samplesButton());
    result.append(box);
  }
  function clearMarks(){
    legend.hidden=true;
    for(const b of content.querySelectorAll('.bn-badge'))b.remove();
  }
  function sync(nodes,show){
    if(nodes!==undefined)structure=Array.isArray(nodes)?nodes:[];
    if(!overlay)return;
    if(!show||!page.hidden||content.querySelector('.fk-review:not([hidden])')){
      clearMarks();return;
    }
    const byKey=new Map(dependencies.map(d=>[d.key,d]));
    const visible=[...steps,...dependencies.filter(d=>!steps.some(s=>s.key===d.key))];
    const matches=stats.match(visible,structure);
    let linked=0;
    const used=new Set();
    for(const {node,step} of matches){
      const target=ui.getElementById(node.id),box=target?.closest('.fk-card-box');
      if(!box)continue;
      linked++;
      const b=step.primary,d=byKey.get(step.key);
      const label=[d&&insights.label(d),b&&sources[b.kind]+' '+b.hits+'/'+b.n].filter(Boolean).join(' · ')||t('미측정','No data');
      let tag=box.querySelector(':scope > .bn-badge');
      if(!tag){tag=button('bn-badge');box.append(tag);}
      used.add(tag);
      tag.disabled=!b&&!d;
      tag.dataset.wait=d?.status||'';
      if(tag.textContent!==label)tag.textContent=label;
      tag.dataset.tone=tone(b);
      tag.dataset.heat=!b?.hits?'none':b.rate>=.5?'high':b.rate>=.2?'mid':'low';
      tag.dataset.estimate=String(estimated(b));
      tag.title='Step '+(node.number||step.order)+' · '+label+(b?' · '+Math.round(100*b.rate)+'%':'');
      tag.onclick=async e=>{e.stopPropagation();if(!await open())return;
        if(!b&&d){
          const box=result.querySelector('.bn-waits');
          if(box){
            box.open=true;
            const row=Array.from(box.querySelectorAll('.bn-wait-row')).find(r=>r.dataset.step===d.key);
            row?.focus();row?.scrollIntoView({block:'center'});
          }
          return;
        }
        if(history){paintHistory('steps',step.key);return;}
        if(overview&&!sample){
          const kind=step.agedTasks?'agedTasks':step.slowTasks?'slowTasks':'tasks';
          targetFor(kind,{step:step.key},'Step '+step.order);
        }else drill(step,b);};
    }
    for(const b of content.querySelectorAll('.bn-badge'))if(!used.has(b))b.remove();
    legend.hidden=false;
    const label=linked?(!steps.length?t('현재 설계','Design'):overview&&!sample&&!history?t('장기 / Task','Long / tasks'):t('현재 목록 · 주의 / 관측','Loaded · flagged / seen'))+' · '+threshold.field.selectedOptions[0].text+' · '+linked+'/'+visible.length+' Step':
      t('화면과 일치하는 Step ID 없음','No matching Step IDs');
    if(legend.dataset.label!==label){
      legend.dataset.label=label;
      legend.replaceChildren(button('bn-back',t('← 병목 분석','← Bottleneck'),open),
        el('span','',label),button('bn-hide',t('표시 끄기','Clear'),close));
    }
  }
  const estimated=b=>['hint','mixed','approval'].includes(b?.kind);
  function tone(b){
    if(!b)return 'none';
    if(!b.hits)return 'quiet';
    return b.kind==='step'?'hot':b.kind==='task'?'task':'hint';
  }
  function drill(step,b){
    pick={key:step.key,kind:b.kind};
    filter='all';selectedGroup=null;
    render();
    const target=result.querySelector('.bn-clear:not([hidden])');
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
  }
  function reveal(){
    page.hidden=true;content.hidden=false;nav.setAttribute('aria-pressed','false');
    ui.host.removeAttribute('data-bottleneck');refreshToolbar();
  }
  async function read(turn,key,options){
    const [reply]=await chrome.scripting.executeScript({target:{tabId,documentIds:[turn.doc]},world:'MAIN',
      func:readBottleneck,args:[turn.url,key,turn.key,options]});
    return reply?.result;
  }
  // In the combined panel the admin tool stays hidden until the same server
  // check used by open() succeeds. A Security Check reviewer is not an admin.
  let accessTimer,probe;
  function hideAdmin(){
    clearTimeout(accessTimer);probe=null;
    nav.disabled=nav.hidden=true;
    close();
  }
  async function checkAdmin(){
    if(!context||document.hidden||
       !integrated.instances?.some(i=>context.url.startsWith(i.origin+'/')))return;
    const turn=probe={...context,key:sessionKey||crypto.randomUUID()};
    const access=await read(turn,'',{accessOnly:true,binding:sample?.binding??overview?.binding}).catch(()=>null);
    if(probe!==turn)return;
    if(access?.admin===true)nav.disabled=nav.hidden=false;
    else hideAdmin();
    accessTimer=setTimeout(checkAdmin,15000);
  }
  if(integrated){
    document.addEventListener('visibilitychange',()=>{hideAdmin();void checkAdmin();});
    window.addEventListener('pagehide',hideAdmin);
  }
  function lock(reason){
    if(integrated){
      hideAdmin();
      accessTimer=setTimeout(checkAdmin,15000);
      return;
    }
    job=null;reset();input.value='';form.hidden=true;
    info.replaceChildren(el('div','bn-warn',messages[reason]||messages.session));
    result.append(button('bn-retry',t('권한 다시 확인','Check access again'),open));
  }
  async function open(){
    if(!context||nav.disabled||job)return false;
    reviewNote.hidden=true;
    overlay=false;clearMarks();
    ui.host.setAttribute('data-bottleneck','');
    page.hidden=false;content.hidden=true;nav.setAttribute('aria-pressed','true');refreshToolbar();
    const turn=job={...context,key:sessionKey||crypto.randomUUID()};
    form.hidden=info.hidden=result.hidden=true;checking.hidden=false;busy(true);
    const access=await read(turn,'',{accessOnly:true,binding:sample?.binding??overview?.binding}).catch(()=>null);
    if(job!==turn)return false;
    if(access?.admin!==true){lock(accessError(access));return false;}
    job=null;busy(false);checking.hidden=true;form.hidden=info.hidden=result.hidden=false;
    if(!report&&!overview)home();
    input.focus({preventScroll:true});
    return true;
  }
  function close(){
    if(page.hidden&&!overlay&&!history&&!sample&&!overview&&reviewNote.hidden)return;
    reset();input.value='';reveal();
  }
  function bind(doc,url,title){
    if(context?.url===url&&context?.doc===doc&&context?.title===title)return;
    if(integrated)hideAdmin();else close();
    structure=[];restoreStates();settings.open=false;
    context=doc&&url?{doc,url,title}:null;
    if(integrated)void checkAdmin();else nav.disabled=!context;
  }
  bar.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b||b===nav)return;
    if(!reviewNote.hidden&&b.id!=='fk-flow-review')reviewNote.hidden=true;
    if(page.hidden){if(overlay)close();return;}
    const map=content.querySelector('#fk-diagram:not([hidden])');
    const same=map&&b.id===(map.querySelector('.fk-review:not([hidden])')?'fk-flow-review':'diagram');
    if(!job&&b.id==='diagram'&&(steps.length||dependencies.length)){
      reveal();overlay=true;
      if(same)sync(undefined,true);
    }else close();
    if(same)e.stopImmediatePropagation();
  },true);
  page.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing){
      e.preventDefault();e.stopPropagation();
      if(job&&!form.hidden){home();input.focus();}else{close();nav.focus();}
    }
  });
  input.oninput=()=>{if(!job)home();};
  const navigation=(table,key,label)=>{
    const a=el('a','bn-link',label);
    if(/^[a-f0-9]{32}$/.test(key)&&/^((REQ|RITM|SCTASK)\d+)$/.test(label)){
      a.href=new URL('/'+table+'.do?sys_id='+key,context.url).href;
      a.target='_blank';a.rel='noopener noreferrer';
      a.title=t('ServiceNow 원본 열기','Open in ServiceNow');a.append(icon('external-link'));
    }
    return a;
  };
  function chip(key){return el('span','bn-chip bn-'+key,labels[key]);}
  function metric(label,value){
    const row=el('div','bn-pair');row.append(el('span','',label),el('b','',value));return row;
  }
  function timeline(row,task){
    const box=el('div','bn-timeline');
    if(task){
      const line=el('div','bn-title');
      const state=row.onHold?'hold':row.state;
      line.append(navigation('sc_task',row.id,row.number),chip(state));
      if(row.reopened)line.append(chip('reopened'));
      box.append(line,el('div','bn-team',groupLabel(row.groupEmpty?'':row.group)+' · '+
        (row.assigned==null?labels.unknown:row.assigned?t('개인 배정됨','Assigned'):labels.free)));
    }
    box.append(metric(row.active?t('생성 후 경과','Age'):t('처리 경과','Elapsed'),elapsed(row.active?row.age:row.elapsed)));
    if(row.due!=null)box.append(metric(t('업무 기한','Due'),clock(row.due)));
    if(row.pending)box.append(metric(labels.approval,elapsed(row.waitAge)));
    if(row.waits.length && (!row.pending||row.waits.length>1))
      box.append(metric(t('승인 대기 구간','Approval intervals'),row.waits.map(elapsed).join(' · ')));
    if(row.rejected)box.append(metric(t('반려','Rejections'),row.rejected));
    if(row.reopenedAge!=null)box.append(metric(t('재오픈 후 경과','Since reopening'),elapsed(row.reopenedAge)));
    if(row.measured||row.paused)box.append(metric(t('SLA 위반 / 판정 가능 · 일시 정지','Breached / assessed · paused'),
      row.breaches+' / '+row.measured+' · '+row.paused));
    if(row.imminent)box.append(chip('imminent'));
    patterns.sla(box,row);
    if(row.hold!=null)box.append(metric(t('보류 경과','Time on hold'),elapsed(row.hold)));
    if(row.firstAssignment!=null)box.append(metric(t('첫 배정까지','First assignment'),elapsed(row.firstAssignment)));
    if(row.active&&row.assigned===false)box.append(metric(t('현 미배정 경과','Current unassigned'),elapsed(row.unassignedAge)));
    if(row.groupAge!=null)box.append(metric(t('현재 그룹 경과','Current group age'),elapsed(row.groupAge)));
    if(row.handoffs.length){
      box.append(metric(t('인계 / 복귀','Transfers / returns'),row.handoffs.length+' / '+row.returns));
      for(const h of row.handoffs)box.append(el('div','bn-path',groupLabel(h.from)+' → '+groupLabel(h.to)));
    }
    for(const p of row.periods){
      if(!p.current)box.append(metric(groupLabel(p.group),elapsed(p.ms)));
      if(p.unassigned!=null)box.append(metric(groupLabel(p.group)+' · '+labels.free,elapsed(p.unassigned)));
    }
    if(row.gap)box.append(el('small','bn-warn',t('변경 이력이 이어지지 않아요.','Incomplete history.')));
    return box;
  }
  function refreshFindings(){
    steps=stats.aggregate(report,sample.links,since());
    affected=new Map();origins=new Map();
    for(const [field,label] of [['confirmed',t('실행 연결','Run linked')],['catalogOnly',t('품목 기준','By item')],
      ['uncertain',t('실행 단방향','One-way link')]]){
      for(const rid of sample.links?.[field]||[])origins.set(rid,label);
    }
    for(const c of report.cases){
      const flags=new Set();
      for(const r of [c.item,...c.children]){
        if((r.active?r.age:r.elapsed)>=since())flags.add(t('경과 ','Elapsed ')+elapsed(r.active?r.age:r.elapsed));
        if(r.breaches)flags.add(labels.breached);
        if(r.reopened)flags.add(labels.reopened);
        if(r.returns)flags.add(labels.bounce);
        if(r.rejected)flags.add(reasons.rejected);
      }
      for(const f of c.flags)if(['late','residual','hold','approval'].includes(f))flags.add(labels[f]);
      if(flags.size)affected.set(c.item.id,flags);
    }
    for(const s of steps)for(const b of s.buckets)for(const rid of b.issues){
      if(!affected.has(rid))affected.set(rid,new Set());
      affected.get(rid).add('Step '+s.order+' · '+sources[b.kind]);
    }
  }
  function breakdown(){
    const observed=steps.filter(s=>s.observed);
    const block=el('div','bn-breakdown');
    const top=el('div','bn-title');
    top.append(el('b','',t('관측한 Step','Observed Steps')+' · '+observed.length+'/'+steps.length),
      button('bn-map',t('Diagram에 표시','Show on diagram'),()=>ui.getElementById('diagram').click()));
    block.append(top,el('small','bn-caption',t('주의 / 관측 RITM · 지연, 오류, 대기와 업무 이상을 포함해요. 시간 통계는 완료 건만 사용해요. 추정은 점선이에요.',
      'Flagged / observed items include slow, failed, waiting or task issues. Timings use completed observations. Dashed marks indicate estimates.')));
    block.append(el('small','bn-caption',t('현재 목록 기준 · RITM ','Loaded items · RITM ')+report.cases.length+
      (target?t(' · 조건에 맞는 요청의 형제 작업도 포함해요.',' · Includes siblings on matching requests.'):'')));
    const observedRuns=sample.links.facts.filter(f=>f.source==='report');
    if(observedRuns.length){
      const timed=observedRuns.filter(f=>f.ms!=null).length;
      block.append(el('small','bn-caption',t('Step 실행 시간 확인 ','Step duration verified ')+timed+'/'+observedRuns.length+
        (timed<observedRuns.length?t(' · Task 시간은 별도 집계',' · Task times counted separately'):'')));
    }
    const list=el('div','bn-buckets');
    for(const step of observed){
      for(const b of step.buckets){
        const line=button('bn-bucket',null,()=>drill(step,b));
        line.dataset.tone=tone(b);
        line.dataset.estimate=String(estimated(b));
        const track=el('span','bn-track'),fill=el('i');
        fill.style.width=(100*b.rate)+'%';track.append(fill);
        const text='Step '+step.order+' · '+sources[b.kind];
        line.append(el('span','',text),track,el('b','',b.hits+'/'+b.n+' · '+Math.round(100*b.rate)+'%'));
        line.title=text+' · '+t('중앙값 ','Median ')+elapsed(b.median);
        list.append(line,explorer.timing(b.timing));
      }
    }
    if(!observed.length)list.append(el('small','bn-caption',t('Step에 연결할 근거가 부족해요. 아래에서 요청별 문제를 확인하세요.',
      'No Step evidence yet. Check problems by request below.')));
    block.append(list);
    const lead=observed.find(x=>x.affected);
    if(lead){
      const reason=lead.primary.examples.flatMap(e=>e.reasons)[0];
      block.append(verify('Step '+lead.order+' · '+sources[lead.primary.kind],explorer.tip(reason)));
    }
    return block;
  }
  function detailLine(c,b){
    const ex=b?.examples.find(x=>x.rid===c.item.id);
    if(!ex)return [...affected.get(c.item.id)||[]].slice(0,3).join(' · ');
    return [ex.origin&&sources[ex.origin],c.children.find(x=>x.id===ex.task)?.number,elapsed(ex.ms),
      ...ex.reasons.map(k=>reasons[k]||labels[k])].filter(Boolean).join(' · ');
  }
  function card(c,bucket){

    const box=el('details','bn-case'),summary=el('summary'),line=el('div','bn-title');
    const {item,children}=c,open=children.filter(x=>x.active);
    const reasons=c.flags.length?c.flags:[c.reason];
    line.append(el('b','bn-number',item.number),chip(reasons[0]),icon('chevron-down'));
    const groupText=[...new Set(open.map(x=>groupLabel(x.groupEmpty?'':x.group)))].join(', ');
    const sub=el('div','bn-sub');
    sub.append(el('span','',t('열린 작업 ','Open tasks ')+open.length+'/'+children.length),
      el('span','',c.attention?t('최장 경과 ','Oldest ')+elapsed(c.oldest):elapsed(item.elapsed)));
    summary.append(line,sub);
    if(origins.has(item.id))sub.append(el('span','',origins.get(item.id)));
    const matched=c.children.filter(x=>x.matched).map(x=>x.number);
    if(matched.length)summary.append(el('div','bn-team',t('조건 일치 ','Matched ')+matched.join(', ')));
    const note=detailLine(c,bucket);
    if(note)summary.append(el('div','bn-reason',note));
    if(groupText)summary.append(el('div','bn-team',groupText));
    if(reasons.length>1){
      const tags=el('div','bn-tags');
      for(const key of reasons.slice(1))tags.append(chip(key));
      summary.append(tags);
    }
    box.append(summary);
    box.ontoggle=()=>{
      if(!box.open||box.childElementCount>1)return;
      const links=el('div','bn-title');
      if(c.request?.number)links.append(navigation('sc_request',c.request.sys_id,c.request.number));
      links.append(navigation('sc_req_item',item.id,item.number),chip(item.state));
      box.append(links,timeline(item,false));
      for(const task of [...children].sort((a,b)=>Number(b.active)-Number(a.active)||(b.age||0)-(a.age||0)))box.append(timeline(task,true));
    };
    return box;
  }
  function render(){
    const expand=target?.kind==='items'||!!result.querySelector('.bn-impact[open]');
    result.replaceChildren();refreshFindings();
    const grid=el('div','bn-grid'),rows=el('div','bn-list'),filters=el('div','bn-filters');
    const buttons=new Map(),groupButtons=new Map();
    const overview=el('details','bn-groups');
    const tabs=el('select','bn-select');
    tabs.setAttribute('aria-label',t('목록 필터','List filter'));
    const methods={
      issues:c=>affected.has(c.item.id),open:c=>c.attention,all:()=>true,residual:c=>c.residual,free:c=>!!c.assigned,
      approval:c=>c.flags.includes('approval'),breached:c=>!!c.breaches,
      history:c=>c.children.some(x=>x.reassigned),aged:c=>c.flags.includes('aged'),
      late:c=>c.flags.includes('late'),soon:c=>c.flags.includes('soon'),imminent:c=>c.flags.includes('imminent'),
      rejected:c=>!!c.item.rejected,reopened:c=>c.children.some(x=>x.reopened),
      held:c=>c.children.some(x=>x.onHold||x.hold!=null),doneItems:c=>!c.attention&&c.item.closed
    };
    function choose(next,group=null,selection=null){
      pick=selection;
      const s=steps.find(v=>v.key===pick?.key);
      const bucket=pick?.kind==='mixed'?s?.combined:s?.buckets.find(b=>b.kind===pick.kind);
      const repeat=pick?.repeat&&globalThis.flokyRecurrence.details(report.cases,steps,since()).find(r=>r.id===pick.repeat);
      const rids=repeat?new Set(repeat.hits.map(r=>r.id)):bucket?new Set(bucket.hits?bucket.issues:bucket.examples.map(x=>x.rid)):null;
      filter=next;selectedGroup=group;
      const selected=report.cases.filter(methods[next]).filter(c=>!rids||rids.has(c.item.id)).filter(c=>group===null||
        c.children.some(x=>x.active&&(x.group??(x.groupEmpty?'':'?'))===group));
      tabs.value=next;
      for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(next===k&&group===null));
      for(const [k,b] of groupButtons)b.setAttribute('aria-pressed',String(k===group));
      count.textContent=t('요청 ','Items ')+selected.length+' / '+report.cases.length;
      clear.hidden=group===null&&!bucket&&!repeat;
      clear.textContent=group===null?'':groupLabel(group)+' ×';
      if(repeat)clear.textContent=pick.title+' ×';
      if(bucket)clear.textContent='Step '+s.order+' · '+sources[bucket.kind]+(bucket.hits?t(' · 주의',' · Flagged'):t(' · 관측',' · Observed'))+' ×';
      rows.replaceChildren();
      let offset=0;
      const more=button('bn-local',t('목록 더 보기','Show more'),append);
      function append(){
        more.remove();
        for(const c of selected.slice(offset,offset+40))rows.append(card(c,bucket));
        offset+=40;
        if(offset<selected.length)rows.append(more);
      }
      append();
      if(!selected.length)rows.append(el('div','bn-empty',t('이 조건에 맞는 요청이 없어요.','No matching items.')));
    }
    for(const [k,n,label] of [
      ['open',report.open,t('확인할 요청','Open items')],['residual',report.residual,labels.residual],
      ['free',report.free,t('미배정 작업','Free tasks')],['approval',report.approvals,labels.approval]
    ]){
      const b=button('bn-stat',null,()=>choose(k));
      b.append(el('b','',n),el('span','',label));buttons.set(k,b);grid.append(b);
    }
    result.append(patterns.details(report.cases,steps,'sc_req_item',t('현재 RITM 목록','Loaded RITMs'),(repeat,title)=>{
      choose('all',null,{repeat,title});
      clear.focus({preventScroll:true});clear.scrollIntoView({block:'start'});
    }),evidence({sample,report,notices:sample.notices,design:sample.links?.version?sample.links:null}),
      explorer.impact(report.cases,since(),'sc_req_item',expand,new Set(sample.links?.confirmed)));
    if(steps.length)result.append(breakdown());
    const flagged=button('bn-flagged',t('주의 요청 ','Flagged items ')+affected.size+' / '+report.cases.length,()=>choose('issues'));
    buttons.set('issues',flagged);
    result.append(flagged,grid);
    const sla=button('bn-sla',report.measured?
      t('SLA 위반 ','SLA breaches ')+report.breaches+' / '+report.measured+' · '+t('영향 요청 ','Impacted items ')+report.impacted:
      t('SLA 판정 불가 · 확인 가능한 SLA 없음','SLA unknown · no assessable records'),()=>choose('breached'));
    sla.disabled=!report.measured;
    result.append(sla,explorer.worklist(report.cases,since(),rid=>{
      choose('all');
      const c=report.cases.find(c=>c.item.id===rid);
      if(!c)return;
      const one=card(c);
      rows.replaceChildren(one);
      one.open=true;count.textContent=c.item.number;
      clear.hidden=false;clear.textContent=t('목록으로 돌아가기','Back to list');
      one.scrollIntoView({block:'nearest'});
    }));
    if(report.groups.length){
      overview.open=report.groups.length<=4;
      overview.append(el('summary','',t('그룹별 열린 작업','Open tasks by group')+' · '+report.groups.length));
      for(const g of report.groups){
        const b=button('bn-group',null,()=>choose('open',selectedGroup===g.name?null:g.name));
        const track=el('span','bn-track'),bar=el('i');
        bar.style.width=100*g.count/report.groups[0].count+'%';track.append(bar);
        b.append(el('span','',groupLabel(g.name)),track,el('b','',g.count));
        b.title=groupLabel(g.name)+' · '+labels.free+' '+g.free+' · '+t('최장 경과 ','Oldest ')+elapsed(g.oldest);
        groupButtons.set(g.name,b);overview.append(b);
      }
      result.append(overview);
    }
    for(const k of Object.keys(methods)){
      const option=el('option','',labels[k]);option.value=k;tabs.append(option);
    }
    const count=el('b'),clear=button('bn-clear','',()=>choose(filter));
    tabs.onchange=()=>choose(tabs.value);
    filters.append(count,tabs);
    result.append(filters,clear,rows);
    choose(filter,selectedGroup,pick);
    result.append(el('small','bn-note',t('우선순위는 SLA 위반, 기한 초과, 24시간 이내 마감, 잔여 작업 순이에요. 달력 경과 기준이며 — 는 근거 부족을 뜻해요.',
      'Priority starts with breaches, overdue work, deadlines within 24 hours and residual tasks. Calendar time. — means insufficient evidence.')));
  }
  const messages={
    admin:t('Bottleneck은 ServiceNow admin 역할이 있어야 사용할 수 있어요.','Bottleneck requires the ServiceNow admin role.'),
    session:t('현재 세션의 admin 권한을 확인할 수 없어 분석을 잠갔어요.','Analysis locked. Could not verify admin access for this session.'),
    scope:t('요청 번호 또는 RITM sys_id를 확인해 주세요.','Check the number or RITM sys_id.'),
    noCatalog:t('연결된 카탈로그 품목이 없어요. 요청 번호로 조회해 주세요.','No linked catalog item. Enter a request number.'),
    flow:t('Flow ID를 읽을 수 없어요. 번호를 입력해 주세요.','Cannot read the flow ID. Enter a number.'),
    ambiguous:t('일치하는 레코드가 없거나 여러 건이에요. RITM sys_id로 확인해 주세요.','No unique match. Enter the RITM sys_id.'),
    empty:t('조회된 요청 항목이 없어요.','No matching requested items.'),
    stale:t('조회 중 데이터나 세션이 바뀌었어요. 다시 확인해 주세요.','Records or session changed. Run again.'),
    partial:t('전체 범위를 확인하지 못했어요. RITM으로 좁혀 주세요.','Incomplete results. Narrow to a RITM.'),
    http401:t('로그인이 필요해요.','Sign in to ServiceNow.'),
    http403:t('조회 권한이 없어요.','Read access denied.'),
    http429:t('호출 한도에 도달해 중단했어요.','Rate limited. Stopped.'),
    limit:t('조회 한도를 넘었어요. RITM으로 좁혀 주세요.','Limit reached. Narrow to a RITM.'),
    timeout:t('30초를 초과했어요. 조회 범위를 좁혀 주세요.','30 second timeout. Narrow the scope.')
  };
  const metrics={items:'RITM',tasks:'Task',runs:t('일반 실행','Runs'),waiting:t('실행 대기','Waiting runs'),
    failed:t('실행 오류','Failed runs'),open:t('열린 요청','Open items'),approval:labels.approval,
    old:t('장기 미종료 요청','Aged items'),openTasks:t('열린 작업','Open tasks'),
    agedTasks:t('장기 미종료','Aged open'),slowTasks:t('장기 완료','Long closed')};
  const countText=n=>n==null?'—':n.toLocaleString(ko?'ko-KR':'en-US');
  const impactLabel=t('개선 우선순위','Improvement priorities');
  function samplesButton(){
    return button('bn-samples',t('요청 표본 직접 조회','Browse a sample'),()=>load('browse'));
  }
  function targetFor(kind,dimension={},name=''){
    const s=overview.summary;
    target={kind,cohort:s.cohort,version:s.version,updated:s.updated,...dimension};
    selection=[name,metrics[kind]].filter(Boolean).join(' · ');
    load('target');
  }
  function sourceView(data){
    const s=overview.summary;
    const total=rows=>rows?.reduce((n,r)=>n+r.count,0)??null;
    const display=st=>st||t('상태 없음','No state');
    const text=t('원본 테이블','Source table')+' · '+s.table;
    const calls=data||overview;
    info.replaceChildren(el('b','',text),el('div','bn-clock',clock(s.until)+' · GET '+calls.calls+' · '+calls.seconds+'s'));
    if(calls.notices.length)info.append(el('div','bn-warn',t('일부 데이터 확인 불가','Some data unavailable')));
    result.replaceChildren();page.scrollTop=0;
    if(!data){
      const section=(rows,run)=>{
        const block=el('div','bn-breakdown');
        const label=run?t('이 Flow의 일반 실행','Non-test runs of this flow'):t('원본 테이블 전체','Source table records');
        const act=(st)=>load('source',{table:s.table,run,state:st});
        const heading=button('bn-flagged',label+' · '+countText(total(rows)),()=>act(null));
        heading.disabled=!total(rows);block.append(heading);
        for(const {state,count} of rows||[]){
          const btn=button('bn-group',null,()=>act(state));
          btn.disabled=!/^[\w -]{1,78}$/.test(state);
          const track=el('span','bn-track'),bar=el('i');
          bar.style.width=100*count/total(rows)+'%';track.append(bar);
          btn.append(el('span','',display(state)),track,el('b','',countText(count)));
          block.append(btn);
        }
        result.append(block);
      };
      result.append(evidence({summary:s,design:s.design,notices:overview.notices}),historyButton());
      if(total(s.runs))result.append(button('bn-impact-open',impactLabel+t(' · 실행 최대 25건',' · up to 25 runs'),
        ()=>load('source',{table:s.table,run:true,state:null,impact:true})));
      section(s.runs,true);section(s.states,false);
      result.append(el('small','bn-note',t('같은 요청이 여러 번 실행되거나 한 번도 실행되지 않을 수 있어요. 숫자를 눌러 원본과 연결을 확인하세요. 요청은 생성일, 실행은 실행 생성일 기준이에요.',
        'One request may have multiple runs or none. Select a count to check links. Creation dates apply separately to records and runs.')));
      return;
    }
    const d=data.source;
    result.append(button('bn-return',t('← 전체 집계','← Totals'),showOverview),
      el('small','bn-note',d.run?t('이번 실행 페이지의 원본 요청','Sources for this page of runs'):t('각 요청에 연결된 기간 내 일반 실행','Linked runs in the period')));
    const traceReport=d.trace?model.analyze(d.trace):null;
    if(traceReport)result.append(patterns.details(traceReport.cases,[],d.table,
      d.run?t('이 Flow의 실행 원본','Flow sources'):t('테이블 표본 · Flow 미연결 포함','Table sample incl. unlinked records')));
    result.append(evidence({source:d,sample:d.trace,report:traceReport,notices:data.notices}));
    if(d.trace){
      if(!d.run)result.append(el('div','bn-warn',t('테이블 표본 · 이 Flow를 실행하지 않은 원본도 포함해요.',
        'Table sample includes records outside this flow.')));
      const linked=new Set(d.records.filter(r=>r.hits?.length).map(r=>r.id));
      result.append(explorer.impact(traceReport.cases,since(),d.table,true,linked));
    }else if(d.records.length)result.append(button('bn-impact-open',impactLabel+t(' · 이 페이지 이력 조회',' · read page history'),
      ()=>load('source',{...data.filter,impact:true},data.offset)));
    for(const r of d.records){
      const box=el('div','bn-case'),row=el('div','bn-title');
      const link=el('a','bn-link',r.number||t('번호 없음 · 원본 열기','No number · open record'));
      link.target='_blank';link.rel='noopener noreferrer';
      link.href=new URL('/'+d.table+'.do?sys_id='+r.id,context.url).href;
      link.append(icon('external-link'));
      row.append(link,el('span','bn-chip',display(r.state)));
      const byState=new Map();
      for(const h of r.hits||[])byState.set(h.state,(byState.get(h.state)||0)+h.count);
      box.append(row,metric(t('연결 실행','Linked runs'),countText(total(r.hits))+' '+[...byState].map(([st,n])=>st+' × '+n).join(' · ')));
      patterns.sla(box,traceReport?.cases.find(c=>c.item.id===r.id)?.item);
      for(const x of d.examples.filter(x=>x.source===r.id)){
        const links=el('div','bn-title');
        links.append(el('span','bn-chip',t('PDI 참조용 · 실행 제외','PDI reference only')),
          navigation('sc_request',x.reqId,x.req),navigation('sc_req_item',x.id,x.ritm));
        box.append(links);
      }
      box.style.paddingBlock='10px';box.style.marginTop='8px';result.append(box);
    }
    if(!d.records.length)result.append(el('div','bn-empty',messages.empty));
    if(d.cursor)result.append(button('bn-more',t('다음 25건','Next 25'),()=>load('source',data.filter,d.cursor)));
  }
  function showOverview(){
    history=null;historyTab='links';historyStep=null;
    const {summary:s,calls,notices}=overview;
    sample=report=target=pick=selectedGroup=null;
    filter='all';result.replaceChildren();page.scrollTop=0;
    if(s.cohort==='source'){steps=[];sourceView();return;}
    if(s.cohort==='design'){
      steps=[];
      info.replaceChildren(el('b','',t('이 Flow의 일반 실행 ','Non-test flow runs ')+countText(s.runs)+' · GET '+calls+' · '+overview.seconds+'s'),
        el('div','bn-clock',clock(s.until)),el('div','bn-warn',
          t('지원 범위 밖의 원본 테이블이에요. 업무 조회는 생략하고 설계와 전체 버전의 실행 수만 확인해요.',
            'Unsupported source table. Showing design and run count across versions. Source records were not read.')));
      result.append(evidence({summary:s,design:s.design,notices}));return;
    }
    const title=t('기간 전체 집계','Period totals');
    const basis=s.cohort==='catalog'?t('현재 연결 품목 기준','Current catalog links'):t('Flow 참조 기준','Flow references');
    info.replaceChildren(el('b','',title+' · '+basis+' · GET '+calls+' · '+overview.seconds+'s'),
      el('div','bn-clock',clock(s.until)+' · '+t('상세 조회 전','Before drill-down')));
    if(notices.length)info.append(el('div','bn-warn',t('일부 집계 불가 · ','Unavailable · ')+notices.map(k=>{
      const [src,why]=k.split('-');
      const names={source:t('원본','Source'),minutes:t('5분 기준 완료 시간 (100건 한도)','5 min duration (100 max)'),runs:metrics.runs,linked:t('실행 참조','Run links'),old:metrics.old,catalog:t('품목','Catalog'),
        groups:t('그룹명','Group names'),tasks:'Task',repeat:t('지연 RITM 중복 확인','Distinct delayed items'),steps:'Step',definition:t('Step 정의','Definition')};
      return (names[src]||src)+(why==='denied'?t(' 권한',' access'):'');
    }).join(', ')));
    const totals=el('div','bn-totals');
    for(const key of ['items','tasks','runs']){
      const cell=el('div','');
      cell.append(el('span','',metrics[key]),el('strong','',countText(s[key])));
      totals.append(cell);
    }
    result.append(totals,patterns.overview(s),evidence({summary:s,design:s.design,notices}),historyButton());
    if(s.items)result.append(button('bn-impact-open',impactLabel+t(' · 요청 최대 25건',' · up to 25 items'),
      ()=>targetFor('items',{},impactLabel)));
    const grid=el('div','bn-cohort');
    function countButton(key,n,dimension,name){
      const btn=button('bn-count',null,()=>targetFor(key,dimension,name));
      btn.disabled=!n;btn.dataset.metric=key;
      btn.append(el('span','',metrics[key]),el('b','',countText(n)));
      return btn;
    }
    for(const key of ['agedTasks','slowTasks','old','approval','waiting','failed','open','openTasks'])
      grid.append(countButton(key,s[key]));
    result.append(grid,el('small','bn-caption',t('숫자를 누르면 해당 조건의 원본을 최대 25건 조회해요. 실행은 실행 생성일, 요청과 Task는 RITM 생성일 기준이에요.',
      'Select a count to load up to 25 matching records. Runs use run creation dates. Tasks use parent item dates.')));
    steps=s.steps.map(r=>{
      const hits=r.agedTasks+r.slowTasks;
      return {...r,primary:r.agedTasks==null||r.slowTasks==null?null:{kind:'hint',hits,n:r.tasks,rate:hits/r.tasks}};
    });
    function section(list,byStep){
      if(!list.length)return;
      const block=el('div','bn-breakdown'),head=el('div','bn-title');
      head.append(el('b','',byStep?t('Step별 Task 추정','Estimated tasks by Step'):t('담당 그룹별 Task · 상위 10','Tasks by group · top 10')));
      if(byStep)head.append(button('bn-map',t('Diagram에 표시','Show on diagram'),()=>ui.getElementById('diagram').click()));
      block.append(head);
      if(byStep)block.append(el('small','bn-caption',t('고정 설명으로 추정한 Task 건수예요. 실행 시간과 구분해요.',
        'Task counts estimated from fixed descriptions. Step durations are separate.')));
      for(const r of list){
        const name=byStep?'Step '+r.order:groupLabel(r.name);
        const dim=byStep?{step:r.key}:{group:r.group};
        const row=el('div','bn-rank'),label=button('bn-dimension',null,()=>targetFor('tasks',dim,name));
        const hot=r.agedTasks==null||r.slowTasks==null?null:r.agedTasks+r.slowTasks;
        label.append(el('span','',name),el('b','',countText(hot)+' / '+countText(r.tasks)+
          (hot==null?'':' · '+Math.round(hot/r.tasks*100)+'%')));
        const track=el('div','bn-track'),bar=el('i');
        bar.style.width=(hot==null?0:100*hot/r.tasks)+'%';track.append(bar);
        row.append(label,track,countButton('agedTasks',r.agedTasks,dim,name),countButton('slowTasks',r.slowTasks,dim,name));
        block.append(row);
      }
      result.append(block);
    }
    section(steps,true);section(s.groups,false);
    const actions=el('div','bn-actions');
    if(s.cohort==='run')actions.append(button('bn-catalog',t('현재 품목 기준으로 집계','Aggregate by catalog'),()=>load('catalog')));
    actions.append(samplesButton());
    result.append(actions,el('small','bn-note',t('장기 미종료는 생성 후 기준 이상 열린 건, 장기 완료는 생성부터 완료까지 기준을 넘긴 Task예요. — 는 확인 불가예요. 각 조건은 겹칠 수 있어요.',
      'Aged open means still open at the threshold. Long closed counts tasks completed beyond the threshold. — means unavailable. Filters may overlap.')));
  }
  function status(){
    const {links,cursor,scope:mode}=sample;
    const flow=mode==='flow'||mode==='target';
    const text=flow?(cursor?t('일부 조회','More available'):t('조회 종료','Scan ended')):
      mode==='lab'?t('PDI 테스트 표본','PDI test sample'):t('번호 조회','Direct lookup');
    info.replaceChildren(el('b','',text+' · RITM '+sample.items.length+' · Task '+sample.tasks.length+' · GET '+sample.calls+' · '+sample.seconds+'s'));
    if(overview){
      const back=button('bn-return',t('← 전체 집계','← Totals'),showOverview);
      const row=el('div','bn-title');row.append(back,el('b','',selection));info.prepend(row);
    }
    if(links){
      info.append(el('div','',t('실행 연결 ','Run links ')+links.confirmed.length+
        t(' · 품목 기준 ',' · Catalog ')+links.catalogOnly.length+
        (links.uncertain.length?t(' · 단방향 ',' · One-way ')+links.uncertain.length:'')+
        (links.different?t(' · 다른 버전 ',' · Other versions ')+links.different:'')+
        (links.skipped?.length?t(' · 상세 미확인 ',' · Unverified ')+links.skipped.length:'')));
    }
    const actions=el('div','bn-actions');
    if(cursor){
      const sources=[];
      for(const key of ['catalog','run']){
        if(cursor[key]==null||cursor[key]===0)continue;
        const label=key==='catalog'?t('품목 묶음 ','Catalog group '):t('실행 ','Runs ');
        sources.push(label+cursor[key]+'/'+(sample.totals[key]??'?'));
      }
      if(sources.length)info.append(el('div','',sources.join(' · ')+t(' (중복 가능)',' (may overlap)')));
      actions.append(button('bn-more',t('다음 묶음 · 최대 40 GET','Next batch · up to 40 GETs'),()=>load('more')));
    }
    const pending=links?.queue.length;
    if(pending){
      const n=Math.min(5,pending);
      // Two session/role checks, three re-reads (Flow, contexts, items), then one report per run.
      const maxGets=2*2+3+n;
      const inspect=button('bn-inspect',t('실행 상세 ','Inspect ')+n+'/'+pending+t('건 · 최대 ',' runs · up to ')+maxGets+' GET',()=>load('inspect'));
      actions.append(inspect);
    }
    if(actions.childElementCount)info.append(actions);
    if(sample.notices.length){
      const names={audit:t('변경 이력','Audit'),metrics:t('그룹 측정','Group metrics'),policy:t('감사 설정','Audit settings'),
        sequence:t('갱신 순번','Update sequence'),vacancy:t('미배정 측정','Unassigned metrics'),approvals:t('승인 업무','Approval records'),sla:'SLA',parent:'REQ',groups:t('그룹','Groups'),
        definition:t('Step 정의','Step definitions'),catalog:t('품목','Catalog'),context:t('실행','Contexts'),report:t('실행 상세','Reports')};
      const notes=sample.notices.map(k=>{
        const [src,kind]=k.split('-');
        if(src==='partial')return t('일부 표본','Partial sample');
        return (names[src]||src)+' '+(kind==='denied'?t('접근 제한','restricted'):kind==='partial'?t('일부 누락','partial'):labels.unknown);
      });
      info.append(el('div','bn-warn',[...new Set(notes)].join(' · ')));
    }
    info.append(el('div','bn-clock',(sample.server?t('서버 ','Server '):t('브라우저 ','Browser '))+clock(sample.now)));
  }
  function busy(on){
    settings.inert=on;
    go.disabled=input.disabled=threshold.field.disabled=on;
    range.field.disabled=on||!!input.value.trim();result.inert=on;
    if(on)page.setAttribute('aria-busy','true');else page.removeAttribute('aria-busy');
  }
  function accessError(data){
    return ['admin','stale','http401','http429','timeout'].includes(data?.error)?data.error:'session';
  }
  form.onsubmit=event=>{event.preventDefault();if(!job)load('start');};
  async function load(mode,source,cursor,version){
    if(!context||job||page.hidden||form.hidden)return;
    let states;
    try{states=readStates();}catch{
      settings.open=true;
      info.replaceChildren(el('div','bn-warn',t('완료 코드는 필수예요. 한 행에 중복 없이 영문, 숫자, _ 또는 -를 사용하세요.',
        'Enter a completion code. Use unique codes per row with letters, digits, _ or -.')));
      return;
    }
    settings.open=false;
    if(['start','browse','catalog'].includes(mode)){reset();scope();sessionKey=crypto.randomUUID();}
    const raw=input.value.trim(),key=/^[a-f\d]{32}$/i.test(raw)?raw.toLowerCase():raw.toUpperCase();
    const turn=job={...context,key:sessionKey};
    const options={days:Number(range.field.value),minutes:Number(threshold.field.value),taskDone:states.task.done,
      logic:globalThis.flokyReviewSchema?.logic,operations:globalThis.flokyBottleneckEvidence.operations,
      design:true,binding:sample?.binding??overview?.binding};
    if(!key&&(mode==='start'||mode==='catalog'))options.overview=mode==='catalog'?'catalog':'run';
    if(mode==='history'||mode==='nextHistory'){
      const s=overview.summary,table=s.table||'sc_req_item';
      const expected=s.cohort==='source'?s.runs?.reduce((n,r)=>n+r.count,0)??null:s.runs;
      options.history={table,expected,version:mode==='nextHistory'?history.version:version};
      options.cursor=mode==='nextHistory'?history.cursor:{until:s.until};
    }
    if(mode==='measure'){
      const ids=stats.summarize(history,since()).pending.slice(0,5);
      options.measure={ids,table:history.table,version:history.latest,updated:history.updated};
      options.cursor={until:history.until};
    }
    if(target&&mode!=='inspect'){
      options.target=target;
      options.cursor={until:overview.summary.until};
    }
    if(source){
      options.source=source;
      options.cursor=cursor||{until:overview.summary.until};
    }
    if(mode==='more'){
      options.cursor=sample.cursor;
      options.seen=sample.items.map(r=>r.sys_id);
    }
    if(mode==='inspect'){
      const {queue,steps,version,master,updated}=sample.links;
      options.inspect={queue:queue.slice(0,5),steps,version,master,updated};
    }
    busy(true);
    info.replaceChildren(el('div','bn-progress',t('확인 중…','Reading…')),
      button('bn-clear',t('취소','Cancel'),()=>{home();input.focus();}));
    try{
      const start=performance.now();
      const data=await read(turn,key,options).catch(()=>null);
      if(job!==turn)return;
      if(!data||['session','admin'].includes(data.stage))return lock(accessError(data));
      if(data.error){
        if(sample)sample.calls+=data?.calls||0;
        throw Error(data?.error||'unavailable');
      }
      data.seconds=((performance.now()-start)/1000).toFixed(2);
      if(options.history||options.measure){acceptHistory(data,mode,options);return;}
      if(source){sourceView({...data,filter:source,offset:options.cursor});return;}
      if(options.overview){
        if(!data.summary)throw Error('rows');
        overview=data;showOverview();return;
      }
      if(mode==='inspect'){
        const links=sample.links;
        links.facts.push(...data.facts);
        links.skipped=[...links.skipped||[],...data.skipped];
        links.queue=links.queue.slice(options.inspect.queue.length);
        sample.calls+=data.calls;sample.seconds=data.seconds;
        sample.notices=[...new Set([...sample.notices,...data.notices])];
      }else{
        for(const row of [...data.items,...data.tasks])row._observed=data.now;
        const combined=stats.merge(sample,data);
        report=model.analyze(combined,states);sample=combined;
      }
      if(mode==='start')filter=sample.scope==='flow'?'issues':report.open?'open':'all';
      status();render();page.scrollTop=0;
    }catch(e){
      if(job!==turn)return;
      if(['stale','session','admin','http401'].includes(e.message))return lock(e.message);
      if(history)paintHistory(historyTab,historyStep);
      else if(sample)status();
      else if(overview)showOverview();
      else{
        info.replaceChildren();
        if(options.overview&&e.message!=='http429')
          result.replaceChildren(samplesButton());
      }
      info.append(el('div','bn-warn',messages[e.message]||t('조회 결과를 확인할 수 없어요.','Could not verify results.')));
    }finally{
      if(turn===job){job=null;busy(false);}
    }
  }
  return {bind,close,sync};
};
