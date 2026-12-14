(core=>{
  const {check,identifier,tree,model,control,dependencies,same}=core;
  const fieldOps=['set_value','clear_value','set_reference','bind_data_pill'];
  const operations=['insert','move','duplicate','update','insert_branch','wrap_steps',...fieldOps];
  const literal=v=>typeof v==='string' && v.trim() && v.length<=500 &&
    !/[\x00-\x1f<>\u202a-\u202e\u2066-\u2069]|\{\{|\$\{|javascript:|fd_script:/i.test(v);
  function fields(obj,names) {
    check(obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).every(k=>names.includes(k)));
  }
  function validate(ops) {
    check(Array.isArray(ops) && ops.length);
    check(ops.length<=16 && new Set(ops.map(op=>op?.action_ref).filter(Boolean)).size<=4,'limit');
    for(const op of ops) {
      check(operations.includes(op?.type),'unsupported');
      if(fieldOps.includes(op.type)) {
        fields(op,op.type==='clear_value'?['type','target','field']:['type','target','field','value']);
        check(identifier(op.target) && identifier(op.field));
        if(op.type==='set_value') {
          if(typeof op.value==='object') fields(op.value,['field','operator','value']);
          else check(typeof op.value==='boolean' || Number.isFinite(op.value) || literal(op.value));
        }
        if(op.type==='set_reference') fields(op.value,['table','id']);
        if(op.type==='bind_data_pill') fields(op.value,['source','output']);
        continue;
      }
      const placement=['parent','position','after'];
      const allowed={
        insert:['kind','ref','name','action_ref','inputs',...placement],move:['target',...placement],
        duplicate:['target','ref'],update:['target','annotation'],
        insert_branch:['logic','condition','ref',...placement],wrap_steps:['targets','ref','condition']
      };
      fields(op,['type',...allowed[op.type]]);
      for(const key of ['target','after','ref','parent']) if(key in op && !(key==='parent' && op.parent===null)) check(identifier(op[key]));
      if('position' in op) check(!op.after && ['first','last'].includes(op.position));
      if(['insert','insert_branch','duplicate','wrap_steps'].includes(op.type)) check(identifier(op.ref));
      if(['move','update','duplicate'].includes(op.type)) check(identifier(op.target));
      if(op.type==='move') check('parent' in op || op.after);
      if(op.type==='insert') check(op.kind==='end_flow' ? !('name' in op) :
        ['action','subflow','custom_action'].includes(op.kind) && literal(op.name));
      if('action_ref' in op || 'inputs' in op) {
        check(op.type==='insert' && op.kind==='action' && /^action-[\da-f-]{36}$/.test(op.action_ref));
        if('inputs' in op) {
          check(Array.isArray(op.inputs) && op.inputs.length<=24);
          for(const input of op.inputs) {
            fields(input,['field','value']);
            check(identifier(input.field) && (typeof input.value==='boolean' || Number.isFinite(input.value) ||
              literal(input.value) || core.binding(input.value) || core.predicate(input.value)));
          }
        }
      }
      if(op.type==='update') check(literal(op.annotation));
      if(op.type==='wrap_steps') check(Array.isArray(op.targets) && op.targets.length>0 && op.targets.length<=32 &&
        op.targets.every(identifier) && new Set(op.targets).size===op.targets.length);
      if(op.type==='insert_branch') check(['if','else_if','else'].includes(op.logic) && (op.logic==='if' || op.after),'branch');
      if(op.type==='wrap_steps' || op.type==='insert_branch' && op.logic!=='else') {
        const c=op.condition;
        if(c?.source) {
          fields(c,['source','output','operator','value']);
          check(core.binding({source:c.source,output:c.output}) &&
            (['not_empty','empty'].includes(c.operator) && !('value' in c) ||
            c.operator==='equals' && ['approved','rejected','error','success'].includes(c.value)),'condition');
        } else {
          fields(c,['field','operator','value']);
          check(identifier(c.field) && c.operator==='equals' && literal(c.value),'condition');
        }
      } else check(!('condition' in op));
    }
  }
  function safe(flow) {
    core.scriptSafety(flow);
    const deps=dependencies(flow);
    check(!deps.cycle,'dependency_cycle');
    check(!deps.problems.length,'dependency');
    check(!control(flow).unreachable.length,'unreachable');
    if(flow.variables) core.validateVariables(flow.variables,flow.steps);
  }
  function apply(flow,op) {
    if(fieldOps.includes(op.type)) {
      const next=core.field(flow,op.target,op.field,op.type,op.value);
      next.revision=flow.revision;
      return next;
    }
    const {order,byId,children,paths}=tree(flow.steps);
    function find(id) {
      const s=byId.get(id);
      check(s,'missing_target');check(s.editable && s.readable,'readonly');
      return s;
    }
    const target=op.target && find(op.target),anchor=op.after && find(op.after);
    const position=op.position || 'last';
    const parent='parent' in op ? op.parent : anchor?.parent ?? null;
    if(parent) find(parent);
    if(anchor) check(anchor.parent===parent && anchor!==target,'parent');
    if(op.ref) check(!byId.has(op.ref),'identity');
    const create=(kind,name)=>({kind,name,id:op.ref,change:'added',condition:op.condition || null,parent});
    const movable=s=>check(['action','custom_action','subflow'].includes(s.kind) && !s.children.length,'unsupported');
    if(target) movable(target);
    if(op.type==='update') {
      target.annotation=op.annotation;target.change='updated';
    } else if(op.type==='duplicate') {
      order.splice(order.indexOf(target)+1,0,{...target,id:op.ref,instance:null,change:'added'});
    } else if(op.type==='wrap_steps') {
      const group=op.targets.map(find),first=order.indexOf(group[0]);
      group.forEach((s,i)=>{
        movable(s);
        check(order[first+i]===s && s.parent===group[0].parent,'contiguous');
      });
      order.splice(first,0,{...create('if','If'),parent:group[0].parent});
      for(const s of group) {s.parent=op.ref;s.change='moved';}
    } else {
      if(target) order.splice(order.indexOf(target),1);
      const siblings=(children.get(parent) || []).filter(s=>s!==target);
      let at=anchor ? order.indexOf(anchor)+1 : position==='first' ?
        (parent ? order.indexOf(byId.get(parent))+1 : Number(order[0]?.kind==='trigger')) :
        siblings.length ? order.indexOf(siblings.at(-1))+1 : parent ? order.indexOf(byId.get(parent))+1 : order.length;
      // Tree reconstruction places every descendant under its parent regardless of flat offset.
      const step=target || (op.type==='insert_branch' ? create(op.logic,{if:'If',else_if:'Else If',else:'Else'}[op.logic]) :
        create(op.kind,op.name || 'End Flow'));
      if(op.action_ref) {
        const definition=flow.catalog?.[op.action_ref];
        check(definition,'missing_target');
        const action=core.prepareAction(definition,op);
        Object.assign(step,{spoke:action.spoke,action_ref:op.action_ref,schema:definition.fields,outputs:definition.outputs,
          inputs:Object.fromEntries(action.values.map(v=>[v.field,v.value]))});
      }
      if(target) {
        check(target.id!==parent && !paths.get(parent)?.includes(target.id),'cycle');
        step.change='moved';step.parent=parent;
      }
      order.splice(at,0,step);
    }
    const result=model({...flow,steps:order});
    if(op.action_ref) {
      const added=result.steps.find(s=>s.id===op.ref);
      for(const [input,v] of Object.entries(added.inputs)) {
        if(!core.binding(v) && !core.predicate(v)) continue;
        const value=core.resolveInput(result,op.ref,added.schema.find(f=>f.name===input),v);
        added.inputs[input]=value;
        for(const {source,output} of core.links(value)) added.pills.push({input,source,output});
      }
      core.includeRecord(added,flow.dictionary);
    }
    if(op.condition?.source) {
      const {source,output,operator,value}=op.condition;
      const added=result.steps.find(s=>s.id===op.ref),producer=result.steps.find(s=>s.id===source);
      const matches=producer?.outputs.filter(o=>o.name===output);
      check(matches?.length===1 && producer.readable && producer.complete,'dependency');
      const f=matches[0];
      check(operator==='equals'?f.type==='choice' && f.choices?.includes(value):
        f.type==='reference' && identifier(f.table) ||
        output==='Record.assigned_to.email' && f.type==='string' && f.chain?.length===2 &&
          f.chain[0].table==='sys_user' && f.chain[1].name==='email' && producer.spoke==='Global' &&
          producer.name==='Look Up Record','condition');
      added.pills.push({source,output,input:'condition'});
    }
    safe(result);
    return result;
  }
  function diff(before,after) {
    const a=tree(before.steps).byId,b=tree(after.steps).byId;
    return [...new Set([...a.keys(),...b.keys()])].filter(id=>!same(a.get(id),b.get(id)))
      .map(id=>({id,before:a.get(id) || null,after:b.get(id) || null}));
  }
  function simulate(before,{revision,operations}) {
    check(before.revision===revision,'stale');
    validate(operations);
    check(before.complete,'incomplete');
    check(before.editable,'readonly');
    safe(before);
    let after=structuredClone(before);
    for(const op of operations) after=apply(after,op);
    after.revision++;
    return {before,after,diff:diff(before,after)};
  }
  function previewRows(flow,changed=new Set()) {
    const {paths}=tree(flow.steps);
    return flow.steps.map((s,i)=>({
      depth:paths.get(s.id).length,changed:changed.has(s.id),
      text:(i+1)+' · '+s.name+
        (s.condition?.source ? ' ('+core.sourceLabel(flow,s.condition)+' '+
          ({not_empty:'IS NOT EMPTY',empty:'IS EMPTY',equals:'= '+s.condition.value})[s.condition.operator]+')':
          s.condition ? ' ('+s.condition.field+' = '+s.condition.value+')' : '')+
        (s.action_ref ? ' ['+s.spoke+']'+Object.entries(s.inputs).map(([k,v])=>
          '\n  '+(s.schema.find(f=>f.name===k)?.label || k.replaceAll('_',' '))+core.previewValue(flow,v)).join('') : '')
    }));
  }
  const outline=flow=>previewRows(flow).map(row=>'  '.repeat(row.depth)+'↳ '+row.text).join('\n');
  Object.assign(core,{operations,validate,simulate,diff,outline,previewRows});
})(globalThis.flokyCore);
