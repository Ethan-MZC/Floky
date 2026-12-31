const {test}=require('node:test');
const assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({executed:false},{codeGeneration:{strings:false,wasm:false}});
const analyze=vm.runInContext(require('../enterprise/servicenow/server-source.cjs')('analyzer.js')+
  '\nanalyzeFlokySecurity',context);
const wire=vm.runInNewContext(fs.readFileSync(require.resolve('../extension/security-model.js'),'utf8')+
  '\nglobalThis.flokySecurityModel');
const decode=vm.runInContext(fs.readFileSync(require.resolve('../enterprise/servicenow/inputs.js'),'utf8')+
  '\nreadFlokyInputs',context);
const saved=items=>decode(gzipSync(JSON.stringify(items)).toString('base64'),{left:1048576});

const id=n=>n.toString(16).padStart(32,'0');
const models={
  lookup:{kind:'lookup',table:'table',output:'Record'},
  http:{kind:'http',targets:['url'],values:['body','headers']},
  email:{kind:'email',targets:['ah_to','cc','bcc'],values:['subject','body']},
  log:{kind:'log',values:['log_message']},
  mask:{kind:'transform',snapshot:id(42),masked:true,values:['in'],output:'out'},
  join:{kind:'transform',values:['values','extra'],output:'combined'},
  write:{kind:'write',values:['values']},
  script:{kind:'script'},if:{kind:'if'},else:{kind:'else'}
};
const definition=key=>id(Object.keys(models).indexOf(key)+1);
const rule=(category,channel,destination,masked,decision)=>({category,channel,destination,masked,decision});
function policy() {
  return {
    revision:12,actions:structuredClone(Object.fromEntries(Object.entries(models).map(([k,v])=>[definition(k),v]))),
    fields:{'incident.caller_id.email':'contact','incident.number':'identifier','incident.u_key':'credential',
      'sys_user.email':'contact','sys_user.u_tax':'financial','incident.notes':'free_text'},
    hosts:{'staff.example':'internal','partner.example':'partner'},
    rules:[rule('contact','http','partner',true,'allow'),rule('contact','http','partner',false,'deny'),
      rule('identifier','http','partner',false,'allow'),rule('contact','email','internal',false,'allow')]
  };
}
const step=(kind,values={},extra={})=>({
  type:['if','else'].includes(kind)?'logic':'action',definition:definition(kind),snapshot:id(42),parent:'',
  inputs:Object.entries(values).map(([name,value])=>({name,value})),...extra
});
const flow=(...steps)=>({flow:id(1111),trigger:{table:'incident'},
  steps:steps.map((item,index)=>({id:'step_'+(index+1),order:index+1,...item}))});
function run(snapshot,config=policy(),role='user') {
  const result=structuredClone(analyze(snapshot,config,role));
  assert.equal(wire.valid(result,snapshot.flow),true,'browser rejected server projection');
  return result;
}
const phone='{{trigger.current.caller_id.email}}',number='{{Created_1.current.number}}';
const post=(body,url='https://partner.example/v1')=>step('http',{body,url});
const log=log_message=>step('log',{log_message});
const tags=answer=>answer.findings.map(f=>[f.source,f.sink,f.category,f.status,f.reason]);
const child=(n,...steps)=>({...flow(...steps),flow:id(n),trigger:{table:null}});
const call=(document,values={},extra={})=>step('invoke',values,{
  type:'subflow',definition:'',snapshot:'',child:document,target:document?.flow,...extra
});
const pillId='12345678-1234-4abc-8def-123456789abc';
const token='{{fd_transform:'+pillId+'}}';

