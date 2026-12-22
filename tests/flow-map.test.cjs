const test=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['review-paths','review-execution','review-evidence','flow-review','verification-contract',
  'verification-engine','flow-map-paths','flow-map-patterns','flow-map-structure','flow-map'])require('../extension/'+file+'.js');
const {fixture,guard}=require('./verification-fixtures.cjs');
const {approvalLoop}=require('./map-sample.cjs');
const {empty,approvals}=require('./advanced-fixtures.cjs');
const M=globalThis.flokyFlowMap,C=globalThis.flokyContract;
function prepare(f){
  const report=globalThis.flokyFlowReview.analyze(f.tree,f.saved);
  return {map:M.build(report),report};
}
const paths=map=>map.routes.map(r=>r.frames.map(x=>x.n.stepNumber));
test('Map keeps a complete branch chain and plays each outcome through its join',()=>{
  const {map}=prepare(fixture());
  assert.deepEqual(paths(map),[[1,2,3,6],[1,2,4,5,6],[1,6]]);
  assert.deepEqual(map.blocks.map(b=>b.nodes.map(n=>n.stepNumber)),[[1,2,3,4,5],[6]]);
  assert.equal(map.routes[1].frames[1].taken,false);
  assert.equal(map.routes[0].uncertain,false);
});
test('Projection has no original IDs, titles, script text, arbitrary names, amounts or custom tables',()=>{
  const {f}=approvals();
  f.saved.trigger.table='x_private_company';
  f.steps.at(-1).inputs.push({name:'secret',value:'someone@example.org',refs:[]});
  const {map}=prepare(f),text=M.project(map,'ko');
  assert.doesNotMatch(text,/private|secret|example.org|1000000|card-|row-|granted|Private/i);
  assert.match(text,/ask_for_approval/);
  assert.ok(paths(map).some(r=>r.includes(4)));
  assert.ok(paths(map).some(r=>r.includes(2)&&!r.includes(4)));
});
test('Skipped branch cannot overwrite a state, a real join can, and unknown guards stay hypothetical',()=>{
  const f=empty();
  const write=state=>[{name:'record',direct:true,refs:[{source:'trigger',output:'current'}]},
    {name:'values',state,refs:[]}];
  f.add('test','if','',guard('priority',1));
  f.add('failed','action','test',write('state=failed'),'update');
  f.add('otherwise','else');
  f.add('closed','action','otherwise',write('state=closed'),'update');
  function lint(){const {map,report}=prepare(f);return M.lint(report,map);}
  assert.deepEqual(lint(),[]);
  f.add('finish','action','',write('state=closed'),'update');
  assert.equal(lint()[0].source,'card-failed');
  f.steps[0].inputs=[];
  assert.ok(prepare(f).map.routes.every(r=>r.uncertain));
  f.steps[1].inputs[0].direct=false;
  assert.deepEqual(lint(),[]);
});
test('End does not fall through, hidden guards are sampled and trace count bounded',()=>{
  const f=empty();
  f.add('a','if');f.add('stop','end','a');f.add('b','action','',[],'log');
  assert.deepEqual(paths(prepare(f).map),[[1,2],[1,3]]);
  for(let i=0;i<18;i++)f.add('more'+i,'if');
  const {routes}=prepare(f).map;
  assert.ok(routes.length<=24);
  for(const value of [true,false])
    assert.ok(routes.some(r=>r.frames.some(x=>x.n.id==='more6'&&x.taken===value)));
});
test('Codex cannot omit, reorder, invent, or duplicate steps or rewrite verdicts',()=>{
  const {map}=prepare(fixture());
  const valid={summary:'Routing',groups:[{through:2,title:'Notify',purpose:'Route',evidence:3}],
    routes:map.routes.map((r,i)=>({id:i+1,situation:'Case '+i,action:'Log',evidence:6})).reverse(),
    branches:[1,2,4].map(step=>({step,description:'Branch'}))};
  const parse=v=>C.parseMap(JSON.stringify({...valid,...v}),map);
  assert.deepEqual(parse({}).groups[0].nodes,map.flow.nodes);
  assert.equal(parse({}).routes.get(map.routes[0]).situation,'Case 0');
  for(const patch of [{id:1},{id:4},{evidence:3},{action:' '},{situation:'a\nb'},{steps:[3]}])
    assert.throws(()=>parse({routes:[{...valid.routes[0],...patch},...valid.routes.slice(1)]}));
  assert.throws(()=>parse({routes:[]}));
  for(const bad of [{groups:[]},{groups:valid.groups.concat(valid.groups)},{verdict:'PASS'},
    {branches:[]},{branches:valid.branches.concat(valid.branches)},{groups:[{...valid.groups[0],evidence:17}]}])
    assert.throws(()=>parse(bad));
});

