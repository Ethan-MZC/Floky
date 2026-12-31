'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const scriptType='106afb6647032200b4fad7527c9a71e7',logType='a03fea9bc712220061f553c6f09763b1';
const scriptVariable='71aa7f6647032200b4fad7527c9a719b',messageVariable='4fc2fadbc712220061f553c6f0976388';
const snapshotTable='sys_hub_action_type_snapshot',stepTable='sys_hub_step_instance';
const input='sys_hub_action_input',output='sys_hub_action_output';
const extIn='sys_hub_step_ext_input',extOut='sys_hub_step_ext_output';
const mapping='sys_element_mapping',values='sys_variable_value',scripts='sys_hub_input_scripts';
const synthetic=n=>'d'.repeat(28)+n.toString(16).padStart(4,'0');
const cid=id=>id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
const row=(n,fields)=>({sys_id:synthetic(n),sys_mod_count:'1',...fields});
const port=(n,table,owner,element)=>row(n,{active:'1',model:owner,model_id:owner,
  model_table:table===input||table===output?snapshotTable:stepTable,name:'var__m_'+table+'_'+owner,
  element,internal_type:'string',default_value:'',attributes:''});

// Shared with the offline server integration fixtures. All identifiers are synthetic.
function actionTables(snapshot,parent,stepId,script) {
  return {
    [snapshotTable]:[{sys_id:snapshot,sys_mod_count:'1',parent_action:parent}],
    [stepTable]:[{sys_id:stepId,sys_mod_count:'1',action:snapshot,step_type:scriptType,
      cid:cid(stepId),active:'1',order:'1',error_handling_type:'1'}],
    [input]:[port(1,input,snapshot,'unregistered')],
    [output]:[port(2,output,snapshot,'result')],
    [extIn]:[port(3,extIn,stepId,'item')],
    [extOut]:[port(4,extOut,stepId,'value')],
    [values]:[row(5,{document:stepTable,document_key:stepId,variable:scriptVariable,value:script})],
    [mapping]:[
      row(6,{id:stepId,table:'var__m_'+extIn+'_'+stepId,field:'item',value:'{{action.unregistered}}'}),
      row(7,{id:snapshot,table:'var__m_'+output+'_'+snapshot,field:'result',value:'{{step['+cid(stepId)+'].value}}'})
    ],
    [scripts]:[]
  };
}
module.exports={actionTables};