test('mail bindings preserve fields and input slots without splitting the policy verdict',()=>{
  const config=policy();
  config.fields['incident.assigned_to.email']='contact';
  const assignee='{{trigger.current.assigned_to.email}}';
  const send=(body,subject)=>step('email',{ah_to:'test@partner.example',subject,body});
  const read=(...steps)=>{
    const f=flow(...steps), result=structuredClone(analyze(f,config,'user',true));
    assert.equal(wire.valid(result,f.flow),true);
    assert.doesNotMatch(JSON.stringify(result),/caller_id|assigned_to|@partner|incident|private_|ah_body|\.email/i);
    return result.findings.filter(v=>v.channel==='email'&&v.status==='deny');
  };
  const rows=read(send('private_text '+assignee+' '+phone+' '+phone,phone));
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].bindings,[[1,1],[1,2],[2,1]]);
  const nested=read(call(child(200,send('{{subflow.arg}}',''),send('','{{subflow.arg}}')),{arg:phone}));
  assert.deepEqual(nested.map(f=>[f.via,f.sink,f.bindings]),[[[1],2,[[1,1]]],[[1],3,[[1,2]]]]);
  const lookup=step('lookup',{table:'sys_user'});
  assert.deepEqual(read(lookup,send('{{step_1.Record.email}}',''))[0].bindings,[[4,1]]);
  config.fields['incident.private_field.email']='contact';
  for(const value of [phone+' {{trigger.current.private_field.email}}','{{trigger.current.private_field.email}} '+phone]){
    assert.equal(read(send(value,''))[0].bindings,undefined);
  }
  assert.equal(read(step('email',{ah_to:phone,body:'private_text'})).length,0);
  const mixed=read(step('email',{ah_to:'test@partner.example',cc:phone,body:assignee}));
  assert.deepEqual(mixed[0].bindings,[[1,4],[2,1]]);
});

test('SDK email ports keep a dynamic recipient distinct from a known contact in the body',()=>{
  const config=policy();
  config.actions[definition('email')]={kind:'email',targets:['ah_to','ah_cc','ah_bcc'],
    values:['ah_subject','ah_body']};
  const recipient=saved([{name:'ah_to',parameter:{type:'string'},scriptActive:false,
    value:phone,displayValue:'recipient@staff.example'}]);
  const body=saved([{name:'ah_to',value:'recipient@partner.example'},
    {name:'ah_body',parameter:{type:'html'},value:'<p>{{subflow.contact}}</p>',scriptActive:false}]);
  const inputs=saved([{name:'contact',parameter:{type:'string'},value:phone,displayValue:'label_only'}]);
  const data=flow(step('email',{}, {inputs:recipient}),
    call(child(200,step('email',{}, {inputs:body})),{}, {inputs}));
  const result=run(data,config,'reviewer');
  assert.deepEqual(result.findings.map(f=>[f.source,f.via,f.sink,f.category,f.destination,f.status]),[
    [0,[],1,'contact','unknown','unknown'],[0,[2],3,'contact','partner','deny']]);
  assert.doesNotMatch(JSON.stringify(result),/caller_id|recipient@|partner\.example|label_only|subflow\.contact/);
});

test('a repeated compound pill in saved email HTML resolves once without exposing the HTML or prescription',()=>{
  const config=policy();
  config.actions[definition('email')]={kind:'email',targets:['ah_to'],values:['ah_body']};
  const html='<span class="data_parent_pill" data-pillvalue="'+token+'"><span data-pillvalue="'+
    token+'">private_caption</span></span>';
  const inputs=saved([{name:'ah_to',value:'staff@partner.example'},
    {name:'ah_body',parameter:{type:'html'},value:html,displayValue:number}]);
  const data=flow(step('email',{}, {inputs}));
  data.pills=[{id:pillId,prescription:phone}];
  for(const role of ['user','reviewer']){
    const result=run(data,config,role);
    assert.deepEqual(tags(result),[[0,1,'contact','deny','unapproved']]);
    assert.equal(result.findings[0].destination,'partner');
    assert.ok(!JSON.stringify(result).includes(pillId));
    assert.doesNotMatch(JSON.stringify(result),/private_caption|caller_id|partner\.example|data-pillvalue|fd_transform/);
  }
});

