// A deliberately small JavaScript grammar. Unknown syntax is opaque. No eval,
// Function, VM, property access on a live object, or execution of existing code.
(core=>{
  const {check,identifier}=core;
  const safeKey=k=>identifier(k) && /^[a-zA-Z_]\w*$/.test(k) && !['constructor','prototype','__proto__'].includes(k);
  function parse(code) {
    check(typeof code==='string' && code.length<=8000,'script_unresolved');
    const token=/\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\r\n]|\\["\\\/bfnrt]|\\u[\da-fA-F]{4})*"|'(?:[^'\\\r\n]|\\['\\bfnrt])*'|[a-zA-Z_]\w*|\d+(?:\.\d+)?|===|\|\||[=.;()+?:]/y;
    const parts=[];
    let i=0,newline=false;
    while(i<code.length) {
      token.lastIndex=i;
      const s=token.exec(code)?.[0];
      check(s && parts.length<512,'script_unresolved');
      i+=s.length;
      if(/^[\s/]/.test(s)) {newline||=/[\r\n\u2028\u2029]/.test(s);continue;}
      check(!newline || parts.at(-1)!=='return','script_unresolved');
      newline=false;parts.push(s);
    }
    let at=0;
    const eat=s=>parts[at]===s && !!(++at);
    const need=s=>check(eat(s),'script_unresolved');
    function expr(min=0,depth=0) {
      check(depth<32,'depth');
      let node;
      const s=parts[at++];
      if(s==='(') {node=expr(0,depth+1);need(')');}
      else if(/^['"]/.test(s)) node={kind:'string'};
      else if(/^\d/.test(s)) node={kind:'number'};
      else if(['true','false'].includes(s)) node={kind:'boolean'};
      else if(s==='null') node={kind:'null'};
      else {
        check(safeKey(s),'script_unresolved');
        const path=[s];
        while(eat('.')) {const name=parts[at++];check(safeKey(name),'script_unresolved');path.push(name);}
        node={kind:'path',path};
      }
      const precedence=new Map([['?',1],['||',2],['===',3],['+',4]]);
      while((precedence.get(parts[at]) || 0)>min) {
        const op=parts[at++],args=[node,expr(op==='?'?0:precedence.get(op),depth+1)];
        if(op==='?') {need(':');args.push(expr(0,depth+1));}
        node={kind:op,args};
      }
      return node;
    }
    const declarations=[];
    while(eat('var') || eat('let') || eat('const')) {
      const name=parts[at++];
      check(safeKey(name) && !['fd_data','inputs','outputs','return'].includes(name),'script_unresolved');
      need('=');declarations.push({name,value:expr()});need(';');
    }
    need('return');
    const result=expr();eat(';');check(at===parts.length,'script_unresolved');
    return {declarations,result};
  }
  function analyze(flow,target,code,expected) {
    const refs=[],locals=new Map(),dest=flow.steps.find(s=>s.id===target);
    function resolve(path) {
      if(locals.has(path[0])) path=[...locals.get(path[0]).path,...path.slice(1)];
      const [root,key,...tail]=path;
      check(root==='fd_data' && key && tail.length,'script_unresolved');
      if(['flow_var','subflow_inputs','action_inputs'].includes(key)) {
        const entries=key==='flow_var'?flow.variables:flow[key];
        const type=entries?.find(f=>f.name===tail.join('.'))?.type;
        refs.push({kind:key,output:tail.join('.')});
        check(type && (key!=='flow_var' || dest.reads?.includes(tail.join('.'))),'script_unresolved');
        return type;
      }
      const m=/^_([1-9]\d*)__([a-zA-Z_]\w*)$/.exec(key);
      const src=key==='trigger'?flow.steps[0]:m && flow.steps[Number(m[1])];
      check(flow.steps[0]?.kind==='trigger' && src && (key==='trigger' || src.scriptName===m[2]),'script_unresolved');
      if(src.scriptName==='look_up_record' && tail[0]==='record') tail[0]='Record';
      const output=tail.join('.'),found=src.outputs.filter(o=>o.name===output);
      check(found.length===1 && ['string','number','integer','boolean','reference'].includes(found[0].type),'script_unresolved');
      refs.push({kind:key==='trigger'?'trigger':'action',source:src.id,output,ordinal:m?Number(m[1]):0});
      return found[0].type;
    }
    function infer(n) {
      if(n.kind==='path') {
        if(n.path.length===1 && locals.has(n.path[0])) return locals.get(n.path[0]).type;
        return resolve(n.path);
      }
      if(!n.args) return n.kind;
      const [a,b,c]=n.args.map(infer);
      if(n.kind==='===') return 'boolean';
      if(n.kind==='||') {check(a===b,'return_type');return a;}
      if(n.kind==='?') {check(a==='boolean' && b===c,'return_type');return b;}
      check(n.kind==='+' && a===b && ['string','number'].includes(a),'return_type');
      return a;
    }
    try {
      const {declarations,result}=parse(code);
      for(const d of declarations) {
        check(!locals.has(d.name),'script_unresolved');
        locals.set(d.name,{type:infer(d.value),path:d.value.path || []});
      }
      const type=infer(result);
      check(type===expected && type!=='reference','return_type');
      const dependencies=refs.filter(r=>r.source);
      const probe=core.model(flow);
      probe.steps.find(s=>s.id===target).pills.push(...dependencies);
      check(!core.dependencies(probe).problems.length,'dependency');
      return {resolved:true,refs,returnType:type};
    } catch(e) {return {resolved:false,refs,reason:e.message==='return_type'?'return_type':'script_unresolved'};}
  }
  function attachValues(flow,rows) {
    for(const [i,row] of rows.entries()) {
      const step=flow.steps[i+1];
      step.flowValues={};
      for(const input of row.flowValues || []) {
        const {name,kind,type,fingerprint,code}=input;
        check(identifier(name) && !Object.hasOwn(step.flowValues,name) && safeKey(name),'incomplete');
        const dependencies=(input.dependencies || []).map(({source,output})=>({
          source:source==='trigger'?flow.steps[0].id:flow.steps.find(s=>s.instance===source)?.id,output}));
        const value={kind,returnType:type,fingerprint,dependencies,empty:input.empty===true,scriptable:input.scriptable===true};
        if(kind==='inline_script') {
          const analysis=analyze(flow,step.id,code,type);
          Object.assign(value,{mode:'script',resolved:analysis.resolved,dependencies:analysis.refs});
          if(!analysis.resolved) {step.editable=false;step.blocked=analysis.reason;}
          for(const ref of analysis.refs) if(ref.source) step.pills.push({...ref,input:name});
        }
        step.flowValues[name]=value;
      }
    }
    return flow;
  }
  function scriptSafety(flow) {
    for(const s of flow.steps) {
      check(!s.blocked,s.blocked || 'script_unresolved');
      for(const ref of s.pills) if(ref.ordinal!==undefined)
        check(flow.steps[ref.ordinal]?.id===ref.source,'script_renumber');
    }
  }
  // The expression compiler takes a typed tree, never code supplied by a tool.
  function expression(flow,target,ast) {
    const refs=[];
    let count=0;
    function build(v,depth=0) {
      check(v && typeof v==='object' && !Array.isArray(v) && ++count<=24 && depth<=5,'invalid_field');
      const keys=allowed=>check(Object.keys(v).every(k=>allowed.includes(k)),'invalid_field');
      if(v.kind==='literal') {
        keys(['kind','value']);check(typeof v.value==='string' && v.value.length<=200 && !/[\u0000-\u001f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(v.value),'invalid_field');
        return {text:JSON.stringify(v.value),read:()=>v.value};
      }
      if(v.kind==='pill') {
        keys(['kind','source','output']);
        const {source,output}=core.resolveInput(flow,target,{name:'subject',type:'string'},{source:v.source,output:v.output});
        const ordinal=flow.steps.findIndex(s=>s.id===source),s=flow.steps[ordinal];
        check(ordinal===0?s.kind==='trigger' && /^current\.\w+$/.test(output):
          s.scriptName==='look_up_record' && /^Record\.(?:number|short_description)$/.test(output),'script_unresolved');
        refs.push({source,output,ordinal});
        const path=ordinal===0?'trigger.'+output:'_'+ordinal+'__look_up_record.'+output.replace(/^Record\./,'record.');
        return {text:'fd_data.'+path,read:values=>{
          const value=values[source]?.[output];check(value===null || typeof value==='string','return_type');return value;
        }};
      }
      keys(['kind','operation','returnType','arguments']);
      check(v.kind==='expression' && v.returnType==='string' && Array.isArray(v.arguments) &&
        ['concat','ifEmpty'].includes(v.operation) && v.arguments.length>=2 && v.arguments.length<=(v.operation==='concat'?6:2),'invalid_field');
      const args=v.arguments.map(item=>build(item,depth+1)),[a,b]=args;
      if(v.operation==='concat') return {text:'('+args.map(a=>a.text).join(' + ')+')',read:values=>args.map(a=>String(a.read(values))).join('')};
      return {text:'('+a.text+' === null || '+a.text+' === "" ? '+b.text+' : '+a.text+')',
        read:values=>{const value=a.read(values);return value===null || value===''?b.read(values):value;}};
    }
    const result=build(ast),code='return '+result.text+';';
    check(code.length<=4000 && analyze(flow,target,code,'string').resolved,'script_unresolved');
    return {refs,code,evaluate:result.read};
  }
  function scriptSupport({permission,scope,context,scriptable,adapter,transforms=[]}={},policy='auto') {
    const generate=permission===true && typeof scope==='string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(scope) &&
      context==='inline' && scriptable===true && policy==='auto';
    return {preserve:true,analyze:true,generate,write:generate && adapter===true,executed:false,apis:[],
      transforms:transforms.filter(t=>['concat','ifEmpty'].includes(t))};
  }
  function strategy(request,candidates,policy='auto') {
    const order=['pill','transform','custom_action','subflow','inline_script'];
    const eligible=candidates.filter(c=>order.includes(c.kind) && c.available===true && c.verified===true &&
      (c.kind!=='inline_script' || policy==='auto') &&
      ['trigger','count','source','empty','timing','effects','returnType'].every(k=>Object.hasOwn(request,k) && core.same(c[k],request[k])));
    return eligible.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind))[0] || null;
  }
  function subjectPlan(flow,session,id,goal,access) {
    core.goalRefs(goal);
    scriptSafety(flow);
    const target=flow.steps.find(s=>s.id===id),parent=flow.steps.find(s=>s.id===target?.parent);
    const lookup=flow.steps.find(s=>s.id===parent?.condition?.source);
    check(target?.editable && target.kind==='action' && lookup?.incidentRecord &&
      parent.condition.operator==='not_empty' && parent.condition.output==='Record.assigned_to','missing_target');
    const field='subject',slot=target.flowValues?.[field];
    check(slot?.returnType==='string' && slot.kind==='literal' && slot.empty,'invalid_field');
    const support=scriptSupport({...access,scriptable:slot.scriptable,context:'inline'},goal.policy);
    const source=lookup.id,number={source,output:'Record.number'};
    const request={source,trigger:flow.steps[0].id,count:1,timing:parent.id,empty:goal.fallback ?? null,effects:[],returnType:'string'};
    const selected=strategy(request,[
      {...request,kind:'pill',available:!goal.fallback,verified:true},
      {...request,kind:'inline_script',available:support.write,verified:true}
    ],goal.policy);
    check(selected,'script_permission');
    const edited=structuredClone(flow),step=edited.steps.find(s=>s.id===id);
    let edit,detail;
    if(selected.kind==='pill') {
      const pill=core.resolveInput(flow,id,{name:field,type:'string'},number);
      step.pills.push({...pill,input:field});
      const value='{{'+lookup.instance+'.'+number.output+'}}';
      edit={field,type:'string',value,picker:{origin:(lookup.order-1)+' - '+lookup.name,
        type:'string',path:lookup.outputs.find(o=>o.name===number.output).path}};
      detail=core.sourceLabel(flow,pill);
    } else {
      const literal=value=>({kind:'literal',value});
      const expr=(operation,...args)=>({kind:'expression',operation,returnType:'string',arguments:args});
      const ast=expr('concat',{kind:'pill',...number},literal(' · '),expr('ifEmpty',
        {kind:'pill',source,output:'Record.short_description'},literal(goal.fallback)));
      const compiled=expression(flow,id,ast);
      const sample=compiled.evaluate({[source]:{'Record.number':'INC001','Record.short_description':''}});
      for(const ref of compiled.refs) step.pills.push({...ref,input:field});
      edit={field,type:'inline_script',value:compiled.code};
      detail=core.sourceLabel(flow,number)+' + '+core.sourceLabel(flow,{source,output:'Record.short_description'})+
        '\n  string · INC001 + "" → '+sample+'\n  '+compiled.code;
    }
    step.change='updated';step.inputs[field]=edit.value;
    step.flowValues[field]={kind:selected.kind,returnType:'string',dependencies:step.pills.filter(p=>p.input===field)};
    check(!core.dependencies(edited).problems.length,'dependency');
    const changed=new Set([id]),preview=[core.previewRows(flow,changed),core.previewRows(edited,changed)];
    preview[0][target.order-1].text+='\n  Subject · ""';
    preview[1][target.order-1].text+='\n  Subject ← '+detail;
    return {operation:'core',session,before:flow,after:edited,notifyRef:id,subject:{goal,access},preview,
      commands:[{previous:flow,expected:edited,id,kind:'action',edit}]};
  }
  function verifySubject(plan,access) {
    try {
      if(!core.same(plan.subject.access,access)) return false;
      const regenerated=subjectPlan(plan.before,plan.session,plan.notifyRef,plan.subject.goal,access);
      return core.same(plan.commands,regenerated.commands) && core.same(plan.preview,regenerated.preview);
    } catch {return false;}
  }
  Object.assign(core,{analyze,attachValues,scriptSafety,expression,scriptSupport,strategy,subjectPlan,verifySubject});
})(globalThis.flokyCore);
