// Runs in the Studio document's MAIN world. The session header stays here.
// Only return displayable definition fields. Never run expressions or request execution records.
async function readSubflow(flow,part) {
  const sysId=/^[a-f0-9]{32}$/i,uiId=/^[\w-]{1,128}$/;
  if(!sysId.test(flow)) return {error:'subflowMissing'};
  const value=field=>String((typeof field==='object'?field?.value:field) ?? '').trim();
  const display=field=>String(field?.display_value ?? '').trim();
  // V2 stores the parameter list as base64 gzip. Some versions return JSON directly.
  async function parameters(raw) {
    if(!raw) return [];
    if(!/^[\[{]/.test(raw)) {
      if(raw.length>4000000) throw new Error('large input');
      const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
      if(bytes[0]===31 && bytes[1]===139) {
        const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
        const decoder=new TextDecoder();
        raw='';
        for(;;) {
          const chunk=await reader.read();
          if(chunk.done) break;
          raw+=decoder.decode(chunk.value,{stream:true});
          if(raw.length>4000000) {await reader.cancel();throw new Error('large input');}
        }
        raw+=decoder.decode();
      } else raw=new TextDecoder().decode(bytes);
    }
    const parsed=JSON.parse(raw);
    const list=Array.isArray(parsed)?parsed:parsed?.values || parsed?.inputs;
    if(!Array.isArray(list)) throw new Error('unknown parameters');
    return list;
  }
  const sensitive=/password|passwd|secret|token|credential|private[ _-]?key|api[ _-]?key|authorization|encrypted|securestring|비밀번호|암호/i;
  function details(row,list) {
    const inputs=[];
    function add(label,raw,condition=false,hidden=false,template=false) {
      if(raw==null || raw==='') return;
      if(typeof raw==='object') {
        if(sensitive.test(JSON.stringify(raw))) hidden=true;
        raw=JSON.stringify(raw,null,2);
      }
      const text=String(raw);
      const masked=hidden || sensitive.test(label) || sensitive.test(text);
      const script=/(?:javascript:|fd_script:|^\s*function\s*\()/i.test(text);
      inputs.push({label:String(label).slice(0,200),value:masked?'••••••':script?'[Script]':
        text.length>8000?text.slice(0,8000)+'…':text,condition,template,pill:!masked && !script && text.includes('{{')});
    }
    function visit(item,prefix='',depth=0) {
      if(!item || depth>8 || inputs.length>=200) return;
      const param=item.parameter || {},name=item.name || param.name || '';
      const label=prefix+(param.label || item.label || name);
      const hidden=sensitive.test([name,label,param.type,param.typeLabel].join(' ')) || param.sensitive===true;
      const condition=/^(?:conditions?|encoded_query|filter_conditions|condition_expression)$/i.test(name) ||
        /^(?:conditions?|encoded_query|filter)$/i.test(param.type);
      if(!hidden && Array.isArray(item.children) && item.children.length) {
        for(const child of item.children) visit(child,label+' › ',depth+1);
        return;
      }
      const raw=item.value,shown=item.displayValue;
      const script=item.scriptActive===true || item.scriptActive==='true' || param.type==='script';
      const template=param.type==='template_value';
      const text=condition || template ? raw ?? shown : shown!=='' && shown!=null ? shown : raw;
      add(label,script?'[Script]':text,condition,hidden,template);
    }
    for(const item of list) visit(item);
    const expression=value(row.condition);
    if(expression && !inputs.some(input=>input.value===expression)) add('Condition',expression,true);
    return inputs;
  }
  const headers={Accept:'application/json'};
  if(window.g_ck) headers['X-UserToken']=window.g_ck;
  const signal=AbortSignal.timeout(15000);
  async function rows(table,query,fields,optional=false) {
    const result=[];
    for(;;) {
      const params=new URLSearchParams({sysparm_query:query+'^ORDERBYsys_id',sysparm_fields:fields,
        sysparm_display_value:'all',sysparm_exclude_reference_link:'true',
        sysparm_limit:'500',sysparm_offset:String(result.length)});
      const response=await fetch(location.origin+'/api/now/table/'+table+'?'+params,
        {headers,credentials:'same-origin',redirect:'error',cache:'no-store',signal});
      if(optional && response.status===404) return [];
      if(!response.ok) throw new Error('lookup');
      const body=await response.json();
      if(!Array.isArray(body?.result)) throw new Error('lookup');
      result.push(...body.result);
      if(body.result.length<500) return result;
      if(result.length>=10000) throw new Error('limit');
    }
  }
  try {
    const query='flow='+flow;
    if(part==='calls' || part==='legacyCalls') {
      // Resolve all call sites in one pass. Equal labels need not mean equal definitions.
      const table=part==='calls'?'sys_hub_sub_flow_instance_v2':'sys_hub_sub_flow_instance';
      const records=await rows(table,query,'flow,ui_id,subflow',true);
      const calls=records.filter(row=>value(row.flow)===flow && uiId.test(value(row.ui_id)))
        .map(row=>({id:value(row.ui_id),flow:value(row.subflow),name:display(row.subflow)}));
      return {calls};
    }
    const components=await rows('sys_hub_flow_component',query,'sys_class_name,ui_id,flow');
    const tables=new Set(components.map(row=>value(row.sys_class_name)));
    const fields={
      sys_hub_action_instance_v2:'action_type_parent,action_type',
      sys_hub_action_instance:'action_type',
      sys_hub_flow_logic_instance_v2:'logic_definition',
      sys_hub_flow_logic:'logic_definition',
      sys_hub_sub_flow_instance_v2:'subflow',
      sys_hub_sub_flow_instance:'subflow'
    };
    const parts=await Promise.all([...tables].map(async table=>{
      if(!Object.hasOwn(fields,table)) throw new Error('unknown component');
      const records=await rows(table,query,'flow,ui_id,parent_ui_id,order,comment,display_text,'+fields[table]+
        (table.endsWith('_v2')?',values':'')+(table.includes('_logic')?',condition':''));
      const part=[];
      for(const row of records) {
        const type=table.includes('_sub_flow_')?'subflow':table.includes('_logic')?'logic':'action';
        const label=display(row.subflow) || display(row.logic_definition) ||
          display(row.action_type_parent) || display(row.action_type) || value(row.display_text);
        const id=value(row.ui_id),order=Number(value(row.order));
        if(value(row.flow)!==flow || !uiId.test(id) || !Number.isFinite(order) || !label) throw new Error('incomplete');
        const step={id,parent:value(row.parent_ui_id),order,type,label,note:value(row.comment)};
        if(type==='subflow' && sysId.test(value(row.subflow))) step.target=value(row.subflow);
        try {step.inputs=details(row,await parameters(value(row.values)));}
        catch {step.inputs=details(row,[]);step.unavailable=true;}
        part.push(step);
      }
      return part;
    }));
    const steps=parts.flat().sort((a,b)=>a.order-b.order);
    const ids=new Set(steps.map(step=>step.id));
    if(steps.length!==components.length || ids.size!==steps.length ||
       components.some(row=>value(row.flow)!==flow || !ids.has(value(row.ui_id)))) throw new Error('changed');
    return {flow,steps};
  } catch {return {error:'subflowFailed'};}
}