test('compound pills bind across calls without borrowing a copied Flow’s token or source IDs',()=>{
  const nested=child(301,post(token));
  const root=flow(call(nested,{}, {inputs:saved([{name:'ticket',value:token}])}),log(token));
  root.pills=[{id:pillId,prescription:'{{trigger.current}}'}];
  nested.pills=[{id:pillId,prescription:'{{subflow.ticket.caller_id.email}}'}];
  const result=run(root);
  assert.deepEqual(result.findings.map(f=>[f.source,f.via,f.sink,f.category,f.status]),[
    [0,[1],2,'contact','deny'],[0,[],3,'unknown','unknown']]);
  delete nested.pills;
  assert.deepEqual(tags(run(root))[0],[null,2,'unknown','unknown','unsupported']);
  nested.pills=[{id:pillId,prescription:'{{subflow.ticket.number}}'}];
  assert.deepEqual(tags(run(root))[0],[0,2,'identifier','allow','policy']);
  delete root.pills;
  assert.ok(run(root).findings.every(f=>f.status==='unknown'));
});

test('missing, ambiguous or transformed compound pills cannot authorize a path',()=>{
  const row={id:pillId,prescription:number};
  const data=flow(post(token));
  for(const rows of [undefined,[],[row,row],[row,{...row,prescription:phone}],
    [{...row,id:pillId.toUpperCase()}],[{...row,transform_compositions:'[{}]'}],
    [{...row,transform_definition_id:'opaque'}],[{...row,prescription:token}],
    [{...row,prescription:number+phone}],[{...row,prescription:'{{trigger.current.number|string}}'}],
    [{...row,prescription:'prefix '+number}],[{...row,prescription:'javascript:executed=true'}],
    [row,...Array(128).fill({})]]){
    data.pills=rows;
    assert.deepEqual(tags(run(data)),[[null,1,'unknown','unknown','unsupported']]);
  }
  const dynamic=flow(post('{'+token+'}'),post('javascript : '+token),post(token+' ${expression}'));
  dynamic.pills=[row];
  assert.ok(run(dynamic).findings.every(f=>f.status==='unknown'));
  assert.equal(context.executed,false);
  const mixed=flow(post(phone+' '+token),post(token.toUpperCase()));
  assert.deepEqual(tags(run(mixed)),[[0,1,'contact','deny','policy'],[null,1,'unknown','unknown','unsupported'],
    [null,2,'unknown','unknown','unsupported']]);
});

test('lookup uses the configured output fields and excludes filter-only pills',()=>{
  const answer=run(flow(step('lookup',{table:'sys_user',conditions:'email='+phone}),
    post(number+' {{step_1.Record.u_tax}} '+number),log('{{step_1.Record.email}}')));
  assert.deepEqual(tags(answer),[[0,2,'identifier','allow','policy'],[1,2,'financial','deny','unapproved'],
    [1,3,'contact','deny','unapproved']]);
  assert.deepEqual(answer.steps.map(s=>s.kind),['trigger','lookup','http','log']);
  assert.equal(answer.findings[2].destination,'internal');
});

test('the same subflow argument reaches three internal query filters without implying egress',()=>{
  const config=policy();
  config.fields['incident.sys_id']='identifier';
  config.actions[definition('lookup')]={kind:'lookup',table:'table',conditions:['conditions']};
  const nested=child(310,...['request','parent','source'].map(column=>step('lookup',{}, {inputs:saved([
    {name:'table',value:'u_fork_record'},
    {name:'conditions',value:column+'={{subflow.fork_request_sys_id}}^active=true^EQ'},
    {name:'sort_column',parameter:{name:'sort_column',type:'field_name'},children:[],scriptActive:false}
  ])})));
  const data=flow(call(nested,{}, {inputs:saved([
    {name:'fork_request_sys_id',value:'{{trigger.current.sys_id}}'}
  ])}));
  for(const role of ['user','reviewer']){
    const result=run(data,config,role);
    assert.deepEqual(result.findings,[2,3,4].map(sink=>({source:0,via:[1],sink,
      category:'identifier',channel:'lookup',destination:'internal',masked:false,status:'review',reason:'input'})));
    assert.ok(result.rules.every(r=>r.channel!=='lookup'));
    assert.doesNotMatch(JSON.stringify(result),/fork_request|sys_id|conditions|u_fork_record/);
  }
});

