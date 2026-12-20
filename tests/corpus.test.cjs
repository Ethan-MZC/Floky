const test=require('node:test');
const assert=require('node:assert/strict');
const sketch=require('../scripts/sketch2flow.cjs');
const {describe,learn,candidates}=require('../scripts/corpus/patterns.cjs');

function example(name='internal',block=2){
  const components=[
    {category:'action',definition:name,order:1},
    {category:'flowlogic',definition:'IF',order:2,inputs:[{value:'{{1.secret}}={{1.secret}}'}]},
    {category:'action',definition:name,order:3,block,inputs:[{value:'{{1.private}} {{4.fake}} {{external.secret}}'}]}
  ];
  return sketch({task:'Sketch2Flow',annotations:[JSON.stringify({type:'flow',components})]});
}

test('Containment and data references never imply executable control edges',()=>{
  const flow=example();
  assert.equal(flow.nodes[2].parentId,flow.nodes[1].id);
  assert.equal(flow.dependencies.length,2);
  assert.equal(flow.unresolved,2);
  assert.deepEqual(flow.edges,[]);
  assert.doesNotMatch(JSON.stringify(flow),/private|secret|fake/);
  assert.deepEqual(describe(flow).motifs.map(m=>m.pattern),[
    'contains if [action]','data action > if same','data action > action cross'
  ]);
  for(const block of [1,3,0,-1,999,'2',false])assert.throws(()=>example('private',block),/invalid block/);
});

test('Renaming, rekeying and duplicating a workflow do not change its votes',()=>{
  const first=describe(example()),renamed=example('different');
  const newId=id=>id&&'new-'+id;
  for(const node of renamed.nodes){
    node.id=newId(node.id);node.parentId=newId(node.parentId);
    node.action='custom';node.label='sensitive';
  }
  for(const edge of renamed.dependencies){edge.from=newId(edge.from);edge.to=newId(edge.to);}
  const second=describe(renamed);
  assert.deepEqual(second,first);
  const {support,shapes}=learn([first,second,first]);
  assert.equal(shapes.size,1);
  const before=JSON.stringify(renamed);
  assert.equal(candidates(renamed,support,1).length,3);
  assert.deepEqual(candidates(renamed,support,2),[]);
  assert.equal(JSON.stringify(renamed),before);
  assert.doesNotMatch(JSON.stringify(second),/internal|custom|sensitive|different|new-/);
});

test('Moving a child to the root changes the signature. A dangling input fails closed',()=>{
  const plain=example();
  plain.nodes[2].parentId=null;
  assert.notEqual(describe(plain).shape,describe(example()).shape);
  plain.dependencies[0].from='missing';
  assert.throws(()=>describe(plain),/unknown reference/);
});

test('A parallel lane in a Studio map uses the same scope pattern as public annotations',()=>{
  const structure=sketch({task:'Sketch2Flow',annotations:[JSON.stringify({type:'subflow',components:[
    {category:'flowlogic',definition:'PARALLEL',order:1},
    {category:'flowlogic',definition:'PARALLELBLOCK',order:2,block:1},
    {category:'action',definition:'arbitrary',order:3,block:2},
    {category:'flowlogic',definition:'PARALLELBLOCK',order:4,block:1},
    {category:'action',definition:'another',order:5,block:4}
  ]})]});
  const {support}=learn([describe(structure)]);
  const studio={nodes:structure.nodes.map(n=>n.type==='branch'?{...n,type:'logic',laneStart:'child'}:n),
    edges:[{from:'sketch-1',to:'sketch-2'},{from:'sketch-1',to:'sketch-4'}],dependencies:[]};
  assert.deepEqual(candidates(studio,support,1).map(m=>m.steps),[[1,2,4],[2,3],[4,5]]);
  assert.equal(describe(studio).forks,1);
  assert.equal(describe(structure).forks,0);
});
