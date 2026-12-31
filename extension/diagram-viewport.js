// Layout is measured in the side panel, where card wrapping and branch widths are final.
globalThis.flokyDiagramViewport=(host,ui)=>{
  const svgNS='http://www.w3.org/2000/svg';
  const svg=tag=>document.createElementNS(svgNS,tag);
  const wires=svg('svg'),mainPath=svg('path'),callPath=svg('path');
  callPath.classList.add('fk-call-links');
  const routePath=svg('path');
  routePath.classList.add('fk-route-wire');
  const dataPath=svg('path'),tip=svg('path');
  dataPath.classList.add('fk-data-wire');tip.classList.add('fk-data-tip');
  wires.setAttribute('aria-hidden','true');wires.append(mainPath,callPath,routePath,dataPath,tip);
  // One selected data dependency, separate from the execution path. Measure
  // only the endpoints when moving between results, including at custom zoom.
  function trace() {
    const security=graph?.hasAttribute('data-fk-tracing');
    const from=graph?.querySelector(security?'[data-fk-path=source]':'[data-review-mark=source]');
    const to=graph?.querySelector(security?'[data-fk-path=sink]':'[data-review-mark=target]');
    if(!from || !to || !pane.clientWidth) {
      dataPath.removeAttribute('d');tip.removeAttribute('d');return;
    }
    const origin=graph.getBoundingClientRect();
    const x=r=>(r.left-origin.left)/scale,y=r=>(r.bottom-origin.top)/scale-9;
    const via=Array.from(graph.querySelectorAll(security?'[data-fk-path=via]':'[data-review-mark=via]'));
    let a=from.getBoundingClientRect(),end,bottom;
    const segments=[];
    for(const node of [...via,to]) {
      const b=node.getBoundingClientRect(),start=x(a)-2,top=y(a);
      end=x(b)-3;bottom=y(b);
      const bend=Math.min(start,end)-25;
      segments.push('M'+start+' '+top+'H'+bend+'V'+bottom+'H'+end);
      a=b;
    }
    dataPath.setAttribute('d',segments.join(''));
    tip.setAttribute('d','M'+(end-6)+' '+(bottom-4)+'l6 4 -6 4');
  }
  const forkRoutes=new Map(),entryRoutes=new Map(),continuations=new Map();
  let selection=null,marked=[];
  function highlight(card) {
    selection=card;
    for(const label of marked) label.classList.remove('fk-route-label');
    marked=[];
    const route=[];
    for(const {lane,path} of continuations.get(card) || []) {
      const label=lane.firstElementChild;
      marked.push(label);label.classList.add('fk-route-label');
      route.push(forkRoutes.get(lane),path);
    }
    if(continuations.get(card)?.length) route.push(entryRoutes.get(card));
    for(let el=card;el;) {
      const lane=el.closest('.fk-lane');
      if(!lane || lane.closest('.fk-graph')!==graph) break;
      const label=lane.firstElementChild;
      marked.push(label);label.classList.add('fk-route-label');
      route.push(forkRoutes.get(lane) || '',entryRoutes.get(el) || '');
      el=lane.parentElement.parentElement.querySelector(':scope > .fk-card-box > .fk-node');
    }
    routePath.setAttribute('d',route.join(''));
  }
  const mini=svg('svg'),miniPath=svg('path'),nodes=svg('g'),windowRect=svg('rect');
  mini.setAttribute('role','img');mini.setAttribute('aria-label',chrome.i18n.getMessage('diagramOverview'));
  miniPath.classList.add('fk-mini-lines');windowRect.classList.add('fk-mini-window');
  mini.append(miniPath,nodes,windowRect);
  const controls=document.createElement('div');controls.className='fk-zoom';
  function button(symbol,key,action) {
    const el=document.createElement('button');el.type='button';el.textContent=symbol;
    el.title=chrome.i18n.getMessage(key);el.setAttribute('aria-label',el.title);
    el.onclick=action;controls.append(el);return el;
  }
  const minus=button('−','diagramZoomOut',()=>zoomAt(scale/1.25));
  const reset=button('100%','diagramZoomReset',()=>zoomAt(1));
  const plus=button('+','diagramZoomIn',()=>zoomAt(scale*1.25));
  for(const [el,path] of [[minus,'M4 12h16'],[plus,'M4 12h16m-8-8v16']]) {
    el.innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="${path}"/></svg>`;
  }
  let pane=null,graph=null,frame=0,scale=1,inset=0,drawnWidth=0,previewZoom=false;
  const resize=new ResizeObserver(schedule);

  function zoomAt(value,x,y) {
    if(!graph) return;
    previewZoom=false;
    const next=Math.max(.25,Math.min(3,value));
    if(next===scale) return;
    const area=pane.getBoundingClientRect(),before=graph.getBoundingClientRect();
    x??=area.left+pane.clientWidth/2;y??=area.top+pane.clientHeight/2;
    const worldX=(x-before.left)/scale,worldY=(y-before.top)/scale;
    scale=next;host.style.setProperty('--fk-map-zoom',String(scale));
    sizeWorld();
    const after=graph.getBoundingClientRect();
    pane.scrollBy({left:after.left+worldX*scale-x,top:after.top+worldY*scale-y,behavior:'instant'});
    // Edges and minimap nodes use unscaled graph coordinates.
    updateZoomControls();showWindow();
  }
  function fitPreview(card,body) {
    if(!graph || !pane.clientWidth) return;
    // A small adjustment at default zoom can keep both columns legible.
    // Respect manual zoom and pan to the first child on narrower panels.
    if(scale!==1 && !previewZoom) return;
    const span=body.querySelector('.fk-node,.fk-empty').getBoundingClientRect().right-card.getBoundingClientRect().left;
    const fit=(pane.clientWidth-52)*scale/span;
    if(fit>=.8 && fit<scale) {
      zoomAt(fit);previewZoom=true;
    }
  }
  function wheel(event) {
    if(!(event.metaKey || event.ctrlKey) || !event.deltaY) return;
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?pane.clientHeight:1;
    zoomAt(scale*Math.exp(-Math.max(-240,Math.min(240,event.deltaY*unit))*.002),event.clientX,event.clientY);
  }
  function showWindow() {
    if(!pane || !graph) return;
    const w=pane.scrollWidth/scale,h=pane.scrollHeight/scale;
    mini.setAttribute('viewBox',`${-inset/scale} 0 ${w} ${h}`);
    windowRect.setAttribute('x',(pane.scrollLeft-inset)/scale);windowRect.setAttribute('y',pane.scrollTop/scale);
    windowRect.setAttribute('width',pane.clientWidth/scale);windowRect.setAttribute('height',pane.clientHeight/scale);
  }
  function updateZoomControls() {
    reset.textContent=Math.round(scale*100)+'%';minus.disabled=scale<=.25;plus.disabled=scale>=3;
  }
  function schedule() {if(pane && !frame) frame=requestAnimationFrame(draw);}
  function sizeWorld() {
    host.style.setProperty('--fk-map-card',pane.clientWidth*.48+'px');
    // Give the outermost lane enough room to reach the middle of the viewport.
    const width=graph.offsetWidth,card=graph.querySelector('.fk-card-box');
    const edgeCenter=card ? parseFloat(getComputedStyle(graph).paddingLeft)+card.offsetWidth/2 : width/2;
    const fits=graph.hasAttribute('data-center-tree') && width*scale<=pane.clientWidth;
    inset=Math.max(0,pane.clientWidth/2-(fits?width/2:Math.min(width/2,edgeCenter))*scale);
    host.style.setProperty('--fk-map-inset',inset+'px');
    // A preview has its own column outside the calling diagram. It cannot
    // widen a parent lane or push the next step below a long Subflow.
    let worldWidth=width,worldHeight=graph.offsetHeight;
    const origin=graph.getBoundingClientRect();
    const columns=[],depths=new Map([[graph,-1]]);
    for(const body of graph.querySelectorAll('.fk-subflow-body')) {
      const parent=body.parentElement.closest('.fk-subflow-body,.fk-graph');
      const depth=depths.get(parent)+1;
      depths.set(body,depth);
      (columns[depth]??=[]).push(body);
    }
    // Place parents first so nested call positions reflect all expanded inputs.
    let left=origin.right+32*scale;
    for(const column of columns) {
      const rows=column.map(body=>({body,row:body.parentElement.getBoundingClientRect(),
        node:body.previousElementSibling.firstElementChild.getBoundingClientRect()}));
      let bottom=origin.top,right=left;
      for(const {body,row,node} of rows.sort((a,b)=>a.node.top-b.node.top)) {
        const top=Math.max(bottom,node.top+node.height/2-(11+body.firstElementChild.offsetHeight/2)*scale);
        body.style.left=(left-row.left)/scale+'px';
        body.style.top=(top-row.top)/scale+'px';
        right=Math.max(right,left+body.offsetWidth*scale);
        bottom=top+(body.offsetHeight+28)*scale;
      }
      worldWidth=Math.max(worldWidth,(right-origin.left)/scale+34);
      worldHeight=Math.max(worldHeight,(bottom-origin.top)/scale+12);
      left=right+44*scale;
    }
    host.style.setProperty('--fk-world-width',Math.ceil(worldWidth*scale+2*inset)+'px');
    host.style.setProperty('--fk-world-height',Math.ceil(worldHeight*scale)+'px');
  }
  function draw() {
    frame=0;
    if(!graph?.isConnected || !pane.clientWidth) return;
    sizeWorld();
    if(drawnWidth!==pane.clientWidth) {
      drawnWidth=pane.clientWidth;
      const anchor=graph.querySelector('.fk-node[aria-current=step]') || graph.querySelector('.fk-node');
      if(anchor) {
        const node=anchor.getBoundingClientRect(),area=pane.getBoundingClientRect();
        pane.scrollBy({left:node.left-area.left+(node.width-pane.clientWidth)/2,behavior:'instant'});
      }
    }
    const origin=graph.getBoundingClientRect(),segments=[],calls=[],rectangles=document.createDocumentFragment();
    function box(el) {
      const r=el.getBoundingClientRect(),w=r.width/scale,h=r.height/scale;
      const left=(r.left-origin.left)/scale,top=(r.top-origin.top)/scale;
      return {left,top,w,h,x:left+w/2,bottom:top+h};
    }
    function line(x1,y1,x2,y2) {segments.push(`M${x1} ${y1}L${x2} ${y2}`);}
    function connect(from,to) {
      if(!from) return '';
      const elbow=(from.y+to.top)/2;
      const path=`M${from.x} ${from.y}V${elbow}H${to.x}V${to.top}`;
      segments.push(path);return path;
    }
    function sequence(stack,tail,guards=[]) {
      for(const unit of stack.children) {
        const card=unit.querySelector(':scope > .fk-card-box'),entry=box(card);
        const node=card.firstElementChild,mark=svg('rect');
        if(guards.length) continuations.set(node,guards);
        const shape=box(node);
        for(const [key,value] of Object.entries({x:shape.left,y:shape.top,width:shape.w,height:shape.h,rx:6}))
          mark.setAttribute(key,value);
        mark.setAttribute('fill',getComputedStyle(node).getPropertyValue('--type').trim() || 'currentColor');
        rectangles.append(mark);
        entryRoutes.set(node,connect(tail,entry));tail={x:entry.x,y:entry.bottom};
        const split=unit.querySelector(':scope > .fk-split'),body=unit.querySelector(':scope > .fk-children');
        if(split) {
          const exits=[],labels=[],bounds=box(split);
          for(const lane of split.children) {
            const tag=box(lane.firstElementChild);
            labels.push(tag);
            const out=sequence(lane.lastElementChild,{x:tag.x,y:tag.bottom},guards);
            if(out && !lane.classList.contains('fk-stops')) exits.push(out);
          }
          // A shared rail must reach the parent even when the surviving lane
          // is narrow and its sibling spans several nested branches.
          const forkY=bounds.top+10,joinY=bounds.bottom-10;
          Array.from(split.children).forEach((lane,index)=>{
            const tag=labels[index];
            forkRoutes.set(lane,`M${tail.x} ${tail.y}V${forkY}H${tag.x}V${tag.top}`);
          });
          line(tail.x,tail.y,tail.x,forkY);
          const forks=[tail.x,...labels.map(p=>p.x)];
          line(Math.min(...forks),forkY,Math.max(...forks),forkY);
          for(const tag of labels) line(tag.x,forkY,tag.x,tag.top);
          for(const out of exits) line(out.x,out.y,out.x,joinY);
          if(exits.length) {
            const joins=[entry.x,...exits.map(p=>p.x)];
            line(Math.min(...joins),joinY,Math.max(...joins),joinY);
            tail={x:entry.x,y:joinY};
            const lane=split.querySelector(':scope > .fk-continues');
            if(lane && exits.length===1) {
              const out=exits[0];
              guards=[...guards,{lane,path:`M${out.x} ${out.y}V${joinY}H${entry.x}`}];
            }
          } else tail=null;
        } else if(body?.classList.contains('fk-subflow-body')) {
          const tag=box(body.firstElementChild),y=shape.top+shape.h/2;
          calls.push(`M${shape.left+shape.w} ${y}H${box(body).left-16}V${tag.top+tag.h/2}H${tag.left}`);
          sequence(body.lastElementChild,{x:tag.x,y:tag.bottom});
        } else if(body) {
          const tag=body.querySelector(':scope > .fk-lane-label');
          if(tag) {const r=box(tag);connect(tail,r);tail={x:r.x,y:r.bottom};}
          tail=sequence(body.lastElementChild,tail,guards);
          if(!tail && node.classList.contains('fk-loop')) {
            const r=box(body);tail={x:r.x,y:r.bottom};
          }
        }
        if(unit.classList.contains('fk-stops')) tail=null;
      }
      return tail;
    }
    forkRoutes.clear();entryRoutes.clear();continuations.clear();
    for(const stack of graph.querySelectorAll(':scope > .fk-sequence')) sequence(stack,null);
    highlight(selection);
    trace();
    const d=segments.join('');
    mainPath.setAttribute('d',d);callPath.setAttribute('d',calls.join(''));
    miniPath.setAttribute('d',d+calls.join(''));nodes.replaceChildren(rectangles);
    updateZoomControls();showWindow();
  }
  function update(nextPane,changed) {
    const nextGraph=nextPane?.querySelector('.fk-graph') || null;
    if(previewZoom && !nextGraph?.querySelector('.fk-subflow-body')) {
      scale=1;previewZoom=false;host.style.setProperty('--fk-map-zoom','1');
    }
    if(!changed && nextPane===pane && graph===nextGraph) return;
    if(nextPane!==pane || graph!==nextGraph) {
      resize.disconnect();cancelAnimationFrame(frame);frame=0;
      pane?.removeEventListener('wheel',wheel);pane?.removeEventListener('scroll',showWindow);
      if(pane!==nextPane || !graph) drawnWidth=0;
      pane=nextPane;graph=nextGraph;
      if(!pane || !graph) {forkRoutes.clear();entryRoutes.clear();continuations.clear();highlight(null);return;}
      pane.addEventListener('wheel',wheel,{passive:false});pane.addEventListener('scroll',showWindow,{passive:true});
      resize.observe(pane);resize.observe(graph);
    }
    if(!graph) return;
    if(pane.clientWidth) sizeWorld();
    const overlay=graph.querySelector(':scope > .fk-wires');
    if(overlay && wires.parentNode!==overlay) overlay.append(wires);
    const overview=pane.parentElement.querySelector('.fk-overview');
    if(overview && mini.parentNode!==overview) overview.append(mini,controls);
    schedule();
  }
  // A chat-initiated review may be the first use of a still-hidden map.
  // Set its scroll bounds before an explicit jump and keep the resize pass
  // from immediately centering the original Studio selection instead.
  function prepareJump(card) {
    if(!graph?.contains(card) || !pane?.clientWidth) return;
    sizeWorld();drawnWidth=pane.clientWidth;
  }
  return {update,fitPreview,highlight,trace,prepareJump};
};
