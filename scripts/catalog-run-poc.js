// Archived PDI fixture, scoped to the original experiment and excluded from the extension.
// One opt-in PDI experiment. Chrome serializes this function into the bound
// Studio document. Keep the session, operation payloads and all record IDs here.
async function readCatalogRunPoc(url,level='BASIC',requestKey='') {
  const id=s=>typeof s==='string' && /^[a-f0-9]{32}$/i.test(s);
  const flow=url?.match(/(?:#\/flow-designer\/|sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f0-9]{32})\b/i)?.[1];
  if(!['BASIC','FULL','BUSINESS','WORK'].includes(level) || !id(flow) || location.href!==url || !/^https:\/\/dev\d+\.service-now\.com$/.test(location.origin) ||
    (level==='WORK' && !id(requestKey) && (typeof requestKey!=='string' || !/^RITM\d{7,12}$/.test(requestKey))))
    return {error:'scope'};
  const headers={Accept:'application/json'};
  if(window.g_ck) headers['X-UserToken']=window.g_ck;
  const signal=AbortSignal.timeout(15000);
  let stage='session',calls=0,account;
  const check=(ok,reason)=>{if(!ok)throw Error(reason);};
  const same=()=>location.href===url && (!account || !window.g_user?.userID || account===window.g_user.userID);
  async function get(path,meta) {
    check(same(),'stale');
    calls++;
    const r=await fetch(location.origin+path,{method:'GET',credentials:'same-origin',headers,
      cache:'no-store',redirect:'error',signal});
    check(r.ok,'HTTP-'+r.status);
    if(meta) {
      meta.date=Date.parse(r.headers.get('date') || '');
      meta.total=r.headers.get('x-total-count');
      meta.more=/rel="?next\b/i.test(r.headers.get('link') || '');
    }
    const limit=4*1024*1024;
    check(!(Number(r.headers.get('content-length'))>limit),'size');
    const stream=r.body.getReader(),decoder=new TextDecoder();
    let size=0,body='';
    for(;;) {
      const {value,done}=await stream.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit) {await stream.cancel();throw Error('size');}
      body+=decoder.decode(value,{stream:true});
    }
    check(same(),'stale');
    return JSON.parse(body+decoder.decode()).result;
  }
  const user=async()=>window.g_user?.userID || (await get('/api/now/ui/user/current_user'))?.user_sys_id;
  async function rows(table,query,fields,count,meta) {
    stage=table;
    const params=new URLSearchParams({sysparm_query:query,sysparm_fields:fields,
      sysparm_display_value:'false',sysparm_exclude_reference_link:'true',sysparm_limit:String(count+1)});
    const result=await get('/api/now/table/'+table+'?'+params,meta);
    check(Array.isArray(result) && (meta?.variable?result.length<=count:result.length===count),'count');
    if(meta) check(!meta.more && (meta.total==null || meta.total===String(result.length)),'count');
    check(result.every(row=>id(row.sys_id)) && new Set(result.map(r=>r.sys_id)).size===result.length,'records');
    return result;
  }
  const utc=raw=>{
    if(typeof raw!=='string') return null;
    const s=raw.replace(/\+00:?00$/,'Z');
    if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s)) return null;
    const ms=Date.parse(s);
    const iso=s.includes('.')?s:s.slice(0,-1)+'.000Z';
    return Number.isFinite(ms) && new Date(ms).toISOString()===iso?ms:null;
  };
  const complete=s=>s==='COMPLETE' || s==='COMPLETED';
  const recordTime=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s)?
    utc(s.replace(' ','T')+'Z'):null;
  // Keep a date without a zone as a display value. Never derive endTime from runTime.
  const startLabel=v=>{
    if(v==null) return 'missing';
    if(typeof v==='string' && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:?\d\d)?$/.test(v))
      return v;
    if(['string','number'].includes(typeof v) && /^\d{10}(?:\d{3})?$/.test(String(v)))
      return String(v)+' ('+typeof v+')';
    return typeof v;
  };
  const runtime=v=>['string','number'].includes(typeof v) && /^\d{1,12}(?:\.\d+)?(?:ms|s)?$/.test(String(v))?
    String(v):v==null?'missing':typeof v;
  // D has no runtime-report dependency. Decode only the two lab creators'
  // static settings locally, using the V2 formats supported by subflow-reader.
  async function catalogLiteral(raw) {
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
        if(p.parameter?.sensitive || ![undefined,false,'false',0,'0'].includes(p.scriptActive)) return;
        return p.value;
      }
      const title=literal('ah_short_description');
      if(typeof title!=='string' || !title.trim() || title.length>160 ||
          /[{}$]|javascript:|fd_script:|\[script\]|•/i.test(title)) return null;
      const table=literal('ah_table_name'),fields=literal('ah_fields');
      if(table!=='sc_task' || !['',null,'^EQ'].includes(fields)) return null;
      return title;
    } catch {return null;}
  }
  async function businessOnly(f,expected) {
    // These names, shapes and counts are specific to the two isolated PDI
    // fixtures. The current configuration is not proof of a historic run.
    check(id(f.master_snapshot) && f.master_snapshot!==flow,'version');
    const [item]=await rows('sc_cat_item','flow_designer_flow='+flow+'^name='+f.name,
      'sys_id,name,flow_designer_flow',1);
    check(item.name===f.name && item.flow_designer_flow===flow,'item');
    const requests=await rows('sc_req_item','cat_item='+item.sys_id,'sys_id,cat_item,sys_created_on',2);
    check(requests.every(r=>r.cat_item===item.sys_id),'source');
    const tasks=await rows('sc_task','request_itemIN'+requests.map(r=>r.sys_id).join(','),
      'sys_id,request_item,short_description,sys_created_on,closed_at,active,state,assignment_group,wf_activity,correlation_id,parent',4);
    check(requests.every(r=>tasks.filter(t=>t.request_item===r.sys_id).length===2),'parent');
    const records=await rows('sys_hub_action_instance_v2','flowIN'+f.master_snapshot+','+flow,
      'sys_id,flow,action_type,ui_id,parent_ui_id,order,values',expected.length*2);
    const cards=owner=>records.filter(r=>r.flow===owner).sort((a,b)=>Number(a.order)-Number(b.order));
    const master=cards(f.master_snapshot),saved=cards(flow);
    check([master,saved].every(set=>set.length===expected.length &&
      new Set(set.map(r=>r.ui_id)).size===expected.length &&
      set.every((r,i)=>r.order===String(i+1) && r.action_type===expected[i] &&
        r.parent_ui_id==='' && r.ui_id && r.ui_id===master[i].ui_id)),'mapping');
    const titles=await Promise.all(master.slice(0,2).map(async(r,i)=>{
      const title=await catalogLiteral(r.values);
      return title && title===await catalogLiteral(saved[i].values)?title:null;
    }));
    // Never match on Task order, timestamps, completion order or Request age.
    // A title is a weak hint even when unique in both directions.
    const cases=requests.map(r=>{
      const children=tasks.filter(t=>t.request_item===r.sys_id);
      const usable=titles.every(Boolean) && children.every(t=>typeof t.short_description==='string' && t.short_description.trim());
      const hints=titles.map(title=>{
        if(!usable) return {status:'unavailable'};
        const hits=children.filter(t=>t.short_description===title);
        if(!hits.length) return {status:'none'};
        if(hits.length!==1 || titles.filter(x=>x===title).length!==1) return {status:'ambiguous'};
        const task=hits[0],opened=recordTime(task.sys_created_on),closed=recordTime(task.closed_at);
        // Local aliases only for checking against independently known cases.
        const alias=children.map(t=>t.sys_id).sort().indexOf(task.sys_id)+1;
        const seconds=task.active==='false' && task.state==='3' && opened!==null && closed!==null && closed>=opened?
          (closed-opened)/1000:null;
        return {status:'hint',alias,seconds};
      });
      const populated=k=>children.every(t=>typeof t[k]==='string')?children.filter(t=>t[k]!=='').length:null;
      const times=children.map(t=>recordTime(t.sys_created_on));
      return {hints,sameSecond:times.includes(null)?null:times[0]===times[1],
        groups:populated('assignment_group'),workflow:populated('wf_activity'),correlation:populated('correlation_id'),
        parentRequest:children.every(t=>typeof t.parent==='string')?children.filter(t=>t.parent===r.sys_id).length:null};
    });
    // Sort only after inference, never let presentation order decide a link.
    const dates=requests.map(r=>recordTime(r.sys_created_on));
    const chronological=dates.every(t=>t!==null) && dates[0]!==dates[1];
    if(chronological && dates[0]>dates[1]) cases.reverse();
    stage='session';
    check(await user()===account && same(),'stale');
    return {level,calls,chronological,cardCount:expected.length,literals:titles.filter(Boolean).length,cases};
  }
  // E starts with an exact RITM sys_id or unique number. The Studio tab is only a session
  // boundary. No Flow definition, execution, report or previous match is used.
  async function workOnly() {
    const meta={};
    const base='sys_id,number,state,active,sys_created_on,sys_updated_on,sys_mod_count,closed_at';
    const key=id(requestKey)?'sys_id':'number';
    const parent=()=>rows('sc_req_item',key+'='+requestKey,base+',approval',1,meta);
    const [r]=await parent();
    check(r[key]===requestKey,'source');
    const children=()=>rows('sc_task','request_item='+r.sys_id+'^ORDERBYnumber',
      base+',request_item,assignment_group,assigned_to,reassignment_count,due_date',3,meta);
    const tasks=await children();
    check(tasks.every(t=>t.request_item===r.sys_id && t.sys_id!==r.sys_id && /^SCTASK\d+$/.test(t.number)) &&
      new Set(tasks.map(t=>t.number)).size===tasks.length,'parent');
    tasks.sort((a,b)=>a.number.localeCompare(b.number));
    const ids=[r,...tasks].map(x=>x.sys_id);
    // A denied, malformed or truncated source cannot establish zero events.
    async function optional(table,query,fields,valid,limit=100) {
      try {
        const data=await rows(table,query,'sys_id,'+fields,limit,{variable:true});
        check(data.every(valid),'records');
        return data;
      } catch(e) {
        if(['count','records','HTTP-403','HTTP-404'].includes(e.message)) return null;
        throw e;
      }
    }
    const approvals=()=>optional('sysapproval_approver','sysapprovalIN'+ids.join(','),
      'sysapproval,state,sys_created_on,sys_updated_on,sys_mod_count',
      a=>ids.includes(a.sysapproval) && !ids.includes(a.sys_id) && typeof a.state==='string',12);
    const appr=await approvals();
    const auditIds=ids.concat((appr || []).map(a=>a.sys_id));
    const fields=['state','active','closed_at','assignment_group','assigned_to','approval','stage'];
    const audit=await optional('sys_audit','documentkeyIN'+auditIds.join(',')+'^fieldnameIN'+fields.join(',')+'^ORDERBYsys_created_on',
      'documentkey,tablename,fieldname,sys_created_on,record_checkpoint,oldvalue,newvalue',
      a=>auditIds.includes(a.documentkey) && fields.includes(a.fieldname) &&
        (ids.includes(a.documentkey)?['task',a.documentkey===r.sys_id?'sc_req_item':'sc_task'].includes(a.tablename):
          a.tablename==='sysapproval_approver'));
    const sla=await optional('task_sla','taskIN'+ids.join(','),'task,stage,has_breached',s=>ids.includes(s.task));
    const metrics=await optional('metric_instance','idIN'+ids.join(','),'id',m=>ids.includes(m.id));
    // No transactional snapshot over Table API. Reject visible changes in
    // the records backing the calculations, including new or removed tasks.
    const fingerprint=list=>JSON.stringify(list?.slice().sort((a,b)=>a.sys_id.localeCompare(b.sys_id))
      .map(row=>Object.entries(row).sort(([a],[b])=>a.localeCompare(b))));
    if(appr) check(fingerprint(await approvals())===fingerprint(appr),'stale');
    check(fingerprint(await children())===fingerprint(tasks),'stale');
    check(fingerprint(await parent())===fingerprint([r]),'stale');
    const server=Number.isFinite(meta.date),now=server?meta.date:Math.floor(Date.now()/1000)*1000;
    stage='session';
    check(await user()===account && same(),'stale');

    const seconds=(start,end)=>start!=null && end!=null && start<=end && end<=now?(end-start)/1000:null;
    const integer=s=>typeof s==='string' && /^\d{1,9}$/.test(s)?Number(s):null;
    const created=recordTime(r.sys_created_on);
    const closed=r.active==='false' && r.state==='3'?recordTime(r.closed_at):null;
    const duration=seconds(created,closed);
    const events=row=>audit?.filter(a=>a.documentkey===row.sys_id);
    // Keep tied events in record checkpoint order only within one record.
    // Missing endpoints, broken chains or disagreement with current state
    // prevent all interval calculations for that field.
    function history(row,field) {
      const changes=events(row)?.filter(a=>a.fieldname===field).map(a=>({
        at:recordTime(a.sys_created_on),seq:integer(a.record_checkpoint),from:a.oldvalue,to:a.newvalue
      })).sort((a,b)=>a.at-b.at || a.seq-b.seq);
      if(!changes?.length || changes.at(-1).to!==row[field]) return null;
      for(const [i,c] of changes.entries()) {
        const prev=changes[i-1];
        if(seconds(recordTime(row.sys_created_on),c.at)==null || typeof c.from!=='string' ||
          typeof c.to!=='string' || c.from===c.to) return null;
        if(prev && (prev.to!==c.from || (prev.seq!=null && c.seq!=null?
          prev.seq>=c.seq:prev.at===c.at))) return null;
      }
      return changes;
    }
    const approval=history(r,'approval');
    const waits=[];
    for(const [i,c] of (approval || []).entries()) {
      const prev=approval[i-1];
      if(prev?.to==='requested' && ['approved','rejected'].includes(c.to) &&
        (r.active==='true' || (duration!=null && c.at<=closed))) waits.push(seconds(prev.at,c.at));
    }
    const approvalShare=duration>0 && waits.length?
      Math.round(1000*waits.reduce((sum,n)=>sum+n,0)/duration)/10:null;
    const decisions=appr?.filter(a=>a.sysapproval===r.sys_id).map(a=>{
      const trail=history(a,'state');
      const first=trail?.find(c=>c.from==='requested' && ['approved','rejected'].includes(c.to));
      return {
        changes:events(a)?.filter(e=>e.fieldname==='state').length??null,
        firstAt:seconds(created,first?.at),
        afterClose:duration!=null && trail?trail.filter(c=>c.at>closed).length:null,
        lastAfter:duration!=null?seconds(closed,trail?.at(-1).at):null,
        withdrawn:trail?.filter(c=>c.from==='requested' && c.to==='not_required').length??null
      };
    })??null;
    const groups=new Set(tasks.map(t=>t.assignment_group).filter(id));
    const work=tasks.map(t=>{
      const start=recordTime(t.sys_created_on),end=recordTime(t.closed_at);
      const open=t.active==='true' && t.state==='1' && t.closed_at==='';
      const done=t.active==='false' && t.state==='3' && seconds(start,end)!=null;
      const assigned=t.assigned_to===''?false:id(t.assigned_to)?true:null;
      const group=id(t.assignment_group)?[...groups].indexOf(t.assignment_group)+1:null;
      const refs=key=>{
        const trail=history(t,key);
        return trail?.every(c=>[c.from,c.to].every(v=>v==='' || id(v)))?trail:null;
      };
      const moves=refs('assignment_group'),people=refs('assigned_to');
      const deadline=recordTime(t.due_date);
      return {
        status:open?'open':done?'closed':'unknown',group,assigned,
        createdAt:seconds(created,start),age:open?seconds(start,now):null,elapsed:done?seconds(start,end):null,
        fromClose:duration!=null && seconds(created,start)!=null?(start-closed)/1000:null,
        due:open && deadline!=null?deadline<now:null,
        updates:integer(t.sys_mod_count),sameUpdate:start!=null && recordTime(t.sys_updated_on)===start,
        reassignments:integer(t.reassignment_count),changes:events(t)?.length??null,
        groupAge:open && group?seconds(moves?.at(-1).at,now):null,
        unassignedAge:open && assigned===false?seconds(people?.at(-1).at,now):null,
        handoffs:moves?.filter(c=>id(c.from) && id(c.to)).length??null
      };
    });
    const measured=sla?.filter(s=>['in_progress','paused','completed'].includes(s.stage) &&
      ['true','false'].includes(s.has_breached));
    return {level,calls,server,asOf:new Date(now).toISOString(),duration,
      createdUtc:created==null?null:new Date(created).toISOString(),
      requestChanges:events(r)?.length??null,waits,approvalShare,decisions,groupCount:groups.size,work,
      slaRows:sla?.length??null,assessed:measured?.length??null,
      breached:measured?.length?measured.filter(s=>s.has_breached==='true').length:null,
      metricRows:metrics?.length??null};
  }
  try {
    account=await user();
    check(id(account),'account');
    if(level==='WORK') return await workOnly();
    const [f]=await rows('sys_hub_flow','sys_id='+flow,'sys_id,name,master_snapshot,latest_snapshot',1);
    check(f.sys_id===flow && /^Floky PDI Mapping (?:A )?\d{4}$/.test(f.name),'scope');
    const withRefs=f.name.startsWith('Floky PDI Mapping A ');
    const create='af51fd0e73141300612c273ffff6a785',read='082e70db0f4273003788001ea8767e02';
    const expected=withRefs?[create,create,read,read]:[create,create];
    if(level==='BUSINESS') return await businessOnly(f,expected);
    const count=expected.length;
    // Reporting is a property of the execution, even after restoring the Flow to Basic.
    const [c]=await rows('sys_flow_context','flow='+flow+'^is_test_run=false^source_table=sc_req_item^calling_source=SERVICE_CATALOG^reporting='+level,
      'sys_id,flow,snapshot,source_table,source_record,is_test_run,calling_source,state,reporting',1);
    // Experiment C also checks the same execution while the second Task is open.
    const waiting=!withRefs && level==='FULL' && c.state==='WAITING';
    check(c.flow===flow && c.source_table==='sc_req_item' && id(c.source_record) &&
      c.is_test_run==='false' && c.calling_source==='SERVICE_CATALOG' && c.reporting===level &&
      (complete(c.state) || waiting),'context');
    const [ritm]=await rows('sc_req_item','sys_id='+c.source_record,'sys_id,flow_context',1);
    check(ritm.sys_id===c.source_record && ritm.flow_context===c.sys_id,'source');
    const tasks=await rows('sc_task','request_item='+ritm.sys_id,'sys_id,request_item,sys_created_on,closed_at,state,active',2);
    check(tasks.every(t=>t.request_item===ritm.sys_id),'parent');
    const closedSeconds=tasks.map(t=>{
      const opened=recordTime(t.sys_created_on),closed=recordTime(t.closed_at);
      return t.active==='false' && t.state==='3' && opened!==null && closed!==null && closed>=opened?
        (closed-opened)/1000:null;
    });

    stage='report';
    const result=await get('/api/now/processflow/operations/flow/context/'+c.sys_id);
    const context=result?.flowContext,report=result?.flowReport,core=report?.operationsCore;
    check(context && (!context.executionSource?.callingSource || context.executionSource.callingSource==='SERVICE_CATALOG') &&
      (context.isTestRun===false || context.isTestRun==null &&
      context.executionSource?.callingSource==='SERVICE_CATALOG') &&
      (!context.flowId || context.flowId===flow) && (waiting?context.state==='WAITING':complete(context.state)),'identity');
    check(core && core.context===c.sys_id && (waiting?['WAITING','NOT_READY'].includes(core.state):complete(core.state)) &&
      (!report.flowId || !result.flow?.id || report.flowId===result.flow.id),'report');
    check(!Object.keys(report.iterationOperationsReports || {}).length,'repeat');
    const operations=Object.entries(report.actionOperationsReports || {});
    check(operations.length===count && operations.every(([key,e])=>id(key) && e?.operationsCore &&
      (!e.instanceReference || e.instanceReference===key)),'operations');

    // A latest snapshot and the action master are distinct in this fixture.
    // Failure here must not erase useful, independently verified runtime clocks.
    let actions=[],mapping='version';
    if(id(f.master_snapshot) && f.latest_snapshot===c.snapshot && id(c.snapshot)) {
      try {
        const rowsForFlow=await rows('sys_hub_action_instance_v2','flowIN'+f.master_snapshot+','+flow,
          'sys_id,flow,action_type,ui_id,parent_ui_id,order',count*2);
        const master=rowsForFlow.filter(r=>r.flow===f.master_snapshot);
        const saved=rowsForFlow.filter(r=>r.flow===flow);
        check(master.length===count && saved.length===count && new Set(master.map(a=>a.ui_id)).size===count &&
          new Set(master.map(a=>a.order)).size===count && master.every(a=>
            /^[1-4]$/.test(a.order) && id(a.action_type) && a.action_type===expected[Number(a.order)-1] &&
            a.ui_id && a.parent_ui_id==='' && operations.some(([k])=>k===a.sys_id) &&
            saved.some(b=>b.ui_id===a.ui_id && b.action_type===a.action_type &&
              b.order===a.order && b.parent_ui_id==='')),'mapping');
        actions=master;
        mapping='matched';
      } catch(e) {
        if(!['HTTP-403','HTTP-404','mapping','count','records'].includes(e.message)) throw e;
        mapping=e.message;
      }
    }
    stage='evidence';
    const start=utc(core.startTime),end=utc(core.endTime);
    // Track the typed fields independently. Do not pair Tasks by list position.
    const sources=new Map(),outputs=new Map();
    function reference(field,expectedTable) {
      const value=field?.value;
      const raw=typeof value==='string'?value:
        typeof value?.sys_id==='string'?value.sys_id:value?.sys_id?.value;
      if(value?.table!=null && value.table!==expectedTable) return;
      if(level==='BASIC') return raw;
      // This PDI's Full document references have a structured sys_id and a
      // 32-hex displayValue. Require the typed record, not a label or link.
      if(value?.table!==expectedTable || !id(field.displayValue) || !value.sys_id) return;
      // Some record pills use an array for sys_id. Don't stringify or try
      // to reconstruct it. Reject any conflicting explicit IDs.
      if(Array.isArray(value.sys_id) && value.sys_id.some(v=>id(v) && v!==field.displayValue)) return;
      if(raw!=null && raw!==field.displayValue) return;
      return field.displayValue;
    }
    const child=v=>id(v) && tasks.some(t=>t.sys_id===v);
    const steps=operations.map(([key,entry])=>{
      const action=actions.find(a=>a.sys_id===key),op=entry.operationsCore;
      const from=utc(op.startTime),to=utc(op.endTime);
      const valid=complete(op.state) && !op.error && to!==null && (from===null || from<=to) &&
        (start===null || (from??to)>=start) && (end===null || to<=end);
      const inputs=entry.operationsInput?.data,data=entry.operationsOutput?.data;
      const taskId=reference(data?.['Catalog Task'],'sc_task');
      const sourceId=reference(inputs?.source_record,'sc_task');
      const table=inputs?.ah_table_name?.value,parent=inputs?.ah_requested_item;
      const order=action?Number(action.order):null,completed=complete(op.state) && !op.error;
      const producer=action?.action_type===create,consumer=action?.action_type===read;
      const pending=waiting && producer && order===2 && !op.error && op.endTime==null &&
        ['NOT_READY','WAITING'].includes(op.state) &&
        tasks.some(t=>t.sys_id===taskId && t.active==='true' && !t.closed_at);
      const sysId=(producer?data?.['Catalog Task']:inputs?.source_record)?.value?.sys_id;
      const link=producer && (completed || pending) && child(taskId) && table==='sc_task' &&
        (level==='BASIC' && parent==null || reference(parent,'sc_req_item')===ritm.sys_id);
      if(producer && id(taskId)) outputs.set(order,taskId);
      if(consumer && id(sourceId)) sources.set(order,sourceId);
      return {order,completed,pending,
        startLabel:startLabel(op.startTime),runTime:runtime(op.runTime),
        startUtc:from===null?null:new Date(from).toISOString(),
        endUtc:valid?new Date(to).toISOString():null,elapsedMs:valid && from!==null?to-from:null,
        clock:valid?'ok':!Object.hasOwn(op,'endTime')?'missing':op.endTime===null?'null':to===null?'format':'inconsistent',
        inputs:Object.keys(inputs || {}).length,
        outputs:Object.keys(data || {}).length,
        arrayId:Array.isArray(sysId),
        outputChildId:producer && child(taskId),
        source:!consumer?null:!inputs?'absent':!Object.keys(inputs).length?'empty':
          !Object.hasOwn(inputs,'source_record')?'other':!id(sourceId)?'no-id':
          completed && child(sourceId)?'matched':'unverified',
        output:!producer?null:!data?'absent':!Object.keys(data).length?'empty':!Object.hasOwn(data,'Catalog Task')?
          'other':!id(taskId)?'no-id':!link?'unverified':'matched'};
    });
    for(const [refs,field] of [[outputs,'output'],[sources,'source']]) {
      if(refs.size!==new Set(refs.values()).size)
        for(const step of steps) if(refs.has(step.order)) step[field]='duplicate';
    }
    // For the manually checked 1→3 and 2→4 wiring, reject contradictory evidence.
    // A consumer ID alone is not counted as an explicit producer output.
    for(const [order,taskId] of outputs) {
      const source=sources.get(order+2);
      if(source && source!==taskId) {
        steps.find(s=>s.order===order).output='conflict';
        steps.find(s=>s.order===order+2).source='conflict';
      }
    }
    for(const step of steps) {
      if(step.output!=='matched') continue;
      // B has independent consumer inputs. C has only the two producers,
      // so each needs its own explicit output, verified parent and child row.
      if(withRefs) step.confirmedByInput=steps.some(s=>s.order===step.order+2 && s.source==='matched');
      if(level==='FULL' && withRefs && !step.confirmedByInput) {
        step.output='unverified';
        continue;
      }
      const i=tasks.findIndex(t=>t.sys_id===outputs.get(step.order));
      step.taskSeconds=closedSeconds[i];
    }
    stage='session';
    check(await user()===account && same(),'stale');
    return {calls,mapping,withRefs,level,waiting,taskCount:tasks.length,closedSeconds:closedSeconds.sort((a,b)=>a-b),
      flowEndPresent:core.endTime!=null,steps:steps.sort((a,b)=>a.order-b.order)};
  } catch(e) {
    const reason=/^(HTTP-\d{3}|count|account|stale|scope|size|records|context|source|parent|identity|report|repeat|operations|version|item|mapping)$/.test(e.message)?
      e.message:signal.aborted?'timeout':'unavailable';
    return {error:stage+' / '+reason,calls};
  }
}

