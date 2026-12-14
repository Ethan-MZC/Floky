// Join the editor tree with an independently fetched saved definition. Only
// ephemeral fk-step refs cross the agent boundary. Never match by title.
globalThis.flokyStudioCore=(()=>{
  const C=globalThis.flokyCore,{check}=C;
  const kindOf=row=>row.type!=='logic'?row.type:({
    if:'if',elseif:'else_if',else:'else',end:'end_flow',endflow:'end_flow',
    foreach:'for_each',dountil:'do_until',parallel:'parallel',exitloop:'exit_loop'
  })[row.label.toLowerCase().replace(/[\s_-]/g,'')] || 'logic';
  function join(context,structure,saved) {
    check(!context.notice && Array.isArray(structure) && saved?.steps,'incomplete');
    const triggers=structure.filter(n=>n.kind==='trigger'),trigger=triggers[0];
    const nodes=structure.filter(n=>n.kind!=='trigger');
    if(!structure.length && !context.steps.length && !saved.steps.length && !saved.trigger)
      return C.model({revision:context.revision,steps:[],complete:true,editable:true,flow:saved.flow});
    check(triggers.length===1 && structure[0]===trigger && nodes.length===saved.steps.length &&
      structure.length===context.steps.length && structure.every(n=>n.mounted && !n.error),'incomplete');
    const ids=new Map(nodes.map(n=>[n.instance,n.id]));
    check(structure.every((n,i)=>n.id===(context.steps[i].ref || context.steps[i].id)),'identity');
    check(ids.size===nodes.length && nodes.every(n=>C.identifier(n.instance) && n.instance!=='trigger'),'identity');
    const steps=[C.includeRecord({...trigger,digest:saved.trigger?.digest,outputs:structuredClone(trigger.outputs || [])})];
    const outputs=new Map(steps.map(s=>[s.id,s.outputs]));
    for(const [i,row] of saved.steps.entries()) {
      const n=nodes[i],kind=kindOf(row);
      const local=({elseif:'else_if',end:'end_flow',exitloop:'exit_loop',loop:n.studioType==='FOREACH'?'for_each':'do_until'})[n.kind] || n.kind;
      check(!row.unavailable && row.digest && n.instance===row.id && n.number===i+1 && kind===local &&
        (row.parent ? ids.get(row.parent) : null)===n.parent,'incomplete');
      const pills=row.pills.map(({source,output})=>{
        const ref=source==='trigger'?trigger.id:ids.get(source);
        check(ref,'dependency');
        const known=outputs.get(ref);
        if(known && !known.some(o=>o.name===output)) known.push({name:output,type:'unknown'});
        return {source:ref,output};
      });
      const guard=row.guard && {...row.guard,source:ids.get(row.guard.source)};
      if(guard) check(guard.source,'dependency');
      // The collapsed card expands the table and predicate in its text. Its
      // pill picker continues to use the saved action name after reopening.
      const incidentRecord=row.incidentRecord===true && row.label==='Look Up Record' && n.spoke==='Global';
      const name=incidentRecord && /^Look Up Incident Record(?: where\b|$)/.test(n.name)?row.label:n.name;
      const step=C.includeRecord({...n,name,kind,digest:row.digest,shellDigest:row.shellDigest,definition:row.definition,target:row.target,scriptName:row.scriptName,
        schema:row.schema,pills,outputs:structuredClone(n.outputs || []),
        incidentRecord,
        condition:guard || (row.priority ? {field:'priority',operator:'equals',value:row.priority}:null)});
      outputs.set(n.id,step.outputs);
      steps.push(step);
    }
    return C.attachValues(C.model({revision:context.revision,steps,complete:true,editable:true,flow:saved.flow,
      origins:Object.fromEntries(steps.map(s=>[s.id,{instance:s.instance || 'trigger',digest:s.digest}]))}),saved.steps);
  }
  function picker(previous,byId,v) {
    const source=byId.get(v.source),output=source?.outputs.find(o=>o.name===v.output);
    const trigger=source?.kind==='trigger';
    check(output && (trigger || source.kind==='action'),'unsupported_plan');
    const path=output.path || (!trigger && output.label && C.identifier(output.name) ? [output.label] : null);
    check(path?.length && path.length<=5,'unsupported_plan');
    if(output.type==='reference' && v.output.includes('.')) check(output.chain,'unsupported_plan');
    return {path,origin:trigger?'Trigger - Record Created':previous.steps.findIndex(x=>x.id===source.id)+' - '+source.name,
      type:v.output==='Record.assigned_to.email'?'email':output.type,table:output.table || ''};
  }
  function inputCommand(previous,byId,input,value) {
    if(C.predicate(value)) {
      input.clauses=(value.all || [value]).map(c=>{
        const f=previous.dictionary?.[c.field];
        check(f && ['reference','boolean','string'].includes(f.type),'unsupported_plan');
        const operand=typeof c.value==='boolean'?{}:{picker:picker(previous,byId,c.value)};
        return {...c,...operand,label:f.label,type:f.type};
      });
    } else if(C.binding(value)) {
      check(['string','reference'].includes(input.type),'unsupported_plan');
      input.picker=picker(previous,byId,value);
    }
    input.value=value;
  }
  function compile(before,operations) {
    C.validate(operations);
    check(before.steps[0]?.kind==='trigger','trigger_required');
    check(before.steps.every(s=>!['logic','stage','error_handler'].includes(s.kind)),'unsupported');
    let flow=before;
    const commands=[];
    function append(op) {
      const previous=flow;
      flow=C.simulate(flow,{revision:flow.revision,operations:[op]}).after;
      const {byId,children}=C.tree(flow.steps);
      const s=byId.get(op.target || op.ref),siblings=children.get(s.parent);
      const index=siblings.indexOf(s),prior=siblings[index-1];
      const condition=op.condition;
      const guard=condition?.source?{...condition,picker:picker(previous,byId,condition)}:undefined;
      if(condition && !guard) check(before.steps[0].name==='Incident Created' && condition.field==='priority' &&
        /^[1-5]$/.test(condition.value),'condition');
      const branch=op.type==='insert_branch',move=op.type==='move';
      const action=op.action_ref ? C.prepareAction(before.catalog[op.action_ref],op) : undefined;
      check(branch || move || op.type==='insert' && (op.kind==='end_flow' || action),'unsupported');
      if(s.parent) check(['if','else_if','else'].includes(byId.get(s.parent)?.kind),'unsupported');
      if(move) check(s.parent && s.kind==='action' && index===siblings.length-1,'unsupported');
      if(action) for(const input of action.values) inputCommand(previous,byId,input,s.inputs[input.field]);
      if(branch && op.logic!=='if') check(prior?.id===op.after,'branch');
      if(s.kind==='end_flow') check(s.parent && index===siblings.length-1,'unsupported');
      const following=siblings[index+1];
      check(!following || (branch || action && !s.parent) && following.kind==='action','unsupported');
      if(move) {
        const original=previous.steps.find(n=>n.id===s.id);
        check(original.parent!==s.parent || previous.steps.indexOf(original)!==flow.steps.indexOf(s),'unchanged');
      }
      commands.push({previous,expected:flow,id:s.id,kind:s.kind,move,action,guard,priority:guard?undefined:condition?.value,
        parent:s.parent,prior:prior?.kind==='trigger'?null:prior?.id,next:following?.id});
    }
    for(const op of operations) {
      if(op.type!=='wrap_steps') {append(op);continue;}
      C.simulate(flow,{revision:flow.revision,operations:[op]});
      const {byId,children}=C.tree(flow.steps),first=byId.get(op.targets[0]);
      const siblings=children.get(first.parent),prior=siblings[siblings.indexOf(first)-1];
      append({type:'insert_branch',ref:op.ref,logic:'if',condition:op.condition,parent:first.parent,
        ...(prior ? {after:prior.id} : {position:'first'})});
      for(const target of op.targets) append({type:'move',target,parent:op.ref});
    }
    check(commands.length<=16,'limit');
    return {commands,after:flow};
  }
  function writer(before,read,apply) {
    const known=new Map(before.steps.map(s=>[s.id,{instance:s.instance,digest:s.digest}]));
    const instance=id=>id ? known.get(id)?.instance : null;
    function token({source,output}) {
      const key=source===before.steps[0].id && before.steps[0].kind==='trigger'?'trigger':instance(source);
      check(C.identifier(key),'dependency');
      return '{{'+key+'.'+output+'}}';
    }
    function resolved(c) {
      if(!c.action) return;
      const action=structuredClone(c.action);
      for(const input of action.values) {
        if(input.picker) input.value=token(input.value);
        if(input.clauses) input.value=input.clauses.map(c=>{
          if(c.picker) c.value=token(c.value);
          return c.field+(c.operator==='equals'?'=':'!=')+String(c.value);
        }).join('^');
      }
      return action;
    }
    function compare(flow,saved,addition,edit) {
      if(saved?.flow!==before.flow || !saved.steps || saved.steps.length!==flow.steps.length-1) return false;
      if(before.steps[0].digest && saved.trigger?.digest!==before.steps[0].digest) return false;
      const used=new Set();
      for(const [index,row] of saved.steps.entries()) {
        const s=flow.steps[index+1],old=known.get(s.id);
        if(!C.identifier(row.id) || row.id==='trigger' || used.has(row.id) || row.unavailable || !row.digest || kindOf(row)!==s.kind ||
          (row.parent || null)!==instance(s.parent)) return false;
        if(!old && s.action_ref && (row.definition!==before.catalog[s.action_ref].key || row.matchesInputs!==true)) return false;
        used.add(row.id);
        if(edit?.id===s.id) {
          const field=edit.edit.field;
          const rest=inputs=>inputs.filter(v=>v.name!==field).map(v=>[v.name,v.fingerprint]);
          const prior=edit.previous.steps[index+1];
          const expected=Object.entries(prior.flowValues).map(([name,v])=>({name,...v}));
          if(!old || row.id!==old.instance || row.definition!==prior.definition || !row.matchesInputs ||
            !row.shellDigest || row.shellDigest!==prior.shellDigest || !C.same(rest(row.flowValues),rest(expected))) return false;
          if(edit.edit.type==='clear_subject' && row.digest!==edit.edit.original) return false;
          continue;
        }
        if(old ? old.instance!==row.id || old.digest!==row.digest :
          addition!==s.id || s.condition && (s.condition.source ?
            row.guard?.source!==instance(s.condition.source) || row.guard.output!==s.condition.output ||
            row.guard.operator!==s.condition.operator || row.guard.value!==s.condition.value :
            row.priority!==s.condition.value)) return false;
      }
      if(addition || edit) {
        const id=addition || edit.id,row=saved.steps[flow.steps.findIndex(s=>s.id===id)-1];
        known.set(id,{instance:row.id,digest:row.digest});
      }
      return true;
    }
    return {
      identities:()=>new Map(known),
      matches:async c=>compare(c.previous,await read()),
      apply:c=>apply({operation:'core',kind:c.kind,priority:c.priority,move:c.move,remove:c.remove,action:resolved(c),
        guard:c.guard && {...c.guard,token:token(c.guard)},
        expected:c.previous.steps.slice(1).map(s=>instance(s.id)),trigger:before.steps[0].name,
        edit:c.edit,target:c.move || c.remove || c.edit?instance(c.id):null,parent:instance(c.parent),prior:instance(c.prior),next:instance(c.next)}),
      read:c=>read((c.action || c.edit) && {index:c.expected.steps.findIndex(s=>s.id===c.id)-1,values:
        (c.edit?[c.edit]:resolved(c).values).map(({field,type,value,picker})=>({field,type,value,...type==='reference'?{table:picker.table}:{}}))}),
      verify:(c,saved)=>compare(c.expected,saved,c.move || c.remove || c.edit?null:c.id,c.edit?c:null)
    };
  }
  return {join,compile,writer};
})();
