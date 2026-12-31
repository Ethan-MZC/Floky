'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Load trusted modules once. Provide no host objects or runtime for the snippets.
const modules=['literal-dlp','script-parser','script-analysis','script-reads'];
const code=modules.map(f=>fs.readFileSync(require.resolve('../enterprise/analysis/'+f+'.js'),'utf8')).join('\n');
const api=vm.runInNewContext(code+'\n({analyzeFlokyReads,parseFlokyScript})',{},
  {contextCodeGeneration:{strings:false,wasm:false}});
const inspect=(source,resolve,mode='inline')=>structuredClone(api.analyzeFlokyReads(source,mode,resolve));
const cls=(name,methods)=>({name,script:'var '+name+' = Class.create();\n'+name+'.prototype = {'+
  'initialize: function() {}, '+methods+',type:"'+name+'"};'});
const table='u_qa_record', init="var row = new GlideRecordSecure('u_qa_record'); ";
const ref=(col,use='read',include='')=>({path:table+'.'+col,use,include});
const path=col=>table+'.'+col;

test('fixed GlideRecord reads, queries and early returns keep separate provenance',()=>{
  const text="const name='u_qa_record'; var row = new GlideRecord(name); "+
    "row.addQuery('number', 'SIMULATED_MATCH'); row.setLimit(1); row.query(); "+
    "if (!row.next()) return ''; var alias=row; return alias.owner.email.toString() + row.getValue('title');";
  const result=inspect(text);
  assert.deepEqual(result,{fields:[ref('number','query'),ref('owner.email'),ref('title')],
    returns:[path('owner.email'),path('title')],outputs:{},logs:[],partial:false});
  assert.doesNotMatch(JSON.stringify(result),/SIMULATED|row|GlideRecord|alias/);
  assert.equal(api.parseFlokyScript(text),null);
  assert.deepEqual(inspect(init+"if(row.get(fd_data.trigger.current.sys_id)){return row.getDisplayValue('state');} return '';").fields,
    [ref('sys_id','query'),ref('state')]);
  assert.deepEqual(inspect(init+"return row.getUniqueValue();").returns,[path('sys_id')]);
  assert.deepEqual(inspect(init+"return row['note'];").returns,[path('note')]);
});

test('script step separates input dependencies, literal tags and row fields for each output',()=>{
  const script='(function execute(inputs,outputs){'+init+
    "var payee=''; if(row.get('u_request',inputs.item)){ payee=row.getValue('u_wallet'); gs.warn(payee); } "+
    "outputs.value=payee; outputs.other=inputs.contact; gs.info('token=SIMULATED_TOKEN_ONLY '+row.note+inputs.name);"+
    '})(inputs,outputs);';
  const result=inspect(script,null,'step');
  assert.deepEqual(result,{fields:[ref('u_request','query'),ref('u_wallet'),ref('note')],
    returns:[], logs:[path('u_wallet'),path('note')],outputs:{value:[path('u_wallet')],other:[]},
    partial:false, inputUses:['item','contact','name'],inputOutputs:{other:['contact']},inputLogs:[':credential','name']});
  assert.doesNotMatch(JSON.stringify(result),/SIMULATED|token=/);
});

test('Script Include instance, this calls and nested scoped includes follow only called methods',()=>{
  const approved={
    'x_qa.Route':cls('Route',"choose:function(key){ return this.pick(key); }, "+
      'pick:function(key){var helper = new global.Details();return helper.label(key);},'+
      "unused:function(){var ignored = new GlideRecord('u_other');return ignored.unused;}"),
    'global.Details':cls('Details',"label:function(key){"+init+
      "if (row.get('number',key)){return row.getValue('u_label');} return '';}")
  };
  const calls=[];
  const read=name=>{calls.push(name);return approved[name]};
  const result=inspect("var h=new x_qa.Route();return h.choose('SIMULATED_1') + h.choose('SIMULATED_2');",read);
  assert.deepEqual(calls,['x_qa.Route','global.Details']);
  assert.deepEqual(result,{fields:[ref('number','query','Details.label'),ref('u_label','read','Details.label')],
    returns:[path('u_label')],logs:[],outputs:{},partial:false});
  assert.doesNotMatch(JSON.stringify(result),/unused|SIMULATED_|u_other|prototype|global\./);
  const direct=inspect("return new Details().label('SIMULATED');",n=>n==='Details'?approved['global.Details']:null);
  assert.deepEqual(result,direct);
});