test('40-step map continues after verified variable assignments and explores deep exits',()=>{
  const {map,report}=prepare(approvalLoop());
  assert.ok(report.issues.some(i=>i.code==='reviewPropertyRecordUnknown'));
  assert.match(M.project(map,'ko'),/"role":"set_flow_variables"/);
  const projected=M.project(map,'ko'),{routes}=JSON.parse(projected);
  assert.doesNotMatch(projected,/"hint":"group_empty"/);
  assert.match(projected,/"hint":"send_notification"/);
  assert.doesNotMatch(projected,/support|private|members|card-|row-/i);
  assert.deepEqual(routes.map(r=>r.steps),paths(map));
  assert.deepEqual(routes.map(r=>r.falseAt),map.routes.map(r=>r.frames.filter(f=>f.taken===false).map(f=>f.n.stepNumber)));
  assert.ok(routes.every(r=>r.assumed));
  assert.ok(map.routes.every(r=>!r.truncated));
  const traces=paths(map);
  assert.ok(traces.some(t=>t.join(',')==='1,2,3,4,5'));
  assert.ok(traces.some(t=>t.join(',')==='1,2,3,6,7'));
  assert.ok(map.routes.every(r=>r.uncertain));
  assert.deepEqual([...new Set(traces.flat())].sort((a,b)=>a-b),Array.from({length:40},(_,i)=>i+1));
  for(const t of traces){
    assert.equal(new Set(t).size,t.length);
    for(const stop of [5,27,35,38,40])if(t.includes(stop))assert.equal(t.at(-1),stop);
    if(t.includes(20))assert.equal(t.filter(i=>[13,15,17,19].includes(i)).length,1);
    if(t.includes(39))assert.ok(!t.includes(22));
  }
  assert.ok(traces.length<=24);
});
test('A display name cannot turn unknown or nested control logic into an assignment',()=>{
  const f=empty();
  f.add('step','logic');f.tree[1].name='Set Flow Variables';
  f.add('next','action');
  assert.deepEqual(paths(prepare(f).map),[[1]]);
  assert.ok(prepare(f).map.routes[0].truncated);
  f.steps[0].assignment=true;
  f.tree[1].name='Renamed';
  assert.deepEqual(paths(prepare(f).map),[[1,2]]);
  f.steps[1].parent='step';f.tree[2].parent=f.tree[1].id;
  assert.deepEqual(paths(prepare(f).map),[[1]]);
});