if (require.main===module) {
  const read=name=>fs.readFileSync(require.resolve('../enterprise/servicenow/'+name),'utf8');
  const program=new vm.Script('Object.hasOwn=Number.isInteger=Array.prototype.includes=undefined;\n'+
    read('version.js')+'\n'+read('action-reader.js')+'\nreadFlokyAction(snapshot,parent,pin)');
  const snapshot=synthetic(111),parent=synthetic(112),first=synthetic(113),second=synthetic(114);
  const script='(function execute(inputs, outputs) { outputs.value = inputs.item; })(inputs, outputs);';
  const source='{{action.unregistered}}',returned='{{step['+cid(first)+'].value}}';
  const expected={inputs:['unregistered'],steps:[
    {cid:cid(first),kind:'script',inputs:{item:source},script,outputs:['value']}
  ],outputs:{result:returned}};
  function fixture(log=false) {
    const tables=actionTables(snapshot,parent,first,script),pin={parent,steps:[first]};
    if(log) {
      tables[stepTable].unshift(row(114,{action:snapshot,order:'2',cid:cid(second),step_type:logType,
        active:'1',error_handling_type:'1'}));
      tables[mapping].push(row(8,{id:second,table:'var__m_sys_flow_step_definition_input_'+logType,
        field:'log_message',value:returned}));
      pin.steps.push(second);
    }
    return {tables,pin};
  }
  function run(f) {
    const reads=[],counts={},logs=[];
    const log=()=>logs.push(true);
    class Secure {
      constructor(table){this.table=table;this.filters=[];}
      isValid(){return Object.hasOwn(f.tables,this.table);}
      isValidField(key){return f.invalid!==this.table+'.'+key;}
      addQuery(...args){this.filters.push(args);}
      setLimit(n){this.limit=n;}
      query(){
        const table=this.table;
        counts[table]=(counts[table]||0)+1;
        f.before?.(table,counts[table]);
        reads.push([table,...this.filters,this.limit]);
        this.rows=f.tables[table].filter(row=>this.filters.every(([field,op,list])=>
          f.wrongOwner===table || (op==='IN'?list.split(',').includes(row[field]):row[field]===op)
        )).slice(0,this.limit);
        if(counts[table]===2)this.rows.reverse();
      }
      next(){this.row=this.rows.shift();return !!this.row;}
      canRead(){return this.table!==f.denied;}
      getElement(key){return {canRead:()=>!f.hidden?.(this.table,key,counts[this.table])};}
      getValue(key){return this.row[key]??null;}
    }
    const model=program.runInNewContext({snapshot,parent,pin:f.pin,GlideRecordSecure:Secure,
      gs:{log,warn:log,info:log,error:log},console:{log,warn:log,error:log}},
    {timeout:1500,contextCodeGeneration:{strings:false,wasm:false}});
    assert.equal(logs.length,0);
    return {model:JSON.parse(JSON.stringify(model)),reads,counts};
  }
  test('only fixed frozen rows are read twice and raw code stays inert',()=>{
    const f=fixture();
    const code='gs.warn("SYNTHETIC_PRIVATE");';
    f.tables[values][0].value=code;
    const result=run(f);
    assert.deepEqual(result.model,{...expected,steps:[{...expected.steps[0],script:code}]});
    const filters={
      [snapshotTable]:['sys_id',snapshot],[stepTable]:['action',snapshot],
      [input]:['model',snapshot],[output]:['model',snapshot],[extIn]:['model_id',first],
      [extOut]:['model_id',first],[scripts]:['instance',first],
      [values]:['document_key','IN',[snapshot,first].join(',')],[mapping]:['id','IN',[snapshot,first].join(',')]
    };
    assert.equal(result.reads.length,18);
    for(const [table,filter,limit] of result.reads) {
      assert.deepEqual(filter,filters[table]);
      assert.equal(result.counts[table],2);
      assert.ok(Number.isInteger(limit) && limit>0 && limit<=177);
    }
    assert.ok(!JSON.stringify(result.model).includes(first));
    assert.deepEqual(run(fixture()).model,expected);
  });
  test('log consumes only prior output and a declared snapshot output may use its variable ID',()=>{
    const f=fixture(true),t=f.tables;
    t[values].push(row(12,{document:stepTable,document_key:first,
      variable:'74315b04b3201300176b051a16a8dc2b',value:'instance'}));
    t[values].push(row(13,{document:stepTable,document_key:second,
      variable:'ab123adbc712220061f553c6f0976387',value:'info'}));
    t[mapping].splice(1,1);
    t[values].push(row(14,{document:snapshotTable,document_key:snapshot,
      variable:t[output][0].sys_id,value:returned}));
    const log={cid:cid(second),kind:'log',message:returned};
    assert.deepEqual(run(f).model,{...expected,steps:[...expected.steps,log]});
    t[values].push(row(15,{document:stepTable,document_key:second,variable:messageVariable,value:'fixed'}));
    assert.equal(run(f).model,null);
    t[mapping].pop();
    assert.deepEqual(run(f).model.steps[1],{...log,message:'fixed'});
    t[values].at(-1).value=returned;
    assert.equal(run(f).model,null);
  });
  test('case-sensitive scalar ports retain exact spelling and do not absorb unrelated working-copy rows',()=>{
    const f=fixture(),t=f.tables;
    t[input][0].element='RequestId';
    t[extIn][0].element='Item';
    t[extIn][0].attributes='element_mapping_provider=com.glide.flow_design.action.data.FlowDesignVariableMapper,'+
      'uiType=string,uiTypeLabel=String';
    t[mapping][0].field='Item';
    t[mapping][0].value='{{action.RequestId}}';
    t[output][0].attributes='pwd2droppable=true,uiType=string,uiUniqueId='+snapshot+'-result';
    t[stepTable].push({...t[stepTable][0],action:parent,sys_id:second});
    t[mapping].push({...t[mapping][0],id:second,value:'SYNTHETIC_PRIVATE'});
    t[scripts].push(row(20,{instance:second,input_name:'item',script:'SYNTHETIC_PRIVATE'}));
    const model=run(f).model;
    assert.deepEqual(model.inputs,['RequestId']);
    assert.deepEqual(model.steps[0].inputs,{Item:'{{action.RequestId}}'});
    assert.ok(!JSON.stringify(model).includes('SYNTHETIC_PRIVATE'));
  });
  test('missing, malformed or unapproved inventories fail before any table is accessed',()=>{
    for(const pin of [null,{},[],{parent:second,steps:[first]},...[
      [],[first,first],[parent],[snapshot],['X'.repeat(32)],['SYNTHETIC_PRIVATE'],
      Array.from({length:17},(_,i)=>synthetic(901+i))
    ].map(steps=>({parent,steps}))]) {
      const result=run({...fixture(),pin});
      assert.equal(result.model,null);
      assert.deepEqual(result.reads,[]);
    }
  });
  test('step inventory requires exact owner, identity, ordering, activation, mode and type',()=>{
    for(const mutate of [
      f=>f.tables[snapshotTable][0].parent_action=first,
      f=>f.tables[snapshotTable][0].sys_mod_count='',
      f=>f.tables[stepTable][0].action=parent,
      f=>f.tables[stepTable][0].active='0',
      f=>f.tables[stepTable][0].order='1',
      f=>f.tables[stepTable][0].cid=cid(first),
      f=>f.tables[stepTable][0].error_handling_type='2',
      f=>f.tables[stepTable][0].step_type=synthetic(24),
      f=>f.pin.steps.reverse(),
      f=>f.pin.steps.pop(),
      f=>f.tables[stepTable].shift()
    ]) {
      const f=fixture(true);
      mutate(f);
      assert.equal(run(f).model,null);
    }
  });
  test('wrong owner, field denial and late revocation cannot produce a partial definition',()=>{
    for(const table of [snapshotTable,stepTable,input,output,extIn,extOut,values,mapping]) {
      const f=fixture();
      assert.equal(run({...f,denied:table}).model,null);
      assert.equal(run({...f,invalid:table+'.sys_mod_count'}).model,null);
      for(const field of Object.keys(f.tables[table][0])) {
        assert.equal(run({...f,hidden:(t,k,n)=>t===table && k===field && n===2}).model,null,table+'.'+field);
      }
    }
    const f=fixture();
    f.tables[values][0].document_key=parent;
    assert.equal(run({...f,wrongOwner:values}).model,null);
    delete f.tables[scripts];
    assert.equal(run(f).model,null);
  });
  test('script overrides, ambiguous declarations, unsafe names and nonlocal pills remain unresolved',()=>{
    for(const mutate of [
      t=>t[scripts].push(row(22,{instance:first,input_name:'item',script:'SYNTHETIC_PRIVATE'})),
      t=>t[extIn][0].model=parent,t=>t[output][0].model_id=parent,
      t=>t[extOut][0].model_table=snapshotTable,t=>t[extIn][0].default_value='private',
      t=>t[extIn][0].name='arbitrary',t=>t[input][0].active='0',
      t=>t[extOut][0].attributes='complexObjectSchema=true',
      t=>t[extOut][0].attributes='co_type_name=FD123',
      t=>t[extOut][0].attributes='uiType=string,uiType=string',
      t=>t[input][0].element='constructor',t=>t[output][0].element='__proto__',
      t=>t[values][0].document=snapshotTable,t=>t[values][0].variable=messageVariable,
      t=>t[values][0].value=' '.repeat(16385),
      t=>t[values].push({...t[values][0],sys_id:synthetic(22)}),
      t=>t[values].push(row(22,{document:stepTable,document_key:first,variable:'74315b04b3201300176b051a16a8dc2b',value:'mid'})),
      t=>t[extIn].push({...t[extIn][0],sys_id:synthetic(22)}),
      t=>t[mapping].push({...t[mapping][0],sys_id:synthetic(22)}),
      t=>t[mapping][0].table='var__m_'+extIn+'_'+parent,
      t=>t[mapping][0].field='Item',t=>t[mapping][0].value='{{action.Unregistered}}',
      t=>t[mapping][0].value='{{action.unregistered}} trailing',
      t=>t[mapping][0].value='{{action.unregistered|String}}',
      t=>t[mapping][0].value=returned,t=>t[mapping][1].value='{{step['+cid(second)+'].value}}',
      t=>t[mapping][1].value='{{step['+cid(first)+'].Value}}',
      t=>t[mapping].pop(),t=>t[extOut].pop(),t=>t[values].pop()
    ]) {
      const f=fixture();
      mutate(f.tables);
      assert.equal(run(f).model,null);
    }
  });
  test('reread detects raw changes without a counter bump, late overrides and equivalent remappings',()=>{
    for(const mutate of [
      t=>t[snapshotTable][0].sys_mod_count='2',
      t=>t[stepTable][0].sys_mod_count='2',
      t=>t[values][0].value+=' ',
      t=>t[extOut][0].attributes='uiType=string',
      t=>t[mapping][0].sys_id=synthetic(200),
      t=>t[output][0].sys_id=synthetic(201),
      t=>t[scripts].push(row(202,{instance:first})),
      t=>t[input].push(port(203,input,snapshot,'other'))
    ]) {
      const f=fixture();
      f.before=(table,n)=>{if(table===snapshotTable && n===2)mutate(f.tables);};
      assert.equal(run(f).model,null);
    }
  });
}