test('query fields do not imply results, writes and unresolved loop paths remain partial',()=>{
  const result=inspect(init+"row.addEncodedQuery('status=ok^active=true^EQ'); "+
    "row.addQuery('opened',true).addOrCondition('closed',false);"+
    "row.query(); while(row.next()){row.setValue('note',row.title);row.memo=row.title; gs.warn(row['description']);}",null,'step');
  assert.deepEqual(result.fields,[ref('status','query'),ref('active','query'),ref('opened','query'),ref('closed','query'),
    ref('title'),ref('note','write'),ref('memo','write'),ref('description')]);
  assert.equal(result.partial,true);
  assert.deepEqual(result.returns,[]);
  assert.deepEqual(result.logs,[path('description')]);
  assert.doesNotMatch(JSON.stringify(result),/status=|active=|\.query\(/);
});

test('unresolved includes, recursion and malformed wrappers never produce a verified path',()=>{
  const src="return new x_qa.Reader().read();";
  const good=cls('Reader','read:function(){'+init+'return row.label;}');
  for(const resolver of [undefined,()=>{ throw Error('not readable'); },()=>null,()=>({...good,name:'Other'}),
    ()=>({...good,script:good.script+'other();'}),()=>({...good,script:good.script.replace('"Reader"','"Other"')}),
    ()=>cls('Reader','read:function(){return this.read();}'),
    ()=>cls('Reader','read:function(){return new x_qa.Reader().read();}'),
    ()=>cls('Reader','read:function(){return "a";}, read:function(){return "b";}'),
    ()=>cls('Reader','other:function(){'+init+'return row.title;}')]) {
    const info=inspect(src,resolver);
    assert.deepEqual(info,{fields:[],logs:[],outputs:{},returns:[],partial:true});
  }
  let calls=0;
  const nested=inspect('return new A().read();',name=>{
    calls++;
    return cls(name,'read:function(){return new '+name+'Next().read();}');
  });
  assert.equal(nested.partial,true);
  assert.ok(calls<=8);
});

test('comments, strings, unsupported suffixes and invalid bindings never resolve classes or rows',()=>{
  let calls=0;
  for(const src of [
    '// var gr = new GlideRecord("fake");\nreturn "new x_qa.Bad().read()";',
    '/* return new Bad().read(); */ return fd_data.trigger.current.name;',
    'var GlideRecord=other;'+init+'return row.email;',
    init+'return row.email; /* unclosed', init+'return row.__proto__;',
    init+'return row.prototype;', init+'return row.constructor;',init+'return row.email; @',
    init+'return row.email;'.padEnd(16384,' '),null,{},undefined])
    assert.equal(inspect(src,()=>{calls++;}),null);
  assert.equal(calls,0);
});

test('dynamic names, unsupported operations and opaque branches do not lose existing evidence',()=>{
  for (const src of [
    'var t=fd_data.flow_var.table; var row=new GlideRecord(t); return row.title;',
    init+'return row.getValue(fd_data.flow_var.field);',
    init+'return row[fd_data.trigger.current.name];',
    init+"return row.getValue('constructor');",
    init+"return row.getValue('email^ORactive');",
    init+'return row.getRefRecord();',init+'return row.getDisplayValue();',
    init+'return row.getValue("a.b.__proto__");']) {
    const result=inspect(src);
    assert.equal(result.partial,true,src);
    assert.deepEqual(result.returns,[],src);
  }
  for(const suffix of ['unknown();return row.title;','return row.title+fd_data.flow_var.field;',
    'if(row.next()){return row.title;}','return row.title+new x_qa.Missing().query();']){
    const result=inspect(init+suffix);
    assert.equal(result.partial,true);
    assert.deepEqual(result.returns,[path('title')]);
  }
});

test('access provenance is per invocation, including calls with distinct field arguments',()=>{
  const helper=cls('Format','copy:function(val){return val;}');
  const result=inspect(init+'var fmt=new Format();outputs.first=fmt.copy(row.one); outputs.second=fmt.copy(row.two);',
    ()=>helper,'step');
  assert.deepEqual(result.outputs,{first:[path('one')],second:[path('two')]});
  assert.equal(result.partial,false);
});

test('constant concatenation and branch joins cannot promote a possible name to a known one',()=>{
  const result=inspect("var n='qa';var r=new GlideRecord('u_'+n+n); return r.getValue('u_'+'title');");
  assert.deepEqual(result.returns,['u_qaqa.u_title']);
  for(const text of [
    init+"var k='';if (row.next()) k='u_key'; return row.getValue(k);",
    init+"var k='u_key';if (row.next()) k='u_other'; return row[k];",
    "var t='';if (fd_data.flow_var.ready) t='u_qa'; var r=new GlideRecord(t); return r.name;",
    "return new GlideRecord('u_qa')[fd_data.flow_var.field];",
    "return new x_qa.Helper()[fd_data.flow_var.method]();"]) {
    const data=inspect(text);
    assert.equal(data.partial,true,text);
    assert.deepEqual(data.returns,[],text);
  }
  const conditional=inspect(init+'if(row.next()){outputs.name=row.title;}',null,'step');
  assert.equal(conditional.partial,true);
  assert.deepEqual(conditional.outputs.name,[path('title')]);
});

test('synthetic credential tags survive concatenation without exposing literal data',()=>{
  const result=inspect(init+"return 'token='+'SIMULATED_TEST' + row.name;");
  assert.deepEqual(result.returns,[path('name')]);
  assert.deepEqual(result.inputReturns,[':credential']);
  assert.doesNotMatch(JSON.stringify(result),/SIMULATED|token=/);
});

test('version lookup in an inline input and an approved readVersion method has identical provenance',()=>{
  const body=init+"row.addQuery('client_name','FLOKY-QA-SAMPLE'); row.setLimit(1); row.query(); "+
    "if(row.next()) {return row.getValue('img_digest');} return '';";
  const method=cls('QaLookup','readVersion:function(){'+body+'}');
  const direct=inspect(body);
  assert.deepEqual(direct,{fields:[ref('client_name','query'),ref('img_digest')],
    returns:[path('img_digest')],logs:[],outputs:{},partial:false});
  const via=inspect('var helper=new x_qa.QaLookup(); return helper.readVersion();',
    name=>name==='x_qa.QaLookup'?method:null);
  assert.deepEqual(via,{...direct,fields:direct.fields.map(f=>({...f,include:'QaLookup.readVersion'}))});
});