test('opt-in filter evidence is independent of result fields and list outputs remain unknown',()=>{
  const config=policy();
  const model=config.actions[definition('lookup')];
  model.conditions=['conditions'];
  const data=flow(step('lookup',{table:'sys_user',conditions:'email='+phone,other:number}),
    log('{{step_1.Record.u_tax}}'));
  const result=run(data,config);
  assert.deepEqual(tags(result),[[0,1,'contact','review','input'],[1,2,'financial','deny','unapproved']]);
  assert.deepEqual(result.findings[0].via,[]);
  assert.deepEqual(result.findings.map(f=>f.channel),['lookup','log']);
  delete model.output;
  assert.deepEqual(tags(run(data,config)),[[0,1,'contact','review','input'],
    [null,2,'unknown','unknown','reference']]);
});

test('known query credentials are denied, verified masks preserved and uncertain conditions are never proof',()=>{
  const config=policy();
  config.actions[definition('lookup')].conditions=['conditions'];
  const lookup=conditions=>step('lookup',{table:'sys_user',conditions});
  const data=flow(step('mask',{in:phone}),lookup('email={{step_1.out}}'),
    lookup('key={{trigger.current.u_key}}'),lookup('key={{trigger.current.unlisted}}'),
    lookup('email={{subflow.missing}}'),lookup('active=true'),lookup('javascript:executed=true'),
    step('lookup',{table:'{{trigger.current.table}}',conditions:'email='+phone}));
  const result=run(data,config,'reviewer');
  assert.deepEqual(result.findings.filter(f=>f.channel==='lookup').map(f=>[f.sink,f.via,f.masked,f.status,f.reason]),
    [[2,[1],true,'review','input'],[3,[],false,'deny','credential']]);
  assert.ok(result.findings.filter(f=>f.sink>=4).every(f=>f.channel==='unknown' && f.status==='unknown'));
  assert.ok(!result.findings.some(f=>f.sink===6));
  assert.equal(context.executed,false);
});

test('lookup input evidence is opt-in and cannot be turned into a transmission rule',()=>{
  const data=flow(step('lookup',{table:'sys_user',conditions:'email='+phone}));
  assert.deepEqual(run(data).findings,[]);
  for(const conditions of [null,[],['table'],['conditions','conditions'],['bad port']]){
    const config=policy();
    config.actions[definition('lookup')].conditions=conditions;
    assert.throws(()=>run(data,config),/Invalid security/);
  }
  const config=policy();
  delete config.actions[definition('lookup')].output;
  assert.throws(()=>run(data,config),/Invalid security/);
  config.actions[definition('lookup')].conditions=['conditions'];
  config.rules.push(rule('contact','lookup','internal',false,'allow'));
  assert.throws(()=>run(data,config),/Invalid security/);
});

test('a mapped masked path and the original are independent and tenant rules are isolated',()=>{
  const data=flow(step('mask',{in:phone}),step('join',{values:'{{step_1.out}}',extra:phone}),
    post('{{step_2.combined}}'));
  const config=policy();
  const a=run(data,config);
  assert.deepEqual(a.findings.map(f=>[f.source,f.via,f.masked,f.status]),
    [[0,[1,2],true,'allow'],[0,[2],false,'deny']]);
  config.rules[0].decision='deny';
  config.revision++;
  assert.deepEqual(run(data,config).findings.map(f=>f.status),['deny','deny']);
  assert.equal(a.revision,12);
  assert.deepEqual(run(data),a);
  data.steps[0].snapshot=id(43);
  const stale=run(data);
  assert.ok(stale.findings.some(f=>f.reason==='unsupported'));
  assert.ok(!stale.findings.some(f=>f.masked || f.status==='allow'));
});

test('reviewers get typed rules only and both projections omit the source content',()=>{
  const data=flow(step('lookup',{table:'sys_user',conditions:'email='+phone},{id:'private_node'}),
    post('{{private_node.Record.email}} literal_secret','https://partner.example/private_endpoint'));
  const config=policy(),user=run(data,config),reviewer=run(data,config,'reviewer');
  assert.deepEqual(user.rules,[]);
  assert.deepEqual(reviewer.rules,config.rules);
  assert.deepEqual({...reviewer,role:'user',rules:[]},user);
  assert.deepEqual(Object.keys(user).sort(),['findings','flow','revision','role','rules','steps','version']);
  for(const answer of [user,reviewer]){
    assert.doesNotMatch(JSON.stringify(answer),/private_|literal_secret|incident|sys_user|caller_id|partner\.example/);
    assert.deepEqual(Object.keys(answer.findings[0]).sort(),
      ['category','channel','destination','masked','reason','sink','source','status','via']);
    assert.deepEqual(answer.steps[1],{id:1,parent:null,kind:'lookup'});
  }
  assert.throws(()=>run(data,config,'admin'),/Invalid security/);
});

