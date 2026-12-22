// Offline, name-independent structure index. Only closed sets of role and
// relation tokens enter the index. Never expose this as a feasibility test.
require('../../extension/flow-map-structure.js');
const {graph,features}=globalThis.flokyStructure;
function describe(flow){
  const g=graph(flow);
  const pairs=[],edges=[],motifs=[];
  for(const {kind,key,nodes} of features(g)){
    const pair=nodes[0]+'>'+nodes[1];
    if(kind==='control'){edges.push(pair);continue;}
    if(kind==='data')pairs.push(pair);
    motifs.push({pattern:key,nodes});
  }
  const shape=JSON.stringify([g.kinds,g.parents,pairs.sort(),edges.sort()]);
  return {shape,motifs,size:g.size,links:pairs.length,contained:g.parents.filter(i=>i>=0).length,
    controlLinks:edges.length,forks:g.out.filter(s=>s.size>1).length,merges:g.incoming.filter(s=>s.size>1).length,
    unknown:g.kinds.filter(k=>k==='unknown').length};
}

function learn(samples){
  const shapes=new Set(),support=new Map();
  for(const s of samples){
    if(!s.size||shapes.has(s.shape))continue;
    shapes.add(s.shape);
    for(const key of new Set(s.motifs.map(m=>m.pattern)))support.set(key,(support.get(key)||0)+1);
  }
  return {shapes,support};
}

// Candidate evidence for a local reviewer. Matching never mutates nodes or edges.
function candidates(flow,support,minShapes){
  return describe(flow).motifs.flatMap(m=>{
    const count=support.get(m.pattern)||0;
    return count>=minShapes?[{pattern:m.pattern,support:count,steps:m.nodes.map(i=>flow.nodes[i].stepNumber)}]:[];
  });
}
module.exports={describe,learn,candidates};
