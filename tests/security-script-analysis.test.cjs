'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Load only the analyzer code. Every candidate script remains plain input.
const modules=['script-parser','script-analysis','action-analysis'];
const code=modules.map(file=>fs.readFileSync(require.resolve('../enterprise/analysis/'+file+'.js'),'utf8')).join('\n');
const api=vm.runInNewContext(code+'\n({analyzeFlokyScript,analyzeFlokyAction})',{},
  {contextCodeGeneration:{strings:false,wasm:false}});
const analyze=(source,mode='step')=>structuredClone(api.analyzeFlokyScript(source,mode));
const compose=definition=>structuredClone(api.analyzeFlokyAction(definition));
const cid=n=>'aabbccdd-1111-2222-3333-'+n.toString(16).padStart(12,'0');
const ref=(n,key)=>'{{step['+cid(n)+'].'+key+'}}';
const script=(n,inputs,outputs,source)=>({kind:'script',cid:cid(n),inputs,outputs,script:source});
const log=(n,message)=>({kind:'log',cid:cid(n),message});
const marker='FIXTURE_TEXT_42';

test('aliases retain dependencies at each use, including all five supported log methods',()=>{
  const source='(function execute(inputs, outputs) {\n'+
    'const original = inputs.email; let current = original;\n'+
    'gs.info(current); current = inputs.name; gs.warn(current);\n'+
    'outputs.body = original + " / " + current + original; outputs.address = original;\n'+
    'gs.log("'+marker+'"); gs.error(inputs.id + current); gs.debug(false);\n'+
    '})(inputs, outputs);';
  const summary=analyze(source);
  assert.deepEqual(summary,{outputs:{$body:['email','name'],$address:['email']},
    logs:[['email'],['name'],[],['id','name'],[]]});
  assert.doesNotMatch(JSON.stringify(summary),/FIXTURE_TEXT|original|current|gs\./);
});

test('literal values contribute no selectors, and comments or string contents never cause a log event',()=>{
  const source='// gs.info(inputs.message)\n/* gs.error(inputs.id); */ outputs.x = "gs.warn(inputs.name)";';
  assert.deepEqual(analyze(source),{outputs:{$x:[]},logs:[]});
  assert.deepEqual(analyze("gs.log('fixed');"),{outputs:{},logs:[[]]});
  assert.equal(analyze('/* gs.info(inputs.id); */'),null);
  assert.equal(analyze('var unused = inputs.value;'),null);
});

test('inline mode returns only one verified selector, resolving local aliases and reassignment',()=>{
  for(const selector of ['trigger.current.caller.email','subflow_inputs.recipient','flow_var.key']){
    assert.deepEqual(analyze('var a = fd_data.'+selector+'; const b = a; a = null; return b;','inline'),{selector});
  }
  assert.deepEqual(analyze('var a = null; a = fd_data.flow_var.message; return a','inline'),
    {selector:'flow_var.message'});
  for(const source of [
    'return null;', 'return inputs.email;', 'return fd_data.other.item;', 'return fd_data.trigger;',
    'return fd_data.flow_var.x + fd_data.flow_var.y;', 'var fd_data = 1; return fd_data.flow_var.x;',
    'gs.info(fd_data.trigger.current.email); return fd_data.flow_var.x;',
    'return fd_data.flow_var.x; return fd_data.flow_var.y;', 'return fd_data["flow_var"].x;',
    'if (fd_data.flow_var.ok) { return fd_data.flow_var.x; }', 'var x = fd_data.flow_var.x;'
  ]) assert.equal(analyze(source,'inline'),null,source);
  assert.equal(analyze('return fd_data.flow_var.x;','step'),null);
  assert.equal(analyze('gs.info(inputs.x);','other'),null);
});

test('opaque syntax or an unresolved operation discards the entire step, even a valid prefix',()=>{
  const prefix='outputs.known = inputs.id; gs.info(inputs.id); ';
  for(const suffix of [
    'if (unknown(inputs.ok)) { gs.info(inputs.email); }', 'unknown(inputs.x);', 'outputs.x = unknown(inputs.y);',
    'const y = inputs.x; y = inputs.z;', 'outputs.x = unknown;', 'y = inputs.x;',
    'outputs.known = inputs.y;', 'inputs.x = inputs.y;', 'outputs.x = inputs.item.email;',
    'outputs.x = outputs.known;', 'outputs.a.b = inputs.x;', 'outputs.x = inputs["x"];',
    'gs.info();', 'gs.info(inputs.x, inputs.y);', 'gs.unknown(inputs.x);', 'gs.info(format(inputs.x));',
    'var x = gs.info; x(inputs.email);', 'outputs.x = ;', 'return inputs.x;', '/* invalid'
  ]) assert.equal(analyze(prefix+suffix),null,suffix);
});

