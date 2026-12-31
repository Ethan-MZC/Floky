'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {gzipSync}=require('node:zlib');
const {extendedFixture,execute}=require('./security-ovh.test.cjs');

const build=vm.runInNewContext(fs.readFileSync(require.resolve('../enterprise/analysis/flow-graph.js'),'utf8')+
  '\nbuildFlokyGraph',{}, {contextCodeGeneration:{strings:false,wasm:false}});
const doc=(n,...rows)=>({flow:String(n).padStart(32,'0'),trigger:{table:n===1?'private_table':null},
  steps:rows.map((s,i)=>({id:'s'+(i+1),parent:'',type:'action',order:i+1,...s}))});
const control=kind=>({type:'logic',kind});
const child=doc(2,control('set_variables'),control('assign_outputs'));
const call={type:'subflow',child};
const model=s=>s.kind ? {kind:s.kind} : null;
const inspect=(g,fn)=>g.walk((id,s,a,c)=>fn(id,c,s));

test('a policy-free consumer can query typed dependencies without retaining any stored text',()=>{
  const g=build(doc(1,call,control('if'),{parent:'s2'},{}),model);
  const last=[];
  inspect(g,(id,c)=>{
    if(id===1) {
      const facts=[];
      c.scan('{{trigger.current.private_field}}',facts,'argument');
      c.bind('value',facts,true);
    }
    if(id===2) assert.equal(c.assign({$private_var:'{{subflow.value}}'}),null);
    if(id===3) assert.equal(c.assign({$output:'{{flow_variable.private_var}}'}),null);
    if(id===4) c.scan('{{trigger.current.active}}',[],'condition');
    if(id===5) c.scan('{{s1.output}} {{s1.output}}',last,'payload');
    if(id===6) c.scan('{{s3.out}}',[],'condition');
  });
  assert.deepEqual(structuredClone(g.upstream(5)),[0,1,2,3,4]);
  assert.deepEqual(structuredClone(g.upstream(6)),[]);
  assert.deepEqual(structuredClone(g.edges.filter(e=>e.to===5)),[
    {from:4,to:5,kind:'control'},{from:3,to:5,kind:'payload'}]);
  assert.deepEqual(structuredClone(last[0]),{source:0,path:'private_table.private_field',via:[1,2,3]});
  assert.doesNotMatch(JSON.stringify(g),/private_|[a-f0-9]{32}|\{\{/);
  assert.throws(()=>g.walk(()=>{}),/already evaluated/);
});

test('a typed loop item can bind a child record without exposing it to a sibling or another call',()=>{
  const nested=doc(2,{});
  const g=build(doc(1,{kind:'lookup'},control('loop'),{type:'subflow',parent:'s2',child:nested},
    {type:'subflow',child:nested},{}),model);
  const final=[];
  inspect(g,(id,c)=>{
    if(id===1) c.list('private_table');
    if(id===2) assert.ok(c.collection('{{s1.Records|records}}'));
    if(id===3 || id===5){
      const values=[];
      c.scan('{{s2.item|reference}}',values,'argument');
      c.bind('record',values,true);
      assert.equal(c.recordRef('{{s2.item|reference}}','private_table'),id===3);
      assert.equal(c.recordRef('{{s2.item|reference}}','other_table'),false);
    }
    if(id===4 || id===6) c.scan('{{subflow.record.private_field|string}}',final,'filter');
    if(id===7) c.scan('{{s2.item.private_field|string}}',final);
  });
  assert.deepEqual(structuredClone(final[0]),{source:1,path:'private_table.private_field',via:[2,3],scalar:true});
  assert.ok(final.slice(1).every(row=>row.source===null));
  assert.deepEqual(structuredClone(g.upstream(4)),[1,2,3]);
  assert.deepEqual(structuredClone(g.upstream(6)),[5]);
  assert.doesNotMatch(JSON.stringify(g),/private_|record\.|\|string/);
});

test('reused and nested calls return only their own reaching definitions',()=>{
  const nested=doc(3,call,control('assign_outputs'));
  const g=build(doc(1,{type:'subflow',child:nested},call,{}),model);
  const final=[];
  inspect(g,(id,c,s)=>{
    if(s.type==='subflow'){
      const list=[];
      c.scan(id===2?'{{subflow.value}}':'{{trigger.current.field'+id+'}}',list,'argument');
      c.bind('value',list,true);
    } else if(s.kind==='set_variables') assert.equal(c.assign({$var:'{{inputs.value}}'}),null);
    else if(s.kind==='assign_outputs') assert.equal(c.assign({$out:id===5?'{{s1.out}}':'{{flow_var.var}}'}),null);
    else c.scan('{{s1.out}} {{s2.out}}',final,'payload');
  });
  assert.deepEqual(structuredClone(final),[
    {source:0,via:[1,2,3,4,5],path:'private_table.field1'},
    {source:0,via:[6,7,8],path:'private_table.field6'}
  ]);
});

test('conditional, malformed, simultaneous and literal writes cannot silently reuse a previous variable',()=>{
  for(const scenario of ['branch','unreadable','simultaneous','literal','unknown']){
    const g=build(doc(1,control('set_variables'),control('if'),{
      ...control(scenario==='unknown'?null:'set_variables'),parent:scenario==='branch'?'s2':''
    },{}),model);
    const after=[];
    inspect(g,(id,c)=>{
      if(id===1) assert.equal(c.assign({$value:'{{trigger.current.before}}'}),null);
      if(id===3 && scenario==='branch') assert.equal(c.assign({$value:'{{trigger.current.after}}'}),'conditional');
      if(id===3 && scenario==='literal') assert.equal(c.assign({$value:false}),null);
      if(id===3 && scenario==='simultaneous') assert.equal(c.assign({
        $value:'{{flow_variable.second}}',$second:'{{trigger.current.after}}'}),'unsupported');
      if(id===4) c.scan('{{flow_variable.value}}',after);
    });
    assert.equal(after[0].source,null,scenario);
    assert.equal(after[0].reason,'reference',scenario);
  }
});

const pack=body=>gzipSync(JSON.stringify(body)).toString('base64');
const collection=(kind,name,value,extra={})=>pack({inputs:[],[kind]:[{name,value,...extra}]});
const output=(value,extra)=>collection('outputsToAssign','export_id',value,extra);
const change=(f,value)=>{f.steps[18].values=collection('variables','request_id',value);};
const sink=f=>execute(f,'reviewer').result.findings.filter(x=>x.sink===20);

test('changing the returned input or the rule changes the decision, preserving the same evidence chain',()=>{
  const f=extendedFixture();
  change(f,'{{subflow.ticket.caller_id.email}}');
  f.steps[2].subflow_inputs=pack({inputs:[
    {name:'ticket',value:'{{trigger.current}}'},
    {name:'fork_request_sys_id',value:'{{trigger.current.sys_id}}'}
  ]});
  const [path]=sink(f);
  assert.deepEqual(path,{source:0,via:[2,18,19],sink:20,channel:'email',destination:'partner',
    masked:false,category:'contact',status:'deny',reason:'policy'});
  f.policy.rules[0].decision='allow';
  assert.deepEqual(sink(f),[{...path,status:'allow'}]);
  f.policy.fields['incident.caller_id.email']='credential';
  assert.deepEqual(sink(f),[{...path,category:'credential',reason:'credential'}]);
});

test('compound pills in both V2 assignment packs need a unique verified local prescription',()=>{
  const f=extendedFixture();
  const ids=['12345678-0000-4444-aaaa-123456789abc','87654321-0000-4444-aaaa-123456789abc'];
  const refs=f.tables.sys_hub_pill_compound=ids.map((ui_id,i)=>({
    ui_id,attached_to:f.steps[18].flow,sys_id:String(i+1).repeat(32),sys_mod_count:'1',
    prescription:i?'{{flow_variable.request_id}}':'{{subflow.fork_request_sys_id}}',
    transform_compositions:'[]',extra_info:'',source_ui_id:'',transform_definition_id:''
  }));
  change(f,'{{fd_transform:'+ids[0]+'}}');
  f.steps[19].values=output('{{fd_transform:'+ids[1]+'}}');
  assert.deepEqual(sink(f),sink(extendedFixture()));
  refs.push({...refs[1]});
  assert.equal(sink(f)[0].status,'unknown');
  refs.pop();
  refs[0].attached_to=f.steps[1].flow;
  assert.equal(sink(f)[0].status,'unknown');
});

test('scope, early exits, dynamic or duplicate writers and broken references prevent a returned allow',()=>{
  for(const mutate of [
    f=>{f.steps[12].logic_definition=globalThis.flokyReviewSchema.logic.ENDFLOW;},
    f=>{f.steps[19].parent_ui_id=f.steps[14].ui_id;},
    f=>{f.steps[18].parent_ui_id=f.steps[9].ui_id;},
    f=>{f.steps[18].ui_id='flow_variable';},
    f=>{f.steps[19].values=output('{{flow_variable.request_id}}',{scriptActive:true});},
    f=>{f.steps[19].values=output('{{flow_variable.request_id}}',{transform:'private_transform'});},
    f=>{f.steps[19].values=output('{{flow_variable.request_id}}x');},
    f=>{f.steps[19].values=output('{{flow_variable.missing}}');},
    f=>{f.steps[19].values=pack({inputs:[],outputsToAssign:[1,2].map(()=>({
      name:'export_id',value:'{{flow_variable.request_id}}'}))});},
    f=>{change(f,'{{subflow.missing}}');},
    f=>{change(f,'{{private_unknown.input}}');},
    f=>{f.steps[2].subflow_inputs=null;}
  ]){
    const f=extendedFixture();
    mutate(f);
    const rows=sink(f);
    assert.deepEqual(rows.map(x=>x.status),['unknown'],String(mutate));
    assert.equal(rows[0].source,null);
  }
});