test('Same exit distinguishes arbitrary output fields without revealing pill names',()=>{
  const f=empty();
  f.add('validate','action');
  for(const [id,type,field,op,value] of [['user','if','first_private_flag','=',false],['latest','elseif','other_private_flag','!=',true]]){
    const ref={source:'validate',output:field};
    f.add(id,type,'',[{name:'condition',refs:[ref],tests:[{...ref,op,value}]}]);
    f.tree.at(-1).name='Configuration Cancelled';
    f.add(id+'task','action',id);
  }
  f.add('done','action','',[],'log');
  const {map}=prepare(f);
  const projected=M.project(map,'ko'),{blocks,routes}=JSON.parse(projected);
  const guards=blocks.flat().filter(n=>n.predicate);
  assert.deepEqual(guards.map(n=>n.predicate),[
    {kind:'output',source:1,field:1,op:'=',value:false},
    {kind:'output',source:1,field:2,op:'!=',value:true}
  ]);
  assert.doesNotMatch(projected,/first_private_flag|other_private_flag|configuration_cancelled|Private/);
  assert.deepEqual(routes.find(r=>r.steps.includes(3)).distinguishingSteps,[2]);
  assert.deepEqual(routes.find(r=>r.steps.includes(5)).distinguishingSteps,[4]);
  assert.deepEqual(routes.find(r=>r.steps.includes(5)).falseAt,[2]);
  assert.equal(routes.find(r=>r.steps.includes(3)).falseAt.includes(4),false);
});

test('Legacy Studio comparisons replace hints only in the map and never reclassify verifier evidence',()=>{
  const f=empty();
  f.add('task','action');f.add('status','if');f.tree.at(-1).name='Configuration Cancelled';
  f.add('write','action','status',[],'update');
  const {map,report}=prepare(f),before=JSON.stringify([...report.rows]),traces=paths(map);
  assert.doesNotMatch(M.project(map,'ko'),/configuration_cancelled|predicate/);
  M.applyConditions(map,[{id:'status',expression:[{source:1,output:'p1',op:'=',type:'choice',
    choices:['p2','p3'],value:'p2',fieldLabel:'Private field',valueLabel:'Private value'}]}]);
  const text=M.project(map,'ko');
  assert.doesNotMatch(text,/private|p1|p2|configuration_cancelled/i);
  assert.deepEqual(JSON.parse(text).blocks.flat()[1].predicate,{kind:'output',source:1,field:1,op:'='});
  assert.deepEqual(paths(map),traces);
  assert.equal(JSON.stringify([...report.rows]),before);
});

const variable=(output,value=true,join='^NQ')=>({source:'flow_variable',output,op:'=',type:'boolean',value,join});
const boolean=(source,output,value=true,join='^NQ')=>({...variable(output,value,join),source});
const compare=(...tests)=>[{name:'condition',tests,refs:tests.map(({source,output})=>({source,output}))}];
function write(f,id,parent,...inputs){
  f.add(id,'logic',parent,inputs.map(i=>({refs:[],type:'boolean',...i})));
  f.steps.at(-1).assignment=true;
}

test('A later flag guard can only follow the last executed assignment, independently of captions',()=>{
  const f=empty();
  write(f,'init','',{name:'custom_stop',boolean:false});
  f.add('read','action');
  f.add('bad','if','',compare(boolean('read','healthy',false)));
  write(f,'set','bad',{name:'custom_stop',boolean:true});
  f.add('exit','if','',compare(variable('custom_stop')));
  f.add('stop','end','exit');
  f.add('continue','action','',[],'log');
  const {map}=prepare(f);
  assert.deepEqual(paths(map),[[1,2,3,4,5,6],[1,2,3,5,7]]);
  assert.deepEqual(map.routes.map(r=>r.frames.find(x=>x.n.id==='exit').writers),[[4],[1]]);
  assert.ok(map.routes.every(r=>!r.uncertain));
  assert.doesNotMatch(M.project(map,'ko'),/custom_stop|healthy|Private/);
  write(f,'overwritten','',{name:'custom_stop',boolean:true});
  f.add('finish','if','',compare(variable('custom_stop',false)));
  assert.ok(prepare(f).map.routes.every(r=>!r.frames.some(x=>x.n.id==='finish'&&x.taken)));
});