test('inline branches must reach a single identical return selector',()=>{
  const guard='if(fd_data.flow_var.use_request && fd_data.flow_var.enabled === true)';
  const selector='subflow_inputs.request',input='fd_data.'+selector;
  assert.deepEqual(analyze(guard+'{return '+input+';}else{const same='+input+';return same;}','inline'),{selector});
  assert.deepEqual(analyze('var v=null;'+guard+'{v='+input+';}else{v='+input+';} return v;','inline'),{selector});
  for(const suffix of [
    '{ return '+input+'; } else { return fd_data.flow_var.other; }',
    '{ return '+input+'; } return fd_data.flow_var.other;',
    '{ return '+input+'; } else { return '+input+'; } return '+input+';',
    '{ return '+input+'; } else { return readRecord(); }'
  ]) assert.equal(analyze(guard+suffix,'inline'),null);
  assert.equal(analyze("var v='one';"+guard+"{v='two';}return v;",'inline'),null);
});

// Step numbers are intentionally out of CID order. Only earlier declarations
// in the same snapshot may feed a later step, regardless of their sort keys.
function graph(){
  return {inputs:['owner','record_id','copy'],steps:[
    script(9,{address:'{{action.owner}}'},['saved'],
      '(function execute(inputs, outputs) { var a = inputs.address; outputs.saved = a; gs.debug(a); }(inputs,outputs));'),
    script(2,{previous:ref(9,'saved'),key:'{{action.record_id}}'},['body','id'],
      'const msg = inputs.previous + "'+marker+'" + inputs.key; outputs.body = msg; outputs.id = inputs.key; gs.info(msg);'),
    log(7,ref(2,'body')),log(4,'{{action.copy}}'),log(5,marker),
    script(1,{text:ref(2,'body'),again:ref(9,'saved'),cc:'{{action.copy}}'},['merged'],
      'outputs.merged = inputs.text + inputs.again + inputs.cc;')
  ],outputs:{delivery:ref(1,'merged'),route:ref(2,'id'),original:'{{action.owner}}'}};
}

test('action composition follows multiple CIDs and ports, preserving ordered logs without code or internal IDs',()=>{
  const definition=graph(), snapshot=structuredClone(definition);
  const summary=compose(definition);
  assert.deepEqual(summary,{
    inputs:['$owner','$record_id','$copy'],
    outputs:{$delivery:['$owner','$record_id','$copy'],$route:['$record_id'],$original:['$owner']},
    logs:[['$owner'],['$owner','$record_id'],['$owner','$record_id'],['$copy'],[]]
  });
  assert.deepEqual(definition,snapshot);
  assert.doesNotMatch(JSON.stringify(summary),/aabbccdd|FIXTURE_TEXT|gs\.|previous|saved|inputs\./);
  assert.deepEqual(compose({inputs:['owner'],steps:[log(1,'{{action.owner}}')],outputs:{}}),
    {inputs:['$owner'],outputs:{},logs:[['$owner']]});
});

test('CIDs must be canonical, unique, previously published and local to this definition',()=>{
  assert.ok(compose(graph()));
  const orphan={inputs:[],steps:[log(1,ref(9,'saved'))],outputs:{}};
  assert.equal(compose(orphan),null);
  for(const change of [
    d=>d.steps[0].cid=cid(9).toUpperCase(), d=>d.steps[1].cid=cid(9),
    d=>d.steps[0].cid='a'.repeat(36), d=>d.steps[0].inputs.address=ref(9,'saved'),
    d=>d.steps[0].inputs.address=ref(2,'body'), d=>d.steps[1].inputs.previous=ref(9,'missing'),
    d=>d.steps[2].message=ref(12,'body'), d=>d.steps[2].message=ref(2,'body').toUpperCase(),
    d=>d.outputs.delivery=ref(7,'body'), d=>d.outputs.delivery=ref(2,'merged'),
    d=>d.outputs.original='{{action.missing}}', d=>d.outputs.original='{{inputs.owner}}',
    d=>d.outputs.route='{{step['+cid(2)+'].id.value}}', d=>d.steps[3].message='prefix '+ref(2,'id')
  ]){
    const definition=graph();
    change(definition);
    assert.equal(compose(definition),null,String(change));
  }
});

