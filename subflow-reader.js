// Runs in the Studio document's MAIN world. The session header stays here.
// Only return displayable definition fields. Never run expressions or request execution records.
async function readSubflow(flow,part,expected) {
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
    if(part==='trigger') {
      const records=await rows('sys_hub_trigger_instance_v2',query,'flow,trigger_definition,trigger_inputs,values');
      if(!records.length) return {flow,trigger:null};
      if(records.length!==1 || value(records[0].flow)!==flow) throw Error('trigger');
      const r=records[0];
      // Trigger Instance V2 stores the input list separately from action values.
      // Never fall back to a different payload if the declared field is empty or invalid.
      const list=await parameters(value('trigger_inputs' in r?r.trigger_inputs:r.values));
      const tables=list.filter(i=>['table','table_name'].includes(i.name || i.parameter?.name));
      if(!/^(?:Record )?Created$/i.test(display(r.trigger_definition)) ||
        tables.length!==1 || tables[0].value!=='incident') throw Error('trigger');
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([value(r.trigger_definition),list])));
      return {flow,trigger:{event:'created',table:'incident',digest:Array.from(new Uint8Array(hash)).join('-')}};
    }
    const components=await rows('sys_hub_flow_component',query,'sys_class_name,ui_id,flow');
    const tables=new Set(components.map(row=>value(row.sys_class_name)));
    const fields={
      sys_hub_action_instance_v2:'action_type_parent,action_type,action_type_parent.internal_name',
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
      // A V2 instance can reference a published snapshot with no explicit
      // action_type_parent. Resolve its definition by ID, never by display name.
      const parents=new Map();
      if(part==='core' && table==='sys_hub_action_instance_v2') {
        const ids=[...new Set(records.filter(r=>!value(r.action_type_parent))
          .map(r=>value(r.action_type)).filter(id=>sysId.test(id)))];
        for(let i=0;i<ids.length;i+=50) {
          const batch=ids.slice(i,i+50);
          const snapshots=await rows('sys_hub_action_type_snapshot','sys_idIN'+batch.join(','),
            'sys_id,parent_action,parent_action.internal_name',true);
          for(const snapshot of snapshots) {
            const id=value(snapshot.sys_id),parent=value(snapshot.parent_action);
            if(!batch.includes(id) || parents.has(id) || !sysId.test(parent)) throw Error('snapshot');
            parents.set(id,{parent,internal:value(snapshot['parent_action.internal_name'])});
          }
        }
      }
      const recordsForTable=[];
      for(const row of records) {
        const type=table.includes('_sub_flow_')?'subflow':table.includes('_logic')?'logic':'action';
        const label=display(row.subflow) || display(row.logic_definition) ||
          display(row.action_type_parent) || display(row.action_type) || value(row.display_text);
        const id=value(row.ui_id),order=Number(value(row.order));
        if(value(row.flow)!==flow || !uiId.test(id) || !Number.isFinite(order) || !label) throw new Error('incomplete');
        const step={id,parent:value(row.parent_ui_id),order,type,label,note:value(row.comment)};
        if(type==='subflow' && sysId.test(value(row.subflow))) step.target=value(row.subflow);
        try {
          const raw=value(row.values),list=await parameters(raw);
          if(part==='core') {
            // Script text is transient input to the local parser. The model keeps
            // only its fingerprint, mode, type and dependency edges.
            const conditions=type==='logic'?list.filter(i=>(i.name || i.parameter?.name)==='condition'):[];
            const nested=conditions[0]?.value;
            const expression=value(row.condition) || (typeof nested==='string'?nested.trim():'');
            if(conditions.length>1 || nested && (typeof nested!=='string' || nested.trim()!==expression))
              step.unavailable=true;
            if(!table.endsWith('_v2') || !('values' in row) || !('parent_ui_id' in row) ||
                type!=='logic' && !raw || /javascript:|fd_script:/i.test(expression))
              step.unavailable=true;
            const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([
              list,expression,step.note,value(row.action_type),value(row.action_type_parent),value(row['action_type_parent.internal_name']),
              value(row.logic_definition),value(row.subflow)
            ])));
            step.digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
            const shell=JSON.stringify([expression,step.note,value(row.action_type),value(row.action_type_parent),
              value(row['action_type_parent.internal_name']),list.map(item=>item.parameter)]);
            step.shellDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(shell)))).join('-');
            delete step.note;
            step.pills=[];
            // Inspect string leaves, not JSON punctuation. Never silently
            // discard unrecognized placeholders, transforms or scripted inputs.
            function references(v,depth=0) {
              if(depth>24) throw Error('nested values');
              if(v && typeof v==='object') {
                for(const field of Object.values(v)) references(field,depth+1);
              } else if(typeof v==='string') {
                const rest=v.replace(/\{\{([\w-]+)\.([\w.-]+)\}\}/g,(_,source,output)=>{
                  if(sensitive.test(output)) step.unavailable=true;
                  step.pills.push({source,output});return '';
                });
                if(rest.includes('{{') || rest.includes('${')) step.unavailable=true;
              }
            }
            references(expression);
            step.flowValues=[];
            for(const item of list) {
              const name=item.name || item.parameter?.name,type=item.parameter?.type || 'unknown';
              const active=item.scriptActive===true || item.scriptActive==='true';
              const raw=JSON.stringify(item);
              if(!name || sensitive.test(name) || item.parameter?.sensitive) {step.unavailable=true;continue;}
              const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
              const fingerprint=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
              if(active) {
                const code=item.script ?? item.value;
                if(typeof code!=='string' || !code.trim() || code.length>8000 || /^\[Script\]$|^•+$/.test(code))
                  step.unavailable=true;
                else step.flowValues.push({name,type,kind:'inline_script',fingerprint,code});
                continue;
              }
              if(/javascript:|fd_script:|"scriptActive":(?:true|"true")/i.test(raw) ||
                item.scriptActive!=null && ![false,'false'].includes(item.scriptActive)) step.unavailable=true;
              const index=step.pills.length;
              references(item);
              const dependencies=step.pills.slice(index);
              const kind=item.transform?'transform':item.variable?'variable':dependencies.length?'pill':
                type==='reference'?'reference':'literal';
              const empty=item.value==='' || item.value===null;
              step.flowValues.push({name,type,kind,fingerprint,dependencies,empty,scriptable:item.parameter?.scriptable===true});
            }
            step.schema=[];
            if(type==='action') {
              const snapshot=parents.get(value(row.action_type));
              step.definition=value(row.action_type_parent) || snapshot?.parent || value(row.action_type);
              const internal=value(row['action_type_parent.internal_name']) || snapshot?.internal;
              if(/^[a-z][a-z0-9_]{0,79}$/.test(internal)) step.scriptName=internal;
              const selectors=list.filter(i=>i.parameter?.type==='table_name' ||
                ['table','table_name'].includes(i.name || i.parameter?.name));
              if(selectors.length===1 && selectors[0].value==='incident') step.incidentRecord=true;
              if(expected) step.matchesInputs=expected.values.every(({field,value:wanted,type:kind,table:target})=>{
                const matches=list.filter(item=>(item.name || item.parameter?.name)===field);
                if(matches.length!==1) return false;
                const raw=matches[0].value,p=matches[0].parameter;
                const script=matches[0].scriptActive===true || matches[0].scriptActive==='true';
                if(kind==='inline_script') return script && (matches[0].script ?? raw)===wanted && p?.type==='string';
                if(script) return false;
                if(field==='ah_to' && kind==='string' && /^\{\{[\w-]+\.Record\.assigned_to\.email\}\}$/.test(wanted))
                  return p?.type==='string' && (raw===wanted || raw===wanted+' ');
                if(kind==='condition' || kind==='conditions')
                  return typeof raw==='string' && raw.replace(/\^EQ$/,'')===wanted;
                if(kind==='reference' && p?.reference && p.reference!==target) return false;
                if(kind==='boolean') return raw===wanted || raw===String(wanted) || raw===(wanted?'1':'0');
                if(kind==='number' || kind==='integer') return (typeof raw==='number' ||
                  typeof raw==='string' && /^-?\d+(\.\d+)?$/.test(raw)) && Number(raw)===wanted;
                return raw===wanted;
              });
            }
            for(const item of list) {
              const p=item.parameter || {},name=item.name || p.name,kind=String(p.type || 'unknown');
              if(sensitive.test([name,p.label,kind].join(' ')) || p.sensitive || /script/i.test(kind)) {
                step.unavailable=true;continue;
              }
              if(!uiId.test(name || '') || name.length>80) continue;
              step.schema.push({name,type:kind,required:p.mandatory===true || p.required===true,
                table:uiId.test(p.reference || '') ? p.reference : '',
                choices:Array.isArray(p.choices) ? p.choices.slice(0,100).map(c=>String(c.value ?? c).slice(0,100))
                  .filter(c=>!sensitive.test(c) && !/https?:|[<>]|\{\{/i.test(c)) : []});
            }
            if(type==='logic') {
              const priority=expression.match(/^\{\{trigger\.current\.priority\}\}=([1-5])(?:\^EQ)?$/);
              if(priority) step.priority=priority[1];
              const condition=expression.match(/^\{\{([\w-]+)\.([\w.-]+)\}\}(ISNOTEMPTY|ISEMPTY|=(?:approved|rejected|error|success))(?:\^EQ)?$/);
              if(condition) {
                const [,source,output,op]=condition;
                step.guard={source,output,operator:op==='ISEMPTY'?'empty':op==='ISNOTEMPTY'?'not_empty':'equals',
                  ...(op.startsWith('=')?{value:op.slice(1)}:{})};
              }
            }
          } else step.inputs=details(row,list);
        }
        catch {
          if(part==='core') throw Error('Incomplete definition');
          step.inputs=details(row,[]);step.unavailable=true;
        }
        recordsForTable.push(step);
      }
      return recordsForTable;
    }));
    const steps=parts.flat().sort((a,b)=>a.order-b.order);
    const ids=new Set(steps.map(step=>step.id));
    if(steps.length!==components.length || ids.size!==steps.length || new Set(steps.map(s=>s.order)).size!==steps.length ||
       components.some(row=>value(row.flow)!==flow || !ids.has(value(row.ui_id)))) throw new Error('changed');
    return {flow,steps};
  } catch {return {error:'subflowFailed'};}
}
