const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['review-paths','review-execution','review-evidence','flow-review','verification-contract',
  'verification-engine','flow-map-paths','flow-map-patterns','flow-map-structure','flow-map'])require('../extension/'+name+'.js');
const A=globalThis.flokyStructure,M=globalThis.flokyFlowMap;
const {empty}=require('./advanced-fixtures.cjs');
const {approvalLoop}=require('./map-sample.cjs');
function flow(n,arcs){
  return {nodes:Array.from({length:n},(_,id)=>({id,type:'action',stepNumber:id+1})),
    edges:arcs.map(([from,to,kind])=>({from,to,kind})),dependencies:[]};
}
const build=f=>M.build(globalThis.flokyFlowReview.analyzeMap(f.tree,f.saved));

test('Finds the shared continuation even with a shortcut, loop and inner diamond',()=>{
  const f=flow(9,[[0,1],[0,2],[1,3],[1,4],[3,5],[4,5],[5,6],[2,6],[6,7],[7,6],[6,8]]);
  const {evidence:e}=A.analyze(f);
  assert.equal(e.get(0).join,6);
  assert.equal(e.get(1).join,5);
  assert.deepEqual([...e].filter(([,v])=>v.cyclic).map(([i])=>i),[6,7]);
  assert.equal(e.get(6).join,8);
  f.edges.push({from:4,to:8});
  assert.equal(A.analyze(f).evidence.get(0).join,8);
});

test('Separate exits, incomplete controls and non-returning loops do not imply a join',()=>{
  for(const tail of [[[2,2]],[[2,3,'unknown']],[[2,3],[2,null]],[[2,4]]]){
    const f=flow(5,[[0,1],[0,2],[1,3],...tail]);
    assert.equal(A.analyze(f).evidence.get(0).join,null);
  }
});

test('Postdominators agree with independent removal tests on generated acyclic graphs',()=>{
  let state=31;
  const next=()=>state=state*16807%2147483647;
  for(let trial=0;trial<30;trial++){
    const n=40+trial,edges=[];
    for(let i=0;i<n-1;i++){
      if(next()%5)edges.push([i,i+1]);
      if(next()%2)edges.push([i,i+1+next()%(n-i-1)]);
    }
    const f=flow(n,edges),{out}=A.graph(f),{evidence}=A.analyze(f);
    for(const [i,targets] of out.entries()){
      if(targets.size<2)continue;
      let expected=null;
      for(let removed=i+1;removed<n;removed++){
        const reachable=new Set([i]);
        let escaped=false;
        for(const v of reachable){
          if(!out[v].size){escaped=true;break;}
          for(const dest of out[v])if(dest!==removed)reachable.add(dest);
        }
        if(!escaped){expected=removed;break;}
      }
      assert.equal(evidence.get(i).join,expected);
    }
  }
});

test('Renaming all labels and instance IDs keeps sections, branch structure and path choices',()=>{
  const f=approvalLoop(),a=build(f);
  const key=x=>x?'copy_'+x:x;
  for(const n of f.tree){
    n.id=key(n.id);n.instance=key(n.instance);n.parent=key(n.parent);n.name='confidential '+n.number;
  }
  for(const row of f.steps){
    row.id=key(row.id);row.parent=key(row.parent);
    for(const input of row.inputs)for(const r of input.refs)r.source=key(r.source);
  }
  const b=build(f);
  const sections=m=>m.groups.map(g=>g.nodes.map(n=>n.stepNumber));
  assert.deepEqual(sections(a),sections(b));
  // Generic display hints may change with a localized action title.
  // Compare typed decisions, edges, attribution and routes independently.
  const projection=m=>JSON.parse(M.project(m,'ko'),(k,v)=>k==='hint'?undefined:v);
  assert.deepEqual(projection(a),projection(b));
  assert.deepEqual(A.features(A.graph(a.flow)),A.features(A.graph(b.flow)));
  assert.deepEqual(sections(b).flat(),Array.from({length:40},(_,i)=>i+1));
  assert.ok(sections(b).every(g=>g.length<=8));
  assert.doesNotMatch(M.project(b,'ko'),/confidential|copy_/);
});

test('Removing the corpus cannot change the routes, merge points or serialized guard facts',()=>{
  const index=globalThis.flokyPatternIndex;
  const f=approvalLoop(),before=build(f);
  try{
    globalThis.flokyPatternIndex={};
    const after=build(f);
    assert.equal(M.project(before,'ko'),M.project(after,'ko'));
    assert.ok([...before.structure.evidence.values()].some(m=>m.scope?.relaxed));
    assert.ok([...after.structure.evidence.values()].every(m=>!m.matches.length));
  }finally{globalThis.flokyPatternIndex=index;}
});