test('unmapped ports, an opaque last step or inconsistent declared outputs invalidate the whole action',()=>{
  for(const change of [
    d=>d.inputs.push('owner'), d=>d.inputs.push('constructor'), d=>d.inputs.push('__proto__'),
    d=>d.opaque=true, d=>d.steps[0].opaque=true, d=>d.steps[4].opaque=true,
    d=>d.steps[5].inputs.cc='{{action.no_such_input}}', d=>delete d.steps[5].inputs.text,
    d=>d.steps[1].outputs=['body','body'], d=>d.steps[1].outputs=['body'],
    d=>d.steps[1].outputs=['body','unknown'], d=>d.steps[5].script+=' if (inputs.missing) { gs.info(inputs.cc); }',
    d=>d.steps.push({kind:'unknown',cid:cid(10)}), d=>d.steps.push(log(10,'')),
    d=>d.steps.push(script(10,{},[],'gs.info(bad());')), d=>d.outputs=null
  ]){
    const definition=graph();
    change(definition);
    assert.equal(compose(definition),null,String(change));
  }
});

test('both branches must establish outputs, different dependencies cannot inherit a policy approval',()=>{
  const text='var current=inputs.first; if (inputs.active && !inputs.cancelled) {'+
    'current=inputs.second.trim(); outputs.common=inputs.name; gs.info(inputs.first);'+
    '} else { outputs.common=inputs.name; }'+
    'outputs.chosen=current; gs.warn(current + inputs.extra);';
  assert.deepEqual(analyze(text),{
    outputs:{$common:['name'],$chosen:['second','first',':conditional']},
    logs:[['first',':conditional'],['second','first',':conditional','extra']]
  });
  assert.deepEqual(analyze('if(inputs.a === "yes"){ outputs.x=inputs.b; } else { outputs.x=inputs.c; }'),
    {outputs:{$x:['b','c',':conditional']},logs:[]});
  assert.deepEqual(analyze('var a=inputs.a; if(inputs.ok){a=inputs.b;} a=inputs.c; gs.log(a);'),
    {outputs:{},logs:[['c']]});
  assert.deepEqual(analyze('if(inputs.key){gs.info(inputs.email);}'),
    {outputs:{},logs:[['email',':conditional']]});
  for(const source of [
    'if(inputs.ok){outputs.x=inputs.a;}',
    'if(inputs.ok){outputs.x=inputs.a;}else{outputs.y=inputs.b;}',
    'if(inputs.ok){var a=inputs.a;} gs.log(a);',
    'if(inputs.ok){outputs.x=inputs.a;}else{outputs.x=unknown(inputs.x);}',
    'if(inputs.ok){gs.info(inputs.a);}else{new Unknown();}',
    'if(inputs.ok){const x=inputs.a; x=inputs.b; gs.info(x);}',
    'var data=inputs.a; if(inputs.ok){data=inputs.b;}else{data=foo(data);} gs.info(data);'
  ]) assert.equal(analyze(source),null,source);
});

test('bounded counters keep input dependencies and reject reassignment or oversized expansion',()=>{
  const loop='for (var i=0; i<3; i++) {';
  const source='var message=inputs.name.toUpperCase(); '+loop+
    'var v=inputs.phone.trim(); message=message+v; gs.debug(message); } outputs.body=message;';
  assert.deepEqual(analyze(source),{outputs:{$body:['name','phone']},logs:Array(3).fill(['name','phone'])});
  for (const body of ['i=inputs.b;', 'var x=unknown(inputs.a);', 'outputs.x=inputs.a;']) {
    assert.equal(analyze(loop+body+'} gs.info(inputs.a);'),null);
  }
  assert.equal(analyze(loop+' var t=inputs.a; } gs.info(t);'),null);
  assert.equal(analyze('var x=inputs.a; for(let i=0;i<8;i++){for(let j=0;j<8;j++){'+
    'for(let k=0;k<8;k++){x=x+inputs.y;}}} outputs.x=x;'),null);
  assert.equal(analyze("var a='four';"+loop+'for(let j=0;j<8;j++){a=a+a;}} gs.info(a);'),null);
  for(const method of ['replace','substring','match','log','decrypt','toString']){
    assert.equal(analyze('outputs.x=inputs.a.'+method+'();'),null);
  }
});

test('approved action binding keeps uncertain branches separate and rejects a missing guard port',()=>{
  const d=graph();
  d.steps[5].script+=' if(inputs.cc){ gs.info(inputs.cc); }';
  assert.deepEqual(compose(d).logs.at(-1),['$copy',':conditional']);
  d.steps[5].script='if(inputs.cc){outputs.merged=inputs.text;}else{outputs.merged=inputs.cc;}';
  assert.deepEqual(compose(d).outputs.$delivery,['$owner','$record_id','$copy',':conditional']);
  d.steps[5].script='if(inputs.missing){outputs.merged=inputs.cc;}else{outputs.merged=inputs.cc;}';
  assert.equal(compose(d),null);
});