test('split recipients, dynamic targets and exact domains are evaluated separately',()=>{
  const data=flow(step('email',{ah_to:'alice@STAFF.example; bob@outside.example',
    cc:'charlie@partner.example',bcc:'{{trigger.current.caller_id.email}}',subject:phone}),
    post(number,'https://partner.example.outside.example/path'),
    post(number,'https://partner.example@other.example'),
    post(phone,'{{trigger.current.endpoint}}'));
  const result=run(data);
  assert.deepEqual(result.findings.filter(f=>f.sink===1).map(f=>[f.destination,f.status]),
    [['internal','allow'],['external','deny'],['partner','deny'],['unknown','unknown']]);
  assert.deepEqual(result.findings.filter(f=>f.sink===2 || f.sink===3).map(f=>f.destination),
    ['external','unknown']);
  assert.ok(result.findings.some(f=>f.sink===4 && f.category==='contact' && f.reason==='dynamic'));
  assert.ok(result.findings.every(f=>f.sink!==4 || f.status==='unknown'));
});

test('URL path, headers and direct field mappings are values, credentials cannot be exempted',()=>{
  const data=flow(step('http',{url:'https://partner.example/?key='+phone,headers:'{{trigger.current.u_key}}'}),
    step('write',{values:'u_contact='+phone+'^EQ'}),log('{{trigger.current.notes}}'));
  assert.deepEqual(tags(run(data)),[[0,1,'contact','deny','policy'],[0,1,'credential','deny','credential'],
    [0,2,'contact','deny','unapproved'],[0,3,'free_text','review','unapproved']]);
  const config=policy();
  config.rules.push(rule('credential','http','partner',false,'allow'));
  assert.throws(()=>run(data,config),/Invalid security/);
  const protectedLog=log('canary');
  protectedLog.inputs[0].parameter={name:'log_message',sensitive:true};
  assert.deepEqual(tags(run(flow(protectedLog))),[[null,1,'credential','deny','credential']]);
});

test('typed secret inputs override a matching allow rule and never expose protected target content',()=>{
  const data=flow(post(number),post(number));
  data.steps[0].inputs[0].parameter={type:'password2'};
  data.steps[1].inputs[1].type='securestring';
  const result=run(data);
  assert.deepEqual(result.findings.map(f=>[f.category,f.destination,f.status]),[
    ['credential','partner','deny'],['identifier','unknown','unknown'],['credential','unknown','deny']
  ]);
  assert.doesNotMatch(JSON.stringify(result),/partner\.example|password2|securestring/);
});

test('HTTP credentials and query strings stay separate from the hostname and payload',()=>{
  const out=run(flow(post(number,'https://partner.example/v1?token=FIXTURE_ONLY'),
    post(number,'https://user:FIXTURE_ONLY@other.example'),
    post(number,'https://partner.example/cases/qa@example.invalid')));
  assert.deepEqual(out.findings.filter(x=>x.reason==='dlp').map(x=>[x.category,x.destination,x.status]),
    [['credential','partner','deny'],['credential','unknown','deny'],['contact','partner','deny']]);
  assert.doesNotMatch(JSON.stringify(out),/FIXTURE_ONLY|@|token=|\.invalid/);
});

test('unknown or ambiguous inputs cannot silently disappear beside an approved mapping',()=>{
  const withLiteral=flow(step('http',{url:'https://partner.example',body:number,headers:'private_literal'}));
  const projected=run(withLiteral);
  assert.deepEqual(tags(projected),[[0,1,'identifier','allow','policy'],[null,1,'unknown','unknown','literal']]);
  assert.doesNotMatch(JSON.stringify(projected),/private_literal/);
  const data=flow(post(number),post(number),post(number),post(number));
  data.steps[0].inputs.push({name:'unmapped',value:phone});
  data.steps[1].inputs.push({name:'url',value:'https://other.example'});
  data.steps[2].inputs.push({name:'headers',scriptActive:true,script:'executed=true',value:number});
  data.steps[3].inputs.push({name:'headers',parameter:{name:'different'},value:phone});
  const result=run(data);
  for(const id of [1,2,3,4]) assert.ok(result.findings.some(f=>f.sink===id && f.status==='unknown'));
  assert.equal(context.executed,false);
});