// Names, identifiers and raw audit values stay in the PDI document.
function workPocSummary(result) {
  const value=n=>n??'미확인';
  const elapsed=n=>n==null?'미확인':n<86400?n+'초':
    Math.floor(n/86400)+'일 '+Math.floor(n%86400/3600)+'시간 '+Math.floor(n%3600/60)+'분 '+n%60+'초';
  const offset=n=>n==null?'미확인':'+'+n+'초';
  const {work,waits,decisions}=result;
  const open=work.filter(t=>t.status==='open');
  return [
    '실험 E · 실행 상세 미조회 · GET '+result.calls,
    (result.server?'서버':'브라우저')+' 기준 '+result.asOf,
    '요청 생성 '+(result.createdUtc??'미확인')+' · 종료 '+offset(result.duration)+' · 감사 '+value(result.requestChanges),
    '요청 승인 대기 '+(waits.length?waits.map(elapsed).join(', '):'미확인')+
      (result.approvalShare==null?'':' (요청 경과의 '+result.approvalShare+'%)')+' · 요청 승인 레코드 '+value(decisions?.length),
    ...(decisions || []).map((d,i)=>'승인 '+(i+1)+' · 변경 '+value(d.changes)+' · 첫 관측 결정 '+offset(d.firstAt)+
      ' · 요청 종료 후 변경 '+value(d.afterClose)+' · 마지막 변경은 종료 후 '+elapsed(d.lastAfter)+' · 불필요 전환 '+value(d.withdrawn)),
    'Open '+open.length+'/3 · 개인 미배정 '+open.filter(t=>t.assigned===false).length+' · 확인 그룹 '+result.groupCount+
      (result.duration!=null && open.length?' · 완료 요청에 열린 작업 있음':''),
    'T는 작업 번호순 · G는 이 요청 안에서만 쓰는 그룹 기호',
    ...work.map((t,i)=>'T'+(i+1)+' · G'+(t.group??'?')+' · '+t.status+' · '+(t.assigned==null?'배정 미확인':t.assigned?'담당자 있음':'개인 미배정')+
      ' · 생성 '+offset(t.createdAt)+' · '+(t.status==='closed'?'처리 경과 '+elapsed(t.elapsed):'생성 후 '+elapsed(t.age))+
      (t.fromClose==null?'':t.fromClose===0?' · 요청 종료와 같은 초에 생성':
        ' · 요청 종료 '+elapsed(Math.abs(t.fromClose))+(t.fromClose<0?' 전 생성':' 후 생성'))+
      '\n감사 '+value(t.changes)+' · 수정 '+value(t.updates)+(t.sameUpdate?' (생성 초 동일)':'')+' · 재배정 필드 '+value(t.reassignments)+
      ' · 기한 초과 '+(t.due==null?'미확인':t.due?'예':'아니오')+
      '\n그룹 변경 '+value(t.handoffs)+' · 현 그룹 경과 '+elapsed(t.groupAge)+' · 미배정 경과 '+elapsed(t.unassignedAge)),
    'Task SLA '+value(result.slaRows)+' · 판정 가능 '+value(result.assessed)+' · 위반 '+value(result.breached)+' · Metric '+value(result.metricRows),
    '달력 경과 기준 · 동시 작업 합산 및 Step 귀속 제외',
    ...(open.some(t=>t.assigned===false && t.unassignedAge==null)?['현재 미배정 · 시작 이력 없이는 미배정 기간을 알 수 없음']:[])
  ].join('\n');
}