test('REST call hints require a syntactic constructor and a matching execute receiver, never a dispatch',()=>{
  let calls=0;
  const scanner=vm.runInNewContext(code+'\nanalyzeFlokyScript',{
    sn_ws:{RESTMessageV2(){calls++;throw Error('must not call');}},
    gs:{info(){calls++;}}, inputs:{},outputs:{}
  },{contextCodeGeneration:{strings:false,wasm:false}});
  const prefix='var r=new sn_ws.RESTMessageV2(); r.setEndpoint(inputs.email); r.setRequestBody(inputs.id); ';
  for(const call of ['r.execute();','var reply=r.executeAsync(); outputs.value=reply.getBody();']){
    assert.deepEqual(structuredClone(scanner(prefix+call,'step')),{opaque:true,http:true});
    const d=graph();
    d.steps[0].script=prefix+call;
    assert.deepEqual(compose(d),{opaque:true,http:true});
  }
  assert.equal(calls,0);
  for(const suffix of ['','other.execute();','r=other; r.execute();','r.execute(value);',
    'r.execute(); /* truncated','r["execute"]();','if(inputs.ok){r=other;} r.execute();']){
    assert.equal(analyze(prefix+suffix),null);
  }
  assert.equal(analyze('outputs.x="var r=new sn_ws.RESTMessageV2(); r.execute();";').http,undefined);
  assert.equal(analyze('/* '+prefix+' r.execute(); */'),null);
  assert.equal(analyze('outputs.value=new TicketHelper().load(inputs.id);'),null);
});

test('script variables, concatenated literals and separate Log steps preserve only DLP tags',()=>{
  const dlp=fs.readFileSync(require.resolve('../enterprise/analysis/literal-dlp.js'),'utf8');
  const withDlp=vm.runInNewContext(dlp+'\n'+code+'\nanalyzeFlokyAction',{},
    {contextCodeGeneration:{strings:false,wasm:false}});
  const d={inputs:['owner'],outputs:{message:ref(1,'text')},steps:[
    script(1,{name:'{{action.owner}}'},['text'],
      'var left="notice"; var address=left+"@example.invalid"; outputs.text=address+inputs.name; '+
      'if(inputs.name){gs.info("Bearer "+"TEST_TOKEN_12345");}'),
    log(2,ref(1,'text')),log(3,'support@example.invalid')
  ]};
  const result=structuredClone(withDlp(d));
  assert.deepEqual(result,{inputs:['$owner'],outputs:{$message:[':contact','$owner']},
    logs:[[':credential',':conditional'],[':contact','$owner'],[':contact']]});
  assert.doesNotMatch(JSON.stringify(result),/notice|support|example|TOKEN|Bearer|name|gs\.|@/);
  for(const response of [null,['unrecognized'],[':conditional']]){
    const reject=vm.runInNewContext(code+'\nanalyzeFlokyAction',{classifyFlokyLiteral:()=>response});
    assert.equal(reject(d),null);
  }
});

test('selector, script, step and accumulated log budgets are enforced atomically',()=>{
  const source=n=>'var a = inputs.f0; '+Array.from({length:n-1},(_,i)=>'a = a + inputs.f'+(i+1)+';').join('')+'outputs.all = a;';
  assert.equal(analyze(source(32)).outputs.$all.length,32);
  assert.equal(analyze(source(33)),null);
  const def={inputs:[],steps:Array.from({length:16},(_,i)=>log(i,'value')),outputs:{}};
  assert.equal(compose(def).logs.length,16);
  def.steps.push(log(16,'fixed'));
  assert.equal(compose(def),null);
  def.steps=[log(1,'x'.repeat(16384))];
  assert.deepEqual(compose(def).logs,[[]]);
  def.steps[0].message+='x';
  assert.equal(compose(def),null);
  const step=n=>script(n,{},[],'gs.info(1);'.repeat(16).padEnd(16384,' '));
  def.steps=[step(1),step(2)];
  assert.equal(compose(def).logs.length,32);
  def.steps.push(script(3,{},['x'],'outputs.x = 1;'));
  assert.equal(compose(def),null);
  def.steps=[step(1),step(2),log(3,'fixed')];
  assert.equal(compose(def),null);
});
