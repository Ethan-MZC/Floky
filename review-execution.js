// Runtime evidence is independent of the path interpreter. Missing entries
// never imply "not run"; a test must explicitly report a skipped state.
globalThis.flokyReviewExecution=(()=>{
  const P=globalThis.flokyReviewPaths;
  function compare(report,execution,rule,provided={}) {
    if(!report.account || !report.identifiable || report.account!==execution.account ||
      report.flow!==execution.flow || !['complete','failed'].includes(execution.state)) throw Error('runMismatch');
    const model=report.paths;
    const stamps=[...model.items.map(r=>r.updated),...(report.trigger?[report.trigger.updated]:[])];
    const dated=v=>typeof v==='string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v);
    if(!dated(execution.created) || stamps.some(v=>!dated(v) || v>=execution.created)) throw Error('runStale');
    const byRecord=new Map(model.items.map(r=>[r.record,r])),observed=new Map();
    let extra=0;
    for(const item of execution.steps) {
      const exact=byRecord.get(item.key),ui=item.ui && model.byId.get(item.ui);
      if(exact && item.ui && ui!==exact) throw Error('runMismatch');
      const row=exact || ui;
      if(!row) {extra++;continue;}
      if(observed.has(row.id) || row.type!==item.type) throw Error('runMismatch');
      observed.set(row.id,item);
    }
    // A Studio test can use the previous compiled condition even after Save.
    // Timestamps alone cannot establish that a conditional path was tested.
    const unverified=[],facts={...execution.facts};
    let derived=false;
    if(model.filter!==undefined) unverified.push(report.trigger);
    const key=tests=>JSON.stringify(tests.map(t=>[t.field,t.op,t.value,t.field==='approval_state'?t.source:null]).sort());
    for(const row of model.items) {
      if(!['if','elseif'].includes(row.step.kind)) continue;
      const seen=observed.get(row.id)?.conditions;
      const expected=row.tests || globalThis.flokyVerification?.condition(report,row);
      if(!expected?.length || !seen?.length ||
         seen.some(t=>t.source==='Created_1' && !report.trigger?.created)) unverified.push(row);
      else if(key(expected)!==key(seen)) throw Error('runConditionChanged');
      else if(!row.inLoop) {
        const fact=observed.get(row.id)?.guardFact;
        if(!fact || seen.length!==1 || fact.field!==seen[0].field) continue;
        if(facts[fact.field]!==undefined && facts[fact.field]!==fact.value) throw Error('runMismatch');
        if(facts[fact.field]===undefined) {
          facts[fact.field]=fact.value;derived=true;
        }
      }
    }
    if(facts.assignment_group===false && facts['assignment_group.manager']) throw Error('runMismatch');
    let manual=false;
    if(facts.priority===undefined && Number.isInteger(provided.priority) && provided.priority>=1 && provided.priority<=5) {
      facts.priority=provided.priority;manual=true;
    }
    if(facts.assigned_to===undefined && typeof provided.assigned_to==='boolean') {
      facts.assigned_to=provided.assigned_to;manual=true;
    }
    const predicted=P.evaluate(model,facts),results=[];
    const read=row=>{
      const evidence=observed.get(row.id);
      const state=row.inLoop || !evidence?P.MAY:
        evidence.state==='complete'?P.YES:evidence.state==='skipped'?P.NO:P.MAY;
      return {state,recipient:evidence?.recipient || 'unknown'};
    };
    if(rule) for(const target of rule.common?[rule.target,'log']:[rule.target]) {
      const expectation=target==='log' && rule.common?'run':P.expected(rule,facts);
      const candidates=P.targetRows(model,target);
      const verdict=P.verdict(candidates,expectation,read,extra>0 || !candidates.length ||
        execution.state!=='complete' || execution.iterations,rule.common && target==='log');
      const step=verdict.row;
      const outcome=verdict.status==='unknown'?'unknown':
        verdict.outcome==='taken'?observed.get(step.id)?.state:verdict.outcome;
      results.push({status:verdict.status,step:step?.step.id,target,expectation,outcome});
    }
    for(const row of model.items) {
      if(row.type==='logic') continue;
      const seen=observed.get(row.id)?.state || 'unknown',actual=read(row).state,want=predicted[row.index];
      const status=seen==='failed'?'failed':
        actual===P.MAY || want===P.MAY?'unknown':actual!==want?'mismatch':
        execution.state!=='complete' || extra?'unknown':'match';
      const route=observed.get(row.id)?.route;
      results.push({step:row.step.id,expectation:['skip','run','unknown'][want],
        seen:observed.has(row.id)?seen:'unreported',status:route && row.recipient!=='unknown' &&
          route!==row.recipient?'mismatch':status,route});
      if(seen==='complete') for(const input of row.inputs) if(input.literal) {
        const compared=observed.get(row.id).literals?.[input.name];
        results.push({step:row.step.id,field:input.name,
          status:!compared || row.inLoop || extra || execution.state!=='complete'?'unknown':
            compared===input.literal?'match':'mismatch'});
      }
    }
    if(unverified.length) {
      for(const item of results) if(item.status==='match' && !item.field) item.status='unknown';
      for(const row of unverified) results.push({step:row.step.id,field:'condition',status:'unknown'});
    }
    return {results,facts,manual,derived,extra,unverified:unverified.length,observed};
  }
  return {compare};
})();
