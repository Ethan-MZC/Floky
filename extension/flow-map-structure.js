// Local structural evidence. No captions, input values, instance IDs or execution
// assumptions enter the public pattern vocabulary. All links come from the IR.
globalThis.flokyStructure=(()=>{
  const roles=new Set(['action','if','elseif','else','loop','parallel','branch','subflow','end',
    'try','catch','exitloop','start','decision','inclusive','complex','eventChoice','scope','boundary','wait','emit','merge']);
  function role(n){
    if(n.type==='logic' && n.laneStart)return 'branch';
    if(n.type==='loop' && ['DOUNTIL','FOREACH'].includes(n.studioType))return n.studioType.toLowerCase();
    return roles.has(n.type)?n.type:'unknown';
  }
  const lower=k=>['if','elseif','decision'].includes(k)?'choice':k;
  function graph(flow){
    const nodes=flow.nodes,size=nodes.length,ids=new Map(nodes.map((n,i)=>[n.id,i]));
    if(ids.size!==size||ids.has(null)||ids.has(undefined))throw Error('bad identity');
    const ref=id=>{
      if(!ids.has(id))throw Error('unknown reference');
      return ids.get(id);
    };
    const kinds=nodes.map(role),children=nodes.map(()=>[]),parents=[];
    const out=nodes.map(()=>new Set()),incoming=nodes.map(()=>new Set()),data=nodes.map(()=>new Set());
    const exits=new Set(),unsafe=new Set();
    for(const [i,n] of nodes.entries()){
      const p=n.parentId==null?-1:ref(n.parentId);
      if(p>=i)throw Error('expected parent before child');
      parents.push(p);
      if(p>=0)children[p].push(i);
    }
    for(const e of flow.edges){
      if(e.from==null)continue;
      const a=ref(e.from);
      if(e.kind==='unknown'&&!nodes[a].assignment&&!nodes[a].laneStart)unsafe.add(a);
      if(e.to==null){exits.add(a);continue;}
      const b=ref(e.to);
      out[a].add(b);incoming[b].add(a);
    }
    for(const d of flow.dependencies)if(d.from!=null&&d.to!=null)data[ref(d.to)].add(ref(d.from));
    return {nodes,size,ids,kinds,parents,children,out,incoming,data,exits,unsafe};
  }

  // Direct matches and relaxed role runs are different evidence. The latter
  // tolerate longer action runs and never change IF / ELSE IF semantics.
  function features(g){
    const {nodes,kinds,parents,children,out,incoming,data}=g,items=[];
    const degree=n=>n>1?'many':String(n);
    const arc=i=>[lower(kinds[i]),degree(incoming[i].size),degree(out[i].size)].join('/');
    for(let i=0;i<nodes.length;i++){
      const kids=children[i];
      if(kids.length){
        const list=kids.map(j=>kinds[j]);
        const runs=list.map(lower).filter((x,j,a)=>!j||x!==a[j-1]);
        items.push({kind:'scope',i,nodes:[i,...kids],key:'contains '+kinds[i]+' ['+list.join(',')+']',
          relaxed:'runs '+lower(kinds[i])+' ['+runs.join(',')+']'});
      }
      for(const a of data[i]){
        const scope=parents[a]===parents[i]?'same':'cross';
        items.push({kind:'data',i,nodes:[a,i],key:'data '+kinds[a]+' > '+kinds[i]+' '+scope});
      }
      for(const b of out[i])items.push({kind:'control',i,nodes:[i,b],key:'edge '+arc(i)+' > '+arc(b)});
    }
    return items;
  }

  // Iterative DFS keeps deep flows off the JavaScript call stack.
  function finish(adj,seeds){
    const seen=new Set(),order=[];
    for(const seed of seeds){
      if(seen.has(seed))continue;
      const stack=[seed];
      while(stack.length){
        const n=stack.pop();
        if(n<0){order.push(~n);continue;}
        if(seen.has(n))continue;
        seen.add(n);stack.push(~n);
        for(const v of adj[n])if(!seen.has(v))stack.push(v);
      }
    }
    return order;
  }
  function cycles(g){
    const order=finish(g.out,g.out.keys()).reverse(),visited=new Set(),cyclic=new Set();
    for(const i of order){
      if(visited.has(i))continue;
      const stack=[i],part=[];
      visited.add(i);
      while(stack.length){
        const v=stack.pop();part.push(v);
        for(const p of g.incoming[v])if(!visited.has(p)){visited.add(p);stack.push(p);}
      }
      if(part.length>1||g.out[i].has(i))for(const v of part)cyclic.add(v);
    }
    return cyclic;
  }

  // Immediate postdominators in the reversed graph, rooted at a virtual exit.
  // Give unknown transitions and non-returning components an escape so that
  // neither can make a downstream step look mandatory.
  function convergence(g){
    const root=g.size;
    const ends=new Set([...g.exits,...g.unsafe]);
    for(const [i,links] of g.out.entries())if(!links.size)ends.add(i);
    const reverse=[...g.incoming,ends];
    const returning=new Set(finish(reverse,[root]));
    for(let i=0;i<root;i++)if(!returning.has(i))ends.add(i);
    const order=finish(reverse,[root]).reverse(),rank=[],parent=[];
    order.forEach((n,i)=>rank[n]=i);
    parent[root]=root;
    function meet(a,b){
      while(a!==b){
        while(rank[a]>rank[b])a=parent[a];
        while(rank[b]>rank[a])b=parent[b];
      }
      return a;
    }
    let changed=true;
    while(changed){
      changed=false;
      for(const n of order){
        if(n===root)continue;
        let p=ends.has(n)?root:undefined;
        for(const v of g.out[n])if(parent[v]!==undefined)p=p===undefined?v:meet(p,v);
        if(p!==parent[n]){parent[n]=p;changed=true;}
      }
    }
    return parent;
  }

  // Dynamic programming over the displayed order. Prefer cutting at scope
  // boundaries and merges. Keep a producer with its consumer when possible.
  // The width is a UI budget; it does not limit traversal or change routes.
  function partition(g,evidence,width){
    const {size,parents,nodes,incoming,out,children}=g;
    const cost=[0],prev=[],diff=Array(size+1).fill(0);
    const retain=(a,b,w)=>{
      if(a===b)return;
      diff[Math.min(a,b)+1]+=w;diff[Math.max(a,b)+1]-=w;
    };
    // Repeated relation types can break ties even if the source serialized
    // two related nodes out of order. Never reward impossible spans.
    const strength=hits=>hits?Math.min(2,Math.log2(1+hits)/4):0;
    for(const [i,n] of nodes.entries()){
      const f=evidence.get(n.id);
      if(parents[i]>=0)retain(parents[i],i,.5);
      for(const source of g.data[i])if(Math.abs(source-i)<width)
        retain(source,i,2+strength(f.references.get(source)));
      if(f.scope)for(const child of children[i])if(child-i<width)
        retain(i,child,strength(f.scope.hits)*(f.scope.relaxed ? .5 : 1));
      for(const v of out[i]){
        const span=Math.abs(v-i);
        if(!span||span>=width)continue;
        const fan=Math.max(out[i].size,incoming[v].size);
        retain(i,v,(1+strength(f.linked.get(v)))/(span*fan));
      }
    }
    // Keep a complete sibling chain together when its whole subtree fits.
    // A long chain can still split at an arm boundary with its parent shown.
    const end=nodes.map((_,i)=>i),chain=Array(size).fill(0);
    for(let i=size-1;i>=0;i--)if(parents[i]>=0)end[parents[i]]=Math.max(end[parents[i]],end[i]);
    for(const [i,n] of nodes.entries()){
      if(n.type!=='if')continue;
      let last=end[i];
      while(last+1<size && parents[last+1]===parents[i] && ['elseif','else'].includes(nodes[last+1].type))
        last=end[last+1];
      if(last-i<width)for(let j=i+1;j<=last;j++)chain[j]=1;
    }
    for(let i=1;i<size;i++)diff[i]+=diff[i-1];
    for(let a=0;a<size;a++){
      const merge=incoming[a].size>1;
      const boundary=2+Math.min(4,diff[a])+chain[a]*8-(merge?1:0);
      for(let b=a;b<size && b<a+width;b++){
        // Never merge the tail of a block into its parent's following steps.
        if(parents[b]<a && parents[b]!==parents[a])break;
        if(b>a && (nodes[b].laneStart||nodes[b].type==='branch') && parents[b]<a)break;
        // A header with descendants should start with its own body.
        if(b>a && children[b].length && b+1===a+width)break;
        const len=b-a+1;
        const cutsBody=children[b].length&&len>1;
        const score=cost[a]+boundary+((len-width*.65)/width)**2*3+(cutsBody?4:0);
        if(cost[b+1]===undefined||cost[b+1]>score){
          cost[b+1]=score;prev[b+1]=a;
        }
      }
    }
    const groups=[];
    for(let end=size;end;end=prev[end])groups.push({nodes:nodes.slice(prev[end],end)});
    return groups.reverse();
  }

  function analyze(flow,index=globalThis.flokyPatternIndex||{},width=8){
    if(!Number.isSafeInteger(width)||width<1)throw Error('invalid width');
    const g=graph(flow),cyclic=cycles(g),post=convergence(g),evidence=new Map();
    for(const [i,n] of g.nodes.entries()){
      const split=g.out[i].size>1;
      evidence.set(n.id,{split,merge:g.incoming[i].size>1,cyclic:cyclic.has(i),
        join:split&&post[i]<g.size?g.nodes[post[i]].id:null,
        sources:[...g.data[i]].map(j=>g.nodes[j].id),linked:new Map(),references:new Map(),matches:[]});
    }
    for(const m of features(g)){
      const exact=index[m.key],hits=exact||(m.relaxed&&index[m.relaxed]);
      if(!hits)continue;
      const record={kind:m.kind,relaxed:!exact,hits};
      const f=evidence.get(g.nodes[m.i].id);
      f.matches.push(record);
      if(m.kind==='scope')f.scope=record;
      if(m.kind==='control')f.linked.set(m.nodes[1],hits);
      if(m.kind==='data')f.references.set(m.nodes[0],hits);
    }
    return {evidence,groups:partition(g,evidence,width)};
  }
  return {role,graph,features,analyze};
})();