test('scripts, unavailable values, nested transforms and unknown actions stay visible without execution',()=>{
  const active=log(phone);
  active.inputs[0].scriptActive='true';
  active.inputs[0].script='executed = true';
  const nested=log(phone);
  nested.inputs[0].transform={type:'mask'};
  const data=flow(active,step('script'),step('http',{}, {inputs:null}),
    step('custom',{secret:'canary'}),step('custom',{}, {type:'subflow'}),
    nested,log('javascript:executed = true'),log({text:phone}),log('literal'),log('{{broken'));
  const result=run(data);
  assert.equal(context.executed,false);
  assert.deepEqual(result.findings.map(f=>f.reason),
    ['opaque','opaque','partial','unmapped','unsupported','unsupported','opaque','unsupported','literal','unsupported']);
  assert.ok(result.findings.every(f=>f.status==='unknown'));
  assert.doesNotMatch(JSON.stringify(result),/canary|executed/);
});

test('opaque trigger and logic conditions remain separate from the values sent by child steps',()=>{
  const data=flow(step('if',{condition:phone},{opaque:true}),
    {...post(number),parent:'step_1'},{...log(phone),parent:'step_1'});
  data.trigger.opaque=true;
  const answer=run(data);
  assert.deepEqual(tags(answer),[[null,0,'unknown','unknown','opaque'],[null,1,'unknown','unknown','opaque'],
    [0,2,'identifier','allow','policy'],[0,3,'contact','deny','unapproved']]);
  assert.ok(answer.findings.slice(0,2).every(row=>row.channel==='unknown' && row.destination==='unknown'));
  assert.deepEqual(run(data,policy(),'reviewer').findings,answer.findings);
  data.trigger.opaque=false;
  data.steps[0].opaque=false;
  assert.deepEqual(run(data).findings,answer.findings.slice(2));
  for(const item of [data.trigger,data.steps[0]]){
    item.opaque='false';
    assert.throws(()=>run(data),/Invalid security/);
    item.opaque=false;
  }
});

test('ignore labels and inactive scripts, keep metadata input names and unknown fields distinct',()=>{
  const data=flow(log('unused'),post('{{trigger.current.u_missing}}'),post('{{step_4.Record.email}}'),
    step('lookup',{table:'{{trigger.current.table}}'}),log('{{step_4.Record.email}}'));
  data.steps[0].inputs=[{parameter:{name:'log_message',label:phone},value:number,displayValue:phone,
    scriptActive:false,script:phone}];
  const result=run(data);
  assert.deepEqual(tags(result),[[0,1,'identifier','deny','unapproved'],[0,2,'unknown','unknown','unclassified'],
    [null,3,'unknown','unknown','reference'],[null,4,'unknown','unknown','dynamic'],
    [null,5,'unknown','unknown','reference']]);
  data.trigger.table=null;
  assert.ok(run(data).findings.every(f=>f.status==='unknown'));
});

test('only earlier outputs from the current branch or an ancestor are reachable',()=>{
  const data=flow(step('if'),step('lookup',{table:'sys_user'},{parent:'step_1'}),
    {...post('{{step_2.Record.email}}'),parent:'step_1'},
    step('else'),{...post('{{step_2.Record.email}}'),parent:'step_4'});
  const answer=run(data);
  assert.deepEqual(answer.steps.map(s=>s.parent),[null,null,1,1,null,4]);
  assert.deepEqual(tags(answer),[[2,3,'contact','deny','policy'],[null,5,'unknown','unknown','reference']]);
  for(const patch of [{id:'step_1'},{id:'Created_1'},{order:1},{parent:'missing'},{parent:'step_4'}]){
    const copy=structuredClone(data);
    Object.assign(copy.steps[1],patch);
    assert.throws(()=>run(copy),/Invalid security/);
  }
});