test('Direct copies preserve the original producer. An unknown write invalidates only its own value',()=>{
  const f=empty();
  f.add('read','action');
  write(f,'copy','',{name:'checked',refs:[{source:'read',output:'ok'}],direct:true},{name:'enabled',boolean:true});
  f.add('a','if','',compare(boolean('read','ok')));
  f.add('b','if','',compare(variable('checked',false)));
  f.add('c','if','',compare(variable('enabled')));
  const first=prepare(f).map;
  assert.deepEqual(first.routes.map(r=>r.frames.slice(-3).map(x=>x.taken)),[[true,false,true],[false,true,true]]);
  f.steps[1].inputs[0]={name:'checked',refs:[],property:true};
  const second=prepare(f).map;
  assert.equal(second.routes.length,4);
  assert.ok(second.routes.every(r=>r.uncertain && r.frames.at(-1).taken));
});

test('Repeated integer tests and negated OR clauses share one output domain',()=>{
  const f=empty();f.add('stock','action');
  const test=(op,value,join='^NQ')=>({source:'stock',output:'balance',type:'integer',op,value,join});
  f.add('outside','if','',compare(test('<',2),test('>',4,'^OR')));
  f.add('inside','if','',compare(test('>=',2),test('<=',4,'^')));
  const {map}=prepare(f);
  assert.deepEqual(map.routes.map(r=>r.frames.slice(1).map(x=>x.taken)),[[true,false],[false,true]]);
});

test('Studio Intake pattern: exit only when all checks pass or a task set the cancellation flag',()=>{
  // Minimized read-only Studio structure. No relation is inferred from the text of a step.
  const f=empty(),facts=[];
  const add=(id,type,parent='')=>{f.add(id,type,parent);return f.steps.length;};
  const assign=(id,parent,writes)=>{write(f,id,parent);facts.push({id,writes});};
  const check=(id,type,parent,expression)=>{add(id,type,parent);facts.push({id,expression});};
  assign('init','',[{name:'stop',value:false}]);
  add('retry','loop');f.tree.at(-1).studioType='DOUNTIL';
  const probe=add('probe','action','retry'),outputs=['one','two','three'];
  assign('copy','retry',outputs.map(output=>({name:output,ref:{source:probe,output}})));
  for(const [i,key] of outputs.entries()){
    check(key,i?'elseif':'if','retry',[boolean(probe,key,false)]);
    const task=add('task'+key,'action',key);
    check('failed'+key,'if',key,[boolean(task,'done',false)]);
    assign('set'+key,'failed'+key,[{name:'stop',value:true}]);
  }
  facts.push({id:'retry',expression:[variable('one'),variable('two',true,'^'),variable('three',true,'^'),variable('stop')]});
  check('cancel','if','',[variable('stop')]);
  add('end','end','cancel');add('approve','action');
  const {map}=prepare(f);
  M.applyConditions(map,facts);
  assert.equal(map.routes.length,4);
  assert.deepEqual(map.bounds.repeat,[2]);
  for(const route of map.routes){
    const keys=route.frames.map(f=>f.n.id);
    assert.equal(route.uncertain,false);
    assert.equal(keys.includes('approve'),!keys.some(s=>s.startsWith('task')));
    assert.equal(keys.includes('end'),keys.some(s=>s.startsWith('set')));
    assert.ok(!keys.includes('tasktwo')||!keys.includes('three'));
  }
  assert.doesNotMatch(M.project(map,'ko'),/stop|probe|done|tasktwo/);
});

test('Known false Do Until exits cannot be played, and a break bypasses the footer',()=>{
  const f=empty();
  write(f,'init','',{name:'ready',boolean:false});
  f.add('try','loop','',compare(variable('ready')));f.tree.at(-1).studioType='DOUNTIL';
  f.add('inside','action','try',[],'log');f.add('after','action','',[],'log');
  assert.deepEqual(paths(prepare(f).map),[]);
  f.tree[3].kind='exitloop';f.steps[2].type='logic';
  assert.deepEqual(paths(prepare(f).map),[[1,2,3,4]]);
});

