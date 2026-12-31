// Runs in the Studio document's MAIN world. The session header stays here.
// Never run expressions. Execution metadata is fetched only for an explicit review request.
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
  // Saved-flow review stays read-only and local. Extract references from stored
  // values, never labels, display text, scripts, or the serialized parameter schema.
  const review=part==='review';
  // Only send a small, typed predicate vocabulary across the document boundary.
  // An unsupported clause invalidates the whole expression (including OR and NQ).
  function predicates(raw,triggerFilter=false) {
    if(typeof raw!=='string' || raw.length>2048) return null;
    const clauses=raw.trim().replace(/\^EQ$/,'').split('^');
    if(clauses.length>12) return null;
    const result=[];
    for(const clause of clauses) {
      const expression=triggerFilter?clause.replace(/^(priority|assigned_to|assignment_group(?:\.manager)?|active|u_amount_krw)(?=ISNOTEMPTY|ISEMPTY|!=|=|<|>)/,'{{trigger.current.$1}}'):clause;
      const amount=/^\{\{(trigger|Created_1)\.current\.u_amount_krw\}\}(>=|<=|!=|=|>|<)(0|[1-9]\d{0,8})$/.exec(expression);
      if(amount) {
        result.push({source:amount[1],field:'u_amount_krw',op:amount[2],value:Number(amount[3])});
        continue;
      }
      const match=/^\{\{(trigger|Created_1)\.current\.(priority|assigned_to|assignment_group(?:\.manager)?|active)\}\}(ISNOTEMPTY|ISEMPTY|!=|=)([1-5]|true|false)?$/.exec(expression);
      if(!match) return null;
      const [,source,field,op,arg]=match;
      if(field==='priority' || field==='active') {
        if(!['=','!='].includes(op) || !(field==='priority'?/^[1-5]$/:/^(true|false)$/).test(arg)) return null;
        result.push({source,field,op,value:field==='priority'?Number(arg):arg==='true'});
      } else {
        if(arg || !['ISEMPTY','ISNOTEMPTY'].includes(op)) return null;
        result.push({source,field,op:'=',value:op==='ISNOTEMPTY'});
      }
    }
    return result;
  }
  function effectOf(row) {
    const name=value(row['action_type_parent.internal_name']) || display(row.action_type_parent) || display(row.action_type);
    const key=name.toLowerCase().replace(/[ _-]/g,'');
    if(['sendemail','이메일보내기'].includes(key)) return 'mail';
    if(['log','로그'].includes(key)) return 'log';
    if(['lookuprecord','lookuprecords','레코드조회'].includes(key)) return 'lookup';
    return 'other';
  }
  const fingerprint=async data=>{
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)));
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  };
  // Allow only typed comparisons against outputs. Keep arbitrary constants,
  // scripts, labels and identifiers used as literal values in the document.
  const choices=new Map();
  function choice(value) {
    if(!choices.has(value)) choices.set(value,'@'+(choices.size+1));
    return choices.get(value);
  }
  function outputTests(raw) {
    if(typeof raw!=='string' || raw.length>2048) return;
    const parts=raw.trim().replace(/\^EQ$/,'').split(/(\^NQ|\^OR|\^)/);
    if(parts.length>23) return;
    const tests=[];
    for(let i=0;i<parts.length;i+=2) {
      const match=/^\{\{([\w-]{1,128})\.([\w-]{1,128})\}\}(!=|>=|<=|=|>|<)(-?\d{1,8}|[a-zA-Z][\w -]{0,63})$/.exec(parts[i]);
      if(!match) return;
      const [,source,output,op,arg]=match;
      if(sensitive.test(source+' '+output) || sysId.test(output) || ['Created_1','trigger'].includes(source)) return;
      const number=/^-?\d+$/.test(arg);
      if(!number && !['=','!='].includes(op) || sensitive.test(arg) || sysId.test(arg)) return;
      tests.push({source,output,op,value:number?Number(arg):arg==='true'?true:arg==='false'?false:choice(arg),
        join:i?parts[i-1]:'^NQ'});
    }
    return tests;
  }
  // Only check typed configuration already named by this saved definition.
  // An inaccessible record never proves absence. No arbitrary script execution.
  const configReads=new Map();
  async function configuration(kind,key) {
    const cache=kind+'|'+key;
    if(configReads.has(cache)) return configReads.get(cache);
    if(!review || configReads.size>=8 || location.href!==expected.url) return;
    const read=(async()=>{
      try {
        if(kind==='property') {
          const defs=await rows('sys_properties','name='+key,'name,type');
          if(defs.length!==1 || value(defs[0].name)!==key) return 'unavailable';
          if(!/^(boolean|true_false|string)$/i.test(value(defs[0].type))) return 'type';
          const matched=await rows('sys_properties','name='+key+'^valueINtrue,false,1,0','name,value');
          if(matched.length===1 && value(matched[0].name)===key && /^(true|false|1|0)$/i.test(value(matched[0].value)))
            return /^(true|1)$/i.test(value(matched[0].value));
          return 'value';
        } else {
          const groups=await rows('sys_user_group','sys_id='+key,'sys_id,active');
          if(groups.length===1 && value(groups[0].sys_id)===key && /^(true|false|1|0)$/.test(value(groups[0].active)))
            return /^(true|1)$/.test(value(groups[0].active));
        }
      } catch { /* retain a separate runtime check when permission is absent */ }
    })();
    configReads.set(cache,read);return read;
  }
  // A V2 script can omit the dormant value. Keep only a reason for the
  // existing partial result, never the code, return value or source names.
  function inlineLogMessage(list) {
    if(list.length>500) return false;
    const messages=list.filter(i=>(i?.name || i?.parameter?.name)==='log_message');
    if(messages.length!==1) return false;
    const item=messages[0],p=item.parameter || {};
    if(p.name && p.name!=='log_message' || [item.sensitive,p.sensitive].some(v=>v===true || v==='true') ||
       sensitive.test([item.label,item.type,p.label,p.type,p.typeLabel].join(' '))) return false;
    const active=v=>v===true || v==='true';
    if(!active(item.scriptActive)) return false;
    const entry=item.script?.log_message;
    const code=typeof item.script==='string'?item.script:active(entry?.scriptActive) && entry.script;
    return typeof code==='string' && code.length<=8000 && !!code.trim();
  }
  async function reviewInputs(list,expression='',context='') {
    const inputs=[],seen=new Set();
    let partial=false,total=0,protectedRefs=0;
    async function inspect(item) {
      const p=item?.parameter || {},name=item?.name || p.name;
      if(typeof name!=='string' || !uiId.test(name) || seen.has(name) ||
          /script/i.test(p.type || item.type) ||
          item.transform || item.variable || item.children?.length || !Object.hasOwn(item,'value')) {
        partial=true;return;
      }
      seen.add(name);
      const raw=item.value;
      const active=item.scriptActive===true || item.scriptActive==='true';
      if(p.sensitive || item.sensitive || sensitive.test([name,item.label,item.type,p.label,p.type,p.typeLabel].join(' '))) {
        // Only expose a count. No protected name, ID, value or digest.
        const pill=typeof raw==='string' && /^\{\{([\w-]{1,128})\.[\w.-]{1,128}\}\}$/.exec(raw);
        if(context==='action' && p.type==='reference' && p.mandatory===true && !active &&
           typeof raw==='string' && (sysId.test(raw) || pill)) {
          protectedRefs++;
          if(pill) inputs.push({name:'[protected '+protectedRefs+']',refs:[{source:pill[1],output:'…'}],redacted:true});
        }
        else partial=true;
        return;
      }
      if(item.scriptActive && item.scriptActive!=='false') {
        const script=item.script?.[name],code=typeof item.script==='string'?item.script:script?.script;
        const body=typeof code==='string' && code.length<=8000?code.replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n\u2028\u2029]*)*/,''):null;
        if(!context || !active || typeof body!=='string' || body.length>4096 ||
            [false,'false'].includes(script?.scriptActive)) {partial=true;return;}
        const prop=/^\s*return[ \t]+gs\.getProperty\(\s*(['"])([a-zA-Z][\w.-]{0,127})\1\s*\)\s*;?\s*$/.exec(body);
        const path=/^\s*return[ \t]+fd_data\.trigger\.current\.([a-z][a-z0-9_]*)\.(toString|getRefRecord)\(\s*\)\s*;?\s*$/.exec(body);
        const input={name,refs:[],digest:await fingerprint([p.type,body])};
        if(context==='assignment' && p.type==='boolean' && prop && !sensitive.test(prop[2])) {
          input.property=true;
          const result=await configuration('property',prop[2]);
          if(typeof result==='boolean') input.boolean=result;
          else input.reason=result;
        } else if(p.type==='reference' && path && !sensitive.test(path[1])) {
          input.refs.push({source:'trigger',output:'current.'+path[1]});input.scriptRef=path[2];
        } else {partial=true;return;}
        inputs.push(input);return;
      }
      if(raw!==null && !['string','number','boolean'].includes(typeof raw) ||
          typeof raw==='string' && /javascript:|fd_script:|\$\{|^\s*(?:function\s*\(|\[Script\]|•+$)/i.test(raw)) {partial=true;return;}
      const refs=[];
      const rule=context==='action' && p.type==='approval_rules' && typeof raw==='string' &&
        /^(?:ApprovesRejects|Approves|Rejects)(?:Any|All|Res)G\[\{\{static\.([a-f\d]{32})\}\}\]$/.exec(raw);
      if(rule) {
        inputs.push({name,refs,group:true,active:await configuration('group',rule[1]),digest:await fingerprint(raw)});
        return;
      }
      if(p.type==='schedule_date_time' && typeof raw==='string' && raw.startsWith('{') && raw.length<4096) {
        try {
          const schedule=JSON.parse(raw);
          if(!Array.isArray(schedule) && !raw.replace(/"\{\{\}\}"/g,'""').includes('{{') &&
              !sensitive.test(raw) && !/script|transform/i.test(raw) && Object.keys(schedule).length &&
              Object.values(schedule).every(v=>v==null || ['boolean','string','number'].includes(typeof v))) {
            inputs.push({name,refs,schedule:true,digest:await fingerprint([p.type,schedule])});return;
          }
          partial=true;return;
        } catch {partial=true;return;}
      }
      if(typeof raw==='string') {
        const rest=raw.replace(/\{\{([\w-]{1,128})\.([\w-]+(?:\.[\w-]+)*)\}\}/g,(_,source,output)=>{
          if(++total>500 || output.length>240 || output.split('.').some(part=>sysId.test(part)) ||
              sensitive.test(source+' '+output)) partial=true;
          else refs.push({source,output});
          return '';
        });
        if(rest.includes('{{') || rest.includes('}}')) partial=true;
      }
      const required=p.mandatory===true || p.required===true;
      const missing=required && (raw==null || typeof raw==='string' && !raw.trim()) &&
        !item.displayValue && p.defaultValue==null && item.defaultValue==null;
      const input={name,refs,missing,digest:await fingerprint([p.type,raw,required])};
      // Local evidence for custom-table review. Keep scripts, arbitrary strings,
      // identifiers and log text in the Studio document.
      if(name==='max_results' && /^\d{1,7}$/.test(String(raw)))input.limit=Number(raw);
      if(typeof raw==='string' && raw.length<2048) {
        // Keep only field identifiers from static, direct column mappings.
        // Exclude scripts, dot-walks, opaque expressions and protected fields.
        if(context==='action' && ['table','table_name'].includes(name) &&
           /^[a-z][a-z0-9_]{0,79}$/.test(raw) && !sysId.test(raw))input.schemaTable=raw;
        if(context==='action' && ['conditions','condition','filter','values'].includes(name) &&
           !/javascript:|\^\^/i.test(raw)){
          const names=raw.replace(/\^EQ$/,'').split('^').map(part=>
            /^(?:OR|NQ)?([a-z][a-z0-9_]{0,79})(?:!=|=|>=?|<=?|ISEMPTY|ISNOTEMPTY|IN|STARTSWITH|LIKE)/.exec(part)?.[1]);
          if(names.length<=32 && names.every(f=>f&&!sysId.test(f)&&!sensitive.test(f)))input.schemaFields=[...new Set(names)];
        }
        if(/^(?:x_[a-z0-9_]{2,78}|u_[a-z0-9_]{2,78})$/.test(raw) && ['table','table_name'].includes(name))
          input.table=raw;
        if(/^(?:operation|log_level|gate_type|loop_failed)$/.test(name) &&
            /^(?:acquire|release|true|false|info|warn|warning|error|pre|post|pre_node|post_node|cluster|cluster_level|0|1)$/.test(raw))
          input.constant=raw;
        if(name==='values' && /^(?:state|status)=(?:approved|closed|complete|completed|failed|error|activation_wait|rolling|rejected|cancelled|aborted|blocked|manual_review|[0-9]{1,2})(?:\^EQ)?$/.test(raw))
          input.state=raw.replace(/\^EQ$/,'');
        if(name==='conditions' && input.schemaFields?.length===1 && refs.length===1 &&
           /^[a-z][a-z0-9_]{0,79}=\{\{[\w-]+\.[\w.-]+\}\}(?:\^EQ)?$/.test(raw))
          input.equalField=input.schemaFields[0];
        if(name==='log_message' && /\bcanary\b/i.test(raw))input.canary=true;
        if(name==='condition' && context==='logic' && refs.length && refs.length<=8 &&
            /^\{\{[\w-]+\.[\w.-]+\}\}(?:!=|=)(?:true|false|approved|0)(?:\^(?:\{\{[\w-]+\.[\w.-]+\}\}(?:!=|=)(?:true|false|approved|0)))*(?:\^EQ)?$/.test(raw))
          input.comparisons=raw.replace(/\^EQ$/,'').split('^').map(part=>part.split('}}')[1]);
      }
      if(context==='action' && name==='approval_conditions' && p.type==='approval_rules' &&
          typeof raw==='string' && refs.length===1 &&
          /^(?:ApprovesRejects|Approves)(?:Any|All)U\[\{\{(?:trigger|Created_1)\.current\.(?:assigned_to|assignment_group\.manager)\}\}\]$/.test(raw))
        input.singleApprover=true;
      // Compare only plain text fields with a stable wire representation.
      // The digest is scoped to this Flow and never persisted or sent to an agent.
      if(['ah_subject','log_message'].includes(name) && typeof raw==='string' && raw.trim() &&
          !raw.includes('{{') && !raw.includes('}}') && !sensitive.test(raw))
        input.literal=await fingerprint([flow,name,raw]);
      if(name==='condition') {
        input.clauses=predicates(raw);
        if(context==='logic' && !input.clauses) input.tests=outputTests(raw);
        // A single numeric dot-walk is useful to the map, but does not
        // establish an output schema or a verified scalar type.
        if(context==='logic' && refs.length===1 && typeof raw==='string'){
          const dot=/^\{\{([\w-]+)\.([\w-]+(?:\.[\w-]+){1,5})\}\}(!=|=)(-?\d{1,8})(?:\^EQ)?$/.exec(raw.trim());
          if(dot && dot[1]===refs[0].source && dot[2]===refs[0].output)
            input.mapTests=[{...refs[0],op:dot[3],value:Number(dot[4]),join:'^NQ'}];
        }
      }
      if(context==='assignment' && p.type==='boolean' && /^(true|false|1|0)$/.test(String(raw)))
        input.boolean=/^(true|1)$/.test(String(raw));
      if(refs.length===1 && typeof raw==='string' && raw.trim()==='{{'+refs[0].source+'.'+refs[0].output+'}}') {
        input.direct=true;
        if(['boolean','integer','number','reference','string'].includes(p.type)) input.type=p.type;
      }
      inputs.push(input);
    }
    if(list.length>500) return {inputs,partial:true};
    for(const item of list) await inspect(item);
    if(expression) {
      const condition=list.find(i=>(i?.name || i?.parameter?.name)==='condition');
      if(!condition) await inspect({name:'condition',value:expression});
      else if(condition.value!==expression) {
        partial=true;
        for(const input of inputs) if(input.name==='condition') {input.clauses=null;delete input.tests;delete input.comparisons;delete input.mapTests;}
      }
    }
    return {inputs,partial,...(protectedRefs?{protectedRefs}:{})};
  }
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
  // Comparing two snapshots is optional. Some Studio documents have no g_user.
  async function reviewUser() {
    const user=window.g_user?.userID;
    if(sysId.test(user)) return user;
    try {
      const r=await fetch(location.origin+'/api/now/ui/user/current_user',
        {headers,credentials:'same-origin',redirect:'error',cache:'no-store',signal});
      const id=r.ok && (await r.json())?.result?.user_sys_id;
      if(sysId.test(id)) return id;
    } catch { /* Still allow an independent read-only review. */ }
  }
  // A current record is an L3 example, never evidence of a historical execution.
  // Build every query here. Neither a prompt nor the model can supply a field or filter.
  async function incidents() {
    const user=await reviewUser(),{number,priority,audience,guards=[]}=expected;
    const same=async()=>user && await fingerprint([location.origin,user])===expected.account &&
      user===await reviewUser() && location.href===expected.url;
    if(!await same() || typeof number!=='string' || number && !/^INC\d{4,16}$/.test(number) ||
        !Number.isInteger(priority) || priority<0 || priority>5 ||
        !['any','assigned','fallback'].includes(audience)) throw Error('invalid');
    const triggers=await rows('sys_hub_trigger_instance_v2','flow='+flow,'flow,sys_id,trigger_definition,trigger_inputs');
    const trigger=triggers[0];
    if(triggers.length!==1 || value(trigger.flow)!==flow || !sysId.test(value(trigger.sys_id))) throw Error('trigger');
    const list=await parameters(value(trigger.trigger_inputs));
    const tables=list.filter(i=>['table','table_name'].includes(i.name || i.parameter?.name));
    const {inputs,partial}=await reviewInputs(list);
    if(partial || tables.length!==1 || tables[0].value!=='incident' ||
       await fingerprint([value(trigger.sys_id),value(trigger.trigger_definition),inputs])!==expected.trigger ||
       !await same()) throw Error('stale');
    const fields=['number','priority'];
    if(audience!=='any' || guards.includes('assigned_to')) fields.push('assigned_to');
    if(audience!=='any') fields.push('assigned_to.email');
    const manager=audience==='fallback' || guards.includes('assignment_group.manager');
    if(manager || guards.includes('assignment_group')) fields.push('assignment_group');
    if(manager) fields.push('assignment_group.manager');
    if(audience==='fallback') fields.push('assignment_group.manager.email');
    if(guards.includes('active')) fields.push('active');
    const base=priority?'priority='+priority:'priorityIN1,2,3,4,5';
    const filters=number?['number='+number]:audience==='any'?[base]:[
      base+'^assigned_toISNOTEMPTY',
      ...audience==='assigned'?[base+'^assigned_toISEMPTY']:[
        base+'^assigned_toISEMPTY^assignment_group.managerISNOTEMPTY',
        base+'^assigned_toISEMPTY^assignment_groupISNOTEMPTY^assignment_group.managerISEMPTY',
        base+'^assigned_toISEMPTY^assignment_groupISEMPTY']
    ];
    if(!number && priority) filters.push('priority!='+priority);
    const samples=[],seen=new Set();
    for(const filter of filters) {
      const params=new URLSearchParams({sysparm_query:filter+'^ORDERBYDESCsys_updated_on',sysparm_fields:fields.join(','),
        sysparm_limit:number?'2':'1',sysparm_display_value:'false',sysparm_exclude_reference_link:'true'});
      const response=await fetch(location.origin+'/api/now/table/incident?'+params,
        {headers,credentials:'same-origin',redirect:'error',cache:'no-store',signal});
      if(!response.ok) throw Error('lookup');
      const data=(await response.json()).result;
      if(!Array.isArray(data) || data.length>1 || !await same()) throw Error('invalid');
      const r=data[0];
      if(!r) continue;
      if(typeof r.number!=='string' || !/^INC\d{4,16}$/.test(r.number) || number && r.number!==number) throw Error('number');
      if(seen.has(r.number)) continue;
      seen.add(r.number);
      const facts={};
      if(/^[1-5]$/.test(value(r.priority))) facts.priority=Number(value(r.priority));
      if(fields.includes('active') && /^(true|false)$/.test(value(r.active))) facts.active=value(r.active)==='true';
      for(const field of ['assigned_to','assignment_group','assignment_group.manager']) {
        if(!fields.includes(field) || !Object.hasOwn(r,field)) continue;
        if(r[field]==='') facts[field]=false;
        else if(sysId.test(value(r[field]))) facts[field]=true;
      }
      if(facts.assignment_group===false) facts['assignment_group.manager']=false;
      const role=facts.assigned_to===true?'assigned_to':
        facts.assigned_to===false && facts['assignment_group.manager']?'assignment_group.manager':null;
      const email=role && r[role+'.email'];
      const contact=!role || typeof email!=='string'?'unknown':email===''?'empty':
        /^[^\s@,;<>*]+@[^\s@,;<>*]+$/.test(email.trim())?'present':'unknown';
      samples.push({number:r.number,facts,contact});
    }
    return {samples};
  }
  // Only list context identifiers, timestamps and states. Resolve details for
  // one selected test in this Flow. Raw inputs, records, logs and errors stay
  // inside the current Studio document, even when an endpoint changes shape.
  async function executions() {
    const user=await reviewUser();
    const same=async()=>user && await fingerprint([location.origin,user])===expected?.account &&
      user===await reviewUser() && location.href===expected.url;
    if(!user || location.href!==expected?.url ||
       await fingerprint([location.origin,user])!==expected.account) throw Error('stale');
    const detail=part==='reviewRun',id=expected.id;
    if(detail && (typeof id!=='string' || !sysId.test(id))) throw Error('context');
    const params=new URLSearchParams({sysparm_query:'flow='+flow+(detail?'^sys_id='+id:'^ORDERBYDESCsys_created_on'),
      sysparm_fields:'sys_id,flow,state,sys_created_on',sysparm_limit:detail?'2':'15',
      sysparm_display_value:'false',sysparm_exclude_reference_link:'true'});
    async function get(path) {
      const r=await fetch(location.origin+path,{headers,credentials:'same-origin',redirect:'error',cache:'no-store',signal});
      if(!r.ok || Number(r.headers?.get('content-length'))>8000000) throw Error('lookup');
      return (await r.json()).result;
    }
    const status=v=>{
      const s=value(v).toUpperCase().replace(/[ -]/g,'_');
      if(['COMPLETE','COMPLETED'].includes(s)) return 'complete';
      if(['SKIPPED','NOT_RUN','NOT_EXECUTED'].includes(s)) return 'skipped';
      if(['ERROR','FAILED','CANCELLED','CANCELED'].includes(s)) return 'failed';
      if(['IN_PROGRESS','WAITING','QUEUED','PAUSED','RUNNING'].includes(s)) return 'pending';
      return 'unknown';
    };
    const records=await get('/api/now/table/sys_flow_context?'+params);
    if(!Array.isArray(records) || records.length>15) throw Error('context');
    const contexts=records.map(r=>{
      const key=value(r.sys_id),created=value(r.sys_created_on);
      if(!sysId.test(key) || value(r.flow)!==flow || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(created))
        throw Error('context');
      return {id:key,created,state:status(r.state)};
    });
    if(new Set(contexts.map(c=>c.id)).size!==contexts.length || !await same()) throw Error('stale');
    if(!detail) return {contexts};
    const run=contexts[0];
    if(contexts.length!==1 || run.id!==id) throw Error('context');
    if(!['complete','failed'].includes(run.state)) return {error:'runPending'};
    const result=await get('/api/now/processflow/operations/flow/context/'+id);
    if(!await same()) throw Error('stale');
    const context=result?.flowContext,report=result?.flowReport;
    if(!context || !(context.isTestRun===true || context.isTestRun==null &&
      context.executionSource?.callingSource==='TEST_BUTTON')) return {error:'runTestOnly'};
    if(!report?.operationsCore) return {error:'runNoReport'};
    if(value(report.operationsCore.context)!==id || context.flowId && context.flowId!==flow ||
        status(context.state)!==run.state ||
        status(report.operationsCore.state)!==run.state ||
        report.flowId && result.flow?.id && report.flowId!==result.flow.id) throw Error('mismatch');
    const inputs=report.operationsInput?.data || {};
    const current=inputs.current?.value;
    const getValue=path=>{
      const direct=inputs['current.'+path];
      if(direct && Object.hasOwn(direct,'value')) return direct.value;
      let v=current;
      for(const field of path.split('.')) v=v?.[field];
      return v && typeof v==='object' && Object.hasOwn(v,'value')?v.value:v;
    };
    const facts={},priority=getValue('priority'),active=getValue('active');
    const amount=getValue('u_amount_krw');
    if(['number','string'].includes(typeof amount) && /^(0|[1-9]\d{0,8})$/.test(amount))
      facts.u_amount_krw=Number(amount);
    // Only accept explicit UTC timestamps. Display durations can be rounded or localized.
    const instant=s=>typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s)?Date.parse(s):NaN;
    const started=instant(report.operationsCore.startTime);
    if(/^[1-5]$/.test(String(priority))) facts.priority=Number(priority);
    if(['true','false'].includes(String(active))) facts.active=String(active)==='true';
    for(const field of ['assigned_to','assignment_group','assignment_group.manager']) {
      const v=getValue(field);
      if(v==='' || v===null) facts[field]=false;
      else if(typeof v==='string' && sysId.test(v) || sysId.test(v?.sys_id)) facts[field]=true;
    }
    if(facts.assignment_group===false) facts['assignment_group.manager']=false;
    const address=v=>typeof v==='string' && /^[^\s@,;<>*]+@[^\s@,;<>*]+$/.test(v.trim())?v.trim().toLowerCase():null;
    const assigned=address(getValue('assigned_to.email')),manager=address(getValue('assignment_group.manager.email'));
    // Studio can combine action and logic operations under snapshot sys_ids.
    // Only the matching immutable snapshot can supply missing condition inputs.
    const snapshot=report.flowId;
    const frozen=sysId.test(snapshot) && snapshot!==flow && result.flow?.id===snapshot;
    const definitions=new Map(),steps=[],reported=new Set();
    for(const [type,list] of [
      ['action',result.flow?.actionInstances],['subflow',result.flow?.subflowInstances || result.flow?.subFlowInstances],
      ['logic',result.flow?.flowLogicInstances || result.flow?.logicInstances]
    ]) {
      if(!Array.isArray(list)) continue;
      if(list.length>10000) throw Error('format');
      for(const def of list) {
        if(!def?.id) continue;
        const ids=[def.uiUniqueIdentifier,def.uiId,def.ui_id].filter(Boolean);
        if(definitions.has(def.id) || new Set(ids).size>1) throw Error('duplicate');
        definitions.set(def.id,{type,def,ui:ids[0]});
      }
    }
    function snapshotInput(def,name) {
      if(!frozen || !Array.isArray(def?.inputs) || def.inputs.length>500) return null;
      const list=def.inputs.filter(i=>(i?.name || i?.parameter?.name)===name);
      const input=list[0];
      if(list.length!==1 || input.scriptActive && input.scriptActive!=='false' ||
        input.transform || input.variable || input.children?.length || typeof input.value!=='string') return null;
      return input.value;
    }
    function executionGuard(raw) {
      const basic=predicates(raw);
      if(basic || !frozen || typeof raw!=='string' || raw.length>2048)return basic;
      const terms=raw.replace(/\^EQ$/,'').split('^');
      if(terms.length>12)return null;
      const result=[];
      for(const term of terms){
        const match=/^\{\{([\w-]{1,128})\.approval_state\}\}(!?=)(approved|rejected|not requested|not_required|requested|cancelled|skipped)$/.exec(term);
        if(!match)return null;
        const source=definitions.get(match[1])?.ui || match[1];
        if(!uiId.test(source))return null;
        result.push({source,field:'approval_state',op:match[2],value:match[3]});
      }
      return result;
    }
    const snapshotGuard=def=>executionGuard(snapshotInput(def,'condition'));
    // Some Studio versions expose only the evaluated predicate. Keep this
    // evidence distinct from trigger record fields and never return its text.
    function guardFact(condition,tests) {
      if(!frozen || tests?.length!==1 || typeof condition?.evaluated!=='boolean') return;
      const {field,value:arg,op}=tests[0];
      const passed=condition.evaluated;
      if(field==='priority') {
        const raw=condition.displayValue;
        const match=typeof raw==='string' && /^([1-5])(?: - [^=!\r\n^]{1,80})?(!?=)([1-5])$/.exec(raw);
        if(match && match[2]===op && Number(match[3])===arg) {
          const priority=Number(match[1]);
          if(((priority===arg)===(op==='='))!==passed) throw Error('mismatch');
          return {field,value:priority};
        }
      } else if(typeof arg==='boolean') return {field,value:(op==='=')===passed?arg:!arg};
    }
    for(const [group,collection] of [
      ['action',report.actionOperationsReports],['subflow',report.subflowOperationsReports],
      ['logic',report.flowLogicOperationsReports || report.logicOperationsReports]
    ]) {
      if(!collection) continue;
      if(typeof collection!=='object' || Array.isArray(collection) || Object.keys(collection).length>10000) throw Error('format');
      for(const [key,entry] of Object.entries(collection)) {
        if(!uiId.test(key) || !entry?.operationsCore || reported.has(key) ||
          entry.instanceReference && entry.instanceReference!==key) throw Error('format');
        reported.add(key);
        const {def,ui,type=group}=definitions.get(key) || {};
        if(type!==group && !(frozen && group==='action' && type==='logic')) throw Error('mismatch');
        const state=entry.operationsCore.error && type!=='logic'?'failed':status(entry.operationsCore.state);
        const data=entry.operationsInput?.data;
        const to=address((data?.ah_to || data?.to)?.value);
        const recipient=!to || assigned && assigned===manager?'unknown':to===assigned?'assigned':
          to===manager?'manager':assigned && manager?'other':'unknown';
        const literals={};
        if(state==='complete') for(const name of ['ah_subject','log_message']) {
          const input=data?.[name],raw=input?.value;
          // On the PDI even executed actions have inputUsed=false. Accept
          // a literal only when the snapshot and both runtime values agree.
          const corroborated=frozen && input?.displayValue===raw && snapshotInput(def,name)===raw;
          if((input?.inputUsed!==false || corroborated) && typeof raw==='string' && !sensitive.test(raw) &&
              !/\{\{|\}\}|^\s*(?:\[Script\]|[•*]+$)|javascript:|fd_script:/i.test(raw))
            literals[name]=await fingerprint([flow,name,raw]);
        }
        const step={key,type,ui:typeof ui==='string' && uiId.test(ui)?ui:null,state,recipient,literals};
        if(type==='action' && state==='complete') {
          const begin=instant(entry.operationsCore.startTime),end=instant(entry.operationsCore.endTime);
          if(begin>=started && end>=begin) {
            step.startMs=begin-started;
            step.elapsedMs=end-started;
          }
          const output=entry.operationsOutput?.data?.approval_state?.value;
          if(['not requested','rejected','approved','not_required','requested','cancelled','skipped'].includes(output))
            step.approval=output;
        }
        if(type==='action' && state==='complete' && to && recipient==='unknown' && !assigned && !manager) {
          const binding=snapshotInput(def,'ah_to')?.trim();
          const match=binding && /^\{\{(Created_1|trigger)\.current\.(assigned_to|assignment_group\.manager)\.email\}\}$/.exec(binding);
          if(match) step.route=match[2]==='assigned_to'?'assigned':'manager';
        }
        if(type==='logic') {
          // A runtime value like "4 - Low=4" is not the configured expression.
          const input=data?.condition;
          const configured=input?.configurationValue ?? input?.configuredValue ?? input?.configValue;
          step.conditions=executionGuard(configured);
          if(!step.conditions && typeof configured==='string' && configured.length<2048) {
            const plain=configured.replace(/&#(?:x3d|61);/gi,'=');
            const m=/^(?:Trigger - Record Created➛(?:Incident Record|\.\.\.)➛|Incident Record > )Priority(!?=)([1-5])$/.exec(plain);
            if(m) step.conditions=[{source:'Created_1',field:'priority',op:m[1],value:Number(m[2])}];
          }
          if(configured==null) step.conditions=snapshotGuard(def);
          if(state==='complete') step.guardFact=guardFact(input,step.conditions);
        }
        steps.push(step);
      }
    }
    // Some reports omit logic inputs. Only use an explicitly identified execution
    // snapshot, never the mutable draft, to recover its configured conditions.
    if(frozen) for(const [key,{type,def,ui}] of definitions) {
      if(type!=='logic' || reported.has(key) || !uiId.test(ui || '') || !uiId.test(key)) continue;
      const conditions=snapshotGuard(def);
      if(conditions) steps.push({key,ui,type,conditions,state:'unknown'});
    }
    if(frozen && !steps.some(s=>s.type==='logic' && s.conditions)) {
      let saved;
      try {
        saved=await rows('sys_hub_flow_logic_instance_v2','flow='+snapshot,
          'flow,sys_id,ui_id,condition,values',true);
      } catch { /* Lack of snapshot read access leaves guards unverified. */ }
      const mapped=new Set();
      for(const item of saved || []) {
        const key=value(item.sys_id),ui=value(item.ui_id);
        if(value(item.flow)!==snapshot || !sysId.test(key) || !uiId.test(ui) || mapped.has(ui)) throw Error('snapshot');
        mapped.add(ui);
        let conditions;
        try {
          const list=await parameters(value(item.values));
          const {inputs,partial}=await reviewInputs(list,value(item.condition));
          if(!partial) conditions=inputs.find(i=>i.name==='condition')?.clauses;
        } catch {continue;}
        if(!conditions) continue;
        const existing=steps.find(s=>s.type==='logic' && (s.key===key || s.ui===ui));
        if(existing) {
          if(existing.ui && existing.ui!==ui) throw Error('snapshot');
          existing.conditions=conditions;existing.ui=ui;
        } else steps.push({key,ui,type:'logic',conditions,state:'unknown'});
      }
    }
    if(!await same()) throw Error('stale');
    return {execution:{...run,facts,steps,flow,account:expected.account,
      iterations:!!Object.keys(report.iterationOperationsReports || {}).length}};
  }
  async function rows(table,query,fields,optional=false) {
    const result=[];
    for(;;) {
      const params=new URLSearchParams({sysparm_query:query+'^ORDERBYsys_id',sysparm_fields:fields,
        sysparm_display_value:'all',sysparm_exclude_reference_link:'true',
        sysparm_limit:'500',sysparm_offset:String(result.length)});
      const response=await fetch(location.origin+'/api/now/table/'+table+'?'+params,
        {headers,credentials:'same-origin',redirect:'error',cache:'no-store',signal});
      if(optional && response.status===404) return [];
      if(!response.ok) throw new Error([401,403].includes(response.status)?'denied':'lookup');
      const body=await response.json();
      if(!Array.isArray(body?.result)) throw new Error('lookup');
      result.push(...body.result);
      if(body.result.length<500) return result;
      if(result.length>=10000) throw new Error('limit');
    }
  }
  try {
    const query='flow='+flow;
    if(part==='reviewRuns' || part==='reviewRun') return await executions();
    if(part==='reviewIncidents') return await incidents();
    if(review && expected?.url!==location.href) throw Error('stale');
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
    const account=review?await reviewUser():undefined;
    const components=await rows('sys_hub_flow_component',query,'sys_class_name,ui_id,flow');
    let trigger=null;
    if(review) {
      const records=await rows('sys_hub_trigger_instance_v2',query,'flow,sys_id,sys_updated_on,trigger_definition,trigger_inputs');
      if(records.length>1 || records.some(r=>value(r.flow)!==flow)) throw Error('trigger');
      if(records.length) {
        const r=records[0],raw=value(r.trigger_inputs);
        trigger={partial:true,updated:value(r.sys_updated_on)};
        if(raw && sysId.test(value(r.trigger_definition))) {
          try {
            const list=await parameters(raw);
            const tables=list.filter(i=>['table','table_name'].includes(i.name || i.parameter?.name));
            const created=/^(?:Record )?Created$/i.test(display(r.trigger_definition)) &&
              tables.length===1 && /^[a-z][a-z0-9_]*$/.test(tables[0].value);
            const {inputs,partial}=await reviewInputs(list);
            trigger={created,updated:value(r.sys_updated_on),incident:tables.length===1 && tables[0].value==='incident',
              onUpdate:/^(?:Record )?Updated$/i.test(display(r.trigger_definition)),
              table:tables.length===1 && /^[a-z][a-z0-9_]*$/.test(tables[0].value)?tables[0].value:null,
              digest:await fingerprint([value(r.sys_id),value(r.trigger_definition),inputs]),
              partial:partial || !sysId.test(value(r.sys_id)) || inputs.some(i=>i.missing || i.refs.length)};
            // An empty condition builder can serialize just the query terminator.
            const filters=list.filter(i=>['condition','conditions','filter_conditions','encoded_query'].includes(i.name || i.parameter?.name) &&
              i.value!=null && !(typeof i.value==='string' && /^(?:\^EQ)?$/.test(i.value.trim())));
            if(filters.length) trigger.filter=filters.length===1 && !partial?predicates(filters[0].value,true):null;
            if(filters.length===1 && !partial && /^(?:state=approved)(?:\^EQ)?$/.test(filters[0].value))
              trigger.approvedOnly=true;
          } catch { /* The diagram may still have verifiable action inputs. */ }
        }
      }
    }
    const tables=new Set(components.map(row=>value(row.sys_class_name)));
    const fields={
      sys_hub_action_instance_v2:'action_type_parent,action_type,action_type_parent.internal_name',
      sys_hub_action_instance:'action_type',
      sys_hub_flow_logic_instance_v2:'logic_definition',
      sys_hub_flow_logic:'logic_definition',
      sys_hub_sub_flow_instance_v2:review?'subflow,subflow_inputs':'subflow',
      sys_hub_sub_flow_instance:'subflow'
    };
    const models=new Map();
    const parts=await Promise.all([...tables].map(async table=>{
      if(!Object.hasOwn(fields,table)) throw new Error('unknown component');
      const records=await rows(table,query,(review?'sys_id,sys_updated_on,':'')+'flow,ui_id,parent_ui_id,order,comment,display_text,'+fields[table]+
        (table.endsWith('_v2')?',values':'')+(table.includes('_logic')?',condition':''));
      // A V2 instance can reference a published snapshot with no explicit
      // action_type_parent. Resolve its definition by ID, never by display name.
      const parents=new Map();
      if((part==='core' || review && expected.schema) && table==='sys_hub_action_instance_v2') {
        const ids=[...new Set(records.filter(r=>!value(r.action_type_parent))
          .map(r=>value(r.action_type)).filter(id=>sysId.test(id)))];
        for(let i=0;i<ids.length;i+=50) {
          const batch=ids.slice(i,i+50);
          let snapshots;
          try {
            snapshots=await rows('sys_hub_action_type_snapshot','sys_idIN'+batch.join(','),
              'sys_id,parent_action,parent_action.internal_name',true);
          } catch(e) {if(review) continue;throw e;}
          for(const snapshot of snapshots) {
            const id=value(snapshot.sys_id),parent=value(snapshot.parent_action);
            if(!batch.includes(id) || parents.has(id) || !sysId.test(parent)) {
              if(review) {parents.set(id,null);continue;}
              throw Error('snapshot');
            }
            parents.set(id,{parent,internal:value(snapshot['parent_action.internal_name'])});
          }
        }
      }
      const recordsForTable=[];
      for(const row of records) {
        const type=table.includes('_sub_flow_')?'subflow':table.includes('_logic')?'logic':'action';
        const label=display(row.subflow) || display(row.logic_definition) ||
          display(row.action_type_parent) || display(row.action_type) || value(row.display_text);
        const id=value(row.ui_id),rawOrder=value(row.order);
        // A parallel lane and its first action share a composite gutter.
        // The last number identifies the action, the prefix its owner.
        const pair=review && /^([1-9]\d{0,5})\s*➛\s*([1-9]\d{0,5})$/.exec(rawOrder);
        const order=Number(pair?pair[2]:rawOrder);
        if(value(row.flow)!==flow)throw Error('flow');
        if(!uiId.test(id))throw Error(id?'format':'empty');
        if(!Number.isFinite(order))throw Error('order');
        if(!label) throw new Error('label');
        const step={id,parent:value(row.parent_ui_id),order,type,label,note:value(row.comment)};
        if(type==='subflow' && sysId.test(value(row.subflow))) step.target=value(row.subflow);
        if(review) {
          if(pair)step.laneOrder=Number(pair[1]);
          if(sysId.test(value(row.sys_id))) step.record=value(row.sys_id);
          step.updated=value(row.sys_updated_on);
          if(type==='action') step.effect=effectOf(row);
        }
        try {
          const column=review && type==='subflow' && 'subflow_inputs' in row?'subflow_inputs':'values';
          const raw=value(row[column]),list=await parameters(raw);
          if(review) {
            const expression=type==='logic'?value(row.condition):'';
            const model=value(row.action_type_parent) || parents.get(value(row.action_type))?.parent ||
              value(row.action_type) || value(row.subflow);
            if(sysId.test(model)) models.set(id,model);
            const definition=type==='logic'?value(row.logic_definition):model;
            if(sysId.test(definition)) step.definitionId=definition;
            if(type==='action') {
              const known=expected.schema?.effects?.[model] || expected.schema?.effects?.[value(row.action_type)];
              step.verifiedAction=!!known;
              if(known) step.effect=known;
            }
            if(type==='logic' && value(row.logic_definition) &&
                value(row.logic_definition)===expected.schema?.logic?.SET_FLOW_VARIABLES)
              step.assignment=true;
            Object.assign(step,await reviewInputs(list,expression,step.assignment?'assignment':type));
            if(step.partial && step.verifiedAction && step.effect==='log' && inlineLogMessage(list))
              step.inlineLog=true;
            if(type==='subflow' && column==='subflow_inputs' && step.target) step.callInputs=true;
            if(type==='logic' && list.filter(i=>(i?.name || i?.parameter?.name)==='condition').length>1)
              for(const input of step.inputs) if(input.name==='condition') {input.clauses=null;delete input.tests;delete input.comparisons;delete input.mapTests;}
            if(!step.record || !table.endsWith('_v2') || !('parent_ui_id' in row) || !(column in row) ||
                !raw && !expression) step.partial=true;
            step.digest=await fingerprint([value(row.action_type),value(row.action_type_parent),
              value(row.logic_definition),value(row.subflow),step.note]);
          } else if(part==='core') {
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
          if(review) {step.partial=true;step.inputs=[];}
          else {step.inputs=details(row,[]);step.unavailable=true;}
        }
        if(review) {delete step.note;delete step.target;delete step.label;}
        recordsForTable.push(step);
      }
      return recordsForTable;
    }));
    const steps=parts.flat().sort((a,b)=>a.order-b.order);
    const ids=new Set(steps.map(step=>step.id));
    if(steps.length!==components.length || ids.size!==steps.length || new Set(steps.map(s=>s.order)).size!==steps.length ||
       components.some(row=>value(row.flow)!==flow || !ids.has(value(row.ui_id)))) throw new Error('changed');
    if(review) {
      // Join by definition and element, never by the displayed action label.
      // Keep custom schema lookups bounded and scoped to actual producers.
      const tests=steps.flatMap(s=>s.inputs.flatMap(i=>i.tests || []));
      const used=new Set(tests.map(t=>t.source));
      const schemas=new Map();
      for(const step of steps) if(used.has(step.id) && models.has(step.id)) {
        const id=models.get(step.id),definition=expected.schema?.actions?.[id];
        if(step.type==='action' && definition) schemas.set(id,new Map(Object.entries(definition)));
      }
      await Promise.all(['action','subflow'].map(async kind=>{
        const ids=[...new Set(steps.filter(s=>s.type===kind && used.has(s.id)).map(s=>models.get(s.id))
          .filter(id=>id && !schemas.has(id)))];
        if(!ids.length || ids.length>50 || !expected.schema) return;
        try {
          const table=kind==='action'?'sys_hub_action_output':'sys_hub_flow_output';
          const defs=await rows(table,'modelIN'+ids.join(','),'model,element,internal_type,array,choices');
          for(const d of defs) {
            const id=value(d.model),name=value(d.element),raw=value(d.internal_type);
            if(!ids.includes(id) || !uiId.test(name) || sensitive.test(name)) continue;
            const type=(sysId.test(raw)?display(d.internal_type):raw).toLowerCase().replace(/[\s_/-]/g,'');
            if(!schemas.has(id)) schemas.set(id,new Map());
            const fields=schemas.get(id);
            const field={type};
            if(type==='choice' || type==='string') {
              // Some PDI versions have a different action ID. Only use SDK
              // choices as examples unless the live choice set matches too.
              const options=Object.values(expected.schema.actions || {}).filter(a=>Object.hasOwn(a,name) && a[name].choices);
              if(kind==='action' && options.length===1) {
                const labels=options[0][name].choices;
                let live=d.choices;
                if(!Array.isArray(live)) {
                  const raw=value(live);
                  try {live=raw.length<=8192 && JSON.parse(raw);} catch {live=null;}
                }
                if(Array.isArray(live) && live.length===labels.length &&
                   labels.every(label=>live.some(v=>value(v)===label))) field.choices=labels;
                else field.examples=labels;
              }
            }
            fields.set(name,fields.has(name) || /^(1|true)$/.test(value(d.array))?null:field);
          }
        } catch { /* Preserve the saved operator and mark the assumed type. */ }
      }));
      for(const test of tests) {
        const schema=schemas.get(models.get(test.source)),field=schema?.get(test.output);
        if(field) {
          test.type=field.type;
          if(field.choices?.length) {
            test.choices=field.choices.map(choice);
            test.labels=field.choices;
          } else if(field.examples?.length && typeof test.value==='string') {
            const examples=field.examples.map(choice);
            if(examples.includes(test.value)) {
              test.examples=examples;
              test.exampleLabel=field.examples[examples.indexOf(test.value)];
            }
          }
        } else if(schema) test.type='unverified';
      }
      // Memoize only within a single review and login. Never expose child literals,
      // record IDs or scripts. Only a fully resolved linear child can prove effects.
      if(account && expected.schema && expected.nested) {
        const walk=expected.walk || {seen:new Set([flow]),cache:new Map(),remaining:8,steps:500};
        const owner=await fingerprint([location.origin,account]);
        for(const step of steps.filter(s=>s.type==='subflow')) {
          const child=step.definitionId;
          if(!child || !step.callInputs) {step.nested={error:'opaque'};continue;}
          if(walk.seen.has(child)) {step.nested={error:'cycle'};continue;}
          if(walk.cache.has(child)) {step.nested=walk.cache.get(child);continue;}
          if(walk.seen.size>=4 || walk.remaining--<=0 || walk.steps<=0) {step.nested={error:'budget'};continue;}
          walk.seen.add(child);
          const answer=await readSubflow(child,'review',{...expected,walk});
          walk.seen.delete(child);
          let nested={error:'opaque'};
          if(answer.account===owner && !answer.trigger && answer.steps?.length && (walk.steps-=answer.steps.length)>=0) {
            const effects=[],versions=[];
            let error;
            for(const s of answer.steps) {
              if(s.parent || s.partial || !s.updated || s.inputs.some(i=>i.missing || i.refs.length)) {error='incomplete';break;}
              versions.push(s.updated);
              if(s.type==='action' && s.verifiedAction) effects.push(s.effect);
              else if(s.type==='subflow' && s.nested?.effects) {
                effects.push(...s.nested.effects);versions.push(s.nested.updated);
              } else {error=s.nested?.error || 'opaque';break;}
              if(effects.length>500) {error='budget';break;}
            }
            nested=error?{error}:{effects,updated:versions.sort().at(-1)};
          }
          walk.cache.set(child,nested);step.nested=nested;
        }
      }
      if(new Set(components.map(row=>value(row.ui_id))).size!==steps.length ||
         account && account!==await reviewUser() || location.href!==expected.url) throw Error('stale');
      return {flow,steps,trigger,account:account && await fingerprint([location.origin,account])};
    }
    return {flow,steps};
  } catch(e) {
    if(!review)return {error:'subflowFailed'};
    const reasons=new Map([
      ['stale','reviewChangedDocument'],['changed','reviewChangedDocument'],['denied','reviewDenied'],
      ...['unknown component','trigger','order','format','empty','label','flow','limit'].map(k=>[k,'reviewUnsupported'])
    ]);
    return {error:'subflowFailed',reason:reasons.get(e?.message)};
  }
}
