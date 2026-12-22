// Offline, side-effect-free verification of a saved, identity-checked review.
globalThis.flokyVerification=(()=>{
  const contract=globalThis.flokyContract;
  const {actions,recipients}=contract.capabilities;
  const effectNames=new Map(Object.entries(actions).map(([action,effect])=>[effect,action]));
  const supported=new Set(['if','elseif','else','end','action','parallel','loop','exitloop','subflow']);
  function condition(report,row) {
    if(row.tests) return row.tests;
    const tests=row.inputs.find(i=>i.name==='condition')?.tests;
    if(!tests?.length) return null;
    const result=[];
    for(const [i,t] of tests.entries()) {
      const producer=report.rows.get(t.source),value=t.labels?.[t.choices?.indexOf(t.value)];
      if(!producer?.verifiedAction || producer.effect!=='approval' || t.output!=='approval_state' ||
          !contract.capabilities.fields.approval_state.includes(value) || !['=','!='].includes(t.op) ||
          producer.order>=row.order || t.join!==(i?'^':'^NQ')) return null;
      result.push({source:t.source,field:'approval_state',op:t.op,value});
    }
    return result;
  }
  function recipient(report,row) {
    const approval=row.effect==='approval';
    const to=row.inputs.filter(i=>approval?i.name==='approval_conditions':['ah_to','to','recipients'].includes(i.name));
    if(to.length!==1 || !(approval?to[0].singleApprover:to[0].direct) || to[0].refs.length!==1) return null;
    const {source,output}=to[0].refs[0];
    if(report.rows.has(source) || !(source==='trigger' || source==='Created_1' && report.trigger?.created)) return null;
    if(!output.startsWith('current.')) return null;
    const path=output.slice(8);
    if(approval===path.endsWith('.email')) return null;
    return Object.hasOwn(recipients,path)?path:path==='caller_id.email'?path:null;
  }
  // Branch bodies rejoin after the complete sibling chain, not at the next Else.
  function edges(roots) {
    const result=[];
    const link=(from,to,kind)=>result.push({from,to,kind});
    function block(rows,after,exit=null) {
      let next=after,join=after;
      for(let i=rows.length-1;i>=0;i--) {
        const r=rows[i],kind=r.step.kind;
        if(!['elseif','else'].includes(rows[i+1]?.step.kind)) join=next;
        if(['if','elseif','else'].includes(kind)) {
          link(r.id,block(r.children,join,exit),kind==='else'?'otherwise':'true');
          if(kind!=='else') link(r.id,next,'false');
        } else if(kind==='end') link(r.id,null,'end');
        else if(kind==='exitloop') link(r.id,exit,'break');
        else if(kind==='parallel') {
          for(const child of r.children) link(r.id,block([child],next,exit),'fork');
          link(r.id,next,'join');
        } else if(kind==='loop') {
          link(r.id,block(r.children,r.id,next),'iteration');
          link(r.id,next,'exit');
        } else {
          if(r.children.length) link(r.id,block(r.children,next),'unknown');
          link(r.id,next,kind==='action'?'next':'unknown');
        }
        next=r.id;
      }
      return next;
    }
    link(null,block(roots,null),'start');
    return result;
  }
  function flowIR(report) {
    const {paths,trigger}=report;
    const ids=new Map(paths.items.map(r=>[r.step.id,r.id]));
    const nodes=paths.items.map(r=>({
      id:r.id,card:r.step.id,stepNumber:r.order,type:r.step.kind,parentId:r.parent || null,
      definitionId:r.definitionId || null,studioType:r.step.studioType,updated:r.updated || null,
      action:r.verifiedAction===true?effectNames.get(r.effect) || null:null,
      recipient:['mail','approval'].includes(r.effect)?recipient(report,r):null,
      condition:condition(report,r),partial:!!r.partial,mayStop:r.mayStop,nested:r.nested,
      inputs:r.inputs.map(i=>({name:i.name,type:i.type,missing:i.missing}))
    }));
    const diagnostics=report.issues.map(i=>({step:ids.get(i.step) ?? null,code:i.code}));
    // Legacy output-only enumeration cannot traverse an enclosing trigger
    // guard. The combined interpreter below walks both guards in one case.
    const typed=new Set(nodes.filter(n=>n.condition?.some(t=>t.field==='approval_state')).map(n=>n.id));
    return {schemaVersion:'1.0',id:report.flow,source:'saved+studio',sdk:globalThis.flokyReviewSchema?.version,
      revision:[trigger?.updated,...nodes.flatMap(n=>[n.updated,n.nested?.updated])].filter(Boolean).sort().at(-1) || null,
      table:trigger?.table || (trigger?.incident?'incident':null),
      trigger:trigger?{filter:trigger.filter,created:trigger.created,partial:trigger.partial}:null,
      nodes,edges:edges(paths.roots),diagnostics,partial:report.partial && (!diagnostics.length ||
        diagnostics.some(d=>['reviewPartial','reviewUnresolved'].includes(d.code) ||
          d.code.endsWith('Unknown') && !['reviewControlUnknown','reviewLoopUnknown','reviewGuardUnknown'].includes(d.code) &&
          !(d.code==='reviewCasesUnknown' && typed.has(d.step)))),
      dependencies:report.links.map(l=>({from:ids.get(l.source) ?? null,to:ids.get(l.step),input:l.input,output:l.output})),
      subflows:nodes.filter(n=>n.type==='subflow').map(n=>n.id)};
  }
  // Rehydrate the existing interpreter from a JSON round trip without any DOM or account.
  function prepare(flow) {
    const fields=new Set(),byId=new Map(),roots=[],targets=new Map(),limitations=new Set(),bounds=[];
    const dependencies=new Map();
    const depend=(id,source)=>{
      if(!source) return;
      if(!dependencies.has(id)) dependencies.set(id,new Set());
      dependencies.get(id).add(source);
    };
    for(const d of flow.dependencies) depend(d.to,d.from);
    const collect=t=>{
      fields.add(t.field);
      if(t.field==='u_amount_krw') bounds.push(t.value);
      if(!Object.hasOwn(contract.capabilities.fields,t.field)) limitations.add('condition');
    };
    const filter=flow.trigger?.filter;
    if(!flow.table || !flow.trigger || flow.trigger.partial || filter===null) limitations.add('trigger');
    if(flow.partial || flow.diagnostics.some(d=>['reviewRequired','reviewBranch','reviewOrder','reviewTypeRisk'].includes(d.code)))
      limitations.add('incomplete');
    for(const t of filter || []) collect(t);
    let expansions=0;
    const items=flow.nodes.map((n,index)=>{
      const row={...n,index,step:{kind:n.type,studioType:n.studioType},tests:n.condition,children:[]};
      if(n.partial || n.inputs.some(i=>i.missing)) limitations.add('incomplete');
      if(!supported.has(n.type) || n.type==='action' && !n.action) limitations.add('opaque');
      if(['if','elseif'].includes(n.type) && !n.condition) limitations.add('condition');
      const parent=byId.get(n.parentId),group=n.parentId?parent?.children:roots;
      row.loop=parent?.type==='loop' || parent?.loop;
      row.parallel=parent?.type==='parallel'?parent.id:parent?.parallel;
      row.depth=(parent?.depth || 0)+1;
      if(row.depth>128) throw Error('verifyBudget');
      if(n.type==='exitloop' && !row.loop) limitations.add('opaque');
      depend(n.id,n.parentId);
      if(!group || byId.has(n.id)) throw Error('invalidFlow');
      if(['elseif','else'].includes(n.type) && !['if','elseif'].includes(group.at(-1)?.type)) limitations.add('condition');
      group.push(row);byId.set(n.id,row);
      for(const t of n.condition || []) collect(t);
      const add=(action,candidate)=>{
        if(!action) {limitations.add('opaque');return;}
        if(!targets.has(action)) targets.set(action,[]);
        targets.get(action).push(candidate);
      };
      if(n.action) add(n.action,row);
      if(n.type==='subflow') {
        if(!n.nested?.effects?.length) limitations.add(n.nested?.error || 'opaque');
        else for(const effect of n.nested.effects) {
          if(++expansions>5000) throw Error('verifyBudget');
          add(effectNames.get(effect),row);
        }
      }
      return row;
    });
    const approvals=targets.get('ask_for_approval') || [];
    if(fields.has('approval_state') && (approvals.length!==1 || approvals[0].loop ||
       approvals[0].parallel || approvals[0].type!=='action')) limitations.add('condition');
    for(const row of items) if(row.type==='parallel') {
      row.independent=row.children.length>1 && row.children.every(c=>c.type==='action' &&
        !c.children.length && !['update_record','create_record','ask_for_approval'].includes(c.action) &&
        ![...dependencies.get(c.id) || []].some(d=>byId.get(d)?.parallel===row.id));
      if(!row.independent) limitations.add('parallel');
    }
    function slice(rows) {
      const needed=new Set(rows.map(r=>r.id));
      for(const id of needed) for(const source of dependencies.get(id) || []) needed.add(source);
      return [...needed].map(id=>byId.get(id)?.stepNumber).filter(Boolean).sort((a,b)=>a-b);
    }
    return {fields,items,roots,filter,targets,bounds,approvals,slice,limitations:[...limitations]};
  }
  function check(rows,expect,states,facts,model,observed) {
    const {YES,MAY}=globalThis.flokyReviewPaths;
    const {occurrence,recipient}=expect;
    const required=['atLeastOnce','exactlyOnce'].includes(occurrence);
    const running=rows.filter(r=>states[r.index]===YES);
    const matched=running.filter(r=>!recipient || r.recipient===recipient);
    const uncertain=rows.find(r=>states[r.index]===MAY || states[r.index]===YES && recipient && !r.recipient);
    const result=(verdict,row,reason)=>({verdict,row,reason,count:matched.length});
    if(occurrence==='mustNotExecute' && matched.length) return result('FAIL',matched[0],'forbidden');
    if(['exactlyOnce','atMostOnce'].includes(occurrence) && matched.length>1) return result('FAIL',matched[1],'multiple');
    if(uncertain) return result('INCONCLUSIVE',uncertain,'unknown');
    if(matched.some(r=>r.loop) && ['exactlyOnce','atMostOnce'].includes(occurrence))
      return result('INCONCLUSIVE',matched.find(r=>r.loop),'iteration');
    if(required && !matched.length)
      return running.length?result('FAIL',running[0],'recipient'):result('MISSING',rows[0],'skipped');
    if(required && recipient && !facts[contract.subject(recipient)]) return result('INCONCLUSIVE',matched[0],'unavailable');
    if(expect.type==='within') {
      const times=matched.map(r=>observed?.get(r.id)?.elapsedMs);
      if(!times.some(ms=>Number.isSafeInteger(ms) && ms>=0 && ms<=expect.minutes*60000)) {
        if(times.some(ms=>!Number.isSafeInteger(ms) || ms<0)) return result('INCONCLUSIVE',matched[0],'time');
        return result('FAIL',matched[0],'late');
      }
    }
    if(expect.type==='sequence') {
      const earlier=model.targets.get(expect.after) || [];
      for(const target of matched) {
        let ambiguous=false;
        const found=earlier.some(r=>{
          if(states[r.index]===0) return false;
          if(states[r.index]===MAY || r.loop || target.loop || r.index===target.index ||
             r.parallel && r.parallel===target.parallel) {ambiguous=true;return false;}
          if(!observed) return r.index<target.index;
          const end=observed.get(r.id)?.elapsedMs,start=observed.get(target.id)?.startMs;
          if(!Number.isSafeInteger(end) || !Number.isSafeInteger(start) || start===end) {ambiguous=true;return false;}
          return end<start;
        });
        if(!found) return ambiguous?result('INCONCLUSIVE',target,'orderUnknown'):result('FAIL',target,'order');
      }
    }
    return result('PASS',matched[0] || rows[0],'confirmed');
  }
  const rank=['PASS','INCONCLUSIVE','MISSING','FAIL'];
  // Entries are owned by one review. An action-only edit can reuse the path
  // interpreter's results, but rule checks and dependency slices are always fresh.
  function verify(flow,ir,cache,progress=()=>{}) {
    contract.validate(ir);
    const base={schemaVersion:'1.0',analysisType:'STATIC',revision:flow.revision};
    if(ir.status!=='ready') return {...base,verdict:ir.status==='unsupported'?'UNSUPPORTED':'INCONCLUSIVE',results:[],cases:[]};
    const graphKey=cache && JSON.stringify(flow);
    const model=cache && graphKey===cache.graphKey?cache.model:prepare(flow);
    const cases=flow.table && flow.table!==ir.context.table?[]:contract.scenarios(ir.requirements,model.fields,model.bounds);
    if(cases.length*model.items.length>2000000) throw Error('verifyBudget');
    const topology=cache && (model===cache.model?cache.topology:JSON.stringify([flow.id,flow.table,model.filter,model.items.map(n=>
      [n.id,n.stepNumber,n.parentId,n.type,n.studioType,n.condition,n.mayStop,n.independent])]));
    const prior=cache && topology===cache.topology?cache.runs:null;
    const updated=new Map(),unique=prior?cache.unique:new WeakMap();
    progress(10);
    const runs=cases.map((f,i)=>{
      const key=JSON.stringify([...model.fields].map(k=>[k,f[k]]));
      const state=updated.get(key) || prior?.get(key) || globalThis.flokyReviewPaths.evaluate(model,f);
      updated.set(key,state);
      if(i%64===0) progress(10+Math.floor(60*i/cases.length));
      return state;
    });
    const routes=runs.map(states=>{
      if(!unique.has(states)) {
        const path=[],unknown=[];
        for(const r of model.items) {
          if(states[r.index]===1) path.push(r.stepNumber);
          else if(states[r.index]===2) unknown.push(r.stepNumber);
        }
        unique.set(states,{path,unknown});
      }
      return unique.get(states);
    });
    const paths=routes.map(r=>r.path);
    if(cache) Object.assign(cache,{graphKey,model,topology,runs:updated,unique});
    const results=ir.requirements.map((req,j)=>{
      progress(70+Math.floor(j*30/ir.requirements.length));
      const targets=model.targets.get(req.expect.action) || [];
      const predecessors=model.targets.get(req.expect.after) || [];
      const needsApproval=req.when.all.some(t=>t.field==='approval_state');
      const observations=[];
      let worst;
      for(const [i,facts] of cases.entries()) {
        if(!contract.applies(req,facts)) continue;
        const finding=check(targets,req.expect,runs[i],facts,model);
        if(needsApproval) {
          const approval=model.approvals[0];
          if(model.approvals.length!==1 || approval.loop || approval.parallel || approval.type!=='action' ||
              runs[i][approval.index]!==1) {
            finding.verdict='INCONCLUSIVE';finding.reason='approval';
          }
        }
        const provenForbidden=finding.reason==='forbidden' && finding.verdict==='FAIL' &&
          model.limitations.every(x=>x==='opaque') && !model.items.slice(0,finding.row.index)
            .some(n=>n.type==='action'&&!n.action || !supported.has(n.type));
        if(model.limitations.length && !provenForbidden) {finding.verdict='INCONCLUSIVE';finding.reason=model.limitations[0];}
        const item={caseIndex:i,verdict:finding.verdict,reason:finding.reason,step:finding.row?.stepNumber ?? null};
        observations.push(item);
        if(!worst || rank.indexOf(finding.verdict)>rank.indexOf(worst.verdict)) worst={...finding,i};
      }
      const verdict=worst?.verdict || 'NOT_APPLICABLE',facts=cases[worst?.i],states=runs[worst?.i];
      const row=worst?.row;
      // A skipped candidate is context, not proof that this particular step is at fault.
      const missed=worst?.reason==='skipped';
      const path=paths[worst?.i] || [];
      const problem=['FAIL','MISSING'].includes(verdict);
      const limitations=[...model.limitations];
      if(verdict==='INCONCLUSIVE' && !limitations.length) limitations.push(worst.reason);
      return {requirementId:req.id,verdict,analysisType:'STATIC',expected:req.expect,
        actual:{count:worst?.count ?? null,recipient:row && states[row.index]===1?row.recipient:null},
        evidence:{caseIndex:worst?.i,path,stepNumbers:targets.map(r=>r.stepNumber),
          dependencies:model.slice([...targets,...predecessors,...needsApproval?model.approvals:[]]),
          step:row?.card,problemStep:problem && !missed?row?.stepNumber:null,reason:worst?.reason,observations},
        ...(problem?{counterexample:facts}:{}),limitations};
    });
    const uncertain=routes.map(r=>r.unknown);
    progress(100);
    return {...base,results,cases,paths,uncertain};
  }
  // This result describes one Test Run. It must never replace the static result.
  function observe(report,ir,execution) {
    contract.validate(ir);
    const run=globalThis.flokyReviewExecution.compare(report,execution,null);
    const {observed}=run,flow=flowIR(report),model=prepare(flow),facts={...run.facts};
    const states=model.items.map(r=>{
      const item=observed.get(r.id);
      if(r.action==='send_email') r.recipient=({assigned:'assigned_to.email',manager:'assignment_group.manager.email',
        other:'other'})[item?.recipient] || null;
      if(r.action==='ask_for_approval') {
        r.recipient=null;
        if(model.approvals.length===1 && item?.state==='complete' &&
            contract.capabilities.fields.approval_state.includes(item.approval)) facts.approval_state=item.approval;
      }
      return r.loop || r.type==='subflow'?2:item?.state==='complete'?1:item?.state==='skipped'?0:2;
    });
    const unknown=run.extra || run.unverified || execution.iterations || execution.state!=='complete' ||
      model.limitations.length || flow.nodes.some(r=>r.type==='subflow');
    const results=ir.requirements.map(req=>{
      const targets=model.targets.get(req.expect.action) || [];
      const applies=contract.applicable(req,facts);
      let finding=check(targets,req.expect,states,facts,model,observed);
      if(unknown || applies===undefined || !targets.length || flow.table!==ir.context.table)
        finding={verdict:'INCONCLUSIVE',reason:'evidence'};
      else if(!applies) finding={verdict:'NOT_APPLICABLE'};
      const row=finding.row;
      return {requirementId:req.id,analysisType:'EXECUTION',verdict:finding.verdict,
        evidence:{reason:finding.reason,step:row?.card,elapsedMs:observed.get(row?.id)?.elapsedMs}};
    });
    return {analysisType:'EXECUTION',results};
  }
  function compare(before,after) {
    const old=new Map(before?.results.map(r=>[r.requirementId,r]) || []);
    const issue=v=>['MISSING','FAIL'].includes(v);
    return after.results.flatMap(r=>{
      const prev=old.get(r.requirementId);
      if(!prev) return [];
      const changed=prev.verdict!==r.verdict;
      const change=changed && r.verdict==='INCONCLUSIVE'?'uncertain':
        issue(prev.verdict) && r.verdict==='PASS'?'resolved':
        !issue(prev.verdict) && issue(r.verdict)?'new':changed?'changed':'same';
      const routes=(report,item)=>item.evidence.observations.map(o=>[report.cases[o.caseIndex],report.paths[o.caseIndex]]);
      const pathChanged=JSON.stringify(routes(before,prev))!==JSON.stringify(routes(after,r));
      const affected=changed || pathChanged || JSON.stringify([prev.actual,prev.evidence.dependencies,prev.evidence.observations])!==
        JSON.stringify([r.actual,r.evidence.dependencies,r.evidence.observations]);
      return [{id:r.requirementId,from:prev.verdict,to:r.verdict,change,pathChanged,affected}];
    });
  }
  // A fixed allowlist keeps identifiers, input literals, records and the original question out.
  function summary(report,language) {
    const references=globalThis.flokyVerificationDocs?.retrieve(report).map(({release,fact})=>({release,fact}));
    const safeFacts=f=>f && Object.fromEntries(Object.entries(f).filter(([k])=>
      ['priority','active','assigned_to','assignment_group','assignment_group.manager','approval_state'].includes(k)));
    return JSON.stringify({language:language==='ko'?'ko':'en',references,results:report.results.map(r=>({
      id:r.requirementId,verdict:r.verdict,action:r.expected.action,occurrence:r.expected.occurrence,
      after:r.expected.after,minutes:r.expected.minutes,
      recipient:r.expected.recipient,observed:r.actual.recipient,count:r.actual.count,
      reason:r.evidence.reason,step:r.evidence.problemStep,facts:safeFacts(report.cases[r.evidence.caseIndex])
    }))});
  }
  return {flowIR,verify,observe,compare,summary,condition};
})();