test('Legacy map recomputes the sample after pruning conflicting branches and incomplete loop exits',()=>{
  const f=empty();
  const facts=[];
  // Synthetic reconstruction of the 68-step branching structure. 20 and
  // 45 display loop footers. Unknown LIKE filters remain unresolved.
  const parent={};
  for(const [p,lo,hi] of [[6,7,9],[12,13,23],[13,14,19],[17,18,18],[21,22,23],[25,26,48],[26,27,44],[30,31,34],[33,34,34],[35,36,39],[38,39,39],[40,41,44],[43,44,44],[46,47,48],[50,51,70],[52,53,57],[58,59,70],[63,64,66],[67,68,70]])
  for(let j=lo;j<=hi;j++)parent[j]=String(p);
  for(let i=1;i<=70;i++){
   if([20,45].includes(i))continue;
   const kind=[6,12,17,21,25,30,33,38,43,46,50,52,63].includes(i)?'if':[35,40].includes(i)?'elseif':[58,67].includes(i)?'else':[13,26].includes(i)?'loop':[9,23,48,57].includes(i)?'end':[2,4,11,18,29,34,39,44,59].includes(i)?'logic':'action';
   f.add(String(i),kind,parent[i]||'');
   f.steps.at(-1).order=f.tree.at(-1).number=i;
   if(kind==='logic')f.steps.at(-1).assignment=true;
   if(kind==='loop')f.tree.at(-1).studioType='DOUNTIL';
  }
  const report=globalThis.flokyFlowReview.analyze(f.tree,f.saved);
  const make=(source,output,value=true,join='^NQ')=>({source,output,value,op:'=',type:'boolean',join});
  const v=(key,val=true,join)=>make('flow_variable',key,val,join);
  const set=(i,writes)=>facts.push({id:String(i),writes});
  const cond=(i,...expression)=>facts.push({id:String(i),expression});
  const flags=['instance','user','intake'];
  set(11,[...flags,'cancel'].map(name=>({name,value:false})));
  for(const id of [18,34,39,44])set(id,[{name:'cancel',value:true}]);
  set(29,flags.map(name=>({name,ref:{source:28,output:name}})));
  for(const id of [2,4,59])set(id,[{name:'unused'+id}]);
  cond(6,make(5,'empty'));
  const choice=(source,value,join='^NQ',op='=')=>({source,output:'type',value,join,op,type:'choice',choices:['group','manual','reject']});
  const like={op:'LIKE',join:'^'};
  cond(12,choice(10,'group'),like);
  cond(13,v('cancel'),choice(19,'group'),like,choice(19,'manual'),choice(19,'reject','^OR'));
  for(const i of [17,33,38,43])cond(i,make(i-1,'incomplete'));
  for(const i of [21,46])cond(i,v('cancel'));
  cond(25,choice(24,'manual','^NQ','!='),choice(24,'reject','^','!='));
  cond(26,v('instance'),v('user',true,'^'),v('intake',true,'^'),v('cancel'));
  for(const [i,k] of [30,35,40].entries())cond(k,make(28,flags[i],false));
  cond(50,make(49,'approved'));
  cond(52,choice(51,'manual'),choice(51,'reject','^OR'),v('instance',false),v('user',false,'^OR'),v('intake',false,'^OR'),choice(51,'group'),like);
  cond(63,{op:'!=',join:'^NQ'});

  const map=M.build(report);
  M.applyConditions(map,facts);
  assert.equal(map.flow.nodes.length,68);
  assert.equal(map.bounds.bounded,false);
  const checked=map.routes.filter(r=>!r.uncertain);
  assert.equal(checked.length,8);
  assert.equal(map.routes.filter(r=>r.uncertain).length,12);
  const hit=(r,step)=>r.frames.some(f=>f.n.stepNumber===step);
  for(const r of map.routes){
    if(hit(r,18))assert.equal(r.frames.at(-1).n.stepNumber,23);
    if([34,39,44].some(n=>hit(r,n)))assert.equal(r.frames.at(-1).n.stepNumber,48);
    if(!hit(r,29))assert.ok(!hit(r,63));
  }
  for(const n of [34,39,44])assert.ok(checked.some(r=>hit(r,n)));
  assert.ok(checked.every(r=>!hit(r,13)&&!hit(r,63)));
  assert.ok(checked.some(r=>hit(r,29)&&hit(r,49)));
});