// This control is limited to the named PDI fixture and separate from Verify.
function catalogPocPanel(content,tabId) {
  const box=document.createElement('div'),button=document.createElement('button');
  const output=document.createElement('output');
  box.style.cssText='flex:none;padding:6px 10px;max-height:42vh;overflow:auto;border-bottom:1px solid var(--line)';
  output.style.cssText='white-space:pre-line;line-height:1.5;font-variant-numeric:tabular-nums';
  button.textContent='PDI · Basic 실행 1건 확인';
  const full=document.createElement('button');
  const business=document.createElement('button');
  business.textContent='실험 D · 업무 기록 대조';
  const request=document.createElement('input'),work=document.createElement('button');
  request.placeholder='RITM 번호 또는 sys_id';
  request.ariaLabel='실험 E 요청 식별자';
  request.maxLength=48;
  request.autocomplete='off';
  request.style.cssText='width:21ch;margin:4px';
  work.textContent='실험 E · 업무 병목 확인';
  box.append(button,full,business,request,work,output);
  output.style.display='block';
  const busy=flag=>{button.disabled=full.disabled=business.disabled=request.disabled=work.disabled=flag;};
  let target;
  button.onclick=()=>read('BASIC');
  full.onclick=()=>read('FULL');
  business.onclick=()=>read('BUSINESS');
  work.onclick=()=>read('WORK');
  request.oninput=()=>{output.textContent='';};
  async function read(level) {
    const binding=target;
    if(!binding || button.disabled) return;
    output.hidden=false;
    const raw=level==='WORK'?request.value.trim():'';
    const requestKey=/^[a-f0-9]{32}$/i.test(raw)?raw.toLowerCase():raw.toUpperCase();
    if(level==='WORK' && !/^(RITM\d{7,12}|[a-f0-9]{32})$/.test(requestKey)) {
      output.textContent='RITM 번호 또는 요청의 sys_id를 입력해 줘.';
      return;
    }
    busy(true);
    request.value='';
    output.textContent=level==='WORK'?'요청과 업무 이력 확인 중…':'일반 실행과 Task 확인 중…';
    try {
      const [response]=await chrome.scripting.executeScript({target:{tabId,documentIds:[binding.doc]},
        world:'MAIN',func:readCatalogRunPoc,args:[binding.url,level,requestKey]});
      if(binding!==target) return;
      const result=response?.result;
      if(level==='WORK' && result?.error==='sc_req_item / count') {
        output.textContent='요청 한 건을 특정할 수 없어. 부모 RITM의 sys_id를 확인해 줘.';
        return;
      }
      if(!result || result.error) {output.textContent='조회 중단 · '+(result?.error || 'document');return;}
      if(level==='WORK') {output.textContent=workPocSummary(result);return;}
      if(level==='BUSINESS') {
        const hint=h=>h.status==='hint'?'후보 T'+h.alias+(h.seconds==null?'':' (Task '+h.seconds+'초)'):
          ({unavailable:'근거 부족',none:'불일치',ambiguous:'중복'})[h.status];
        output.textContent=[
          '실험 D · 실행 상세 미조회 · GET '+result.calls,
          '현재 카드 '+result.cardCount+'개 · 고정 설명 '+result.literals+'/2 · 실행 버전 미확인',
          '직접 연결 근거 없음 · 설명 일치는 후보만 표시',
          ...result.cases.flatMap((c,i)=>[
            (result.chronological?'요청 생성순 ':'요청 ')+(i+1)+' · Task 2건 · '+(c.sameSecond==null?'시각 미확인':c.sameSecond?'동일 초 생성':'생성 초 다름'),
            '그룹 '+(c.groups??'?')+' · wf_activity '+(c.workflow??'?')+' · correlation_id '+(c.correlation??'?')+' · parent=RITM '+(c.parentRequest??'?'),
            c.hints.map((h,j)=>'#'+(j+1)+' '+hint(h)).join(' · ')
          ])
        ].join('\n');
        return;
      }
      const {steps,calls,mapping,taskCount,withRefs}=result;
      const linked=mapping==='matched';
      const experiment=level==='FULL'?(withRefs?'실험 B':'실험 C'):(withRefs?'실험 A':'대조군');
      output.textContent=[
        experiment+' · '+result.level+' · RITM 1 · Task '+taskCount+' · GET '+calls+' · '+mapping,
        (result.waiting?'Flow 대기':'Flow 완료')+' · Step 종료 시각 '+steps.filter(s=>s.endUtc).length+'/'+steps.length+
          ' · 완료 '+steps.filter(s=>s.completed).length+'/'+steps.length,
        ...(linked?['생성 출력의 Task ID '+steps.filter(s=>s.outputChildId).length+'/2 · 직접 연결 '+steps.filter(s=>s.output==='matched').length+'/2',
          withRefs?'후속 입력의 Task ID '+steps.filter(s=>s.source==='matched').length+'/2 · 양쪽 일치 '+steps.filter(s=>s.confirmedByInput).length+'/2':
            '후속 참조 없음 · 생성 출력과 요청의 Task 대조']:['버전 또는 Action 매핑 미확인']),
        ...steps.map(s=>'#'+(s.order || '?')+' · '+(s.startUtc || s.startLabel)+' → '+(s.endUtc || s.clock)+' · '+
          (s.elapsedMs==null?'Step 경과 미확인':s.elapsedMs+'ms')+(linked?(s.source?' · source_record '+s.source:' · Catalog Task '+s.output):'')+
          (s.taskSeconds==null?'':' · 연결된 Task 경과 '+s.taskSeconds+'초')+
          '\n'+(s.completed?'완료':s.pending && s.output==='matched'?'대기 중 · Task 열림':'미확인')+
          ' · runTime '+s.runTime+' · 입력 '+s.inputs+' · 출력 '+s.outputs+
          (s.arrayId?' · sys_id 배열':'')),
        'Flow endTime '+(result.flowEndPresent?'있음':'없음'),
        '작업별 경과 (Step 연결 별도) · '+result.closedSeconds.map(s=>s===null?'?':s+'초').join(', ')
      ].join('\n');
    } catch {if(binding===target) output.textContent='조회 중단 · document';}
    finally {if(binding===target) busy(false);}
  }
  return (doc,url,title)=>{
    const eligible=doc && /^https:\/\/dev\d+\.service-now\.com\//.test(url) && /Floky PDI Mapping (?:A )?\d{4}\b/.test(title);
    const withRefs=/Floky PDI Mapping A \d{4}\b/.test(title);
    if(eligible && target?.doc===doc && target.url===url && target.withRefs===withRefs) return;
    target=null;box.remove();busy(false);request.value='';output.hidden=true;output.textContent='';
    full.textContent=(withRefs?'실험 B':'실험 C')+' · Full 실행 1건 확인';
    if(eligible) {target={doc,url,withRefs};content.before(box);}
  };
}
