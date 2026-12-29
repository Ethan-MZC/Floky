// Serialized by chrome.scripting. No ambient extension variables or storage.
// Only the current Studio origin is used. No payloads, user names or journal text.
async function readBottleneck(url,input,job,options={}) {
  const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
  const pdi=/^https:\/\/dev\d+\.service-now\.com$/.test(location.origin);
  const batch=pdi&&/^FLKBN\d{10}$/.test(input);
  if(location.href!==url||!/^https:\/\/[a-z0-9-]+\.service-now\.com$/.test(location.origin)||
    typeof input!=='string'||(!batch&&input&&!id(input)&&!/^(REQ|RITM|SCTASK)\d{4,14}$/.test(input))||
    !/^[\da-f-]{36}$/.test(job))return {error:'scope'};
  const controller=new AbortController(),stop=()=>controller.abort();
  // Each click is a bounded page, including a deliberate all-time search.
  const timer=setTimeout(stop,30000);
  window.addEventListener(job,stop,{once:true});
  const headers={Accept:'application/json'};
  if(window.g_ck)headers['X-UserToken']=window.g_ck;
  const notices=new Set(),check=(ok,reason)=>{if(!ok)throw Error(reason);};
  const volume=new Map();
  let account,calls=0,date,stage='scope',reserve=0;
  const current=()=>location.href===url&&(!account||!window.g_user?.userID||window.g_user.userID===account);
  async function get(path,limit,page){
    check(current(),'stale');
    if(reserve&&calls>=40-reserve)throw Error('partial');
    check(calls<40,'limit');calls++;
    const res=await fetch(location.origin+path,{method:'GET',headers,credentials:'same-origin',
      cache:'no-store',redirect:'error',signal:controller.signal});
    check(res.ok,'http'+res.status);
    date=Date.parse(res.headers.get('date')||'');
    const stream=res.body.getReader(),decoder=new TextDecoder();
    let text='',size=0;
    for(;;){
      const {value,done}=await stream.read();
      if(done)break;
      size+=value.byteLength;
      if(size>4194304){await stream.cancel();throw Error('limit');}
      text+=decoder.decode(value,{stream:true});
    }
    check(current(),'stale');
    const result=JSON.parse(text+decoder.decode()).result;
    if(!limit)return result;
    check(Array.isArray(result)&&result.every(r=>id(r.sys_id))&&
      new Set(result.map(r=>r.sys_id)).size===result.length,'rows');
    const total=res.headers.get('x-total-count');
    const next=/rel="?next\b/i.test(res.headers.get('link')||'');
    if(page) return {result,next,total:total!=null&&/^\d+$/.test(total)?Number(total):null};
    const more=result.length>limit || next||
      (total!=null&&Number(total)!==result.length);
    return {result:result.slice(0,limit),more};
  }
  // Both checks run inside each injected read. Never grant access from panel
  // options, a login name, or the page's local role cache alone.
  const accessCalls=2;
  async function requireAdmin(){
    const previous=stage;
    stage='session';
    const uid=(await get('/api/now/ui/user/current_user'))?.user_sys_id;
    check(id(uid),'session');
    check(!account||uid===account,'stale');
    account=uid;
    check(current(),'stale');
    stage='admin';
    const params=new URLSearchParams({sysparm_query:'user='+uid+'^role.name=admin^state=active',
      sysparm_fields:'user,role.name,state',sysparm_limit:'1',sysparm_display_value:'false',
      sysparm_exclude_reference_link:'true'});
    const rows=await get('/api/now/table/sys_user_has_role?'+params);
    check(Array.isArray(rows)&&rows.length===1&&rows[0]?.user===uid&&
      rows[0]['role.name']==='admin'&&rows[0].state==='active','admin');
    const user=window.g_user;
    if(typeof user?.hasRole==='function')check(user.hasRole('admin')===true,'admin');
    stage=previous;
  }
  async function read(table,query,fields,valid,limit=100,partial=false,full=!input){
    stage=table;
    const names=['sys_id',...fields.split(',')];
    const params=new URLSearchParams({sysparm_query:query,sysparm_fields:names.join(','),
      sysparm_limit:String(limit+1),sysparm_display_value:'false',sysparm_exclude_reference_link:'true'});
    let result=[],more=false;
    if(full){
      const size=100,seen=new Set();
      params.set('sysparm_limit',String(size));
      params.set('sysparm_query',query+(query.includes('^ORDERBYsys_id')?'':'^ORDERBYsys_id'));
      let total;
      for(let offset=0;;offset+=size){
        if(offset>=500)throw Error('partial');
        // Bound high fan-out tables across all IN chunks, including ACL gaps.
        if(['sys_audit','task_sla'].includes(table)){
          const spent=volume.get(table)||0;
          if(spent>=500)throw Error('partial');
          volume.set(table,spent+size);
        }
        params.set('sysparm_offset',String(offset));
        const page=await get('/api/now/table/'+table+'?'+params,size,true);
        if(total===undefined)total=page.total;
        check(total===page.total,'stale');
        if(total!=null&&total>500)throw Error('partial');
        check(page.result.length<=size&&page.result.every(valid),'rows');
        for(const row of page.result){
          check(!seen.has(row.sys_id),'stale');
          seen.add(row.sys_id);result.push(row);
        }
        if(total!=null&&offset+size>=total&&!page.next)break;
        if(!page.next&&total==null&&page.result.length<size)break;
        if(page.result.length<size&&page.next&&total==null)throw Error('partial');
        if(page.result.length===0&&total==null)throw Error('partial');
      }
      if(total!=null&&result.length!==total){
        if(['sys_audit','task_sla'].includes(table))throw Error('partial');
        notices.add('partial');
      }
    }else ({result,more}=await get('/api/now/table/'+table+'?'+params,limit));
    if(more){
      if(!partial)throw Error('partial');
      notices.add('partial');
    }
    check(result.every(valid),'rows');
    return result.map(r=>Object.fromEntries(names.filter(k=>typeof r[k]==='string').map(k=>[k,r[k]])));
  }
  async function optional(key,fn){
    try{return await fn();}
    catch(e){
      if(!['http403','http404','partial','rows'].includes(e.message)&&
        !(['metrics','policy','vacancy','sequence','repeat','sla'].includes(key)&&e.message==='http400'))throw e;
      notices.add(key+({'partial':'-partial',rows:'-invalid',http403:'-denied',http404:'-missing',http400:'-unsupported'})[e.message]);
      return null;
    }
  }
  const unique=list=>[...new Set(list.filter(id))];
  const safeToken=v=>typeof v==='string'&&/^[\w -]{1,64}$/.test(v)?v:null;
  async function batches(ids,fn,size=40){
    const data=[];
    for(let offset=0;offset<ids.length;offset+=size)data.push(...await fn(ids.slice(offset,offset+size)));
    return data;
  }
  const byId=(table,ids,fields)=>batches(ids,keys=>read(table,'sys_idIN'+keys.join(','),fields,r=>keys.includes(r.sys_id),keys.length));
  const fingerprint=rows=>JSON.stringify([...rows].sort((a,b)=>a.sys_id.localeCompare(b.sys_id)));
  const single=rows=>{check(rows.length===1,'ambiguous');return rows[0];};
  const refFields='number,active,state,closed_at,sys_created_on,sys_mod_count,sys_updated_on,due_date';
  const flow=url.match(/(?:#\/flow-designer\/|sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f0-9]{32})\b/i)?.[1]?.toLowerCase();
  const itemFields=refFields+',request,cat_item,approval,assignment_group,assigned_to'+(id(flow)&&!batch?',flow_context':'');
  const taskFields=refFields+',request_item,assignment_group,assigned_to,approval'+(id(flow)&&!batch?',short_description':'');
  const contextFields='flow,source_table,source_record,is_test_run,calling_source,state,reporting,snapshot';
  const validContext=r=>r.flow===flow&&r.source_table==='sc_req_item'&&id(r.source_record)&&r.is_test_run==='false';
  const runFilter='flow='+flow+'^source_table=sc_req_item^is_test_run=false';
  const days=options.days??30,cursor=options.cursor||{};
  const until=cursor.until??Date.now(),seen=new Set(options.seen||[]);
  const utcStamp=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
  const range=()=> (days?'^sys_created_on>='+utcStamp(until-days*86400000):'')+
    '^sys_created_on<='+utcStamp(until)+'^ORDERBYDESCsys_created_on^ORDERBYDESCsys_id';
  const next={until,catalog:null,run:null,part:cursor.part||0};
  const totals={};
  async function slice(table,query,fields,valid,key){
    const offset=cursor[key]??0;
    check(Number.isSafeInteger(offset)&&offset>=0,'scope');
    stage=table;
    const params=new URLSearchParams({sysparm_query:query+(key==='target'?'^ORDERBYsys_created_on^ORDERBYsys_id':range()),sysparm_fields:'sys_id,'+fields,
      sysparm_limit:'25',sysparm_offset:String(offset),sysparm_display_value:'false',sysparm_exclude_reference_link:'true'});
    const page=await get('/api/now/table/'+table+'?'+params,25,true);
    check(page.result.length<=25&&page.result.every(valid),'rows');
    totals[key]=page.total;
    if(page.next||(page.total==null?page.result.length===25:offset+25<page.total)){
      next[key]=offset+25;
      if(page.result.length!==25)notices.add('partial');
    }else if(page.total!=null&&offset+page.result.length!==page.total)notices.add('partial');
    return page.result.map(r=>Object.fromEntries(['sys_id',...fields.split(',')].filter(k=>typeof r[k]==='string').map(k=>[k,r[k]])));
  }
  // MAIN-world adapter. Only return typed constants, never scripts or pills.
  function bool(v){
    return [true,'true','1',1].includes(v)?true:[false,'false','0',0].includes(v)?false:null;
  }
  async function catalogLiteral(raw,trigger=false) {
    if(typeof raw!=='string' || !raw || raw.length>262144) return null;
    try {
      if(!/^[\[{]/.test(raw)) {
        const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
        let stream=new Blob([bytes]).stream();
        if(bytes[0]===31 && bytes[1]===139) stream=stream.pipeThrough(new DecompressionStream('gzip'));
        const reader=stream.getReader(),decoder=new TextDecoder();
        raw='';
        for(;;) {
          const chunk=await reader.read();
          if(chunk.done) break;
          raw+=decoder.decode(chunk.value,{stream:true});
          if(raw.length>262144) {await reader.cancel();return null;}
        }
        raw+=decoder.decode();
      }
      const parsed=JSON.parse(raw),list=Array.isArray(parsed)?parsed:parsed?.values || parsed?.inputs;
      if(!Array.isArray(list)) return null;
      function literal(name) {
        const matches=list.filter(p=>(p.name || p.parameter?.name)===name);
        if(matches.length!==1) return;
        const p=matches[0];
        if(p.transform || p.variable || p.children?.length || p.parameter?.sensitive || p.dataPill ||
          ![undefined,false,'false',0,'0'].includes(p.scriptActive)) return;
        return p.value;
      }
      if(trigger)return literal('table')??literal('table_name');
      const wait=bool(literal('ah_wait'));
      const title=literal('ah_short_description');
      if(typeof title!=='string' || !title.trim() || title.length>160 ||
          /[{}$]|javascript:|fd_script:|\[script\]|•/i.test(title)) return {wait};
      const table=literal('ah_table_name'),fields=literal('ah_fields');
      if(table!=='sc_task' || !['',null,'^EQ'].includes(fields)) return {wait};
      return {title,wait};
    } catch {return null;}
  }
  async function definitions(allowSaved=false){
    const [f]=await byId('sys_hub_flow',[flow],'master_snapshot,latest_snapshot,sys_updated_on');
    const paired=id(f?.master_snapshot)&&id(f.latest_snapshot)&&f.master_snapshot!==flow;
    // Saved-only definitions are for inspection. Never associate them with
    // an execution, task hint, or aggregate predicate from another version.
    check(paired||allowSaved&&f?.sys_id===flow,'rows');
    const owners=paired?[flow,f.master_snapshot]:[flow],steps=[],literals=new Map();
    const logic=new Map(Object.entries(options.logic||{}).filter(([,v])=>id(v)).map(([k,v])=>[v,k]));
    let expected=0;
    const keyOK=s=>typeof s==='string'&&/^[\w-]{1,128}$/.test(s);
    const instances=async(kind,table,field,extra='')=>{
      const rows=await optional('definition',()=>read(table,'flowIN'+owners.join(','),
        'flow,ui_id,parent_ui_id,order,'+field+extra,r=>owners.includes(r.flow),200,false,true));
      if(!rows)return;
      const saved=rows.filter(a=>a.flow===flow),master=paired?rows.filter(a=>a.flow!==flow):saved;
      expected+=Math.max(saved.length,master.length);
      const counts=list=>{
        const result=new Map();
        for(const row of list)result.set(row.ui_id,(result.get(row.ui_id)||0)+1);
        return result;
      };
      const current=counts(saved),snapshot=counts(master);
      // A snapshot sys_id is instance data. Resolve missing parent names in batches.
      const internal='action_type_parent.internal_name',types=new Map();
      if(kind==='action'){
        const missing=unique(master.filter(row=>!row[internal]).map(row=>row[field]));
        const snapshots=await optional('definition',()=>byId('sys_hub_action_type_snapshot',missing,
          'parent_action,parent_action.internal_name'));
        for(const row of snapshots||[]){
          types.set(row.sys_id,!types.has(row.sys_id)&&id(row.parent_action)?row['parent_action.internal_name']:null);
        }
      }
      for(const a of master){
        if(!keyOK(a.ui_id)||current.get(a.ui_id)!==1||snapshot.get(a.ui_id)!==1||!id(a[field]))continue;
        const b=saved.find(x=>x.ui_id===a.ui_id);
        if(b[field]!==a[field]||!Object.hasOwn(a,'parent_ui_id')||b.parent_ui_id!==a.parent_ui_id||
          a.order!==b.order)continue;
        // Studio combines the parallel lane and its first child in one gutter.
        const pair=/^([1-9]\d{0,5})\s*➛\s*([1-9]\d{0,5})$/.exec(a.order);
        if(!pair&&!/^\d{1,6}$/.test(a.order))continue;
        const type=kind==='action'&&(a[internal]||types.get(a[field]));
        const verified=type&&(!b[internal]||b[internal]===type);
        const creator=!!verified&&type==='create_catalog_task';
        const approval=!!verified&&type==='ask_for_approval';
        const step={ui:a.ui_id,key:a.sys_id,kind,order:Number(pair?pair[2]:a.order),creator,approval,
          parent:keyOK(a.parent_ui_id)?a.parent_ui_id:null,parentInvalid:!!a.parent_ui_id&&!keyOK(a.parent_ui_id)};
        if(pair)step.laneOrder=Number(pair[1]);
        if(kind==='logic')step.logic=logic.get(a[field])||null;
        if(verified&&options.operations?.includes(type))step.operation=type;
        if(creator){
          const current=await catalogLiteral(b.values),published=paired?await catalogLiteral(a.values):current;
          step.wait=current?.wait===published?.wait?current?.wait??null:null;
          if(paired&&published?.title&&published.title===current?.title)literals.set(step.key,published.title);
        }
        steps.push(step);
      }
    };
    await instances('action','sys_hub_action_instance_v2','action_type',',values,action_type_parent.internal_name');
    await instances('logic','sys_hub_flow_logic_instance_v2','logic_definition');
    await instances('subflow','sys_hub_sub_flow_instance_v2','subflow');
    const uniqueIndex=field=>{
      const index=new Map();
      for(const s of steps)index.set(s[field],index.has(s[field])?null:s);
      return index;
    };
    const byUi=uniqueIndex('ui'),byKey=uniqueIndex('key'),byOrder=uniqueIndex('order');
    const distinct=steps.filter(s=>{
      if(!byUi.get(s.ui)||!byKey.get(s.key))return false;
      if(!s.laneOrder)return true;
      const lane=byUi.get(s.parent),outer=byUi.get(lane?.parent);
      return lane?.kind==='logic'&&!lane.logic&&!lane.laneOrder&&lane.order===s.laneOrder&&s.order===lane.order+1&&
        outer?.logic==='DO_IN_PARALLEL'&&outer.order<lane.order&&
        byKey.get(lane.key)===lane&&byKey.get(outer.key)===outer&&
        byOrder.get(s.order)===s&&byOrder.get(lane.order)===lane&&byOrder.get(outer.order)===outer;
    });
    if(distinct.length!==expected)notices.add('definition-partial');
    return {version:paired?f.latest_snapshot:null,master:paired?f.master_snapshot:null,updated:f.sys_updated_on,
      steps:distinct.sort((a,b)=>a.order-b.order),literals};
  }
  // Aggregate and drill-down use the same allow-listed filters and cutoff.
  // Never execute an encoded query supplied by the sidebar.
  const minutes=options.minutes??1440;
  const cohortField=(cohort,prefix='')=>prefix+(cohort==='catalog'?'cat_item.flow_designer_flow':'flow_context.flow');
  function windowFor(prefix=''){
    const field=prefix+'sys_created_on';
    return (days?'^'+field+'>='+utcStamp(until-days*86400000):'')+'^'+field+'<='+utcStamp(until);
  }
  function scoped(cohort,task){
    const p=task?'request_item.':'';
    return cohortField(cohort,p)+'='+flow+(cohort==='catalog'?'':'^'+p+'flow_context.source_table=sc_req_item^'+
      p+'flow_context.is_test_run=false')+windowFor(p)+(task?'^sys_created_on<='+utcStamp(until):'');
  }
  const old='^active=true^sys_created_on<='+utcStamp(until-minutes*60000);
  const taskDone=typeof options.taskDone==='string'&&/^[\w-]{1,40}$/.test(options.taskDone)?options.taskDone:null;
  const completed='^active=false^state='+taskDone+'^closed_atISNOTEMPTY';
  const long=completed+(minutes===5?'':'^sys_created_onMORETHANclosed_at@hour@before@'+minutes/60);
  const time=s=>/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s)?Date.parse(s.replace(' ','T')+'Z'):NaN;
  function longEnough(row){
    const start=time(row.sys_created_on),end=time(row.closed_at);
    check(Number.isFinite(start)&&Number.isFinite(end)&&end>=start,'rows');
    return end-start>minutes*60000;
  }
  const filters={items:'',open:'^active=true',approval:'^active=true^approval=requested',old,
    tasks:'',openTasks:'^active=true',agedTasks:old,slowTasks:long};
  const runStates={waiting:['WAITING'],failed:['ERROR','FAILED']};
  // Keep old snapshots out of the current Diagram even if a title survived
  // the deployment. Unlinked catalog items can only support a hint.
  const taskVersion=(cohort,version)=>(cohort==='catalog'?'^request_item.flow_contextISEMPTY^OR':'^')+
    'request_item.flow_context.snapshot='+version;
  function stepLabels(def){
    const creators=def?.steps.filter(s=>s.creator)||[];
    const values=creators.map(s=>def.literals.get(s.key));
    if(!creators.length||creators.length>30||values.some(v=>!v||/[\x00-\x1f,^@]/.test(v)||v!==v.trim())||
      new Set(values.map(x=>x.toLowerCase())).size!==values.length||
      encodeURIComponent(values.join(',')).length>1800)return [];
    return creators.map((s,i)=>({...s,title:values[i]}));
  }
  async function counts(table,query,keys,guard){
    stage=table;
    const params=new URLSearchParams({sysparm_count:'true',sysparm_query:query,
      sysparm_group_by:keys.join(','),sysparm_display_value:'false'});
    const raw=await get('/api/now/stats/'+table+'?'+params);
    check(Array.isArray(raw)&&raw.length<=2000,'rows');
    const used=new Set();
    return raw.map(row=>{
      const list=row?.groupby_fields,count=row?.stats?.count;
      check(Array.isArray(list)&&list.length===keys.length&&/^\d{1,12}$/.test(String(count)),'rows');
      const r={n:Number(count)};
      for(const key of keys){
        const f=list.find(x=>x.field===key);
        check(f&&typeof f.value==='string','rows');
        r[key]=f.value;
      }
      const sig=JSON.stringify(keys.map(k=>r[k]));
      check(!used.has(sig)&&(keys[0]==='state'&&recordTable(table)||r[keys[0]]===flow)&&guard(r),'rows');
      used.add(sig);return r;
    });
  }
  // Record triggers are distinct from Service Catalog. A table row
  // becomes execution evidence only when its ID occurs in this Flow's runs.
  const customTable=name=>typeof name==='string'&&/^(?:x_|u_)[a-z0-9_]{2,78}$/.test(name);
  const standardTables=new Set(['incident','change_request','change_task','problem','problem_task','sc_request','sc_task']);
  const recordTable=name=>customTable(name)||standardTables.has(name);
  async function triggerTable(){
    const rows=await read('sys_hub_trigger_instance_v2','flow='+flow,'flow,trigger_inputs',r=>r.flow===flow,2,false,false);
    if(rows.length!==1)return null;
    const table=await catalogLiteral(rows[0].trigger_inputs,true);
    if(recordTable(table))return table;
    if(table&&table!=='sc_req_item')notices.add('source-unsupported');
    return null;
  }
  async function recordOverview(table,runRows){
    const stages=await optional('source',()=>counts(table,windowFor().slice(1),['state'],r=>r.state.length<80));
    const contexts=runRows?.filter(r=>r.source_table===table);
    const summarize=(rows,key)=>rows?.map(r=>({state:r[key],count:r.n})).sort((a,b)=>b.count-a.count)??null;
    return {cohort:'source',table,until,states:summarize(stages,'state'),runs:summarize(contexts,'state')};
  }
  // Optional PDI fixture links only. The fixture tag is opaque and never
  // determines a Flow, table, run, Step or metric.
  async function sampleLinks(ids){
    if(!pdi||!ids.length||!ids.every(id))return [];
    const source=token=>/^FLK-[A-Z0-9_]{1,40}-([a-f0-9]{32})$/.exec(token)?.[1];
    const query='correlation_idSTARTSWITHFLK-^'+ids.map(k=>'correlation_idENDSWITH-'+k).join('^OR');
    const items=await optional('sample',()=>read('sc_req_item',query,
      'number,request,correlation_id,flow_context,cat_item',r=>ids.includes(source(r.correlation_id)),25,false,false));
    const matches=(items||[]).filter(r=>id(r.request)&&r.flow_context===''&&r.cat_item===''&&/^RITM\d+$/.test(r.number));
    const parents=await optional('sample',()=>byId('sc_request',unique(matches.map(i=>i.request)),'number,correlation_id'));
    const examples=[];
    for(const i of matches){
      const p=parents?.find(p=>p.sys_id===i.request&&p.correlation_id===i.correlation_id&&/^REQ\d+$/.test(p.number));
      if(p)examples.push({source:source(i.correlation_id),req:p.number,reqId:p.sys_id,ritm:i.number,id:i.sys_id});
    }
    return examples;
  }
  const changeFields=['assignment_group','assigned_to','approval','state'];
  async function changes(all,tableOf){
    const fields=changeFields;
    return optional('audit',()=>batches(all,keys=>read('sys_audit','documentkeyIN'+keys.join(',')+
      '^fieldnameIN'+fields.join(',')+'^ORDERBYsys_created_on^ORDERBYsys_id',
      'tablename,documentkey,fieldname,oldvalue,newvalue,sys_created_on,record_checkpoint',
      a=>keys.includes(a.documentkey)&&fields.includes(a.fieldname)&&
        ['task',tableOf(a.documentkey)].includes(a.tablename),200)));
  }
  // Requested on a task does not prove there is an approval to act on.
  // Read only direct references and state changes, never the approver.
  async function approvalsFor(audit){
    const ids=unique((audit||[]).filter(a=>a.fieldname==='approval'&&a.newvalue==='requested').map(a=>a.documentkey));
    if(!ids.length)return {};
    return optional('approvals',async()=>{
      const lookup=()=>batches(ids,keys=>read('sysapproval_approver','sysapprovalIN'+keys.join(','),
        'sysapproval,state,sys_created_on',a=>keys.includes(a.sysapproval)&&!!a.state,100,false,false));
      const rows=await lookup();
      if(rows.length>100)throw Error('partial');
      const proof=Object.fromEntries(ids.map(id=>[id,[]]));
      if(!rows.length)return proof;
      const events=await batches(rows.map(r=>r.sys_id),keys=>read('sys_audit',
        'documentkeyIN'+keys.join(',')+'^fieldname=state^ORDERBYsys_id',
        'documentkey,tablename,fieldname,oldvalue,newvalue,sys_created_on,record_checkpoint',
        e=>keys.includes(e.documentkey)&&e.tablename==='sysapproval_approver'&&e.fieldname==='state'&&
          typeof e.oldvalue==='string'&&!!e.newvalue&&e.newvalue!==e.oldvalue,100,false,true));
      check(fingerprint(rows)===fingerprint(await lookup()),'stale');
      for(const r of rows){
        proof[r.sysapproval].push({created:r.sys_created_on,state:r.state,
          changes:events.filter(e=>e.documentkey===r.sys_id).map(e=>({
            at:e.sys_created_on,from:e.oldvalue,to:e.newvalue,seq:e.record_checkpoint
          }))});
      }
      return proof;
    });
  }
  // One duration adapter for both axes. A vacancy query always filters
  // out nonempty values on the server before reading metric rows.
  async function durations(ids,tableOf,field,emptyOnly){
    if(!ids.length)return [];
    return optional(emptyOnly?'vacancy':'metrics',async()=>{
      if(ids.length>120)throw Error('partial');
      const rows=await batches(ids,keys=>read('metric_instance',
        'idIN'+keys.join(',')+'^definition.field='+field+'^definition.type=field_value_duration'+
          (emptyOnly?'^field_valueISEMPTY':''),
        'id,definition.field,definition.type,definition.table,field_value,start,end,calculation_complete',
        m=>keys.includes(m.id)&&m['definition.field']===field&&m['definition.type']==='field_value_duration'&&
          [tableOf(m.id),'task'].includes(m['definition.table'])&&
          (m.field_value===''||!emptyOnly&&id(m.field_value)),100,false,false));
      if(rows.length>100)throw Error('partial');
      return rows.filter(m=>emptyOnly||id(m.field_value)).map(m=>({record:m.id,
        ...emptyOnly?{}:{group:m.field_value},start:m.start,end:m.end,complete:m.calculation_complete}));
    });
  }
  function metricsFor(records,audit,tableOf){
    const dated=new Set((audit||[]).filter(e=>e.fieldname==='assignment_group'&&id(e.newvalue)).map(e=>e.documentkey));
    const ids=records.filter(r=>id(r.assignment_group)&&!dated.has(r.sys_id)).map(r=>r.sys_id);
    return durations(ids,tableOf,'assignment_group',false);
  }
  // A modification may be unrelated to any of the four change fields.
  // Fill only missing update numbers, without fetching other values.
  async function extraCheckpoints(table,rows,audit,result){
    const ids=rows.filter(r=>{
      const count=Number(r.sys_mod_count);
      return Object.keys(result[r.sys_id].coverage).length&&count>0&&count<=100&&
        new Set(audit.filter(e=>e.documentkey===r.sys_id).map(e=>e.record_checkpoint)).size<count;
    }).map(r=>r.sys_id);
    if(!ids.length)return;
    const extra=await optional('sequence',async()=>{
      if(ids.length>120)throw Error('partial');
      const filter=changeFields.map(f=>'^fieldname!='+f).join('');
      const events=await batches(ids,keys=>read('sys_audit','documentkeyIN'+keys.join(',')+filter,
        'tablename,documentkey,fieldname,sys_created_on,record_checkpoint',
        e=>keys.includes(e.documentkey)&&[table,'task'].includes(e.tablename)&&e.fieldname&&!changeFields.includes(e.fieldname),
        100,false,false));
      if(events.length>100||events.length+audit.length>500)throw Error('partial');
      return events;
    });
    for(const {documentkey,record_checkpoint,sys_created_on} of extra||[])
      result[documentkey].checkpoints.push({record_checkpoint,sys_created_on});
  }
  // Inspect only visible source records. Return field-level booleans and
  // vacant periods. No dictionary text or raw user references leave Studio.
  async function inspectAssignments(table,records,audit){
    const fields=['assignment_group','assigned_to'];
    const rows=records.filter(r=>fields.some(f=>r[f]===''||id(r[f])));
    if(!rows.length)return {};
    const result=Object.fromEntries(rows.map(r=>[r.sys_id,{coverage:{},vacancies:[],checkpoints:[]}]));
    const missing=rows.filter(r=>{
      const changes=(audit||[]).filter(e=>e.documentkey===r.sys_id&&e.fieldname==='assigned_to');
      return (r.assigned_to===''||changes.some(e=>e.oldvalue===''&&e.sys_created_on))&&!changes.some(e=>e.newvalue==='');
    });
    const empty=await durations(missing.map(r=>r.sys_id),()=>table,'assigned_to',true);
    for(const {record,...m} of empty||[])result[record].vacancies.push(m);
    if(!audit||!rows.some(r=>r.sys_created_on&&r.sys_updated_on&&/^\d{1,9}$/.test(r.sys_mod_count)))return result;
    // A field inherited from Task must not silently inherit the wrong table's
    // audit flag. For custom sources use only directly declared fields.
    const bases=standardTables.has(table)?[table,'task']:[table];
    const policy=await optional('policy',async()=>{
      const entries=await read('sys_dictionary','nameIN'+bases.join(',')+
        '^elementIN'+fields.join(',')+'^ORelementISEMPTY','name,element,attributes,audit,sys_updated_on',
        r=>bases.includes(r.name)&&(r.element===''||fields.includes(r.element)),12,false,false);
      const only=(name,field)=>{
        const matches=entries.filter(d=>d.name===name&&d.element===field);
        return matches.length===1?matches[0]:null;
      };
      const root=only(table,'');
      if(root?.audit!=='true'||typeof root.attributes!=='string')return null;
      const inherited=fields.filter(f=>!only(table,f)&&only('task',f));
      const overrides=inherited.length?await read('sys_dictionary_override',
        'name='+table+'^elementIN'+inherited.join(','),'name,element,attributes_override',
        r=>r.name===table&&inherited.includes(r.element),6,false,false):[];
      const allowed={};
      const attr=(text,key)=>text.toLowerCase().split(',').map(x=>x.trim()).filter(x=>x===key||x.startsWith(key+'='));
      const mode=attr(root.attributes,'audit_type');
      for(const f of fields){
        const entry=only(table,f)||only('task',f);
        if(!entry||typeof entry.attributes!=='string'||overrides.some(o=>o.element===f&&o.attributes_override!=='false'))continue;
        const excluded=attr(entry.attributes,'no_audit').some(x=>x!=='no_audit=false');
        const included=attr(entry.attributes,'audit').some(x=>x==='audit=true'||x==='audit');
        if(excluded||mode.length>1||mode.length&&mode[0]!=='audit_type=blacklist'&&
           !(mode[0]==='audit_type=whitelist'&&included))continue;
        if([root,entry].every(d=>/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(d.sys_updated_on)))
          allowed[f]=[root.sys_updated_on,entry.sys_updated_on].sort().at(-1);
      }
      return allowed;
    });
    for(const r of rows)for(const f of fields)
      if(policy?.[f]&&policy[f]<=r.sys_created_on)result[r.sys_id].coverage[f]=true;
    await extraCheckpoints(table,rows,audit,result);
    return result;
  }
  function anonymize(records,audit){
    const users=new Map();
    function userToken(value){
      if(value==='')return '';
      if(!id(value))return undefined;
      if(!users.has(value))users.set(value,'u'+users.size);
      return users.get(value);
    }
    for(const r of records)r.assigned_to=userToken(r.assigned_to);
    for(const a of audit||[]){
      if(a.fieldname==='assigned_to'){
        a.oldvalue=userToken(a.oldvalue);
        a.newvalue=userToken(a.newvalue);
      }
      delete a.sys_id;
    }
  }
  // Only re-read the verified page of source records. No caller-supplied
  // query or list of record IDs is accepted for the audit lookup.
  async function slaClocks(ids){
    const fields='task,stage,has_breached,planned_end_time,sla,sla.name,business_duration,business_pause_duration,business_time_left,sys_updated_on';
    const rows=await optional('sla',()=>batches(ids,keys=>read('task_sla','taskIN'+keys.join(','),
      fields,s=>keys.includes(s.task),100)));
    for(const row of rows||[])delete row.sys_id;
    return rows;
  }
  async function sourceTrace(table,ids){
    const attrs=refFields+',assignment_group,assigned_to,approval';
    const records=await byId(table,ids,attrs);
    check(records.length===ids.length,'stale');
    const audit=await changes(ids,()=>table);
    const keys=unique(records.map(r=>r.assignment_group).concat((audit||[]).filter(a=>a.fieldname==='assignment_group').flatMap(a=>[a.oldvalue,a.newvalue])));
    const teams=await optional('groups',()=>byId('sys_user_group',keys,'name'))||[];
    const groupNames=Object.fromEntries(teams.filter(g=>g.name).map(g=>[g.sys_id,g.name.slice(0,100)]));
    if(Object.keys(groupNames).length<keys.length)notices.add('groups');
    reserve=1+accessCalls;
    const approvalProof=await approvalsFor(audit);
    const groupMetrics=await metricsFor(records,audit,()=>table);
    const assignmentEvidence=await inspectAssignments(table,records,audit);
    const slas=await slaClocks(ids);
    reserve=0;
    check(fingerprint(records)===fingerprint(await byId(table,ids,attrs)),'stale');
    anonymize(records,audit);
    return {recordSource:table,items:records,tasks:[],audit,slas,groupNames,groupMetrics,assignmentEvidence,approvalProof,now:Number.isFinite(date)?date:Date.now()};
  }
  async function sourcePage(){
    const table=await triggerTable();
    const {run,state}=options.source;
    check(table&&table===options.source.table&&typeof run==='boolean'&&
      (state==null||typeof state==='string'&&/^[\w -]{1,78}$/.test(state)),'scope');
    const filter=state?'^state='+state:'';
    const base='flow='+flow+'^source_table='+table+'^is_test_run=false';
    const sourceFields='number,state,sys_created_on';
    const valid=r=>r.flow===flow&&r.source_table===table&&r.is_test_run==='false'&&id(r.source_record);
    let records,contexts;
    if(run){
      contexts=await slice('sys_flow_context',base+windowFor()+filter,contextFields,
        c=>valid(c)&&(!state||state===c.state),'target');
      const ids=unique(contexts.map(r=>r.source_record));
      records=await byId(table,ids,sourceFields);
      if(records.length!==ids.length)notices.add('partial');
    }else{
      records=await slice(table,windowFor().slice(1)+filter,sourceFields,r=>!state||state===r.state,'target');
    }
    const ids=records.map(r=>r.sys_id);
    const hits=run?contexts.map(c=>({source_record:c.source_record,n:1,state:c.state})):ids.length?
      await optional('runs',()=>counts('sys_flow_context',base+windowFor()+'^source_recordIN'+ids.join(','),
        ['flow','source_record','state'],c=>ids.includes(c.source_record))):[];
    const examples=customTable(table)?await sampleLinks(ids):[];
    const trace=options.source.impact===true&&ids.length?await sourceTrace(table,ids):null;
    if(trace)check(trace.items.every(i=>records.some(r=>r.sys_id===i.sys_id&&r.state===i.state&&r.sys_created_on===i.sys_created_on)),'stale');
    return {table,trace,cursor:next.target!=null?next:null,run,examples,records:records.map(r=>({
      id:r.sys_id,number:/^[A-Z0-9_-]{1,40}$/.test(r.number||'')?r.number:'',state:r.state?.slice(0,80),
      hits:hits?.filter(c=>c.source_record===r.sys_id).map(c=>({state:c.state,count:c.n}))??null
    }))};
  }
  // Aggregate only low-cardinality dimensions across the period. Source IDs
  // are read only for an explicit, bounded execution page.
  async function executionPage(option){
    const {table,expected,version}=option;
    check(table==='sc_req_item'||recordTable(table)&&table===await triggerTable(),'scope');
    check(expected===null||Number.isSafeInteger(expected)&&expected>=0,'scope');
    check(version==null||id(version),'scope');
    const base='flow='+flow+'^source_table='+table+'^is_test_run=false';
    const query=base+windowFor();
    const groups=await optional('versions',()=>counts('sys_flow_context',query,
      ['flow','source_table','snapshot','state'],r=>r.source_table===table&&
        (!r.snapshot||id(r.snapshot))&&/^[\w -]{1,64}$/.test(r.state)));
    const total=groups?.reduce((n,g)=>n+g.n,0)??expected;
    if(total!==null&&expected!==null&&total!==expected)throw Error('stale');
    if(version)check(groups?.some(g=>g.snapshot===version),'scope');
    const size=version?groups.filter(g=>g.snapshot===version).reduce((n,g)=>n+g.n,0):total;
    const [definition]=await optional('definition',()=>byId('sys_hub_flow',[flow],'latest_snapshot,sys_updated_on'))||[];
    const latest=id(definition?.latest_snapshot)?definition.latest_snapshot:null;
    const valid=r=>r.flow===flow&&r.is_test_run==='false'&&r.source_table===table&&
      (!version||r.snapshot===version)&&!!r.state;
    const fields=contextFields+',started,ended,sys_created_on,run_time';
    const selection=base+(version?'^snapshot='+version:'');
    let rows=[];
    if(size!==0){
      if(size!=null&&size<=100){
        rows=await read('sys_flow_context',selection+range(),fields,valid,100,false,false);
        if(rows.length!==size)notices.add('partial');
      }else{
        rows=await slice('sys_flow_context',selection,fields,valid,'history');
        if(totals.history!=null&&size!=null&&totals.history!==size)throw Error('stale');
      }
    }
    const ids=unique(rows.map(c=>c.source_record));
    const catalog=table==='sc_req_item';
    const attrs='number,state,active,sys_created_on,due_date,approval,assigned_to,assignment_group,priority'+
      (catalog?',cat_item,flow_context':'');
    const sources=await optional('source',()=>byId(table,ids,attrs))||[];
    if(ids.length!==sources.length)notices.add('source-partial');
    const teams=await optional('groups',()=>byId('sys_user_group',unique(sources.map(s=>s.assignment_group)),'name'))||[];
    const sourceMap=new Map(sources.map(s=>[s.sys_id,s]));
    const dateOK=v=>typeof v==='string'&&Number.isFinite(time(v))&&utcStamp(time(v))===v;
    const runs=rows.map(c=>{
      const record=id(c.source_record)?c.source_record:null;
      const source=sourceMap.get(record);
      const start=dateOK(c.started)?time(c.started):null,end=dateOK(c.ended)?time(c.ended):null;
      const created=dateOK(c.sys_created_on)?time(c.sys_created_on):null;
      const ms=['COMPLETE','COMPLETED'].includes(c.state)&&start!=null&&end!=null&&end>=start&&end<=(date||Date.now())?end-start:null;
      return {context:c.sys_id,record,state:safeToken(c.state),snapshot:id(c.snapshot)?c.snapshot:null,
        reporting:safeToken(c.reporting),created,start,ms,
        runtime:/^\d{1,15}$/.test(c.run_time)?Number(c.run_time):null,
        readable:!!source,reverse:catalog&&source?source.flow_context===c.sys_id:null};
    });
    // A version and state may change while the panel is being built.
    // Never pair aggregate counts with a conflicting complete observation.
    if(groups&&size===runs.length){
      const counts=new Map(groups.filter(g=>!version||g.snapshot===version).map(g=>[(g.snapshot||'')+'|'+g.state,g.n]));
      for(const c of runs){
        const key=(c.snapshot||'')+'|'+c.state;
        check(counts.get(key)>0,'stale');counts.set(key,counts.get(key)-1);
      }
    }
    const records=sources.map(s=>({
      id:s.sys_id,number:/^[A-Z0-9_-]{1,40}$/.test(s.number||'')?s.number:null,
      state:safeToken(s.state),priority:safeToken(s.priority),
      item:catalog&&id(s.cat_item)?s.cat_item:null,
      active:s.active==='true'?true:s.active==='false'?false:null,
      created:dateOK(s.sys_created_on)?time(s.sys_created_on):null,
      due:dateOK(s.due_date)?time(s.due_date):null,
      approval:s.approval==='requested',unassigned:s.assigned_to==='',ungrouped:s.assignment_group==='',
      team:teams.find(g=>g.sys_id===s.assignment_group)?.name?.slice(0,90)
    }));
    return {table,latest,updated:definition?.sys_updated_on,total,size,version:version||null,
      groups:groups?.map(g=>({snapshot:g.snapshot||null,state:g.state,n:g.n}))??null,
      runs,records,until,cursor:next.history!=null?next:null};
  }
  // A context's source is sufficient to measure its own Step clock. It
  // never proves a Task output or the RITM's current reverse reference.
  async function executionSteps(option){
    const {table,ids,version,updated}=option;
    check(table==='sc_req_item'||recordTable(table)&&table===await triggerTable(),'scope');
    check(Array.isArray(ids)&&ids.length>0&&ids.length<=5&&unique(ids).length===ids.length,'scope');
    const def=await definitions();
    check(def.version===version&&def.updated===updated,'stale');
    const rows=await read('sys_flow_context','flow='+flow+'^source_table='+table+
      '^is_test_run=false^sys_idIN'+ids.join(',')+windowFor(),contextFields,
      c=>ids.includes(c.sys_id)&&c.flow===flow&&c.source_table===table&&id(c.source_record)&&
        c.is_test_run==='false'&&c.snapshot===version,ids.length,false,false);
    check(rows.length===ids.length,'stale');
    const queue=rows.map(c=>({context:c.sys_id,rid:c.source_record,state:c.state,children:[]}));
    const {facts,skipped}=await detail({...def,queue},table,rows);
    return {facts,skipped,steps:def.steps};
  }
  async function overview(){
    // Reuse the same definition across all aggregate paths, even with no tasks.
    let cached;
    const design=()=>cached??=optional('definition',()=>definitions(options.design===true));
    const summary=await totalsForFlow(design);
    if(options.design){
      const def=await design();
      if(def)summary.design={steps:def.steps,version:def.version,updated:def.updated,savedOnly:!def.version};
    }
    return summary;
  }
  async function totalsForFlow(design){
    const total=(list,where=()=>true)=>list?list.reduce((acc,r)=>acc+(where(r)?r.n:0),0):null;
    const active=r=>r.active==='true',valid=r=>['true','false'].includes(r.active);
    const allRuns=await optional('runs',()=>counts('sys_flow_context','flow='+flow+'^is_test_run=false'+windowFor(),
      ['flow','state','source_table'],r=>!!r.state));
    const runs=allRuns?.filter(r=>r.source_table==='sc_req_item');
    if(options.overview!=='catalog'){
      const table=await optional('source',triggerTable);
      if(table)return recordOverview(table,allRuns);
      if(notices.has('source-unsupported'))return {cohort:'design',until,runs:total(allRuns)};
    }
    const runInfo={runs:total(runs),waiting:total(runs,r=>runStates.waiting.includes(r.state)),
      failed:total(runs,r=>runStates.failed.includes(r.state))};
    let cohort=options.overview==='catalog'?'catalog':'run';
    const requested=()=>optional(cohort==='run'?'linked':'catalog',()=>counts('sc_req_item',scoped(cohort,false),
      [cohortField(cohort),'active','approval'],valid));
    let base=await requested();
    if(!base?.length&&cohort==='run'){
      const first=base;
      cohort='catalog';base=await requested();
      if(!base?.length&&first){base=first;cohort='run';}
    }
    const summary={...runInfo,cohort,items:total(base),open:total(base,active),
      approval:total(base,r=>active(r)&&r.approval==='requested'),groups:[],steps:[],minutes,until};
    if(!base?.length)return summary;
    summary.old=summary.open?total(await optional('old',()=>counts('sc_req_item',scoped(cohort,false)+old,
      [cohortField(cohort),'active'],active))):0;
    if(summary.old>summary.open){summary.old=null;notices.add('old-invalid');}
    const path=cohortField(cohort,'request_item.');
    const stats=(dimension,extra,allowed)=>optional(dimension==='assignment_group'?'tasks':'steps',
      ()=>counts('sc_task',scoped(cohort,true)+extra,[path,dimension,'active'],r=>valid(r)&&allowed(r[dimension])));
    async function split(dimension,extra,allowed){
      const rows=await stats(dimension,extra,allowed);
      if(!rows)return null;
      const open=total(rows,active),closed=total(rows)-open;
      async function subset(query,flag,limit){
        if(!limit)return [];
        // This PDI silently returns zero for MORETHAN @minute. Use only
        // bounded date buckets, without task IDs or unfiltered descriptions.
        if(!flag&&minutes===5){
          if(limit>100){notices.add('minutes-partial');return null;}
          return optional('minutes',async()=>{
            const times=await counts('sc_task',scoped(cohort,true)+extra+completed,
              [path,dimension,'active','sys_created_on','closed_at'],r=>r.active==='false'&&allowed(r[dimension]));
            check(total(times)<=limit,'rows');
            const slow=new Map();
            for(const r of times.filter(longEnough)){
              const k=r[dimension];
              slow.set(k,{[dimension]:k,n:(slow.get(k)?.n||0)+r.n});
            }
            return [...slow.values()];
          });
        }
        const sub=await stats(dimension,extra+query,allowed);
        if(!sub||sub.some(r=>active(r)!==flag)||total(sub)>limit){
          notices.add('tasks-invalid');return null;
        }
        return sub;
      }
      const aged=await subset(old,true,open),slow=await subset(long,false,closed);
      const map=new Map();
      for(const r of rows){
        const k=r[dimension];
        if(!map.has(k))map.set(k,{tasks:0,openTasks:0,agedTasks:aged?0:null,slowTasks:slow?0:null});
        const entry=map.get(k);entry.tasks+=r.n;if(active(r))entry.openTasks+=r.n;
      }
      for(const [key,list] of [['agedTasks',aged],['slowTasks',slow]]){
        for(const r of list||[]){
          const entry=map.get(r[dimension]);
          if(!entry||r.n>(key==='agedTasks'?entry.openTasks:entry.tasks-entry.openTasks)){
            notices.add('tasks-invalid');return null;
          }
          entry[key]+=r.n;
        }
      }
      // Count affected items, not child rows. Never return identifiers or group
      // an unbounded population by request. The first aggregate sizes the read.
      const hot=aged&&slow?total(aged)+total(slow):null;
      if(hot!=null&&hot>=2&&hot<=500&&summary.items>=2&&
        [...map.values()].some(m=>m.agedTasks+m.slowTasks>=2)){
        const affected=await optional('repeat',async()=>{
          const parents=new Map();
          for(const [query,openOnly,base] of [[old,true,aged],[long,false,slow]]){
            if(!total(base))continue;
            const timed=minutes===5&&!openOnly;
            const keys=[path,dimension,'active','request_item',...timed?['sys_created_on','closed_at']:[]];
            const buckets=await counts('sc_task',scoped(cohort,true)+extra+query,keys,r=>
              id(r.request_item)&&valid(r)&&active(r)===openOnly&&allowed(r[dimension])&&r.n>0);
            const expected=new Map(base.map(r=>[r[dimension],r.n]));
            for(const b of buckets){
              if(timed&&!longEnough(b))continue;
              const value=b[dimension];
              check(expected.has(value)&&expected.get(value)>=b.n,'rows');
              expected.set(value,expected.get(value)-b.n);
              if(!parents.has(value))parents.set(value,new Set());
              parents.get(value).add(b.request_item);
            }
            check([...expected.values()].every(n=>n===0),'partial');
          }
          check(new Set([...parents.values()].flatMap(set=>[...set])).size<=summary.items,'rows');
          return parents;
        });
        if(affected)for(const [value,m] of map)m.delayedItems=affected.get(value)?.size||0;
      }
      return {map,metrics:{tasks:total(rows),openTasks:open,agedTasks:total(aged),slowTasks:total(slow)}};
    }
    const ranked=rows=>rows.sort((a,b)=>(b.delayedItems||0)-(a.delayedItems||0)||
      (b.agedTasks+b.slowTasks)-(a.agedTasks+a.slowTasks)||b.openTasks-a.openTasks||b.tasks-a.tasks);
    const grouped=await split('assignment_group','',x=>!x||id(x));
    if(!grouped)return summary;
    Object.assign(summary,grouped.metrics);
    summary.groups=ranked(Array.from(grouped.map,([group,m])=>({group,...m}))).slice(0,10);
    const teams=await optional('groups',()=>byId('sys_user_group',unique(summary.groups.map(r=>r.group)),'name'))||[];
    for(const row of summary.groups)row.name=row.group?teams.find(g=>g.sys_id===row.group)?.name?.slice(0,100)||'?':'';
    if(!summary.tasks)return summary;
    const def=await design();
    const labels=stepLabels(def);
    if(labels.length){
      const names=labels.map(s=>s.title);
      const byStep=await split('short_description',taskVersion(cohort,def.version)+'^short_descriptionIN'+names.join(','),x=>names.includes(x));
      if(byStep&&byStep.metrics.tasks<=summary.tasks){
        summary.steps=ranked(labels.filter(s=>byStep.map.has(s.title)).map(({title,...s})=>({...s,...byStep.map.get(title)})));
        summary.version=def.version;summary.updated=def.updated;
      }
    }
    return summary;
  }
  async function targeted(){
    const {cohort,kind,group,step,version,updated}=options.target;
    check(['catalog','run'].includes(cohort)&&
      (Object.hasOwn(filters,kind)||Object.hasOwn(runStates,kind)),'scope');
    const task=kind==='tasks'||kind.endsWith('Tasks'),run=Object.hasOwn(runStates,kind);
    const table=run?'sys_flow_context':task?'sc_task':'sc_req_item';
    const path=run?'flow':cohortField(cohort,task?'request_item.':'');
    let query=run?runFilter+windowFor()+'^stateIN'+runStates[kind].join(','):scoped(cohort,task)+filters[kind];
    if(group!==undefined){
      check(task&&(group===''||id(group))&&!step,'scope');
      query+=group?'^assignment_group='+group:'^assignment_groupISEMPTY';
    }
    let title;
    if(step){
      check(task&&id(step),'scope');
      const def=await definitions();
      title=stepLabels(def).find(s=>s.key===step)?.title;
      check(title&&def.version===version&&def.updated===updated,'stale');
      query+=taskVersion(cohort,def.version)+'^short_description='+title;
    }
    const fields=run?contextFields:(task?taskFields:itemFields)+','+path;
    const valid=r=>{
      if(run)return validContext(r)&&runStates[kind].includes(r.state);
      if(r[path]!==flow||task&&!id(r.request_item))return false;
      if(group!==undefined&&r.assignment_group!==group||step&&r.short_description!==title)return false;
      if(['open','openTasks','approval','old','agedTasks'].includes(kind)&&r.active!=='true')return false;
      if(kind==='approval'&&r.approval!=='requested')return false;
      if(kind==='old'||kind==='agedTasks')return time(r.sys_created_on)<=until-minutes*60000;
      if(kind==='slowTasks')return r.state===taskDone&&r.active==='false'&&longEnough(r);
      return true;
    };
    let rows;
    if(kind==='slowTasks'&&minutes===5){
      const dates=await read(table,query+'^ORDERBYsys_created_on^ORDERBYsys_id',
        path+',sys_created_on,closed_at',r=>r[path]===flow,100,false,false);
      const eligible=dates.filter(longEnough);
      const offset=cursor.target??0;
      check(Number.isSafeInteger(offset)&&offset>=0,'scope');
      totals.target=eligible.length;
      if(offset+25<eligible.length)next.target=offset+25;
      const ids=eligible.slice(offset,offset+25).map(r=>r.sys_id);
      rows=await byId(table,ids,fields);
      check(rows.length===ids.length&&rows.every(valid),'stale');
    }else rows=await slice(table,query,fields,valid,'target');
    const ids=unique(rows.map(r=>run?r.source_record:task?r.request_item:r.sys_id)).filter(k=>!seen.has(k));
    const items=await byId('sc_req_item',ids,itemFields);
    if(items.length!==ids.length)notices.add('partial');
    const catalogs=cohort==='catalog'&&!run?await byId('sc_cat_item',unique(items.map(r=>r.cat_item)),'flow_designer_flow'):[];
    check(catalogs.every(c=>c.flow_designer_flow===flow),'stale');
    return {items,catalogs,contexts:run?rows:[],matches:task?rows.map(r=>r.sys_id):[]};
  }
  async function evidence(items,tasks,catalogs,contexts){
    const catalog=new Set(catalogs.map(x=>x.sys_id)),confirmed=[],catalogOnly=[],uncertain=[],facts=[],queue=[];
    const index=new Map(contexts.map(c=>[c.sys_id,c]));
    for(const r of items){
      const c=index.get(r.flow_context);
      if(c&&c.source_record===r.sys_id)confirmed.push(r.sys_id);
      else if(catalog.has(r.cat_item))catalogOnly.push(r.sys_id);
      else uncertain.push(r.sys_id);
    }
    const def=items.length&&(confirmed.length||catalogOnly.length)?await optional('definition',definitions):null;
    let different=0;
    const runs=[];
    for(const r of items){
      const c=index.get(r.flow_context);
      if(c&&c.source_record===r.sys_id)runs.push({context:c.sys_id,record:r.sys_id,reporting:safeToken(c.reporting),
        snapshot:id(c.snapshot)?c.snapshot:null,state:safeToken(c.state)});
    }
    if(def){
      const {steps,literals}=def;
      const creators=steps.filter(s=>s.creator),approvals=steps.filter(s=>s.approval);
      for(const r of items){
        const c=index.get(r.flow_context);
        if(c&&c.source_record!==r.sys_id)continue;
        if(c&&id(c.snapshot)&&c.snapshot!==def.version){different++;continue;}
        if(!c&&!catalog.has(r.cat_item))continue;
        if(!c&&id(r.flow_context)&&!notices.has('context-denied')&&!notices.has('context-invalid'))continue;
        const children=tasks.filter(t=>t.request_item===r.sys_id);
        // Literal matches are hints, even with a matching active snapshot.
        // Never use timestamps, order or elimination to fill in a missing ID.
        if(creators.length&&creators.every(s=>literals.has(s.key))&&children.every(t=>t.short_description)){
          for(const s of creators){
            const title=literals.get(s.key),hits=children.filter(t=>t.short_description===title);
            if(hits.length===1&&creators.filter(o=>literals.get(o.key)===title).length===1)
              facts.push({rid:r.sys_id,key:s.key,task:hits[0].sys_id,source:'hint'});
          }
        }
        if(approvals.length===1&&['requested','approved','rejected'].includes(r.approval))
          facts.push({rid:r.sys_id,key:approvals[0].key,source:'approval'});
        if(c&&c.snapshot===def.version&&steps.length&&c.reporting!=='OFF'&&['COMPLETE','COMPLETED','WAITING','ERROR','IN_PROGRESS','FAILED'].includes(c.state))
          queue.push({rid:r.sys_id,context:c.sys_id,state:c.state,reporting:c.reporting,mod:r.sys_mod_count,
            children:children.map(t=>t.sys_id)});
      }
    }
    return {confirmed,catalogOnly,uncertain,different,queue,facts,runs,steps:def?.steps||[],
      version:def?.version,master:def?.master,updated:def?.updated};
  }
  // Explicit opt-in only. No per-execution calls on the Flow overview path.
  async function detail(inspect,recordTableName,verifiedContexts){
    const {queue,steps,master,version,updated}=inspect;
    check(id(flow)&&id(master)&&id(version)&&Array.isArray(queue)&&queue.length>0&&queue.length<=5&&
      queue.every(x=>id(x.context)&&id(x.rid)&&x.children.every(id)),'scope');
    const f=single(await byId('sys_hub_flow',[flow],'master_snapshot,latest_snapshot,sys_updated_on'));
    check(f.master_snapshot===master&&f.latest_snapshot===version&&f.sys_updated_on===updated,'stale');
    const ids=queue.map(x=>x.context);
    const contexts=verifiedContexts||await read('sys_flow_context',runFilter+'^sys_idIN'+ids.join(','),contextFields,
      c=>ids.includes(c.sys_id)&&validContext(c),ids.length);
    const items=recordTableName?[]:await byId('sc_req_item',queue.map(x=>x.rid),'flow_context,sys_mod_count');
    const facts=[],skipped=[];
    const utc=v=>{
      if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|\+00:00)$/.test(v))return null;
      const time=Date.parse(v);
      return Number.isFinite(time)&&new Date(time).toISOString().slice(0,19)===v.slice(0,19)?time:null;
    };
    // Studio also reports started, unfinished Catalog Task waits as NOT_READY.
    // A zone-less Studio stamp proves a start, never a duration or a Task ID.
    const started=v=>{
      if(typeof v!=='string')return false;
      const zoned=utc(v),stamp=zoned??time(v);
      return stamp<=(date||Date.now())&&(zoned!=null||utcStamp(stamp)===v);
    };
    function reference(entry,table){
      const value=entry?.value;
      if(value?.table!==table||!id(entry.displayValue)||!value.sys_id)return;
      const raw=value.sys_id;
      const values=Array.isArray(raw)?raw:[raw?.value??raw];
      if(!Array.isArray(raw)&&typeof values[0]==='string'&&values[0]!==entry.displayValue)return;
      if(values.some(v=>id(v)&&v!==entry.displayValue))return;
      return entry.displayValue;
    }
    for(const q of queue){
      const c=contexts.find(c=>c.sys_id===q.context),r=items.find(r=>r.sys_id===q.rid);
      if(!c||c.source_record!==q.rid||c.snapshot!==version||c.state!==q.state||c.reporting==='OFF'||
        !recordTableName&&(r?.flow_context!==q.context||r.sys_mod_count!==q.mod)){skipped.push(q.context);continue;}
      stage='report';
      const result=notices.has('report-denied')?null:await optional('report',()=>get('/api/now/processflow/operations/flow/context/'+c.sys_id));
      const ctx=result?.flowContext,report=result?.flowReport;
      if(!ctx||ctx.flowId&&ctx.flowId!==flow||ctx.isTestRun===true||
        ctx.isTestRun!==false&&(recordTableName&&recordTableName!=='sc_req_item'||ctx.executionSource?.callingSource!=='SERVICE_CATALOG')||
        report?.operationsCore?.context!==c.sys_id||ctx.state!==c.state||
        report.flowId&&result.flow?.id&&report.flowId!==result.flow.id){skipped.push(q.context);continue;}
      if(Object.keys(report.iterationOperationsReports||{}).length){
        notices.add('report-iteration');skipped.push(q.context);continue;
      }
      const one=[];
      for(const [kind,entries] of [['action',report.actionOperationsReports],['logic',report.flowLogicOperationsReports||report.logicOperationsReports],
        ['subflow',report.subflowOperationsReports]]){
        for(const [key,entry] of Object.entries(entries||{})){
          const s=steps.find(s=>s.kind===kind&&s.key===key),core=entry?.operationsCore;
          if(!s||!core||entry.instanceReference&&entry.instanceReference!==key)continue;
          const state=core.error?'ERROR':core.state;
          const done=['COMPLETE','COMPLETED'].includes(state);
          const failed=['ERROR','FAILED'].includes(state);
          const start=utc(core.startTime),end=utc(core.endTime);
          const from=utc(report.operationsCore.startTime),to=utc(report.operationsCore.endTime);
          const ms=done&&start!=null&&end!=null&&end>=start&&end<=(date||Date.now())&&
            (from==null||from<=start)&&(to==null||end<=to)?end-start:null;
          const inputs=entry.operationsInput?.data;
          const wait=s.creator?bool(inputs?.ah_wait?.value):null;
          const waitsForTask=inputs&&Object.hasOwn(inputs,'ah_wait')?wait:s.wait;
          const pending=state==='NOT_READY'&&ctx.state==='WAITING'&&s.creator&&s.wait!==false&&waitsForTask===true&&
            started(core.startTime)&&core.endTime==null&&report.operationsCore.endTime==null&&
            !report.operationsCore.error&&[undefined,'WAITING','NOT_READY'].includes(report.operationsCore.state);
          const waiting=(state==='WAITING'&&ctx.state==='WAITING')||pending;
          const ref=reference(entry.operationsOutput?.data?.['Catalog Task'],'sc_task');
          const task=s.creator&&inputs?.ah_table_name?.value==='sc_task'&&
            reference(inputs?.ah_requested_item,'sc_req_item')===q.rid&&q.children.includes(ref)&&
            (done||waiting||state==='NOT_READY'&&ctx.state==='WAITING')?ref:null;
          if(done||waiting||failed||task)one.push({rid:q.rid,context:c.sys_id,key,ms,failed,waiting,task,source:'report',
            done,start:ms==null?null:start,wait,...(pending?{startedWait:true}:{})});
        }
      }
      const outputs=one.filter(o=>o.task).map(o=>o.task);
      for(const o of one)if(o.task&&outputs.indexOf(o.task)!==outputs.lastIndexOf(o.task))o.task=null;
      if(!one.length)skipped.push(q.context);
      facts.push(...one);
    }
    return {facts,skipped};
  }
  try{
    await requireAdmin();
    const binding=window.crypto?.subtle?Array.from(new Uint8Array(await window.crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(job+account)))).join('.'):null;
    if(options.binding!=null)check(binding===options.binding,'stale');
    if(options.accessOnly===true)return {admin:true,calls};
    if(options.inspect){
      const details=await detail(options.inspect);
      await requireAdmin();
      return {...details,calls,notices:[...notices]};
    }
    check([0,7,30,90].includes(days)&&Number.isSafeInteger(until)&&until>0&&
      Number.isSafeInteger(next.part)&&next.part>=0,'scope');
    if(options.history||options.measure){
      check(!input&&id(flow)&&!(options.history&&options.measure),'scope');
      const data=options.history?{history:await executionPage(options.history)}:await executionSteps(options.measure);
      await requireAdmin();
      return {...data,binding,calls,notices:[...notices]};
    }
    if(options.overview||options.target||options.source){
      check(!input&&id(flow)&&[5,60,1440,10080].includes(minutes)&&(options.source||taskDone),'scope');
      if(options.source){
        const source=await sourcePage();
        await requireAdmin();
        return {source,calls,notices:[...notices],binding};
      }
      if(options.overview){
        const summary=await overview();
        await requireAdmin();
        return {summary,calls,notices:[...notices],binding};
      }
    }
    let scope='record',items=[],contexts=[],catalogs=[],anchor=null,matches=[];
    if(options.target){
      scope='target';
      ({items,catalogs,contexts,matches}=await targeted());
    }else if(!input){
      scope='flow';
      check(id(flow),'flow');
      catalogs=await optional('catalog',()=>read('sc_cat_item','flow_designer_flow='+flow,'flow_designer_flow',
        r=>r.flow_designer_flow===flow))||[];
      if(cursor.run!==null)contexts=await optional('context',()=>slice('sys_flow_context',runFilter,
        contextFields,validContext,'run'))||[];
      if(!cursor.until)check(catalogs.length||contexts.length||next.run!=null,notices.size?'http403':'noCatalog');
      const keys=catalogs.slice(next.part,next.part+40).map(x=>x.sys_id);
      const linked=cursor.catalog!==null&&keys.length?(await slice('sc_req_item','cat_itemIN'+keys.join(','),
        itemFields,r=>keys.includes(r.cat_item),'catalog')).filter(r=>!seen.has(r.sys_id)):[];
      if(next.catalog===null&&next.part+40<catalogs.length){next.part+=40;next.catalog=0;}
      const known=new Set(linked.map(r=>r.sys_id));
      const extra=unique(contexts.map(c=>c.source_record)).filter(k=>!known.has(k)&&!seen.has(k));
      const older=await byId('sc_req_item',extra,itemFields);
      if(older.length!==extra.length)notices.add('partial');
      items=linked.concat(older);
    }else if(batch){
      scope='lab';
      items=await read('sc_req_item','correlation_idSTARTSWITH'+input+'-^ORDERBYsys_id',
        itemFields+',correlation_id',r=>r.correlation_id?.startsWith(input+'-'),20);
    }else if(input.startsWith('REQ')){
      anchor=single(await read('sc_request','number='+input,'number',r=>r.number===input,2));
      items=await read('sc_req_item','request='+anchor.sys_id+'^ORDERBYsys_id',itemFields,r=>r.request===anchor.sys_id,20,true);
    }else if(input.startsWith('SCTASK')){
      anchor=single(await read('sc_task','number='+input,'request_item,number',t=>t.number===input&&id(t.request_item),2));
      items=await byId('sc_req_item',[anchor.request_item],itemFields);
    }else if(id(input)){
      items=await byId('sc_req_item',[input],itemFields);
      if(!items.length){
        anchor=single(await byId('sc_task',[input],'request_item,number'));
        check(id(anchor.request_item),'rows');
        items=await byId('sc_req_item',[anchor.request_item],itemFields);
      }
    }
    else items=[single(await read('sc_req_item','number='+input,itemFields,r=>r.number===input,2))];
    const more=next.target!=null||next.run!==null||next.catalog!==null;
    check(items.length||!input&&(more||cursor.until),'empty');
    check(items.every(r=>/^RITM\d+$/.test(r.number)),'rows');
    const ids=items.map(r=>r.sys_id),reqIds=unique(items.map(r=>r.request));
    const requests=await optional('parent',()=>byId('sc_request',reqIds,'number'))||[];
    if(requests.length!==reqIds.length)notices.add('parent');
    const children=()=>batches(ids,keys=>read('sc_task','request_itemIN'+keys.join(',')+'^ORDERBYsys_id',taskFields,
      t=>keys.includes(t.request_item)&&/^SCTASK\d+$/.test(t.number),100));
    const beforeTasks=calls;
    const tasks=await children();
    const recheck=calls-beforeTasks+Math.ceil(ids.length/40)+accessCalls;
    if(anchor?.request_item)check(tasks.some(t=>t.sys_id===anchor.sys_id&&t.request_item===anchor.request_item),'stale');
    const refs=unique(items.map(r=>r.flow_context)).filter(k=>!contexts.some(c=>c.sys_id===k));
    if(refs.length&&!notices.has('context-denied')){
      const extra=await optional('context',()=>batches(refs,keys=>read('sys_flow_context',runFilter+'^sys_idIN'+keys.join(','),
        contextFields,r=>keys.includes(r.sys_id)&&validContext(r))));
      contexts.push(...extra||[]);
    }
    reserve=recheck;
    if(input&&!batch&&id(flow)){
      const candidates=unique(items.filter(r=>!contexts.some(c=>c.source_record===r.sys_id)).map(r=>r.cat_item));
      if(candidates.length)catalogs=await optional('catalog',()=>read('sc_cat_item',
        'flow_designer_flow='+flow+'^sys_idIN'+candidates.join(','),'flow_designer_flow',
        r=>r.flow_designer_flow===flow&&candidates.includes(r.sys_id)))||[];
    }
    const all=ids.concat(tasks.map(t=>t.sys_id));
    const links=(!input||contexts.length||catalogs.length)?await evidence(items,tasks,catalogs,contexts):null;
    reserve+=Math.min(5,Math.ceil(all.length/40))+1;
    const audit=await changes(all,k=>ids.includes(k)?'sc_req_item':'sc_task');
    reserve=recheck+1;
    const slas=await slaClocks(all);
    const knownGroups=unique([...items,...tasks].map(t=>t.assignment_group).concat((audit||[]).filter(a=>a.fieldname==='assignment_group')
      .flatMap(a=>[a.oldvalue,a.newvalue])));
    reserve=recheck;
    const groups=await optional('groups',()=>byId('sys_user_group',knownGroups,'name'))||[];
    const approvalProof=await approvalsFor(audit);
    const groupMetrics=await metricsFor([...items,...tasks],audit,k=>ids.includes(k)?'sc_req_item':'sc_task');
    const assignmentEvidence=await inspectAssignments('sc_task',tasks,audit);
    reserve=0;
    const groupNames=Object.fromEntries(groups.filter(g=>g.name).map(g=>[g.sys_id,g.name.slice(0,100)]));
    if(Object.keys(groupNames).length!==knownGroups.length)notices.add('groups');
    check(fingerprint(tasks)===fingerprint(await children()),'stale');
    for(const item of items)delete item.correlation_id;
    check(fingerprint(items)===fingerprint(await byId('sc_req_item',ids,itemFields)),'stale');
    const server=Number.isFinite(date),now=server?date:Date.now();
    await requireAdmin();
    // Return no user identifiers. Preserve equality of successive assignments.
    anonymize([...items,...tasks],audit);
    for(const t of tasks){
      if(matches.includes(t.sys_id))t._matched=true;
      delete t.short_description;
    }
    for(const item of items)delete item.flow_context;
    return {scope,items,tasks,requests,audit,slas,groupNames,groupMetrics,assignmentEvidence,approvalProof,calls,notices:[...notices],server,now,links,
      cursor:more?next:null,totals,binding};
  }catch(e){
    const error=controller.signal.aborted?'timeout':
      /^(http\d{3}|scope|rows|partial|session|admin|limit|stale|ambiguous|flow|noCatalog|empty)$/.test(e.message)?e.message:'unavailable';
    return {error,stage,calls};
  }finally{
    clearTimeout(timer);window.removeEventListener(job,stop);
  }
}
if(typeof module!=='undefined')module.exports=readBottleneck;