test('each invocation has local IDs, input bindings and a separate nested lookup',()=>{
  const shared=child(201,step('if'),{...post('{{subflow.payload}}'),parent:'step_1'},
    step('lookup',{table:'sys_user',conditions:'email={{subflow.payload}}'}),
    log('{{step_3.Record.email}}'));
  const root=flow(call(shared,{payload:phone}),call(shared,{payload:number}),post(number));
  const answer=run(root);
  assert.deepEqual(answer.steps.map(s=>s.parent),[null,null,1,2,1,1,null,6,7,6,6,null]);
  assert.equal(answer.steps.filter(s=>s.kind==='trigger').length,1);
  assert.deepEqual(answer.findings.map(f=>[f.source,f.via,f.sink,f.category,f.status]),[
    [0,[1],3,'contact','deny'],[4,[],5,'contact','deny'],
    [0,[6],8,'identifier','allow'],[9,[],10,'contact','deny'],[0,[],11,'identifier','allow']
  ]);
  assert.deepEqual(run(root,policy(),'reviewer').findings,answer.findings);
  assert.ok(!JSON.stringify(answer).includes(shared.flow));
  assert.doesNotMatch(JSON.stringify(answer),/step_|payload|caller_id|sys_user|partner\.example/);
});

test('passing a record into nested calls defers classification to the consumed field',()=>{
  const leaf=child(203,post('{{subflow.person.email}}'),log('{{inputs.account.email}}'),
    post('{{subflow_inputs.raw}}'));
  const middle=child(202,call(leaf,{person:'{{subflow.incident.caller_id}}',
    account:'{{subflow.user}}',raw:'{{subflow.receipt}}'}));
  const data=flow(step('lookup',{table:'sys_user'}),call(middle,{
    incident:'{{trigger.current}}',user:'{{step_1.Record}}',receipt:number}));
  const result=run(data);
  assert.deepEqual(result.findings.map(f=>[f.source,f.via,f.sink,f.category,f.status]),[
    [0,[2,3],4,'contact','deny'],[1,[2,3],5,'contact','deny'],[0,[2,3],6,'identifier','allow']]);
  data.steps[1].inputs[0].value='prefix {{trigger.current}}';
  assert.ok(run(data).findings.filter(f=>f.sink===4).every(f=>f.status==='unknown'));
});

test('nested transforms preserve verified masking and do not infer output mappings',()=>{
  const known=child(205,step('mask',{in:'{{subflow.input}}'}),post('{{step_1.out}}'));
  const data=flow(call(known,{input:phone}),post('{{step_1.out}}'));
  const result=run(data);
  assert.deepEqual(result.findings.map(f=>[f.source,f.via,f.sink,f.masked,f.status]),
    [[0,[1,2],3,true,'allow'],[null,[],4,false,'unknown']]);
});

test('record trigger aliases bind only at the root, and a protected input stays protected',()=>{
  const config=policy();
  config.fields['incident.u_key.number']='identifier';
  const nested=child(209,post('{{subflow.ticket.number}}'),post('{{subflow.secret.number}}'),
    post('{{Updated_1.current.number}}'));
  const root=flow(call(nested,{ticket:'{{Created or Updated_1.current}}',secret:'{{Updated_1.current.u_key}}'}));
  assert.deepEqual(tags(run(root,config)),[[0,2,'identifier','allow','policy'],
    [0,3,'credential','deny','credential'],[null,4,'unknown','unknown','reference']]);
});

test('neither root aliases nor similarly named steps leak into another invocation',()=>{
  const a=child(206,step('lookup',{table:'sys_user'},{id:'inside'}));
  const b=child(207,post(number),post(phone),log('{{outside.Record.email}}'),post('{{inside.Record.email}}'),
    post('{{subflow.missing}}'));
  const result=run(flow(step('lookup',{table:'sys_user'},{id:'outside'}),call(a),call(b),log('{{inside.Record.email}}')));
  assert.equal(result.findings.length,6);
  assert.ok(result.findings.every(f=>f.status==='unknown' && f.source===null));
});