test('Long read-only Studio maps preserve every step, and new condition references refresh the graph',()=>{
  const f=empty();
  for(let i=0;i<130;i++)f.add('s'+i,i===65?'if':'action');
  const m=build(f);
  M.applyConditions(m,[{id:'s65',expression:[{source:64,type:'boolean',op:'=',output:'raw',value:true}]}]);
  assert.deepEqual(m.structure.evidence.get('s65').sources,['s63']);
  assert.equal(m.routes.length,2);
  assert.ok(m.routes.every(r=>r.frames.length===130));
  assert.deepEqual(m.groups.flatMap(g=>g.nodes),m.flow.nodes);
  assert.doesNotMatch(M.project(m,'ko'),/raw/);
});

test('A bounded sample can show both outcomes even far down a chain of independent guards',()=>{
  const f=empty(),count=100;
  for(let i=0;i<count;i++){
    f.add('g'+i,'if');
    f.add('a'+i,'action','g'+i);
  }
  f.add('done','end');
  const m=build(f);
  assert.equal(m.bounds.bounded,true);
  assert.equal(m.routes.length,24);
  const seen=new Set();
  for(const {frames} of m.routes){
    assert.equal(frames.at(-1).n.id,'done');
    for(const {n,taken} of frames)if(n.type==='if')seen.add(n.id+'='+taken);
  }
  for(let i=0;i<count;i++)for(const value of [true,false])assert.ok(seen.has('g'+i+'='+value));
});

test('Very deep graphs can be indexed without recursive traversal or a model call',()=>{
  const n=3000;
  const f=flow(n,Array.from({length:n-1},(_,i)=>[i,i+1]));
  const {evidence,groups}=A.analyze(f);
  assert.equal(evidence.size,n);
  assert.deepEqual(groups.flatMap(g=>g.nodes),f.nodes);
});

test('A large enclosing scope can be named as multiple business phases without leaking custom labels',()=>{
  const f=empty();
  f.add('decision','if');
  for(let i=0;i<19;i++)f.add('op'+i,'action','decision');
  const m=build(f);
  M.applyConditions(m,[{id:'op3',stage:'Awaiting Delivery'},{id:'op6',stage:'Private client review'}]);
  const text=M.project(m,'en');
  assert.doesNotMatch(text,/Private|client|op6|op3/);
  const {blocks}=JSON.parse(text);
  assert.ok(blocks.length>1&&blocks.every(b=>b.length<=8));
  assert.deepEqual(blocks.flat().map(n=>n.step),m.flow.nodes.map(n=>n.stepNumber));
  assert.equal(blocks.flat()[4].lifecycle,'awaiting_delivery');
});

test('Metadata is deduplicated, bounded and cannot certify an ACL failure or erase a Studio warning',async()=>{
  const fields=['u_old','u_old','u_locked','u_inherited','u_missing','u_invalid^OR','u_secret'].map((field,i)=>({id:String(i),table:'u_orders',field}));
  const calls=[];
  const results=await M.checkSchema(fields,[{id:'0',columns:[{...fields[0],missing:true}]}],async({field})=>{
    calls.push(field);
    if(field==='u_locked')throw Error('denied');
    if(field==='u_missing')return {error:'field_missing'};
    return {field:{name:field,type:'boolean'},owner:'task'};
  });
  assert.equal(calls.length,4);
  assert.deepEqual(results.map(c=>c.status),['warning','verified','unknown','verified','warning']);
  assert.equal(results[3].owner,'task');
  assert.equal(results[4].missing,false);
  assert.equal(results[4].absent,true);
  let count=0;
  const many=Array.from({length:66},(_,i)=>({...fields[0],field:'u_item'+i}));
  const bounded=await M.checkSchema(many,[],async()=>{count++;return null;});
  assert.equal(count,32);
  assert.equal(bounded.length,66);
});

test('A field warning only affects visiting traces and sends no instance identifiers or column names',async()=>{
  const f=empty();
  f.add('branch','if');f.add('op','action','branch',[
    {name:'table',schemaTable:'u_accounts',refs:[]},{name:'conditions',schemaFields:['u_currency'],refs:[]}]);
  f.add('next','action');
  const report=globalThis.flokyFlowReview.analyzeMap(f.tree,f.saved),m=M.build(report);
  const {targets,fields}=M.studioTargets(m,report);
  assert.equal(targets.filter(t=>t.predicate).length,1);
  const checks=await M.checkSchema(fields,[],async()=>({error:'field_missing'}));
  const before=m.routes.map(r=>r.frames.map(f=>f.n.id));
  M.applySchema(m,report,checks);
  M.applySchema(m,report,checks);
  assert.deepEqual(m.routes.map(r=>r.frames.map(f=>f.n.id)),before);
  assert.equal(m.routes.filter(r=>r.warnings.length).length,1);
  assert.equal(report.issues.filter(i=>i.schema).length,1);
  const text=M.project(m,'ko');
  assert.match(text,/"schemaWarning":true/);
  assert.doesNotMatch(text,/u_accounts|u_currency/);
});