test('Nested choice, scripted flag and shared tail stay independent of labels and step IDs',()=>{
  const f=empty();
  f.add('gate','if');
  write(f,'save','gate',{name:'flag'});
  f.add('edit','action','gate');
  f.add('active','if','gate');
  for(const id of ['one','two'])f.add(id,'action','active');
  f.add('otherwise','else','gate');
  for(const id of ['three','four','five'])f.add(id,'action','otherwise');
  f.add('shared','action','gate');
  f.add('stop','end','gate');
  const {map}=prepare(f);
  M.applyConditions(map,[
    {id:'gate',expression:[{source:'trigger',output:'p0',type:'choice',value:'p1',choices:['p1','p2'],
      op:'=',fieldLabel:'Custom region',valueLabel:'East'}]},
    {id:'save',writes:[{name:'p3',runtime:true}]},
    {id:'active',expression:[{...variable('p3'),fieldLabel:'OddFlag'}]}
  ]);
  assert.deepEqual(paths(map),[[1],[1,2,3,4,5,6,11,12],[1,2,3,4,7,8,9,10,11,12]]);
  assert.deepEqual(map.routes.map(r=>r.runtime),[[],[2],[2]]);
  assert.deepEqual(map.routes.map(r=>r.uncertain),[false,true,true]);
  assert.deepEqual(map.routes[1].frames[3].writers,[2]);
  assert.deepEqual(map.routes[2].contrast.map(f=>f.n.stepNumber),[4]);
  assert.doesNotMatch(M.project(map,'ko'),/OddFlag|Custom region|East|p3/);
  M.applyConditions(map,[{id:'save',writes:[{name:'p3',value:false}]}]);
  assert.equal(map.routes.length,2);
  assert.ok(map.routes.every(r=>!r.uncertain&&!r.frames.some(f=>f.n.id==='one')));
});

test('A runtime boolean keeps the same value across guards until reassigned',()=>{
  const f=empty();
  write(f,'script','',{name:'flag'});
  f.add('a','if','',compare(variable('flag')));
  f.add('b','if','',compare(variable('flag',false)));
  const {map}=prepare(f);
  M.applyConditions(map,[{id:'script',writes:[{name:'flag',runtime:true}]}]);
  assert.deepEqual(map.routes.map(r=>r.frames.slice(1).map(f=>f.taken)),[[true,false],[false,true]]);
  assert.ok(map.routes.every(r=>r.uncertain && r.runtime[0]===1));
});


test('Parallel previews follow one matching lane at a time and do not assert completion after its join',()=>{
  const f=empty();
  f.add('start','action');
  f.add('parallel','parallel');
  for(const lane of ['a','b','c']){
    f.add(lane,'logic','parallel');
    f.add(lane+'First','action',lane);
    f.steps.at(-1).laneOrder=f.steps.length-1;
    if(lane==='a')f.add('check','if',lane);
    f.add(lane+'Last','action',lane==='a'?'check':lane);
    if(lane!=='c')f.add(lane+'End','end',lane);
  }
  f.add('joined','action');
  const map=M.build(globalThis.flokyFlowReview.analyzeMap(f.tree,f.saved));
  assert.deepEqual(paths(map),[[1,2,3,4,5,6,7],[1,2,8,9,10,11],[1,2,12,13,14],[1,2,3,4,5,7]]);
  assert.deepEqual(map.routes.map(r=>r.lanes),[[3],[8],[12],[3]]);
  assert.ok(map.routes.every(r=>r.uncertain&&r.unknown.includes(2)));
  assert.deepEqual(map.routes.map(r=>r.truncated),[false,false,true,false]);
  assert.doesNotMatch(M.project(map,'ko'),/aFirst|bFirst|Private/);
  for(const step of f.steps)delete step.laneOrder;
  assert.deepEqual(paths(prepare(f).map),[[1,2,15]]);
});