test('unreadable, duplicate and scripted arguments do not hide independent internal lookups',()=>{
  const nested=child(208,step('lookup',{table:'sys_user'}),log('{{step_1.Record.email}}'),
    post('{{subflow.mail}}'));
  for(const inputs of [null,[{name:'mail',value:phone},{name:'mail',value:number}],
    [{name:'mail',scriptActive:true,script:'executed=true',value:number}],
    [{name:'mail',value:'{{unresolved.unknown}}'}]]){
    const result=run(flow(call(nested,{}, {inputs})));
    assert.ok(result.findings.some(f=>f.sink===1 && f.status==='unknown'));
    assert.ok(result.findings.some(f=>f.sink===3 && f.source===2 && f.status==='deny'));
    assert.ok(result.findings.some(f=>f.sink===4 && f.status==='unknown'));
    assert.equal(context.executed,false);
  }
});

test('cycles, missing targets and malformed children are local gaps with no nested data',()=>{
  const recurrent=child(211);
  recurrent.steps=flow(call(recurrent)).steps;
  const data=flow(call(recurrent),call(null,{}, {target:id(212)}),
    call(child(213,post(number)),{}, {target:id(999)}),
    call(child(214,{...log(phone),parent:'missing'})),post(number));
  const result=run(data);
  assert.deepEqual(result.steps.map(s=>s.parent),[null,null,1,null,null,null,null]);
  assert.deepEqual(result.findings.map(f=>[f.sink,f.status]),
    [[2,'unknown'],[3,'unknown'],[4,'unknown'],[5,'unknown'],[6,'allow']]);
});

test('expansion limits preserve room for siblings at the root',()=>{
  const simple=child(220,log('{{subflow.e}}'));
  const many=run(flow(...Array.from({length:13},()=>call(simple,{e:phone})),post(number)));
  assert.equal(many.steps.length,27);
  assert.deepEqual(tags(many).slice(-2),[[null,25,'unknown','unknown','partial'],[0,26,'identifier','allow','policy']]);
  const large=child(221,...Array.from({length:498},()=>log(phone)));
  const limited=run(flow(call(large),post(number)));
  assert.deepEqual(tags(limited),[[null,1,'unknown','unknown','partial'],[0,2,'identifier','allow','policy']]);
  const deep=run(flow(call(child(222,call(child(223,call(child(224,call(simple))))))),post(number)));
  assert.deepEqual(tags(deep),[[null,4,'unknown','unknown','partial'],[0,5,'identifier','allow','policy']]);
});

test('policy validation rejects unexpected properties, conflicting rules and unpinned masks',()=>{
  for(const modify of [
    p=>p.rules.push(p.rules[0]),p=>p.rules[0].category='secret',p=>p.rules[0].masked='true',
    p=>p.rules[0].label='sensitive',p=>p.revision=1.1,p=>p.revision=2147483648,
    p=>p.hosts['*.staff.example']='internal',p=>p.fields['incident.*']='contact',
    p=>delete p.actions[definition('mask')].snapshot,p=>p.actions[definition('http')].values.push('url'),
    p=>p.actions[definition('http')].script='executed = true',p=>p.fields=JSON.parse('{"__proto__":"personal"}')
  ]){
    const config=policy();
    modify(config);
    assert.throws(()=>run(flow(post(number)),config),/Invalid security/);
  }
  assert.equal(context.executed,false);
});

test('bounded paths, findings and input volume report incomplete evidence',()=>{
  const joins=Array.from({length:17},(_,i)=>step('join',{values:i?'{{step_'+i+'.combined}}':phone}));
  const result=run(flow(...joins,post('{{step_17.combined}}')));
  assert.equal(result.findings[0].reason,'partial');
  assert.ok(result.findings.every(f=>f.via.length<=16));
  const large=run(flow(...Array.from({length:400},()=>post(phone+' '+number+' {{trigger.current.notes}}'))));
  assert.equal(large.findings.length,1000);
  assert.equal(large.findings.at(-1).reason,'partial');
  assert.throws(()=>run(flow(...Array.from({length:500},()=>log(phone)))),/Invalid security/);
  const expanded=Array.from({length:20},(_,i)=>step('join',{values:i?('{{step_'+i+'.combined}}').repeat(2):phone}));
  assert.equal(run(flow(...expanded)).findings.at(-1).reason,'partial');
});
