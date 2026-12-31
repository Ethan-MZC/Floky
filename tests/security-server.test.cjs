'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {gzipSync, constants} = require('node:zlib');
const build = require('../enterprise/servicenow/build.cjs');
require('../extension/security-model.js');
const sample = require('../enterprise/servicenow/policy.example.json');
const script = new vm.Script(build());
// Model a separate server-side publisher with a mandatory filter. The REST
// entry point does not accept a client-provided filter.
const publisher = new vm.Script(build().replace('hierarchy(flow, policy.actions)',
  'hierarchy(flow, policy.actions, allowChild)'));
const flow = '1'.repeat(32), account = '2'.repeat(32);
const user = 'x_floky.security_user', reviewer = 'x_floky.security_reviewer';
const action = 'sys_hub_action_instance_v2', logic = 'sys_hub_flow_logic_instance_v2';
const snapshots = 'sys_hub_action_type_snapshot';
const compounds = 'sys_hub_pill_compound', uuid = 'deadbeef-aaaa-4bcd-8333-bbbbbbbbbbbb';
const compoundToken = id => '{{fd_transform:' + id + '}}';
const call = 'sys_hub_sub_flow_instance_v2', child = '9'.repeat(32);
const trigger = 'sys_hub_trigger_instance_v2', components = 'sys_hub_flow_component';
const gzip = value => gzipSync(JSON.stringify(value)).toString('base64');

function fixture() {
  const branch = {flow, sys_id:'4'.repeat(32), ui_id:'private_branch', order:'1', parent_ui_id:'',
    sys_class_name:logic, logic_definition:'e'.repeat(32), condition:'active=true', values:'[]'};
  const send = {flow, sys_id:'5'.repeat(32), ui_id:'private_request', order:'2', parent_ui_id:branch.ui_id,
    sys_class_name:action, action_type:'6'.repeat(32), action_type_parent:'a'.repeat(32),
    comment:'private_comment', values:gzip({values:[
      {name:'url', value:'https://ship.example.org/private_path'},
      {parameter:{name:'body'}, value:'private_value {{trigger.current.caller_id.email}}'},
      {name:'headers', value:'{{trigger.current.number}}'}
    ]})};
  return {
    path:flow, roles:[user], direct:[], policy:structuredClone(sample),
    tables:{
      sys_hub_flow:[{sys_id:flow, sys_mod_count:'7'}],
      [trigger]:[{flow, trigger_inputs:JSON.stringify([{name:'table_name',value:'incident'}])}],
      [components]:[send,branch], [logic]:[branch], [action]:[send]
    }
  };
}

function appendCall(f, owner=flow, target=child, input='{{trigger.current.caller_id.email}}') {
  const n = f.tables[components].length + 1;
  const row = {flow:owner,sys_class_name:call,sys_id:(900+n).toString(16).padStart(32,'0'),
    order:String(n),parent_ui_id:'',ui_id:'private_call_'+n,sys_mod_count:'1',subflow:target,
    subflow_inputs:gzip({inputs:[{name:'email',value:input}]})};
  (f.tables[call] ??= []).push(row);
  f.tables[components].push(row);
  return row;
}

function appendChild(f, id=child) {
  f.tables.sys_hub_flow.push({sys_id:id,type:'subflow',sys_mod_count:'3'});
  const row = {...f.tables[action][0],flow:id,ui_id:'private_child_step',parent_ui_id:'',order:'1',
    sys_id:(10000+f.tables[components].length).toString(16).padStart(32,'0'),sys_mod_count:'1',
    values:gzip([{name:'url',value:'https://ship.example.org/private_child'},{name:'body',value:'{{subflow.email}}'}])};
  f.tables[action].push(row);
  f.tables[components].push(row);
  return row;
}

function withCompound() {
  const f=fixture();
  f.policy.actions['a'.repeat(32)].values=['ah_body'];
  f.tables[action][0].values=gzip([{name:'url',value:'https://ship.example.org/private_path'},
    {name:'ah_body',value:'<p>'+compoundToken(uuid)+'</p>'+compoundToken(uuid)}]);
  const row={attached_to:flow,ui_id:uuid,sys_id:'f'.repeat(32),sys_mod_count:'1',
    prescription:'{{trigger.current.caller_id.email}}',transform_compositions:'[]',
    extra_info:'',source_ui_id:'',transform_definition_id:'',label:'private_label'};
  f.tables[compounds]=[row,{...row,attached_to:child,prescription:'{{trigger.current.number}}'}];
  return f;
}

