// Own only this review's proposal, confirmed IR and the previous static result.
globalThis.flokyVerificationPanel=({element,button,msg,translate,factsLabel,provider,refresh,verifySaved,accept})=>{
  const V=globalThis.flokyVerification,C=globalThis.flokyContract;
  const preview=element('div'),results=element('div'),description=element('small');
  const advanced=element('details'),json=element('pre');
  advanced.append(element('summary',msg('verifyAdvanced')),json);
  const info=element('small');info.setAttribute('role','status');
  let proposal,confirmed,previous,request,expanded=false,worker,busy=false,job=0,cache={};
  const sources=element('div'),statuses={PASS:'match',FAIL:'mismatch',MISSING:'missing',INCONCLUSIVE:'unknown',NOT_APPLICABLE:'unknown'};
  const warning=element('small');
  const confirm=button(msg('verifyConfirm'),async()=>{
    const pending=proposal;
    if(!pending || confirm.disabled) return;
    confirm.disabled=true;
    try {
      await verifySaved();
      if(proposal!==pending) return;
      confirmed=pending;proposal=null;accept();
    } catch {
      if(proposal===pending) warning.textContent=msg('runStale');
    } finally {confirm.disabled=false;}
  });
  confirm.className='fk-review-apply fk-verify-confirm';
  const explain=button(msg('verifyExplain'),explainResult);
  explain.title=msg('verifyPrivacy');explain.className='fk-verify-explain';
  const expand=button('',()=>{expanded=!expanded;showRows();refresh('goal',true);});
  const tools=element('div');tools.className='fk-review-line';tools.append(explain,expand);
  const stop=button(msg('goalAiStop'),()=>{cancel();description.textContent=msg('verifyCancelled');});
  stop.hidden=true;
  results.append(description,stop,tools,info,sources,advanced);
  preview.className=results.className='fk-verification';
  preview.hidden=results.hidden=true;
  const describeTest=({field,operator,value})=>{
    if(field==='priority') return operator==='neq'?msg('verifyExcept','P'+value):'P'+value;
    if(['approval_state','u_amount_krw'].includes(field))
      return [field,({eq:'=',neq:'≠',lt:'<',lte:'≤',gt:'>',gte:'≥'})[operator],value].join(' ');
    const yes=field==='active'?(operator==='eq')===(value==='true'):operator==='isNotEmpty';
    return factsLabel({[field]:yes});
  };
  function describe(r) {
    const {action,occurrence,recipient,after,minutes}=r.expect;
    return [r.when.all.map(describeTest).join(' + ') || msg('goalEvery'),
      translate(C.capabilities.actions[action]),recipient && translate(C.capabilities.recipients[recipient])+' ('+recipient+')',
      msg('verify_'+occurrence),after && msg('verifyAfter',translate(C.capabilities.actions[after])),
      minutes && msg('verifyWithin',String(minutes))].filter(Boolean).join(' · ');
  }
  function offer(ir) {
    reset();
    if(ir.status!=='ready') return [msg(ir.status==='needs_clarification'?'verifyClarify':'verifyUnsupported'),
      ...ir.clarifications,...ir.unsupported].join('\n');
    proposal=ir;preview.hidden=false;
    if(ir.context.table!=='incident') preview.append(element('b',ir.context.table));
    for(const r of ir.requirements) preview.append(element('p',r.id+' · '+describe(r)));
    warning.textContent='';preview.append(confirm,warning);
    return msg('verifyPreview');
  }
  function cancel(dispose=false) {
    if(busy || dispose) {worker?.terminate();worker=null;}
    job++;busy=false;stop.hidden=true;
    request?.abort();request=null;
    explain.textContent=msg('verifyExplain');info.textContent='';
  }
  function reset() {
    cancel(true);confirmed=proposal=previous=null;expanded=false;cache={};sources.replaceChildren();
    preview.hidden=results.hidden=true;preview.replaceChildren();json.textContent='';advanced.open=false;advanced.ontoggle=null;
  }
  function showRows() {
    const {report,out,changes}=previous;
    const byNumber=new Map(report.paths.items.map(n=>[n.order,n.step.id]));
    const byCard=new Map(report.paths.items.map(n=>[n.step.id,n.order]));
    expand.textContent=msg(expanded?'goalFullToggle':'goalFull',String(out.results.reduce((n,r)=>n+r.evidence.observations.length,0)));
    expand.setAttribute('aria-expanded',String(expanded));
    report.goal=out.results.flatMap((r,i)=>{
      const change=changes[i],req=confirmed.requirements[i];
      const evidence=r.evidence;
      const cases=expanded && evidence.observations.length?evidence.observations:[{
        caseIndex:evidence.caseIndex,reason:evidence.reason,verdict:r.verdict}];
      return cases.map(c=>{
        const facts=out.cases[c.caseIndex];
        const step=expanded?byNumber.get(c.step):evidence.step;
        const number=expanded?c.step:byCard.get(step);
        const detail=[describe(req),facts && factsLabel(facts),c.reason && msg('verify_'+c.reason),
          !expanded && r.actual.recipient && msg('verifyObserved')+' '+r.actual.recipient,
          !expanded && evidence.path.length && '#'+evidence.path.slice(0,12).join(' → #')+(evidence.path.length>12?' …':''),
          !expanded && change && msg('verify_'+change.change),!expanded && change?.pathChanged && msg('verifyPathChanged')];
        return {verification:true,title:req.id+(number?' · #'+number:''),status:statuses[c.verdict],
          code:'verify_'+c.verdict,step,facts,route:out.paths[c.caseIndex],uncertain:out.uncertain[c.caseIndex],
          detail:detail.filter(Boolean).join(' · ')};
      });
    });
  }
  function run(report) {
    if(!confirmed) return;
    if(busy) cancel();
    request?.abort();request=null;info.textContent='';explain.textContent=msg('verifyExplain');
    expanded=false;preview.hidden=true;results.hidden=false;advanced.open=false;
    sources.replaceChildren();report.goal=[];tools.hidden=advanced.hidden=true;
    const id=++job;
    const failed=key=>{cancel();description.textContent=msg(key);};
    try {
      const flow=V.flowIR(report);
      if(!globalThis.flokyVerificationWorker)
        return render(report,flow,V.verify(flow,confirmed,cache));
      worker??=new Worker(chrome.runtime.getURL(globalThis.flokyVerificationWorker));
      stop.hidden=false;busy=true;globalThis.flokyLoading.show(description,msg('verifyProgress','0'));
      worker.onmessage=({data})=>{
        if(id!==job || data.id!==id) return;
        if(data.error) return failed(data.error);
        if(data.out) {
          busy=false;stop.hidden=true;render(report,flow,data.out);refresh('goal',true);
        } else globalThis.flokyLoading.show(description,msg('verifyProgress',String(data.progress)));
      };
      worker.onerror=()=>{if(id===job) failed('verifyError');};
      worker.postMessage({id,flow,ir:confirmed});
    } catch(e) {failed(e.message==='verifyBudget'?e.message:'verifyError');}
  }
  function render(report,flow,out) {
    tools.hidden=advanced.hidden=false;
    const changes=V.compare(previous?.out,out);
    previous={report,out,changes};
    for(const entry of globalThis.flokyVerificationDocs?.retrieve(out) || []) {
      const link=element('a',entry.release+' · '+entry.title);
      link.href=entry.url;link.target='_blank';link.rel='noopener noreferrer';
      sources.append(link,element('br'));
    }
    description.textContent=msg('verifyStatic')+' · '+out.results.filter(r=>r.verdict==='PASS').length+'/'+out.results.length+
      ' PASS · '+msg('verifyPrivacy');
    advanced.ontoggle=()=>{json.textContent=advanced.open?JSON.stringify({requirements:confirmed,flow,verification:out,changes},null,2):'';};
    advanced.open=false;json.textContent='';
    showRows();
  }
  function observed(report,execution) {
    if(!confirmed) return [];
    return V.observe(report,confirmed,execution).results.map(r=>{
      const evidence=r.evidence;
      return {verification:true,title:r.requirementId+' · '+msg('runTest'),status:statuses[r.verdict],
        step:evidence.step,code:'verify_'+r.verdict,detail:[evidence.reason && msg('verify_'+evidence.reason),
          evidence.elapsedMs!=null && evidence.elapsedMs+' ms'].filter(Boolean).join(' · ')};
    });
  }
  async function explainResult() {
    if(request) {cancel();return;}
    if(!previous) return;
    const active=request=new AbortController(),{out}=previous;
    explain.textContent=msg('goalAiStop');globalThis.flokyLoading.show(info,msg('verifyWorking'));
    try {
      const response=await provider.explainResult(out,chrome.i18n.getUILanguage().split('-')[0],active.signal);
      if(request!==active) return;
      const lines=response.map(e=>e.id+' · '+e.text);
      info.textContent=[msg('verifyCommentary'),...lines].join('\n');
    } catch(e) {
      if(request===active) info.textContent=msg(e.message==='goalAiConnect'?e.message:'verifyFailed');
    } finally {
      if(request===active) {request=null;explain.textContent=msg('verifyExplain');}
    }
  }
  return {preview,results,offer,reset,cancel,run,observed,get active(){return !!confirmed;}};
};
