// Development-only projection of a single BigDocs-Sketch2Flow annotation.
// Preserve explicit containment and producer references without retaining input values.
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
    if(!key(c?.category) || typeof c.definition!=='string' || !c.definition.trim() ||
       c.order!=null && (!Number.isSafeInteger(c.order)||c.order!==i+1))
      throw Error('bad component order or definition');
    if(c.block!=null && (!Number.isSafeInteger(c.block)||c.block<1||c.block>i||
      data.components[c.block-1]?.category!=='flowlogic'||data.components[c.block-1].order!==c.block))
      throw Error('invalid block');
    return {position:i+1,type:key(c.category),definition:key(c.definition),block:c.block??null};
  });
  const kinds={IF:'if',ELSEIF:'elseif',ELSE:'else',FOREACH:'loop',DOUNTIL:'loop',
    PARALLEL:'parallel',PARALLELBLOCK:'branch',TRY:'try',CATCH:'catch',END:'end'};
  const nodes=components.map(c=>({id:'sketch-'+c.position,stepNumber:c.position,
    type:c.type==='flowlogic' && Object.hasOwn(kinds,c.definition)?kinds[c.definition]:c.type,
    studioType:c.type==='flowlogic'&&Object.hasOwn(kinds,c.definition)?c.definition:null,
    definitionId:null,action:null,inputs:[],partial:true,parentId:c.block?'sketch-'+c.block:null,condition:null}));
  const dependencies=[];
  let unresolved=0;
  for(const [i,c] of data.components.entries()){
    const sources=new Set();
    if(!Array.isArray(c.inputs)){
      if(c.inputs!=null)unresolved++;
      continue;
    }
    for(const input of c.inputs){
      if(typeof input?.value!=='string'){unresolved++;continue;}
      for(const match of input.value.matchAll(/\{\{([^{}]*)\}\}/g)){
        const ordinal=/^([1-9]\d{0,3})\.[^{}\r\n]+$/.exec(match[1]);
        const source=ordinal && Number(ordinal[1]);
        if(source && source<=i && data.components[source-1].order===source)sources.add(source);
        else unresolved++;
      }
    }
    for(const source of sources)dependencies.push({from:nodes[source-1].id,to:nodes[i].id,input:null,output:null});
  }
  // A block or data reference does not establish control-flow edges.
  const linear=nodes.every(n=>n.type==='action');
  const edges=linear?nodes.map((n,i)=>({from:nodes[i-1]?.id || null,to:n.id,kind:i?'next':'start'})):[];
  return {schemaVersion:'1.0',source:'ServiceNow/BigDocs-Sketch2Flow',identifier:key(row.identifier),origin:key(row.source),
    type:data.type,trigger:key(data.trigger?.type),partial:true,components,nodes,edges,dependencies,unresolved,
    diagnostics:[{step:null,code:'reviewPartial'}]};
}
module.exports=sketch;
