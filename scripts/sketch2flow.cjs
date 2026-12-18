// Development-only projection of a single BigDocs-Sketch2Flow annotation.
// Accept a JSON row without downloading images. Never infer Studio IDs, inputs or edges.
function sketch(row) {
  const text=row?.annotations?.[0];
  if(row?.task!=='Sketch2Flow' || !Array.isArray(row.annotations) || row.annotations.length!==1 ||
    typeof text!=='string' || text.length>250000) throw Error('invalid annotation');
  const json=text.trim().replace(/^```json\s*([\s\S]*?)\s*```$/i,'$1');
  const data=JSON.parse(json);
  if(!['flow','subflow'].includes(data?.type) || !Array.isArray(data.components) ||
    data.components.length>1000) throw Error('invalid components');
  const key=v=>typeof v==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v)?v:null;
  const components=data.components.map((c,i)=>{
    if(!key(c?.category) || !key(c.definition) || c.order!=null && Number(c.order)!==i+1)
      throw Error('bad component order or definition');
    return {position:i+1,type:key(c.category),definition:key(c.definition)};
  });
  const kinds={IF:'if',ELSEIF:'elseif',ELSE:'else',FOREACH:'loop',DOUNTIL:'loop',
    PARALLEL:'parallel',PARALLELBLOCK:'branch',TRY:'try',CATCH:'catch',END:'end'};
  const nodes=components.map(c=>({id:'sketch-'+c.position,stepNumber:c.position,
    type:c.type==='flowlogic' && Object.hasOwn(kinds,c.definition)?kinds[c.definition]:c.type,
    definitionId:null,action:null,inputs:[],partial:true,parentId:null,condition:null}));
  // Sketch order does not establish parentage. Emit only linear action-only
  // adjacency when there are no logic boundaries or subflow calls.
  const linear=nodes.every(n=>n.type==='action');
  const edges=linear?nodes.map((n,i)=>({from:nodes[i-1]?.id || null,to:n.id,kind:i?'next':'start'})):[];
  return {schemaVersion:'1.0',source:'ServiceNow/BigDocs-Sketch2Flow',identifier:key(row.identifier),origin:key(row.source),
    type:data.type,trigger:key(data.trigger?.type),partial:true,components,nodes,edges,dependencies:[],
    diagnostics:[{step:null,code:'reviewPartial'}]};
}
module.exports=sketch;
