// Evaluate a finite set of trigger values. Unknown guards remain two-way
// branches. Nothing in a stored expression is executed.
globalThis.flokyReviewPaths=(()=>{
  const NO=0,YES=1,MAY=2;
  const and=(a,b)=>a===NO || b===NO?NO:a===YES && b===YES?YES:MAY;
  const or=(a,b)=>a===YES || b===YES?YES:a===NO && b===NO?NO:MAY;
  const not=a=>a===MAY?MAY:1-a;
  const start=(report,source)=>!!report.trigger && !report.rows.has(source) &&
    (source==='trigger' || source==='Created_1' && report.trigger.created);
  function guard(report,row) {
    const tests=row.inputs.find(i=>i.name==='condition')?.clauses;
    if(!tests?.length || tests.some(t=>!start(report,t.source))) return null;
    return tests;
  }
  function matches(conditions,facts) {
    if(!conditions) return MAY;
    let result=YES;
    for(const {field,op,value} of conditions) {
      if(facts[field]===undefined) result=MAY;
      else if((facts[field]===value)!==(op==='=')) return NO;
    }
    return result;
  }
  function recipient(report,row) {
    const input=row.inputs.find(i=>['ah_to','to','recipients'].includes(i.name));
    if(!input?.direct || input.refs.length!==1) return 'unknown';
    const {source,output}=input.refs[0];
    if(!start(report,source)) return 'unknown';
    if(output==='current.assigned_to.email') return 'assigned';
    if(output==='current.assignment_group.manager.email') return 'manager';
    return 'unknown';
  }
  // The interpreter walks each sibling list in order. A returning branch
  // can reach the next statement. End Flow and Exit Loop cannot fall through.
  function evaluate(model,facts) {
    const state=new Uint8Array(model.items.length);
    function walk(children,incoming) {
      let reach=incoming;
      for(let i=0;i<children.length;i++) {
        const row=children[i],kind=row.step.kind;
        state[row.index]=reach;
        if(kind==='if') {
          let rest=reach,joins=NO,exhausted=false,canStop=false;
          do {
            const part=children[i],otherwise=part.step.kind==='else';
            const test=otherwise?YES:matches(part.tests,facts);
            const take=and(rest,test);
            state[part.index]=take;
            joins=or(joins,walk(part.children,take));
            if(take!==NO && part.mayStop) canStop=true;
            rest=and(rest,not(test));
            exhausted=otherwise;
            if(otherwise || !['elseif','else'].includes(children[i+1]?.step.kind)) break;
            i++;
          } while(true);
          if(canStop) reach=or(joins,exhausted?NO:rest);
        } else if(kind==='end' || kind==='exitloop') {
          reach=NO;
        } else if(kind==='loop') {
          const until=row.step.studioType==='DOUNTIL';
          const first=row.step.studioType==='WHILE'?matches(row.tests,facts):until?YES:MAY;
          walk(row.children,and(reach,first));
          // Iteration counts, break paths and loop termination aren't proven.
          if(row.children.some(n=>n.mayStop) || row.step.studioType!=='FOREACH') reach=and(reach,MAY);
        } else if(kind==='parallel' || kind==='logic' || kind==='else' || kind==='elseif' || row.children.length) {
          walk(row.children,and(reach,MAY));
          reach=and(reach,MAY);
        }
      }
      return reach;
    }
    walk(model.roots,model.filter===undefined?YES:matches(model.filter,facts));
    return state;
  }
  function build(report) {
    const items=[],roots=[],byId=new Map(),fields=new Set(),warnings=[];
    const warn=(row,code,extra={})=>warnings.push({step:row.step.id,code,...extra});
    for(const data of report.rows.values()) {
      const parent=byId.get(data.parent);
      const row={...data,index:items.length,children:[],tests:guard(report,data),
        inLoop:!!parent && (parent.inLoop || parent.step.kind==='loop'),recipient:recipient(report,data)};
      (parent?.children || roots).push(row);items.push(row);byId.set(row.id,row);
      for(const t of row.tests || []) fields.add(t.field);
    }
    const model={items,roots,byId,warnings,filter:report.trigger?.filter,fields};
    if(model.filter===null) warnings.push({step:report.trigger.step.id,code:'reviewGuardUnknown'});
    for(const t of model.filter || []) fields.add(t.field);
    // Unknown conditions make both arms possible individually. They still
    // cannot both run on one visit to that branch.
    for(const siblings of [roots,...items.map(row=>row.children)]) {
      let first=null;
      for(const row of siblings) {
        if(row.step.kind==='if') first=row.id;
        else if(!['else','elseif'].includes(row.step.kind)) first=null;
        row.fork=first;
        if(row.step.kind==='else') first=null;
      }
    }
    function exclusive(a,b) {
      for(let i=0;i<Math.min(a.path.length,b.path.length);i++) {
        if(a.path[i]===b.path[i]) continue;
        const left=byId.get(a.path[i]),right=byId.get(b.path[i]);
        return left.fork && left.fork===right.fork;
      }
      return false;
    }
    for(let i=items.length-1;i>=0;i--) {
      const row=items[i];
      row.mayStop=['end','exitloop','parallel','logic','loop'].includes(row.step.kind) || row.children.some(n=>n.mayStop);
    }
    // 0 represents other or unset priorities. Never assume P1–P5 exhaust a
    // customized instance. Expand other fields only when a guard uses them.
    let cases=[{}];
    for(const field of fields) cases=cases.flatMap(c=>(field==='priority'?[0,1,2,3,4,5]:[true,false])
      .map(v=>({...c,[field]:v})));
    cases=cases.filter(c=>!(c.assignment_group===false && c['assignment_group.manager']));
    const runs=cases.map(c=>evaluate(model,c)),mails=new Map();
    for(const row of items) {
      const kind=row.step.kind;
      row.possible=runs.filter(s=>s[row.index]!==NO);
      if(!row.possible.length && (!row.parent || byId.get(row.parent).possible.length)) {
        const contradictory=['if','elseif'].includes(kind) && row.tests && cases.every(c=>matches(row.tests,c)===NO);
        warn(row,contradictory?'reviewContradiction':'reviewUnreachable');
        continue;
      }
      if(['if','elseif'].includes(kind) && !row.tests) warn(row,'reviewGuardUnknown');
      if(kind==='parallel' || kind==='logic') warn(row,'reviewControlUnknown');
      if(kind==='loop' && row.step.studioType!=='FOREACH' && !row.children.some(n=>n.mayStop))
        warn(row,row.tests?'reviewLoopInvariant':'reviewLoopUnknown');
      if(row.inLoop && row.effect==='lookup') warn(row,'reviewLoopQuery');
      if(row.inLoop && row.effect==='mail') warn(row,'reviewLoopMail');
      if(row.effect==='mail' && !row.partial) {
        const to=row.inputs.find(i=>['ah_to','to','recipients'].includes(i.name));
        const subject=row.inputs.find(i=>['ah_subject','subject'].includes(i.name));
        if(to?.digest && subject?.digest && !to.missing) {
          const key=to.digest+'|'+subject.digest;
          const slots=mails.get(key) || new Map();
          const previous=row.possible.map(s=>slots.get(s)).find(other=>other && !exclusive(row,other));
          if(previous) warn(row,'reviewDuplicateMail',{source:previous.step.id});
          for(const path of row.possible) slots.set(path,row);
          mails.set(key,slots);
        }
      }
      if(report.trigger?.incident) for(const input of row.inputs) {
        if(!input.direct || !input.type || !start(report,input.refs[0].source)) continue;
        const output=input.refs[0].output;
        const actual=new Map([['current.active','boolean'],['current.number','string'],
          ['current.assigned_to','reference'],['current.assignment_group','reference'],
          ['current.assignment_group.manager','reference'],['current.assigned_to.email','string'],
          ['current.assignment_group.manager.email','string']]).get(output);
        if(actual && input.type!=='string' && actual!==input.type)
          warn(row,'reviewTypeRisk',{input:input.name,output,source:report.trigger.step.id});
      }
    }
    for(const row of items) delete row.possible;
    return model;
  }
  // Only explicit checks use the read-only route. Empty text means a
  // structural review. Preserve ordinary chat, drafts and edit commands.
  function reviewIntent(input) {
    const s=input.trim();
    if(/^\/check(?:\s|$)/i.test(s)) return s.slice(6).trim();
    if(/^(?:\/|주석|(?:note|annotate)\b)|(?:수정|변경|추가|삭제|생성|만들|고쳐|바꿔|실행)(?:해|하|줘|주|고|서|기|할|요|도|\s|$)|\b(?:edit|change|create|add|delete|fix|execute|run)\b/i.test(s)) return null;
    const ko=s.match(/(?:검증|검사|확인)(?:을|를)?\s*(?:해\s*(?:볼래|볼까|주실래|줄래|줄\s*수\s*있어|줘|주세요|봐|보자|봐줘)?|부탁(?:해|해요)?|하자)?(?:요)?[.!?…~\s]*$/);
    const en=s.match(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:verify|validate|check|review)\b(?:\s+(?:that|if|whether))?[\s,:-]*/i);
    if(!ko && !en) return null;
    let goal=(ko?s.slice(0,ko.index):s.slice(en[0].length)).trim();
    if(ko && ko[0].startsWith('확인') && !/되는지|맞는지|하는지|인지|메일|로그|flow|플로우/i.test(goal)) return null;
    // A request for the current graph has no business goal to send to a model.
    if(/^(?:(?:지금|현재|열려\s*있는|열린|저장된|해당|이|전체|모든)\s*)*(?:flow|플로우|흐름|단계)?(?:의|를|을)?\s*(?:(?:모든\s*단계|전체\s*단계|단계|전부|전체|모두|다)(?:를|을)?\s*)*[?.!]*$/i.test(goal) ||
       /^(?:(?:this|the|current|open|entire|whole|all|steps|of|in)\s+)*(?:flow|steps)[?.!]*$/i.test(goal)) return '';
    return goal;
  }
  // A suggestion can only scope a preview, never mutate a Flow.
  function suggest(text) {
    const normalized=text.trim().toLowerCase();
    const levels=[...normalized.matchAll(/(?:\bp\s*|priority\s*(?:is\s*)?|우선순위[가는]?\s*)([1-5])(?!\d)/g)];
    const mail=/email|e-mail|mail|메일|이메일/.test(normalized);
    const log=/\blog(?:ging)?\b|로그|기록/.test(normalized);
    const lookup=/look ?up|조회/.test(normalized);
    const manager=/그룹\s*관리자|그룹장|group\s*manager/.test(normalized);
    const assigned=/담당자|assignee|assigned to/.test(normalized);
    if(!mail && !log && !lookup || levels.length>1 || mail && lookup || lookup && log ||
       !levels.length && /우선순위|priority|\bp\d/.test(normalized) ||
       /제외|금지|보내지|이상|이하|주말|영업일|근무시간|담당자\s*(?:의\s*)?(?:이?메일|주소)[이가]?\s*없|except|never|do not|don't|unless|not\s+p[1-5]|weekend|business hours|no email address/.test(normalized) ||
       manager && (!assigned || !/없|미지정|비어|unassigned|otherwise|missing|empty|no assignee|fallback/.test(normalized)) ||
       (mail && log && !/공통|항상|모두|매번|always|every/.test(normalized))) return null;
    return {target:mail?'mail':log?'log':'lookup',priority:Number(levels[0]?.[1] || 0),
      audience:mail && assigned?(manager?'fallback':'assigned'):'any',common:mail && log};
  }
  // The model proposes a closed rule, never a field path, query or command.
  function interpret(raw) {
    let r;
    try {r=JSON.parse(raw);} catch {return null;}
    if(!r || Object.keys(r).sort().join()!=='audience,common,priority,status,target' ||
        r.status!=='ok' || !['mail','log','lookup'].includes(r.target) ||
        !Number.isInteger(r.priority) || r.priority<0 || r.priority>5 ||
        !['any','assigned','fallback'].includes(r.audience) || r.target!=='mail' && r.audience!=='any' ||
        typeof r.common!=='boolean' || r.common && r.target==='log') return null;
    const {target,priority,audience,common}=r;
    return {target,priority,audience,common};
  }
  async function checkFields(audience,read,guards=[]) {
    // Resolve inherited fields through the instance dictionary. A customized
    // reference must not silently change the meaning of the recipient.
    const checks=[['incident','priority',['integer','choice','string']]];
    if(audience!=='any' || guards.includes('assigned_to')) checks.push(['incident','assigned_to','sys_user']);
    if(audience!=='any') checks.push(['sys_user','email',['email','string']]);
    const manager=audience==='fallback' || guards.includes('assignment_group.manager');
    if(manager || guards.includes('assignment_group')) checks.push(['incident','assignment_group','sys_user_group']);
    if(manager) checks.push(['sys_user_group','manager','sys_user']);
    if(guards.includes('active')) checks.push(['incident','active',['boolean']]);
    const results=await Promise.all(checks.map(async ([table,field,expected])=>{
      const entry=await read({dictionary:{table,field}});
      if(!entry?.field || entry.field.name!==field) return 'unknown';
      const ok=Array.isArray(expected)?expected.includes(entry.field.type):
        entry.field.type==='reference' && expected===entry.field.table;
      return ok?'verified':'mismatch';
    }));
    return results.includes('mismatch')?'mismatch':results.includes('unknown')?'unknown':'verified';
  }
  function scenarios(rule,fields=new Set()) {
    const cases=[];
    for(const priority of [rule.priority,...[1,2,3,4,5,0].filter(p=>p!==rule.priority)]) {
      if(rule.audience==='any') {cases.push({priority});continue;}
      cases.push({priority,assigned_to:true});
      if(rule.audience==='fallback') {
        for(const [group,manager] of [[true,true],[true,false],[false,false]])
          cases.push({priority,assigned_to:false,assignment_group:group,'assignment_group.manager':manager});
      } else cases.push({priority,assigned_to:false});
    }
    let expanded=cases;
    for(const field of ['assigned_to','assignment_group','assignment_group.manager','active']) {
      if(!fields.has(field) && !(field==='assignment_group' && fields.has('assignment_group.manager'))) continue;
      expanded=expanded.flatMap(c=>c[field]===undefined?[{...c,[field]:true},{...c,[field]:false}]:[c]);
    }
    return expanded.filter(c=>!(c.assignment_group===false && c['assignment_group.manager']));
  }
  function expected(rule,facts) {
    if(rule.priority && facts.priority===undefined) return null;
    if(rule.priority && facts.priority!==rule.priority) return 'skip';
    if(rule.audience==='any') return 'run';
    if(facts.assigned_to===undefined) return null;
    if(facts.assigned_to) return 'assigned';
    if(rule.audience!=='fallback') return 'skip';
    if(facts.assignment_group===false || facts['assignment_group.manager']===false) return 'unavailable';
    return facts['assignment_group.manager']===true?'manager':null;
  }
  function targetRows(model,target) {
    return model.items.filter(row=>row.effect===target || 'step:'+row.id===target);
  }
  function verdict(targets,expectation,read,uncertain=false,atLeastOne=false) {
    if(!expectation) return {status:'unknown'};
    const observed=targets.map(row=>({row,...read(row)}));
    const running=observed.filter(o=>o.state===YES);
    const needs=!['skip','unavailable'].includes(expectation);
    const bad=running.find(o=>!needs || expectation!=='run' && o.recipient!=='unknown' && o.recipient!==expectation);
    const unknown=observed.find(o=>o.state===MAY || o.state===YES && !['skip','run'].includes(expectation) && o.recipient==='unknown');
    const status=bad?'mismatch':uncertain?'unknown':atLeastOne && running.length?'match':unknown?'unknown':
      expectation==='unavailable'?'blocked':needs && !running.length?'missing':
      running.length>1?'multiple':'match';
    // When some branches are absent from a report, link the goal to the
    // observed action while keeping the aggregate verdict uncertain.
    const chosen=bad || running[0] || unknown || observed[0];
    const outcome=!chosen || chosen.state===MAY?'unknown':chosen.state===NO?'skipped':
      ['assigned','manager'].includes(expectation)?chosen.recipient:'taken';
    return {status,row:chosen?.row,outcome};
  }
  function assess(model,rule,samples=scenarios(rule,model.fields)) {
    const results=[];
    for(const facts of samples) {
      const states=evaluate(model,facts);
      for(const target of rule.common?[rule.target,'log']:[rule.target]) {
        const expectation=target==='log' && rule.common?'run':expected(rule,facts);
        const candidates=targetRows(model,target);
        const {status,row,outcome}=verdict(candidates,expectation,r=>({state:states[r.index],recipient:r.recipient}),
          false,rule.common && target==='log');
        results.push({status,step:row?.step.id,facts,expectation,target,outcome});
      }
    }
    return results;
  }
  return {build,evaluate,reviewIntent,suggest,interpret,checkFields,assess,scenarios,expected,verdict,targetRows,NO,YES,MAY};
})();
