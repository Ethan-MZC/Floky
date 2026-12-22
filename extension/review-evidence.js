// Evaluate the saved output comparisons separately from incident predictions.
// Each case uses the same sampled output every time the same pill is read.
// Explore one Do Until iteration, never run a script or a Studio action.
globalThis.flokyReviewEvidence=report=>{
  const {rows,paths,issues,links}=report;
  const evidence=report.evidence=[];
  const note=(row,code,props={})=>({step:row.step.id,code,...props});
  const show=(row,code,props)=>evidence.push(note(row,code,props));
  const bad=(row,code)=>issues.push(note(row,code));
  const checked=new Set(),assigned=new Set(),domains=new Map(),sources=new Map(),assumed=new Set();
  const testsFor=row=>row.inputs.find(i=>i.name==='condition')?.tests;
  const keyOf=t=>t.source+'.'+t.output;
  const until=row=>row.step.kind==='loop' && row.step.studioType==='DOUNTIL';
  const isVariable=t=>t.source==='flow_variable' && !rows.has(t.source);
  const actionRef=(row,t)=>{
    const source=rows.get(t.source);
    return source && source.type!=='logic' && (until(row) && source.parent===row.id ||
      source.order<row.order && source.path.every((id,i)=>row.path[i]===id));
  };
  for(const row of paths.items) {
    const guarded=issues.some(i=>i.step===row.step.id && ['reviewOrder','reviewBranch','reviewRequired','reviewPartial'].includes(i.code));
    if(row.callInputs && !guarded && !issues.some(i=>i.step===row.step.id && i.code==='reviewUnresolved'))
      show(row,'reviewCallInputs',{output:row.inputs.map(i=>i.name).join(', ')});
    if(row.protectedRefs && !guarded && !issues.some(i=>i.step===row.step.id && i.code==='reviewUnresolved')) show(row,'reviewProtected');
    for(const input of row.inputs) {
      if(input.group) {
        if(input.active===true) show(row,'reviewGroup');
        else bad(row,input.active===false?'reviewInactiveGroup':'reviewGroupUnknown');
      }
      if(input.schedule) show(row,'reviewSchedule');
      if(input.scriptRef && report.trigger && !rows.has('trigger'))
        show(row,'reviewScriptRef',{input:input.name,output:input.refs[0].output+'.'+input.scriptRef+'()'});
      if(input.property) {
        if(typeof input.boolean==='boolean') show(row,'reviewProperty',{output:String(input.boolean),input:input.name});
        else bad(row,({unavailable:'reviewPropertyRecordUnknown',type:'reviewPropertyTypeUnknown',
          value:'reviewPropertyValueUnknown'})[input.reason] || 'reviewPropertyUnknown');
      }
    }
    if(row.assignment && row.step.kind==='logic' && !guarded && row.inputs.length &&
       row.inputs.every(i=>typeof i.boolean==='boolean' || i.property ||
         i.direct && i.type==='boolean' && actionRef(row,i.refs[0]))) {
      assigned.add(row.step.id);
      for(const i of row.inputs) {
        const source=i.direct && rows.get(i.refs[0].source);
        show(row,'reviewAssignment',{input:i.name,output:source?'#'+source.order+'.'+i.refs[0].output:
          i.property?'gs.getProperty()':String(i.boolean)});
      }
    }
    const tests=testsFor(row);
    if(!tests || guarded || !(['if','elseif'].includes(row.step.kind) || until(row)) ||
        !tests.every(t=>isVariable(t) || actionRef(row,t))) continue;
    if(tests.some(t=>t.type && !(typeof t.value==='number'?['integer','number','decimal','long','float','string']:
      typeof t.value==='boolean'?['boolean','truefalse','string']:['choice','string']).includes(t.type) ||
      t.choices && !t.choices.includes(t.value))) {
      bad(row,'reviewSchemaRisk');continue;
    }
    if(tests.some(t=>!isVariable(t) && !t.type)) assumed.add(row.id);
    checked.add(row.id);
    for(const t of tests) {
      if(isVariable(t)) continue;
      const key=keyOf(t),values=domains.get(key) || new Set();
      if(typeof t.value==='boolean') {values.add(false);values.add(true);}
      else if(typeof t.value==='number') {
        values.add(t.value);
        values.add(t.value+(['<','>='].includes(t.op)?-1:1));
      } else if(t.choices) for(const option of t.choices) values.add(option);
      else {
        for(const option of t.examples || []) values.add(option);
        values.add(t.value);values.add('other');
      }
      domains.set(key,values);
    }
  }
  paths.warnings=paths.warnings.filter(i=>i.code!=='reviewControlUnknown' || !assigned.has(i.step));
  if(!checked.size) return;

  // Limit total work and reject incomplete coverage rather than infer success
  // from a truncated set of alternatives.
  for(const row of paths.items) if(assigned.has(row.step.id)) for(const i of row.inputs) {
    if(i.property) domains.set(row.id+'.'+i.name,new Set([false,true]));
    if(i.direct && !domains.has(keyOf(i.refs[0]))) domains.set(keyOf(i.refs[0]),new Set([false,true]));
  }
  const cases=[...domains].map(([key,values])=>[key,[...values]]);
  const count=cases.reduce((n,[,v])=>n*v.length,1);
  if(count>8192 || count*paths.items.length>500000 || cases.length>64) {
    bad(paths.items.find(r=>checked.has(r.id)),'reviewBudgetUnknown');return;
  }
  const metrics=new Map(),facts=new Map();
  const compare=(a,op,b)=>{
    if(typeof a!==typeof b) return;
    switch(op) {
      case '=':return a===b;
      case '!=':return a!==b;
      case '>':return a>b;
      case '>=':return a>=b;
      case '<':return a<b;
      case '<=':return a<=b;
    }
  };
  const and=(a,b)=>a===false || b===false?false:a && b;
  const or=(a,b)=>a===true || b===true?true:a===undefined || b===undefined?undefined:false;
  let evaluated=0,repeats=0;
  const examples=new Map();
  for(let c=0;c<count;c++) {
    let index=c;
    for(const [key,values] of cases) {
      facts.set(key,values[index%values.length]);index=Math.floor(index/values.length);
    }
    const seen=new Set(),vars=new Map(),route=[];
    function test(row) {
      if(!checked.has(row.id)) return;
      let result=false,group=true,clause;
      const m=metrics.get(row.id) || {yes:0,no:0,unknown:0};
      metrics.set(row.id,m);
      const tests=testsFor(row);
      for(const t of tests) {
        let value;
        if(isVariable(t)) {
          const writer=vars.get(t.output),key=row.id+'|'+t.output;
          if(!sources.has(key)) sources.set(key,new Set());
          sources.get(key).add(writer?.id);
          value=writer?.value;
        } else if(seen.has(t.source)) value=facts.get(keyOf(t));
        const v=compare(value,t.op,t.value);
        if(t.join==='^OR') clause=or(clause,v);
        else {
          if(t!==tests[0]) {
            group=and(group,clause);
            if(t.join==='^NQ') {result=or(result,group);group=true;}
          }
          clause=v;
        }
      }
      result=or(result,and(group,clause));
      m[result===true?'yes':result===false?'no':'unknown']++;
      return result;
    }
    function walk(siblings) {
      let taken;
      for(const row of siblings) {
        const kind=row.step.kind;
        if(kind==='if') taken=false;
        if(['if','elseif','else'].includes(kind)) {
          if(taken===undefined) return 'unknown';
          if(taken) continue;
          taken=kind==='else' || test(row);
          if(taken===undefined) return 'unknown';
          if(taken) {
            route.push(row.order);
            const end=walk(row.children);
            if(end) return end;
          }
          continue;
        }
        taken=undefined;
        route.push(row.order);
        if(kind==='end') return 'end';
        if(until(row)) {
          const end=walk(row.children);
          if(end) return end;
          const done=test(row);
          if(done===undefined) return 'unknown';
          if(!done) {repeats++;return 'repeat';}
        } else if(assigned.has(row.step.id)) {
          for(const i of row.inputs) {
            const value=i.property?facts.get(row.id+'.'+i.name):i.direct?
              (seen.has(i.refs[0].source)?facts.get(keyOf(i.refs[0])):undefined):i.boolean;
            vars.set(i.name,{id:row.id,value});
          }
        } else if(row.type==='logic' || row.children.length) return 'unknown';
        seen.add(row.id);
      }
    }
    const outcome=walk(paths.roots) || 'finish';
    if(outcome!=='unknown') {
      evaluated++;
      const key=outcome+'|'+route.join(',');
      if(!examples.has(key) && examples.size<128) examples.set(key,{outcome,route});
    }
  }
  report.simulation={count,evaluated,repeats,examples:[...examples.values()]};
  if(evaluated<count) bad(paths.items.find(r=>checked.has(r.id)),'reviewCasesUnknown');
  for(const row of paths.items) {
    const m=metrics.get(row.id);
    if(!m) continue;
    for(const t of testsFor(row).filter(isVariable)) {
      const writers=sources.get(row.id+'|'+t.output);
      if(!writers?.size) continue;
      const ids=[...writers].filter(Boolean);
      if(!ids.length) continue;
      const index=issues.findIndex(i=>i.step===row.step.id && i.code==='reviewUnresolved' &&
        i.input==='condition' && i.output===t.output);
      if(index<0) continue;
      if(!writers.has(undefined)) issues.splice(index,1);
      else issues[index].code='reviewUnassigned';
      for(const id of ids) links.push(note(row,'reviewVariableLink',{source:rows.get(id).step.id,output:t.output,input:'condition'}));
      show(row,'reviewWriters',{output:ids.map(id=>'#'+rows.get(id).order).join(', '),input:t.output});
    }
    if(m.unknown) continue;
    const expression=testsFor(row).map((t,i)=>(i?t.join==='^NQ'?' OR ':t.join==='^OR'?' OR ':' AND ':'')+
      (isVariable(t)?'':('#'+rows.get(t.source).order+'.'))+t.output+' '+t.op+' '+
      (t.choices?t.labels[t.choices.indexOf(t.value)]:t.exampleLabel || t.value)).join('');
    show(row,assumed.has(row.id)?'reviewAssumedCases':until(row)?'reviewUntilCases':'reviewGuardCases',
      {expression,yes:m.yes,no:m.no});
    if(assumed.has(row.id)) continue;
    paths.warnings=paths.warnings.filter(i=>!(i.step===row.step.id &&
      ['reviewGuardUnknown','reviewLoopUnknown'].includes(i.code)));
    if(!m.yes || !m.no) bad(row,'reviewSingleOutcome');
  }
};

// An AI may prioritize synthetic routes, never add a route or decide a verdict.
globalThis.flokyReviewSample=report=>{
  const candidates=[],seen=new Set();
  for(const {outcome,route} of report.simulation?.examples || []) {
    const key=outcome+'|'+route.at(-1);
    if(seen.has(key) || !['repeat','end','finish'].includes(outcome) ||
       !route.length || route.length>80 || !route.every(Number.isSafeInteger)) continue;
    seen.add(key);
    candidates.push({id:candidates.length+1,outcome,route});
    if(JSON.stringify(candidates).length>1750) {candidates.pop();break;}
    if(candidates.length===10) break;
  }
  if(candidates.length<2) return;
  const prompt='Do not use tools. Select 1 to 3 test routes maximizing distinct outcomes and step coverage. '+
    'Return only a JSON array of unique numeric candidate ids in priority order. Candidates '+JSON.stringify(candidates);
  return {prompt,parse(text){
    const ids=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
    if(!Array.isArray(ids) || !ids.length || ids.length>3 || new Set(ids).size!==ids.length ||
      !ids.every(i=>Number.isInteger(i) && i>0 && i<=candidates.length)) throw Error('reviewRankFailed');
    return ids.map(i=>candidates[i-1]);
  }};
};
