// Extension-owned controls. User prose, selected context and runtime states
// live only for this review. Typing a goal or opening a tab makes no request.
globalThis.flokyReviewChecks=({element,button,msg,label,readExecution,readSaved,readIncidents,interpretGoal,refresh,host,selectCase})=>{
  const P=globalThis.flokyReviewPaths,X=globalThis.flokyReviewExecution;
  let report,rule,active,epoch=0,owner=null,execution=null;
  let aiRequest=null,sampleEpoch=0;
  const goal=element('div'),run=element('div');
  goal.className=run.className='fk-review-form';
  const line=(...items)=>{
    const box=element('div');box.className='fk-review-line';box.append(...items);return box;
  };
  const notice=()=>{const node=element('small');node.setAttribute('role','status');return node;};
  const select=(key,options)=>{
    const field=element('select');
    field.setAttribute('aria-label',msg(key));field.title=msg(key);
    for(const [value,name] of options) field.add(new Option(name,value));
    return field;
  };
  const translate=key=>msg('check'+key[0].toUpperCase()+key.slice(1));
  const types=['mail','log','lookup'].map(k=>[k,translate(k)]);
  const priorities=Array.from({length:5},(_,i)=>[String(i+1),'P'+(i+1)]);
  const target=select('goalTarget',types);
  const priority=select('goalPriority',[['0',msg('goalEvery')],...priorities]);
  const audience=select('goalAudience',['any','assigned','fallback'].map(k=>[k,translate(k)]));
  const common=element('input');common.type='checkbox';
  const commonLabel=element('label');commonLabel.append(common,document.createTextNode(msg('goalCommon')));
  const text=element('textarea');text.rows=3;text.placeholder=msg('goalExample');
  text.maxLength=400;text.autocomplete='off';
  const goalInfo=notice(),runInfo=notice(),summary=element('span');
  const options=element('div'),question=element('label'),caseBar=element('div');
  const cases=select('goalBrief',[]);
  cases.className='fk-case-picker';
  cases.onchange=()=>selectCase(cases.selectedIndex);
  const origin=button('',()=>{showSim=!showSim;expanded=false;presentCases();refresh('goal',true);});
  const settings=button(msg('goalAdvanced'),()=>{setOptions(options.hidden);if(!options.hidden) target.focus();});
  const allCases=button('',()=>{expanded=!expanded;presentCases();refresh('goal',true);});
  let simulated=[],live=[],expanded=false,showSim=false;
  caseBar.className='fk-case-bar';caseBar.append(cases,origin,allCases);
  question.className='fk-goal-question';question.append(element('b',msg('goalQuestion')),text);
  function setOptions(on) {
    options.hidden=!on;settings.setAttribute('aria-expanded',String(on));
    mapping.hidden=!on || !mapping.textContent || draft.hidden;
  }
  const draft=element('div'),collapse=element('div'),mapping=element('small');
  const ai=button(msg('goalAi'),askAI),local=button(msg('goalSuggest'),suggest);
  ai.title=msg('goalAiHint');ai.setAttribute('aria-keyshortcuts','Control+Enter');
  ai.className='fk-goal-ai';
  const number=element('input'),lookup=button(msg('goalSamples'),loadSamples),sampleInfo=notice();
  number.type='text';number.maxLength=19;number.autocomplete='off';
  number.placeholder=msg('goalNumber');number.setAttribute('aria-label',number.placeholder);
  lookup.className='fk-goal-samples';lookup.title=msg('goalSampleHelp');
  const sampleLine=line(number,lookup),samples=element('details');
  samples.className='fk-sample-options';
  samples.append(element('summary',msg('goalLiveDetails')),sampleLine,sampleInfo);
  const named=key=>types.find(t=>t[0]===key)?.[1] || label(report.rows.get(key.slice(5))?.step.id);
  const describe=rule=>[named(rule.target),rule.priority?'P'+rule.priority:msg('goalEvery'),
    rule.audience!=='any' && translate(rule.audience),rule.common && msg('goalCommon')].filter(Boolean).join(' · ');
  function choose() {
    audience.hidden=target.value!=='mail';commonLabel.hidden=target.value==='log';
    const fields=priority.value!=='0'?['priority']:[];
    if(!audience.hidden && audience.value!=='any') fields.push('assigned_to.email');
    if(!audience.hidden && audience.value==='fallback') fields.push('assignment_group.manager.email');
    mapping.textContent=report?.trigger?.incident && fields.length?'Incident → '+fields.join(' · '):'';
    mapping.hidden=options.hidden || draft.hidden || !mapping.textContent;
  }
  function edit() {
    draft.hidden=false;collapse.hidden=true;setOptions(!!rule);
    clearSamples();calculateGoal();refresh('goal');goalInfo.textContent=msg('goalHelp');
    text.focus();
  }
  function offer(proposal) {
    if(!proposal) {accept.disabled=true;goalInfo.textContent=msg('goalAmbiguous');return;}
    accept.disabled=false;
    target.value=proposal.target;priority.value=String(proposal.priority);
    audience.value=proposal.audience;common.checked=proposal.common;choose();setOptions(true);
    goalInfo.textContent=msg('goalConfirm');if(active==='goal') target.focus();
  }
  function cancelAI() {
    aiRequest?.abort();aiRequest=null;ai.textContent=msg('goalAi');
    accept.disabled=false;
  }
  function suggest() {
    cancelAI();offer(P.suggest(text.value));
  }
  async function askAI() {
    if(aiRequest) {cancelAI();goalInfo.textContent=msg('goalHelp');return;}
    const question=text.value.trim();
    if(!question) {text.focus();return;}
    if(!report?.trigger?.incident) {goalInfo.textContent=msg('goalIncidentOnly');return;}
    const request=aiRequest=new AbortController();
    ai.textContent=msg('goalAiStop');accept.disabled=true;goalInfo.textContent=msg('goalAiWorking');
    try {
      const raw=await interpretGoal(question,request.signal);
      if(aiRequest===request) {
        const proposal=P.interpret(raw);
        offer(proposal);
        return proposal;
      }
    } catch(e) {
      if(aiRequest===request) {
        const known=['goalAiConnect','goalAiBusy','goalAiUpdate','agentStopped'].includes(e.message) ||
          globalThis.flokyProvider?.errorCode(e)===e.message;
        goalInfo.textContent=msg(known?e.message:'goalAiFailed');
      }
    } finally {
      if(aiRequest===request) {aiRequest=null;ai.textContent=msg('goalAi');}
    }
  }
  async function fromChat(question,useAI) {
    const current=report;
    clearGoal.click();
    text.value=question;
    accept.disabled=true;
    if(!report?.trigger?.incident) return goalInfo.textContent=msg('goalIncidentOnly');
    const proposal=useAI?await askAI():P.suggest(question);
    if(current!==report || text.value!==question || draft.hidden) return;
    if(!proposal) {
      if(!useAI) offer(null);
      return goalInfo.textContent;
    }
    if(!useAI) offer(proposal);
    apply();
    const blocked=simulated.some(row=>row.status==='blocked');
    return [describe(rule),msg('chatPrediction')+' · '+counts(simulated),
      blocked && msg(rule.audience==='fallback'?'chatNoManager':'chatNoAssignee')].filter(Boolean).join('\n\n');
  }
  function apply() {
    if(!target.value || !report || aiRequest) return;
    clearSamples();
    rule={target:target.value,priority:Number(priority.value),
      audience:target.value==='mail'?audience.value:'any',common:common.checked && target.value!=='log'};
    if(rule.target.startsWith('step:')) rule.record=report.rows.get(rule.target.slice(5))?.record;
    draft.hidden=true;collapse.hidden=false;setOptions(false);
    calculateGoal();invalidateRun();refresh('goal',true);
  }
  function factsLabel(facts) {
    return [facts.priority===undefined?'':facts.priority?'P'+facts.priority:msg('goalOther'),
      facts.assigned_to===undefined?'':msg(facts.assigned_to?'withAssignee':'withoutAssignee'),
      facts.assignment_group===false?msg('withoutGroup'):facts['assignment_group.manager']===undefined?
        (facts.assignment_group?msg('withGroup'):''):msg(facts['assignment_group.manager']?'withManager':'withoutManager'),
      facts.active===undefined?'':msg(facts.active?'goalActive':'goalInactive')].filter(Boolean).join(' · ');
  }
  function asItem(result) {
    const outcome=result.seen || result.outcome;
    return {...result,code:'result'+result.status[0].toUpperCase()+result.status.slice(1),
      title:result.target?named(result.target):'',
      detail:result.field?msg('runInput')+' · '+result.field:[result.number,result.facts && (factsLabel(result.facts) || msg('checkUnknown')),
        result.contact && msg('goalContact'+result.contact),
        result.target?msg('reviewGoal')+' · '+named(result.target):msg('reviewPath'),
        translate(result.expectation || 'unknown')+(outcome?' → '+translate(outcome):''),
        result.route && msg('runRoute',translate(result.route))].filter(Boolean).join(' · ')};
  }
  const rank=['failed','mismatch','missing','blocked','multiple','unknown','match'];
  const sorted=items=>items.map(asItem).sort((a,b)=>rank.indexOf(a.status)-rank.indexOf(b.status));
  function clearSamples() {
    sampleEpoch++;number.value='';lookup.disabled=false;sampleInfo.textContent='';samples.open=false;
    simulated=[];live=[];expanded=false;showSim=false;cases.replaceChildren();
  }
  // Keep every check available, but lead with a single line per distinct
  // business outcome. Never merge two real incident numbers.
  function presentCases() {
    caseBar.hidden=!rule || !draft.hidden;
    if(caseBar.hidden) {report.goal=[];return;}
    const real=!!live.length && !showSim;
    const all=real?live:simulated,byCase=new Map(),distinct=new Set(),brief=[];
    for(const row of all) {
      if(!byCase.has(row.facts)) byCase.set(row.facts,[]);
      byCase.get(row.facts).push(row);
    }
    for(const group of byCase.values()) {
      const main=group.find(r=>r.target===rule.target) || group[0];
      const signature=JSON.stringify(group.map(r=>[r.target,r.step,r.status,r.expectation,r.outcome]));
      if(!main.number && distinct.has(signature)) continue;
      distinct.add(signature);
      const summary=group.map(r=>named(r.target)+' · '+translate(r.outcome || 'unknown')).join('   /   ');
      brief.push({...group[0],scenario:true,title:[main.number,factsLabel(main.facts)].filter(Boolean).join(' · '),
        detail:[summary,main.contact && msg('goalContact'+main.contact)].filter(Boolean).join(' · ')});
    }
    cases.replaceChildren();
    for(const [i,row] of brief.entries()) {
      const caption=row.title;
      cases.add(new Option((i+1)+'/'+brief.length+'  '+caption,String(i)));
    }
    cases.hidden=expanded || !brief.length;
    origin.hidden=!live.length;
    origin.textContent=msg(real?'goalSourceSim':'goalExamples');
    sampleInfo.hidden=!!live.length && showSim;
    goalInfo.hidden=real;
    if(real) sampleInfo.textContent=liveInfo;
    allCases.hidden=all.length===0;
    allCases.textContent=expanded?msg('goalFullToggle'):msg('goalFull',String(all.length));
    allCases.setAttribute('aria-expanded',String(expanded));
    report.goal=expanded?all:brief;
  }
  let liveInfo='';
  async function verifySaved() {
    const before=report,saved=await readSaved();
    if(!before || before!==report) throw Error('runStale');
    const current=globalThis.flokyFlowReview.analyze(before.tree,saved);
    const delta=globalThis.flokyFlowReview.compare(before,current);
    if(!delta || delta.length || current.trigger?.updated!==before.trigger?.updated ||
        [...current.rows].some(([k,r])=>r.updated!==before.rows.get(k)?.updated)) throw Error('runStale');
  }
  async function loadSamples() {
    if(!report || !rule || lookup.disabled || sampleLine.hidden) return;
    const key=number.value.trim().toUpperCase();
    if(key && !/^INC\d{4,16}$/.test(key)) {sampleInfo.textContent=msg('goalNumberError');return;}
    const turn=++sampleEpoch;
    lookup.disabled=true;calculateGoal();sampleInfo.textContent=msg('goalSampleLoading');refresh('goal');
    try {
      const data=await readIncidents(report,key,rule);
      if(turn!==sampleEpoch) return;
      if(!Array.isArray(data?.samples)) throw Error('lookup');
      await verifySaved();
      if(turn!==sampleEpoch) return;
      const cases=data.samples.flatMap(({number,facts,contact})=>{
        const rows=P.assess(report.paths,rule,[facts]);
        for(const row of rows) {
          row.number=number;
          if(data.schema!=='verified' && row.status==='match') row.status='unknown';
          if(['assigned','manager'].includes(row.expectation)) {
            row.contact=contact;
            if(row.status==='match' && contact!=='present') row.status=contact==='empty'?'blocked':'unknown';
          }
        }
        return rows;
      });
      live=sorted(cases);expanded=false;showSim=false;
      liveInfo=[msg(data.schema==='verified'?'goalSchemaOK':'goalSchemaUnknown'),
        cases.length?msg('goalSourceActual')+' · '+counts(cases):msg('goalSampleNone')].join(' · ');
      presentCases();sampleInfo.textContent=liveInfo;
      refresh('goal',!!cases.length);
    } catch(e) {
      if(turn===sampleEpoch) sampleInfo.textContent=msg(['runStale','goalSchemaMismatch'].includes(e.message)?e.message:'goalSampleFailed');
    } finally {if(turn===sampleEpoch) lookup.disabled=false;}
  }
  function calculateGoal() {
    live=[];expanded=false;showSim=false;goalInfo.hidden=sampleInfo.hidden=false;
    simulated=rule?sorted(P.assess(report.paths,rule)):[];
    presentCases();
    summary.textContent=rule?describe(rule):'';
    sampleLine.hidden=!rule || !report.trigger?.incident || report.trigger.partial || !report.account || !report.identifiable;
    sampleInfo.textContent=rule?msg(sampleLine.hidden?'goalIncidentOnly':'goalSampleHelp'):'';
    goalInfo.textContent=rule && draft.hidden?counts(simulated)+' · '+msg('goalLimits'):msg('goalHelp');
  }
  function counts(rows) {
    return ['match',...rank.slice(0,-1)].map(status=>{
      const n=rows.filter(row=>row.status===status).length;
      const name=msg('result'+status[0].toUpperCase()+status.slice(1));
      return status==='match'?name+' '+n+'/'+rows.length:n && name+' '+n;
    }).filter(Boolean).join(' · ');
  }
  target.onchange=priority.onchange=audience.onchange=common.onchange=()=>{
    cancelAI();choose();goalInfo.textContent=msg('goalConfirm');
  };
  text.oninput=()=>{cancelAI();accept.disabled=!!text.value.trim();setOptions(false);goalInfo.textContent=msg('goalHelp');};
  number.oninput=()=>{sampleEpoch++;lookup.disabled=false;calculateGoal();refresh('goal');};
  number.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing) {e.preventDefault();loadSamples();}};
  text.onkeydown=e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229) {
      e.preventDefault();if(!e.repeat) e.ctrlKey?askAI():suggest();
    }
  };
  const accept=button(msg('goalApply'),apply);accept.className='fk-review-apply';
  const clearGoal=button(msg('goalReset'),()=>{
    rule=null;text.value='';priority.value='0';audience.value='any';common.checked=false;target.value='mail';choose();
    invalidateRun();edit();
  });
  collapse.append(element('small',msg('goalEditHelp')),line(summary,button(msg('goalEdit'),edit),clearGoal),samples);
  caseBar.prepend(element('b',msg('goalCasesHelp')));
  options.append(line(target,priority),line(audience,commonLabel,accept));
  draft.append(question,line(local,ai,settings),options);
  options.className='fk-goal-options';summary.className='fk-goal-summary';
  goal.append(draft,collapse,mapping,goalInfo,caseBar);
  const contexts=select('runContext',[]),fetchList=button(msg('runLoad'),load);
  const inspect=button(msg('runCompare'),compare);inspect.className='fk-review-apply';
  const userPriority=select('goalPriority',[['',msg('runNoPriority')],...priorities]);
  const userAssignee=select('goalAudience',[['',msg('runNoAssignee')],['yes',msg('withAssignee')],['no',msg('withoutAssignee')]]);
  const manual=line(userPriority,userAssignee);
  const picked=line(contexts,inspect);
  const hint=element('div');
  run.append(line(fetchList,hint),picked,manual,runInfo);
  function invalidateRun() {
    epoch++;execution=null;
    if(report) report.run=[];
    contexts.replaceChildren();picked.hidden=manual.hidden=true;
    userPriority.value=userAssignee.value='';
    fetchList.disabled=inspect.disabled=contexts.disabled=false;
    runInfo.textContent=msg('runHelp');
  }
  function displayRun(focus=false) {
    if(!execution) return;
    const entered={priority:Number(userPriority.value),
      assigned_to:userAssignee.value?userAssignee.value==='yes':undefined};
    const result=X.compare(report,execution,rule,entered);
    report.run=sorted(result.results);
    userPriority.hidden=result.facts.priority!==undefined && !userPriority.value;
    userAssignee.hidden=result.facts.assigned_to!==undefined && !userAssignee.value;
    manual.hidden=userPriority.hidden && userAssignee.hidden;
    runInfo.textContent=[msg('runTest')+' · '+translate(execution.state),factsLabel(result.facts),counts(report.run),
      result.derived && msg('runDerived'),result.manual && msg('runManual'),result.extra && msg('runUnmapped'),
      result.unverified && msg('runConditionUnknown'),execution.iterations && msg('runIterations'),msg('runLimits')].filter(Boolean).join(' · ');
    refresh('run',focus);
  }
  function errorText(key) {
    return msg(['runPending','runTestOnly','runNoReport','runStale','runMismatch','runConditionChanged'].includes(key)?key:'runFailed');
  }
  async function load() {
    invalidateRun();refresh('run');
    if(!report.account || !report.identifiable) {runInfo.textContent=msg('reviewNoAccount');return;}
    const turn=epoch;
    fetchList.disabled=true;runInfo.textContent=msg('runLoading');
    try {
      const result=await readExecution(report.account);
      if(turn!==epoch) return;
      if(!result?.contexts) throw Error('runFailed');
      if(!result.contexts.length) {runInfo.textContent=msg('runNone');return;}
      contexts.add(new Option(msg('runSelect'),''));
      for(const {id,created,state} of result.contexts)
        contexts.add(new Option(created+' UTC · '+translate(state)+' · '+id.slice(-6),id));
      picked.hidden=false;inspect.disabled=true;
      runInfo.textContent=msg('runHelp');
      if(active==='run') contexts.focus();
    } catch {if(turn===epoch) runInfo.textContent=msg('runFailed');}
    finally {if(turn===epoch) fetchList.disabled=false;}
  }
  contexts.onchange=()=>{
    epoch++;report.run=[];execution=null;manual.hidden=true;userPriority.value=userAssignee.value='';
    inspect.disabled=!contexts.value;runInfo.textContent=msg('runHelp');refresh('run');
  };
  userPriority.onchange=userAssignee.onchange=()=>displayRun();
  async function compare() {
    const id=contexts.value,turn=++epoch;
    if(!id) return;
    report.run=[];execution=null;manual.hidden=true;
    fetchList.disabled=inspect.disabled=contexts.disabled=true;
    runInfo.textContent=msg('runLoading');refresh('run');
    try {
      const result=await readExecution(report.account,id);
      if(turn!==epoch) return;
      if(!result?.execution || result.execution.id!==id) throw Error(result?.error);
      // Reject a saved change between the original analysis and this read.
      await verifySaved();
      if(turn!==epoch) return;
      execution=result.execution;displayRun(true);
    } catch(e) {
      if(turn===epoch) {execution=null;runInfo.textContent=errorText(e.message);}
    } finally {
      if(turn===epoch) fetchList.disabled=inspect.disabled=contexts.disabled=false;
    }
  }
  function reset() {
    cancelAI();clearSamples();
    rule=owner=null;text.value='';priority.value='0';audience.value='any';common.checked=false;
    target.value='mail';draft.hidden=false;collapse.hidden=true;setOptions(false);
    while(target.length>types.length) target.remove(types.length);
    invalidateRun();report=null;
  }
  function bind(next,tree) {
    if(!owner || owner!==next.account || rule?.target.startsWith('step:') &&
       (!rule.record || next.rows.get(rule.target.slice(5))?.record!==rule.record)) reset();
    owner=next.account;report=next;report.tree=tree;
    const current=target.value;
    while(target.length>types.length) target.remove(types.length);
    for(const row of report.paths.items) if(row.type!=='logic')
      target.add(new Option(label(row.step.id),'step:'+row.id));
    target.value=current || 'mail';choose();
    invalidateRun();calculateGoal();
  }
  function show(mode) {
    active=mode;
    if(!['goal','run'].includes(mode)) {host.hidden=true;return;}
    const view=mode==='goal'?goal:run;
    host.hidden=false;
    if(host.firstElementChild!==view) host.replaceChildren(view);
    hint.textContent=rule?describe(rule):msg('runPath');
  }
  function clear() {
    cancelAI();clearSamples();
    active=null;epoch++;execution=null;report=null;host.replaceChildren();host.hidden=true;
    contexts.replaceChildren();runInfo.textContent='';
  }
  return {bind,show,clear,reset,fromChat,syncCase:i=>{if(!cases.hidden) cases.selectedIndex=i;},
    first:()=>active==='goal' && !draft.hidden?text:
    active==='run'?(picked.hidden?fetchList:contexts):null};
};