// No REST client, live instance, business tables or write operations.
function run(f) {
  const reads = [], fields = [], batches = [], headers = {};
  let status, raw, identities = 0, policies = 0;
  class Secure {
    constructor(table) { this.table = table; reads.push(table); this.filters = []; }
    isValid() { return Object.hasOwn(f.tables, this.table); }
    isValidField(key) { return key !== f.invalid; }
    addQuery(key, value, ids) {
      this.key = key;
      this.value = value;
      this.filters.push([key,value,ids]);
      if (value === 'IN') {
        this.ids = ids.split(',');
        batches.push({table:this.table,key,ids:this.ids});
      }
    }
    setLimit(limit) { this.limit = limit; }
    query() {
      f.onQuery?.(this.table,this.value,this.filters,this.limit);
      if (f.error === this.table) throw Error('private_error ' + this.table);
      this.rows = f.tables[this.table].filter(r => this.filters.every(([key,value,ids]) =>
        value === 'IN' ? ids.split(',').includes(r[key]) : r[key] === value)).slice(0, this.limit);
    }
    next() { this.row = this.rows.shift(); return !!this.row; }
    canRead() { return f.denyRow !== this.table && (!f.denyId || this.row.sys_id !== f.denyId); }
    getElement(key) {
      if (key === f.missingElement) return null;
      return {canRead:() => key !== f.denyField &&
        !(this.row.flow === child && key === f.denyChildField)};
    }
    getValue(key) {
      fields.push(key);
      if (key === 'sys_mod_count' && f.changed && reads.length > 1) return '8';
      return this.row[key] ?? null;
    }
  }
  const gs = {
    isLoggedIn() { return !f.loggedOut; },
    getUserID() { return ++identities > 1 && f.switched ? '8'.repeat(32) : account; },
    getUser() {
      const roles = identities > 1 && f.revoked ? [user] : f.roles;
      return {getRoles:()=>roles, getUserRoles:()=>f.direct,
        hasRole:role => role !== f.inactive && (roles.includes(role) || roles.includes('admin'))};
    },
    getProperty(name) {
      if (name !== 'x_floky.security.policy') throw Error('unexpected property');
      if (++policies > 1 && f.replaced) return '';
      return f.rawPolicy ?? JSON.stringify(f.policy);
    }
  };
  if (f.exact) gs.hasRoleExactly = f.exact;
  const request = {pathParams:{flow:f.path}, queryParams:{role:'reviewer', table:'private_table'}};
  const response = {
    setStatus(v) { status = v; }, setContentType(v) { headers.type = v; },
    setHeader(k, v) { headers[k] = v; },
    getStreamWriter() { return {writeString(value) { raw = value; }}; }
  };
  const program = Object.hasOwn(f,'allowChild') ? publisher : script;
  program.runInNewContext({global:{JSON}, request, response, GlideRecordSecure:Secure, gs,
    allowChild:f.allowChild}, {timeout:2000});
  assert.equal(headers.type, 'application/json');
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(headers['X-Floky-Projection'], status === 200 ? '1' : undefined);
  assert.doesNotMatch(raw,/private_|sys_hub|incident|sys_user|caller_id|ship\.example|@(\w+)|\.email|\{\{|aaaaaaa|999999999|deadbeef|prescription/);
  if (status !== 200) assert.equal(raw, '{}');
  const result = globalThis.flokySecurityModel.parse(JSON.parse(raw),flow);
  assert.equal(!!result,status === 200);
  return {status,result,reads,fields,batches};
}

test('saved Flow projection reads only known metadata and returns an enum-only decision', () => {
  const {status,result,reads,fields} = run(fixture());
  assert.equal(status, 200);
  assert.deepEqual(reads, ['sys_hub_flow', trigger, components, action, logic, 'sys_hub_flow']);
  assert.equal(fields.includes('comment'), false);
  assert.deepEqual(result, {version:1,flow,role:'user',revision:1,
    steps:[{id:0,parent:null,kind:'trigger'}, {id:1,parent:null,kind:'if'}, {id:2,parent:1,kind:'http'}],
    findings:['contact','identifier'].map((category,i)=>({source:0,via:[],sink:2,category,
      channel:'http',destination:'partner',status:i?'allow':'deny',reason:'policy',masked:false})),rules:[]});
});

test('resolve referenced compound pills by exact owner and ID for users and reviewers, without display data', () => {
  for (const roles of [[user],[user,reviewer]]) {
    const f=withCompound(), queries=[];
    f.onQuery=(t,v,filters,limit)=>{if (t===compounds) queries.push({filters,limit});};
    const {result,fields}=run({...f,roles,direct:roles});
    assert.deepEqual(queries,Array(2).fill({filters:[['attached_to',flow,undefined],['ui_id','IN',uuid]],limit:3}));
    assert(!fields.includes('label'));
    assert.equal(result.role,roles.length===1?'user':'reviewer');
    assert.deepEqual(result.findings.map(x=>[x.source,x.sink,x.category,x.status]),[[0,2,'contact','deny']]);
  }
});

test('compound ambiguity, transforms, unreadable metadata and changes cannot certify a field', () => {
  for (const opt of [{denyField:'prescription'}, {denyField:'source_ui_id'}, {denyField:'extra_info'},
    {denyRow:compounds},{error:compounds},{invalid:'attached_to'}, {missingElement:'transform_definition_id'},
    {change:{transform_definition_id:'private'}}, {change:{source_ui_id:'private'}}, {change:{extra_info:'private'}},
    {change:{transform_compositions:''}}, {change:{transform_compositions:'[{}]'}},
    {change:{prescription:'{{trigger.current.number}} extra'}}, {change:{prescription:compoundToken(uuid)}},
    {change:{prescription:''}},{duplicate:true},{change:{attached_to:child}},
    {later:{prescription:'{{trigger.current.number}}'}}, {later:{sys_mod_count:'2'}},
    {later:{transform_compositions:'[{}]'}}, {later:{sys_id:'3'.repeat(32)}}]) {
    const f=withCompound(), row=f.tables[compounds][0];
    Object.assign(row,opt.change);
    if(opt.duplicate) f.tables[compounds].push({...row});
    let attempts=0;
    f.onQuery=t=>{if(t===compounds && ++attempts===2) Object.assign(row,opt.later);};
    const {result,fields}=run({...f,...opt});
    assert(result.findings.length && result.findings.every(d=>d.status==='unknown'),JSON.stringify(opt));
    if(opt.denyField) assert(!fields.includes(opt.denyField));
  }
});

test('compound lookup excludes labels and inactive script strings, isolates subflows and bounds unique tokens', () => {
  const f=withCompound();
  f.tables[action][0].values=gzip([{name:'ah_body',value:'plain',label:compoundToken(uuid),
    displayValue:compoundToken(uuid),script:compoundToken(uuid),scriptActive:false}]);
  assert(!run(f).reads.includes(compounds));
  const nested=withCompound();
  appendCall(nested,flow,child,'{{trigger.current.number}}');
  const inner=appendChild(nested);
  inner.values=nested.tables[action][0].values;
  nested.tables[compounds][1].prescription='{{subflow.email}}';
  assert.deepEqual(run(nested).result.findings.map(x=>[x.sink,x.status]),[[2,'deny'],[4,'allow']]);
  const tokens=Array.from({length:150},(_,i)=>compoundToken(i.toString(16).padStart(8,'0')+uuid.slice(8)));
  f.tables[action][0].values=gzip([{name:'ah_body',value:tokens.join('')}]);
  const {batches,result}=run(f);
  assert.deepEqual(batches.map(b=>b.ids.length),[32,32,32,32]);
  assert(result.findings.length && result.findings.every(d=>d.status==='unknown'));
});

test('an explicit snapshot rule takes priority, other snapshots resolve only through readable IDs', () => {
  const f = fixture(), step = f.tables[action][0];
  f.tables[snapshots] = [{sys_id:step.action_type, parent_action:step.action_type_parent}];
  step.action_type_parent = '';
  assert.deepEqual(run(f).result,run(fixture()).result);
  for (const restriction of [{denyRow:snapshots}, {denyField:'parent_action'}, {error:snapshots},
    {invalid:'parent_action'}]) {
    const {result,fields} = run({...f,...restriction});
    assert.equal(result.steps[2].kind,'action');
    assert.deepEqual(result.findings.map(x=>x.status),['unknown']);
    assert(!fields.includes('parent_action'));
  }
  f.tables[snapshots].push({...f.tables[snapshots][0]});
  assert.equal(run(f).result.findings[0].status,'unknown');
  f.policy.actions[step.action_type] = {kind:'script'};
  const direct = run(f);
  assert.equal(direct.result.steps[2].kind,'script');
  assert(!direct.reads.includes(snapshots));
  step.action_type_parent = 'a'.repeat(32);
  assert.equal(run(f).result.steps[2].kind,'http');
});

test('snapshot metadata requests deduplicate and bound each sys_id batch at 50', () => {
  const f = fixture();
  f.tables[snapshots] = [];
  const actions = Array.from({length:52}, (_,i)=>{
    const key = String(i%51).padStart(32,'0');
    if (i < 51) f.tables[snapshots].push({sys_id:key,parent_action:'a'.repeat(32)});
    return {...f.tables[action][0],sys_id:(1000+i).toString(16).padStart(32,'0'),order:String(i+2),
      ui_id:'private_'+i, action_type:key,action_type_parent:''};
  });
  f.tables[action] = actions;
  f.tables[components] = [...actions,...f.tables[logic]];
  const {batches,result} = run(f);
  assert.deepEqual(batches.map(b=>[b.table,b.key,b.ids.length]),[[snapshots,'sys_id',50],[snapshots,'sys_id',1]]);
  assert.equal(result.steps.filter(s=>s.kind==='http').length, 52);
});

test('subflow input bindings stay local to each invocation and trace through a second call', () => {
  const f=fixture(), grandchild='8'.repeat(32);
  appendCall(f);appendChild(f);
  appendCall(f,child,grandchild,'{{subflow.email}}');
  appendChild(f,grandchild);
  appendCall(f,flow,child,'{{trigger.current.number}}');
  const {result,reads}=run(f);
  assert.deepEqual(result.steps.slice(3).map(s=>[s.kind,s.parent]),[
    ['subflow',null],['http',3],['subflow',3],['http',5],
    ['subflow',null],['http',7],['subflow',7],['http',9]
  ]);
  assert.deepEqual(result.findings.slice(2).map(o=>[o.source,o.via,o.sink,o.status]),
    [[0,[3],4,'deny'],[0,[3,5],6,'deny'],[0,[7],8,'allow'],[0,[7,9],10,'allow']]);
  assert(!reads.some(k=>['incident','sys_user'].includes(k)));
});

test('a publisher selects each reachable child explicitly before any child query', () => {
  const f = fixture(), excluded = '7'.repeat(32), grandchild = '8'.repeat(32);
  appendCall(f,flow,excluded); appendChild(f,excluded);
  appendCall(f); appendChild(f); appendCall(f,child,grandchild,'{{subflow.email}}'); appendChild(f,grandchild);
  const inspected = [], queries = [];
  f.allowChild = id => { inspected.push(id); return id === child; };
  f.onQuery = (table,id) => queries.push(id);
  const {result} = run(f);
  assert(!queries.includes(excluded) && !queries.includes(grandchild));
  assert.deepEqual(inspected,[excluded,child,grandchild,child]);
  assert.deepEqual(result.steps.map(x=>x.kind),['trigger','if','http','subflow','subflow','http','subflow']);
  assert.deepEqual(result.findings.filter(x=>x.status==='unknown').map(x=>x.sink),[3,6]);
  assert(result.findings.some(x=>x.sink===5 && x.source===0 && x.status==='deny'));
});

test('child approval never replaces source ACLs or permits missing, failed or revoked decisions', () => {
  const f=fixture(); appendCall(f); appendChild(f);
  const baseline=run(f);
  assert.deepEqual(run({...f,allowChild:()=>true}).result, baseline.result);
  for (const allowChild of [null,undefined,()=>false,()=>1,()=>{throw Error('private_reason');}]) {
    const r=run({...f,allowChild});
    assert.equal(r.reads.filter(t=>t==='sys_hub_flow').length,2); // root only
    assert.deepEqual(r.result.findings.map(x=>x.status),['deny','allow','unknown']);
  }
  let allowed=true;
  for (const opts of [{denyId:child,allowChild:()=>true}, {allowChild:()=>{const ok=allowed;allowed=false;return ok;}}]) {
    const {result}=run({...f,...opts});
    assert.equal(result.steps.length,4);
    assert.equal(result.findings.at(-1).status,'unknown');
  }
});

test('published subflow reads the referenced snapshot and requires its own and the original flow ACL', () => {
  const f=fixture(), parent='8'.repeat(32);
  appendCall(f);appendChild(f);
  const snap = f.tables.sys_hub_flow.pop();
  f.tables.sys_hub_flow_snapshot=[{...snap,parent_flow:parent}];
  appendChild(f,parent).values='[]';
  assert(run(f).result.findings.some(o=>o.sink===4 && o.status==='deny'));
  for (const denyId of [child,parent]) {
    const {result}=run({...f,denyId});
    assert.equal(result.steps.length,4);
    assert.equal(result.findings.at(-1).status,'unknown');
  }
  f.tables[action]=f.tables[action].filter(row=>row.flow!==child);
  assert.equal(run(f).result.steps.length,4);
});

test('missing child permissions, call fields, unsupported structure or recursion preserve the root evidence', () => {
  for (const mutate of [
    f=>{f.denyId=child;}, f=>{f.denyField='subflow';},
    f=>{f.denyChildField='values';}, f=>{f.denyChildField='sys_mod_count';},
    f=>{f.tables.sys_hub_flow[1].type='flow';}, f=>{f.tables[call][0].subflow=flow;},
    f=>{f.tables[trigger].push({flow:child,trigger_inputs:'[]'});},
    f=>{f.tables[action][1].parent_ui_id='private_orphan';},
    f=>{f.tables[action][1].sys_class_name='private_legacy';}
  ]) {
    const f=fixture();appendCall(f);appendChild(f);mutate(f);
    const {result}=run(f);
    assert.equal(result.steps.length,4,String(mutate));
    assert.deepEqual(result.findings.map(x=>x.status),['deny','allow','unknown']);
  }
  const f=fixture();appendCall(f);appendChild(f);appendCall(f,child,child);
  assert.equal(run(f).result.findings.at(-1).status,'unknown');
});

test('an unreadable binding cannot prevent inspection of an independently authorized child source', () => {
  for (const deny of [true,false]) {
    const f=fixture(), invocation=appendCall(f), inside=appendChild(f);
    if (deny) f.denyField='subflow_inputs';
    else invocation.subflow_inputs='malformed';
    const lookup={...inside,order:'2',ui_id:'private_lookup',sys_id:'b'.repeat(32),
      action_type_parent:'b'.repeat(32),values:gzip([{name:'table',value:'sys_user'}])};
    const log={...inside,order:'3',ui_id:'private_log',sys_id:'c'.repeat(32),
      action_type_parent:'d'.repeat(32),values:gzip([{name:'message',value:'{{private_lookup.record.email}}'}])};
    f.tables[components].push(lookup,log);
    f.tables[action].push(lookup,log);
    const {result,fields}=run(f);
    if (deny) assert(!fields.includes('subflow_inputs'));
    assert(result.findings.some(x=>x.sink===3 && x.status==='unknown'));
    assert(result.findings.some(x=>x.sink===4 && x.status==='unknown'));
    assert(result.findings.some(x=>x.source===5 && x.sink===6 && x.status==='deny'));
  }
});

test('child revisions and per-row ordering are rechecked without accepting stale paths', () => {
  for (const key of ['sys_mod_count','order','parent_ui_id','flow']) {
    const f=fixture();appendCall(f);const row=appendChild(f);let passes=0;
    f.onQuery=(table,id)=>{ if(table===action && id===child && ++passes===2) row[key]='7'; };
    const {result}=run(f);
    assert.equal(result.steps.length,4);
    assert.equal(result.findings.at(-1).status,'unknown');
  }
  const f=fixture();appendCall(f);appendChild(f);
  let checks=0;
  f.onQuery=(table,id)=>{ if(table==='sys_hub_flow' && id===child && ++checks===2)
    f.tables.sys_hub_flow[1].sys_mod_count='9'; };
  assert.equal(run(f).result.findings.at(-1).status,'unknown');
  checks=0;
  f.onQuery=(table,id)=>{ if(table===call && id===flow && ++checks===2) f.tables[call][0].order='8'; };
  assert.equal(run(f).status,409);
});

test('the shared depth, total calls and step limits never truncate an expanded child silently', () => {
  let f=fixture();appendChild(f);
  for(let i=0;i<13;i++) appendCall(f);
  let result=run(f).result;
  assert.equal(result.steps.filter(s=>s.kind==='http').length,13);
  assert.equal(result.findings.at(-1).status,'unknown');
  f=fixture();let from=flow;
  for(let i=0;i<4;i++){
    const to=String(9-i).repeat(32);
    appendCall(f,from,to,from===flow?'{{trigger.current.number}}':'{{subflow.email}}');
    appendChild(f,to);
    from=to;
  }
  result=run(f).result;
  assert.equal(result.steps.filter(s=>s.kind==='http').length,4);
  assert.equal(result.findings.at(-1).status,'unknown');
  f=fixture();appendCall(f);const first=appendChild(f);
  for(let i=2;i<=497;i++){
    const row={...first,order:String(i),ui_id:'private_step_'+i,sys_id:(30000+i).toString(16).padStart(32,'0')};
    f.tables[action].push(row);f.tables[components].push(row);
  }
  result=run(f).result;
  assert.equal(result.steps.length,4);
  assert.equal(result.findings.at(-1).status,'unknown');
});

test('trigger scripts, dynamic fields and hidden logic conditions preserve separate known paths', () => {
  const table = {name:'table',value:'incident'};
  for (const metadata of [{scriptActive:'true',script:'private_script'}, {transform:'private_mapping'},
    {value:'private_query^javascript:private_script()'}, {variable:'private_variable'}, {value:{dynamic:'private'}}]) {
    const f = fixture();
    f.tables[trigger][0].trigger_inputs = gzip([table,{name:'filter',value:'',...metadata}]);
    const findings = run(f).result.findings;
    assert(findings.some(x=>x.sink===0 && x.reason==='opaque' && x.status==='unknown'));
    assert(findings.some(x=>x.sink===2 && x.status==='deny'));
  }
  const f = fixture();
  f.tables[trigger][0].trigger_inputs = gzip([table,{name:'filter',value:'active=true',scriptActive:false,script:'private_inactive'}]);
  f.tables[logic][0].condition = '{{trigger.current.priority}}=1';
  assert(!run(f).result.findings.some(x=>x.reason==='opaque'));
  f.tables[logic][0].condition = 'javascript:private_script()';
  for (const opt of [{},{denyField:'condition'},{invalid:'condition'}]) {
    const {fields,result} = run({...f,...opt});
    if (opt.denyField || opt.invalid) assert(!fields.includes('condition'));
    assert(result.findings.some(x=>x.sink===1 && x.reason==='opaque' && x.status==='unknown'));
    assert(result.findings.some(x=>x.sink===2 && x.status==='deny'));
  }
});

test('a column-only compound guard is local, double checked and does not become a payload',()=>{
  require('../extension/review-schema.js');
  const f=fixture(), row=f.tables[logic][0];
  row.logic_definition=globalThis.flokyReviewSchema.logic.IF;
  row.condition=compoundToken(uuid)+'ISNOTEMPTY^EQ';
  f.tables[compounds]=withCompound().tables[compounds];
  const clean=run(f);
  assert.equal(clean.reads.filter(t=>t===compounds).length,2);
  assert.deepEqual(clean.result.findings,run(fixture()).result.findings.filter(x=>x.sink===2));
  const denied=run({...f,denyField:'condition'});
  assert.ok(!denied.reads.includes(compounds));
  assert.ok(denied.result.findings.some(x=>x.sink===1 && x.reason==='opaque'));
  let reads=0;
  f.onQuery=t=>{if(t===compounds && ++reads===2) f.tables[compounds][0].sys_mod_count='2';};
  assert.ok(run(f).result.findings.some(x=>x.sink===1 && x.reason==='opaque'));
});

test('V2 conditions allow a missing column, never a denied, conflicting or unreadable guard', () => {
  require('../extension/review-schema.js');
  const f=fixture(), row=f.tables[logic][0];
  const condition='{{trigger.current.priority}}=1^ORactive=true^EQ';
  const label={name:'condition_name',value:'private_label {{private_display.input}}'};
  const input={name:'condition',value:condition};
  const checked = options => {
    const {result}=run({...f,...options});
    assert(result.findings.some(x=>x.sink===2 && x.status==='deny'));
    return result.findings.filter(x=>x.sink===1);
  };
  for (const key of ['IF','ELSEIF']) {
    row.logic_definition=globalThis.flokyReviewSchema.logic[key];
    row.condition='';
    row.values=gzip({inputs:[label,input]});
    assert.deepEqual(checked({invalid:'condition'}),[]);
    assert.deepEqual(checked({}),[]);
    assert.deepEqual(checked({denyField:'condition'}).map(x=>x.reason),['opaque']);
    row.condition='active=false';
    assert.deepEqual(checked({}).map(x=>x.reason),['opaque']);
    row.condition=condition;
    assert.deepEqual(checked({}),[]);
    for(const pack of [
      {inputs:[label]},{inputs:[input,input]},{inputs:[{...input,value:'{{private_request.field}}=1'}]},
      {inputs:[{...input,value:'{{trigger.current.priority}}=javascript:private_script()'}]},
      {inputs:[{...input,transform:'private_transform'}]},{inputs:[input],values:[]},
      {inputs:[input],anotherInput:[input]},{inputs:[{...input,value:'active=true^'}]},
      {inputs:[{...input,value:'{{trigger.current.priority}}=1^'.repeat(17)+'active=true'}]}
    ]){
      row.values=gzip(pack);
      assert(checked({invalid:'condition'}).some(x=>x.status==='unknown'));
    }
  }
});

test('direct reviewer assignment is required in addition to the active base role', () => {
  const f = fixture();
  assert.deepEqual(run({...f,loggedOut:true}).reads, []);
  f.roles = ['admin'];
  assert.deepEqual(run(f).reads, []);
  f.roles = [user,'admin',reviewer + '_old'];
  assert.equal(run(f).result.role, 'user');
  f.roles.push(reviewer);
  assert.deepEqual(run(f).result.rules, []);
  f.direct = [reviewer];
  assert.deepEqual(run(f).result.rules, sample.rules);
  f.inactive = reviewer;
  assert.equal(run(f).result.role, 'user');
  f.inactive = undefined;
  f.exact = () => false;
  assert.equal(run(f).result.role, 'user');
  f.inactive = user;
  assert.equal(run(f).status, 403);
});

test('revoked reviewer, changed actor, hidden Flow or field fail closed without partial results', () => {
  for (const settings of [{revoked:true}, {switched:true}, {denyRow:'sys_hub_flow'},
    {denyRow:action}, {denyField:'sys_id'}, {denyField:'values'}, {denyField:'trigger_inputs'}]) {
    const f = Object.assign(fixture(),settings,{roles:[user,reviewer],direct:[reviewer]});
    const r = run(f);
    assert.equal(r.status, 403);
    if (settings.denyRow === 'sys_hub_flow') assert.deepEqual(r.reads,['sys_hub_flow']);
    if (settings.denyField) assert(!r.fields.includes(settings.denyField));
  }
  const f = fixture();
  f.tables[action] = [];
  assert.equal(run(f).status, 403);
  f.tables.sys_hub_flow = [];
  assert.deepEqual(run(f).reads,['sys_hub_flow']);
});

test('a Studio-visible Flow with ACL-hidden components stops before detailed reads for both roles', () => {
  for (const roles of [[user], [user, reviewer]]) {
    for (const mode of ['filtered', 'row', 'field']) {
      const f = Object.assign(fixture(), {roles, direct:roles});
      if (mode === 'filtered') f.tables[components] = [];
      if (mode === 'row') f.denyRow = components;
      if (mode === 'field') f.denyField = 'sys_class_name';
      const r = run(f);
      assert.equal(r.status, 403);
      assert.equal(r.result, null);
      assert.deepEqual(r.reads, ['sys_hub_flow', trigger, components]);
    }
  }
});

test('a readable empty top-level parent is valid, a missing or unreadable element is not', () => {
  const f = fixture();
  f.tables[logic][0].parent_ui_id = null;
  assert.equal(run(f).status, 200);
  for (const key of ['missingElement', 'denyField']) {
    const r = run({...f, [key]:'parent_ui_id'});
    assert.equal(r.status, 403);
    assert(!r.fields.includes('parent_ui_id'));
  }
});

test('structural mismatch, unsupported metadata, invalid policy and platform exceptions never return source data', () => {
  for (const [mutate, status] of [
    [f=>{f.path='private_flow';},400], [f=>{f.changed=true;},409], [f=>{f.replaced=true;},409],
    [f=>{f.rawPolicy='private_error';},503], [f=>{f.rawPolicy=' '.repeat(64001);},503],
    [f=>{f.policy.rules.push(f.policy.rules[0]);},503], [f=>{f.error=action;},503],
    [f=>{f.invalid='flow';},422], [f=>{f.tables[action][0].order='1';},422],
    [f=>{f.tables[components][0].sys_class_name='private_table';},422],
    [f=>{f.tables[action][0].parent_ui_id='private_orphan';},422],
    [f=>{f.tables[action][0].ui_id='private_branch';},422],
    [f=>{f.tables[trigger]=[];},403], [f=>{f.tables[components]=[];},403]
  ]) {
    const f = fixture();
    mutate(f);
    const r = run(f);
    assert.equal(r.status,status,String(mutate));
    assert(!r.reads.includes('private_table'));
    if (status === 400) assert.deepEqual(r.reads,[]);
  }
});

test('unreadable, scripted, or unrecognized inputs yield unknowns without a source value', () => {
  for (const raw of [null, '{', '[null]', 'x'.repeat(131073), '{}', '[]', gzip({inputs:[
    {name:'body',scriptActive:true,script:'private_script',value:'{{trigger.current.number}}'}
  ]})]) {
    const f = fixture();
    f.tables[action][0].values = raw;
    const r = run(f);
    assert.equal(r.status,200);
    assert(r.result.findings.length && r.result.findings.every(x=>x.status==='unknown'));
  }
  const f = fixture();
  f.tables[trigger][0].trigger_inputs = gzip([{name:'table',value:'incident',scriptActive:true}]);
  assert(run(f).result.findings.every(x=>x.status==='unknown'));
});

const decode = vm.runInNewContext(fs.readFileSync(require.resolve('../enterprise/servicenow/inputs.js'), 'utf8') +
  '\nreadFlokyInputs');
test('ES5 input reader matches plain, Base64 and single-member UTF-8 GZIP across deflate block types', () => {
  const rows = [{name:'message',value:'합성 입력 😺 '.repeat(200) + '열'.repeat(2800)}];
  const json = JSON.stringify({inputs:rows});
  const formats = [json,Buffer.from(json).toString('base64'),
    gzipSync('\ufeff'+json).toString('base64').match(/.{1,76}/g).join('\r\n')];
  for (const options of [{level:0},{level:6,strategy:constants.Z_FIXED},{level:9},{strategy:constants.Z_HUFFMAN_ONLY}]) {
    formats.push(gzipSync(json, options).toString('base64'));
  }
  for (const raw of formats) assert.deepEqual(structuredClone(decode(raw,{left:1048576})),rows);
});

test('input reader rejects corrupt, truncated, oversized or concatenated streams within the same request budget', () => {
  const src = gzipSync('[{"name":"x","value":"input"}]');
  const broken = [src.subarray(0,14),Buffer.concat([src,src]),gzipSync('['+' '.repeat(131072)+']')];
  for (const i of [2,3,10,src.length-8,src.length-4]) {
    const copy = Buffer.from(src);copy[i] ^= 1;broken.push(copy);
  }
  for (const input of broken) assert.equal(decode(input.toString('base64'),{left:1048576}),null);
  const text = src.toString('base64'), budget = {left:text.length + 32};
  assert(decode(text,budget));
  assert.equal(decode(text,budget),null);
});

test('install script inserts the reviewed functions and restricts scope to a literal', () => {
  assert.match(build('x_company_floky'), /var scope = 'x_company_floky'/);
  assert.doesNotMatch(build(), /\/\* INSERT/);
  assert.throws(()=>build('x_invalid!'));
});
