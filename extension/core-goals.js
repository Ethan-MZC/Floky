// The agent resolves business intent. The engine owns the wiring and validates
// each inferred role against the installed definition before producing operations.
(core=>{
  const {check}=core;
  const only=(o,names)=>check(o && Object.keys(o).every(k=>names.includes(k)),'invalid');
  const actionRef=ref=>typeof ref==='string' && /^action-[\da-f-]{36}$/.test(ref);
  function goalRefs(goal) {
    if(goal?.kind==='notify_existing') {
      only(goal,['kind','customer','status','recipient','count','duplicates','lookup','notify','inputs']);
      check(goal.customer==='caller' && goal.status==='active' && goal.recipient==='existing_assignee','clarify');
      if(goal.count==='all') throw Error(goal.duplicates?'list_scope':'duplicate_policy');
      check(goal.count==='latest' && !goal.duplicates,'clarify');
      check(actionRef(goal.lookup) && actionRef(goal.notify) && goal.lookup!==goal.notify,'invalid');
      return [goal.lookup,goal.notify];
    }
    if(goal?.kind==='notification_subject') {
      only(goal,['kind','fallback','policy']);
      check(['auto','native_only'].includes(goal.policy) && (goal.fallback===undefined ||
        core.validLiteral({type:'string'},goal.fallback) && goal.fallback.length<=120),'invalid_field');
    } else if(goal?.kind==='urgent_last') {
      only(goal,['kind','priority']);
      check(Number.isInteger(goal.priority) && goal.priority>=1 && goal.priority<=5,'condition');
    } else {
      only(goal,['kind']);
      check(['undo','redo','incident_created'].includes(goal.kind),'invalid');
    }
    return [];
  }
  function nextId(flow,name) {
    const taken=new Set(flow.steps.map(s=>s.id));
    let id=name;
    for(let i=1;taken.has(id);i++) id=name+'_'+i;
    return id;
  }
  function design(flow,goal,last) {
    goalRefs(goal);
    const trigger=flow.steps[0];
    check(trigger?.kind==='trigger' && trigger.name==='Incident Created','trigger_required');
    if(goal.kind==='urgent_last') {
      check(last && flow.steps.filter(s=>s.id===last && s.kind==='action').length===1,'missing_target');
      return [{type:'wrap_steps',ref:nextId(flow,'urgent'),targets:[last],
        condition:{field:'priority',operator:'equals',value:String(goal.priority)}}];
    }
    check(goal.kind==='notify_existing','invalid');
    const lookup=flow.catalog[goal.lookup],notify=flow.catalog[goal.notify];
    check(lookup?.complete && lookup.name==='Look Up Record' && lookup.spoke==='Global' &&
      notify?.complete && /notif|notify|email|알림|메일/i.test(notify.name),'unsupported_plan');
    const record=lookup.outputs.filter(o=>o.name==='Record' && ['reference','record','document_id'].includes(o.type) &&
      (!o.table || o.table==='incident'));
    check(record.length===1,'incomplete');
    function one(fields,match,reason='invalid_field') {
      const matches=fields.filter(match);
      check(matches.length===1,reason);
      return matches[0].name;
    }
    const table=one(lookup.fields,f=>f.type==='table_name');
    const conditions=one(lookup.fields,f=>['condition','conditions'].includes(f.type));
    const mail=notify.spoke==='Global' && notify.name==='Send Email';
    const recipient=one(notify.fields,f=>mail?f.name==='ah_to' && f.type==='string' && !f.table:
      f.type==='reference' && f.table==='sys_user' && /^(?:recipient|user|to|recipient_user|notify_user)$/.test(f.name),'recipient');
    if(mail) {
      one(notify.fields,f=>f.name==='ah_subject' && f.type==='string' && !f.table);
      check(goal.inputs?.length===1 && goal.inputs[0]?.field==='ah_subject' &&
        typeof goal.inputs[0].value==='string' && goal.inputs[0].value.trim(),'invalid_field');
    }
    const policy=[];
    if(lookup.fields.some(f=>f.name==='sort_column')) {
      const add=(name,type,value,reason)=>policy.push({field:one(lookup.fields,
        f=>f.name===name && f.type===type && core.lookupLiteral(lookup,f,value),reason),value});
      add('sort_column','field_name','sys_created_on','sort_required');
      add('sort_type','choice','sort_desc','sort_required');
      add('if_multiple_records_are_found_action','choice','use_first_record','sort_required');
      add('__snc_dont_fail_on_error','boolean',true,'no_match_policy');
    } else {
      const sort=one(lookup.fields,f=>['order_by','sort_by'].includes(f.name) &&
        (f.type==='string' || f.type==='choice' && f.choices.includes('sys_created_on')),'sort_required');
      const desc=one(lookup.fields,f=>['order_direction','sort_direction','order_by_direction','direction'].includes(f.name) &&
        f.type==='choice' && f.choices.includes('desc'),'sort_required');
      const fail=one(lookup.fields,f=>['fail_if_not_found','error_if_not_found','fail_if_no_record_found'].includes(f.name) &&
        f.type==='boolean','no_match_policy');
      policy.push({field:sort,value:'sys_created_on'},{field:desc,value:'desc'},{field:fail,value:false});
    }
    const id=nextId(flow,'existing'),gate=nextId(flow,'has_assignee');
    const current=field=>({source:trigger.id,output:'current.'+field});
    const assigned={source:id,output:mail?'Record.assigned_to.email':'Record.assigned_to'};
    const all=[{field:'caller_id',operator:'equals',value:current('caller_id')},
      {field:'active',operator:'equals',value:true},
      {field:'number',operator:'not_equals',value:current('number')}];
    check(!goal.inputs || Array.isArray(goal.inputs) && goal.inputs.every(i=>i.field!==recipient &&
      ['string','number','boolean'].includes(typeof i.value)),'invalid_field');
    const operations=[
      {type:'insert',kind:'action',ref:id,name:lookup.name,action_ref:goal.lookup,inputs:[
        {field:table,value:'incident'},{field:conditions,value:{all}},...policy]},
      {type:'insert_branch',logic:'if',ref:gate,condition:{...assigned,operator:'not_empty'}},
      {type:'insert',kind:'action',ref:nextId(flow,'notification'),parent:gate,name:notify.name,
        action_ref:goal.notify,inputs:[{field:recipient,value:assigned},...goal.inputs || []]}
    ];
    core.validate(operations);
    return operations;
  }
  function outcome({matches,assignee,duplicate,approval,error}) {
    if(error) return error==='permission'?'permission_denied':error==='save'?'save_unknown':'execution_error';
    if(duplicate) return 'duplicate';
    if(approval==='rejected') return 'rejected';
    if(approval==='requested') return 'pending';
    check(Number.isSafeInteger(matches) && matches>=0);
    return !matches?'no_match':!assignee?'unassigned':matches===1?'one':'multiple';
  }
  Object.assign(core,{goalRefs,design,outcome});
})(globalThis.flokyCore);
