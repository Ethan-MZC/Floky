const host=document.querySelector('main');
const ui=host.attachShadow({mode:'open'});
const style=document.createElement('style');
style.textContent=globalThis.flokyPanelStyle+`
  :host{display:flex;flex-direction:column;position:static;height:100dvh}
  #panel-content{flex:1;min-height:0;overflow:auto}
  section{width:100%;max-height:none;min-height:100%;border:0;border-radius:0;box-shadow:none}
  header{position:sticky;top:0;z-index:1;cursor:default;touch-action:auto}
  p{padding:12px}
  #resume-hint{margin:0;padding:5px 12px;font:12px/1.45 var(--fk-ui-font);background:var(--muted);border-top:1px solid var(--line)}
`;
ui.append(style);
for(const href of ['diagram.css','sidebar-workspace.css']) {
  const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=href;ui.append(sheet);
}
const content=document.createElement('div');
content.id='panel-content';
const toolbar=document.createElement('header');
const resumeHint=document.createElement('div');
resumeHint.id='resume-hint';resumeHint.hidden=true;
const resumeText=chrome.i18n.getMessage('resumeStudio',/mac/i.test(navigator.platform)?'⌘+Option+↓':'Ctrl+F6');
ui.append(toolbar,content,resumeHint);
document.documentElement.lang=chrome.i18n.getMessage('languageTag');
const params=new URLSearchParams(location.search);
const tabId=Number(params.get('tab')),bindingKey='floky.editor.'+tabId;
const allowedTags=new Set('section header strong button svg path circle span output small div details summary label input kbd dl dt dd b'.split(' '));
const svgTags=new Set(['svg','path','circle']);
const viewportLayers=new Set(['fk-wires','fk-overview','fk-map-space','fk-explorer-tools','fk-explorer-body']);
let port,revision=0,stopped=false,retry,lastSelected,lastStep,lastReveal,panelGraph;
let flowUrl='',armedStep=null,boundDocument=null,connection=0,restoreDiagram=false;
let subflowRevision=0,clickTimer;
function requestDiagram() {
  const control=ui.getElementById('diagram')?.flokyControl;
  if(control) port?.postMessage({type:'click',control,flowUrl});
}
let build=null;
const buildStatus=document.createElement('div');
buildStatus.setAttribute('role','status');buildStatus.className='plan-status';buildStatus.hidden=true;
content.before(buildStatus);
function buildMessage(key) {
  buildStatus.hidden=false;buildStatus.textContent=chrome.i18n.getMessage(key);
}
function dispatchEdit(draft) {
  if(build) throw Error('Busy');
  if(!draft.plan) {port.postMessage({...draft,type:'apply-edit',flowUrl});return;}
  const {request,selectionVersion,name}=draft;
  const plan=globalThis.flokyFlowPlan(draft.plan);
  if(!plan || !boundDocument || !port) throw Error('No editor');
  build={plan,request,name,flowUrl,doc:boundDocument,port,started:false};
  build.timer=setTimeout(()=>finishBuild(request,'stale'),4000);
  port.postMessage({type:'validate-build',request,selectionVersion,name,flowUrl});
}
function finishBuild(request,result) {
  if(build?.request!==request) return;
  clearTimeout(build.timer);build=null;
  workspace.finish(request,result);
  buildMessage(({created:'planCreated',partial:'planPartial',unavailable:'planUnavailable',stale:'chatExpired'})[result] || 'planUnknown');
}
async function runBuild({request,approved}) {
  if(build?.request!==request || build.started) return;
  if(!approved || port!==build.port || flowUrl!==build.flowUrl || boundDocument!==build.doc)
    return finishBuild(request,'stale');
  build.started=true;clearTimeout(build.timer);
  build.timer=setTimeout(()=>finishBuild(request,'unknown'),85000);
  const {plan,doc,name}=build;
  buildMessage('planWorking');
  try {
    const target=plan.operation==='create_incident' ? {tabId,frameIds:[0]} : {tabId,documentIds:[doc]};
    const [response]=await chrome.scripting.executeScript({target,func:globalThis.flokyStudioBuild,args:[plan,flowUrl,name]});
    finishBuild(request,response?.result || 'unknown');
  } catch {finishBuild(request,'unknown');}
}
buildStatus.onclick=()=>{if(!build) buildStatus.hidden=true;};
const workspace=globalThis.flokySidebarWorkspace(ui,content,requestDiagram,
  dispatchEdit,
  request=>port?.postMessage({type:'read-flow',request,flowUrl}));
const explorer=globalThis.flokyDiagramExplorer(ui,{
  toggleCall:toggleSubflow,
  navigate(card,{open=false,keepList=false,locateOnly=false}={}) {
    if(!card.isConnected) return;
    if(!keepList) {
      centerStep(card,true);
      if(!locateOnly) {
        armedStep=card.id;
        if(!card.matches('button')) card.tabIndex=-1;
        card.focus({preventScroll:true});
      }
    }
    if(!locateOnly && !card.classList.contains('fk-substep'))
      port?.postMessage({type:open?'open-step':'click',control:card.id,flowUrl});
  }
});
function updateHint() {
  resumeHint.textContent=ui.activeElement?.matches('button.fk-subflow') ? ui.activeElement.title :
    ui.activeElement?.matches('button.fk-substep') ? ui.getElementById(ui.activeElement.id+'-open')?.title :
    armedStep && ui.activeElement?.id===armedStep && ui.getElementById(armedStep+'-open')
    ? chrome.i18n.getMessage('diagramEnterHint') : resumeText;
  resumeHint.hidden=!port || content.hidden || !ui.getElementById('layout') || !document.hasFocus() ||
    !!ui.activeElement?.matches('input[role=combobox]');
}
window.addEventListener('focus',updateHint);
window.addEventListener('blur',()=>{resumeHint.hidden=true;});
ui.addEventListener('focusin',updateHint);
ui.addEventListener('focusout',()=>queueMicrotask(updateHint));

// Reconcile the small panel tree in place so typing, focus and scrolling survive updates.
// Studio labels and values are always text. Only inert UI attributes cross the boundary.
function render(parent,old,view,acknowledged) {
  if(typeof view==='string') {
    if(old?.nodeType===Node.TEXT_NODE) {if(old.data!==view) old.data=view;return;}
    const node=document.createTextNode(view);
    if(old) old.replaceWith(node);else parent.append(node);
    return;
  }
  const tag=allowedTags.has(view.tag)?view.tag:(view.tag==='use'?'path':'span');
  const viewportLayer=viewportLayers.has(view.attrs.class);
  let node=old;
  // Adding or removing an error handler can put a former label at the overlay's index.
  if(node?.localName!==tag || viewportLayer && node.className!==view.attrs.class) {
    node=svgTags.has(tag)?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
    if(old) old.replaceWith(node);else parent.append(node);
  }
  const attrs=view.attrs;
  if(tag==='svg' && attrs.class==='fk-pill') attrs.viewBox='0 0 24 24';
  if(view.tag==='use') attrs.d='m10 14 4-4m-6 3-2 2a3 3 0 0 0 4 4l3-3m-2-8 3-3a3 3 0 0 1 4 4l-2 2';
  for(const name of node.getAttributeNames()) if(!Object.hasOwn(attrs,name)) node.removeAttribute(name);
  for(const [name,value] of Object.entries(attrs)) {
    if(/^(id|class|role|lang|hidden|open|disabled|placeholder|title|type|for|scope|viewBox|d|cx|cy|r|stroke-width|stroke-linejoin|transform|aria-[\w-]+|data-card)$/.test(name) ||
        (name==='fill' || name==='stroke') && ['none','currentColor'].includes(value)) {
      if(node.getAttribute(name)!==value) node.setAttribute(name,value);
    }
  }
  node.flokyControl=view.control;
  // Only the diagram's bounded PNG raster may cross from Studio. In
  // particular, never forward a page-provided src, href or style.
  if(tag==='span' && node.classList.contains('fk-icon-native') && typeof view.icon==='string' &&
      view.icon.length<56000 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(view.icon))
    node.style.backgroundImage='url("'+view.icon+'")';
  // The graph and measured SVG layers are updated separately.
  if(viewportLayer) return;
  if(tag==='input') {
    if(acknowledged===revision && node.value!==view.value) node.value=view.value;
    node.checked=view.checked;
  }
  view.children.forEach((child,index)=>render(node,node.childNodes[index],child,acknowledged));
  while(node.childNodes.length>view.children.length) node.lastChild.remove();
}
async function connect() {
  const turn=++connection;
  clearTimeout(retry);
  if(!tabId || stopped) return;
  const doc=(await chrome.storage.session.get(bindingKey))[bindingKey];
  if(turn!==connection || stopped) return;
  if(doc && port && boundDocument===doc) return;
  const previous=port;port=null;previous?.disconnect();
  waiting();
  if(!doc) {recover();return;}
  revision=0;
  const channel=chrome.tabs.connect(tabId,{documentId:doc,name:'floky-panel'});
  port=channel;boundDocument=doc;
  let first=true;
  channel.onMessage.addListener(message=>{
    if(port!==channel) return;
    if(message.buildCheck) {void runBuild(message);return;}
    if(message.editResult) {
      workspace.finish(message.request,message.editResult);return;
    }
    if(message.opening) {
      function ready() {
        if(port!==channel || stopped) return;
        const finder=message.finder && ui.querySelector('#finder:not([hidden]) input[role=combobox]');
        if(finder && !content.hidden && !ui.activeElement) {
          finder.focus({preventScroll:true});
          if(message.selection) finder.setSelectionRange(...message.selection);
        }
        channel.postMessage({type:'ready'});
      }
      // Chrome can connect a newly created panel before it becomes visible.
      if(document.hidden) document.addEventListener('visibilitychange',ready,{once:true});
      else ready();
      return;
    }
    flowUrl=message.flowUrl;
    const scheme=message.palette?.scheme || message.scheme;
    const design=message.palette?.design;
    const themeChanged=host.dataset.diagramScheme!==scheme || host.dataset.design!==design;
    host.dataset.scheme=message.scheme;
    host.dataset.diagramScheme=scheme;
    if(themeChanged) globalThis.flokyDesigns.apply(host,design,scheme);
    for(const name of ['surface','ink','focus']) {
      const color=message.palette?.[name];
      if(/^#[a-f\d]{6}$/i.test(color)) host.style.setProperty('--diagram-'+name,color);
      else host.style.removeProperty('--diagram-'+name);
    }
    const focusedCard=armedStep && ui.activeElement?.id===armedStep;
    const header=message.section.children.find(child=>child.tag==='header');
    if(header) {
      message.section.children=message.section.children.filter(child=>child!==header);
      const settings=header.children.findIndex(child=>child.attrs?.id==='appearance');
      header.children.splice(settings+1,0,workspace.chatControl);
      render(ui,toolbar,header,message.acknowledged);
    }
    render(content,content.firstChild,message.section,message.acknowledged);
    workspace.bind(flowUrl,message.title);
    const showDiagram=!!ui.querySelector('#fk-diagram:not([hidden])');
    if(first && restoreDiagram && !showDiagram) requestDiagram();
    else restoreDiagram=showDiagram;
    first=false;
    const space=ui.querySelector('.fk-map-space');
    if(space) {
      if(message.graph) {
        render(space,space.firstElementChild,message.graph,message.acknowledged);
        panelGraph=space.firstElementChild;
      } else if(panelGraph && panelGraph.parentNode!==space) space.replaceChildren(panelGraph);
      for(const card of message.cards) {
        const old=ui.getElementById(card.attrs.id);
        if(old) render(old.parentElement,old,card,message.acknowledged);
      }
    } else panelGraph=null;
    if(focusedCard && ui.activeElement?.id!==armedStep) ui.getElementById(armedStep)?.focus({preventScroll:true});
    updateHint();
    const current=message.selected && ui.getElementById(message.selected);
    if(lastStep && lastStep!==message.selected) ui.getElementById(lastStep)?.removeAttribute('aria-current');
    if(current && !current.hasAttribute('aria-current')) current.setAttribute('aria-current','step');
    const pane=ui.querySelector('.fk-diagram-scroll');
    explorer.update(flowUrl,panelGraph,current?.id,!!message.graph || message.cards.length>0,message.dependencies);
    viewport.update(pane,!!message.graph || message.cards.length>0 || themeChanged);
    if(message.graph || lastStep!==current?.id || message.cards.length) viewport.highlight(current);
    if(pane) pane.tabIndex=0;
    const change=message.subflow;
    const anchor=message.graph && change?.revision!==subflowRevision && change?.anchor && ui.getElementById(change.anchor);
    if(message.graph) subflowRevision=change?.revision || 0;
    const followPreview=current && lastReveal!==message.reveal && current.id===change?.caller &&
      current.matches('button.fk-subflow[aria-expanded=true]');
    if(!explorer.mapVisible) stopGlide();
    else if(followPreview) revealSubflow(current,true,false,true);
    else if(anchor) revealSubflow(anchor,change.open,change.animate);
    // Studio follows a preview selection without pulling the panel back to
    // the call card in the middle of its glide to the right-hand branch.
    else if(current && current.id!==change?.caller && (lastStep!==current.id || lastReveal!==message.reveal)) centerStep(current,!lastStep);
    else if(pane && !current && !lastStep && pane!==lastPane) {
      const first=pane.querySelector('.fk-node');
      if(first) centerStep(first,true);
    }
    lastPane=pane;
    lastStep=current?.id;lastReveal=message.reveal;
    workspace.refresh(message.selectionVersion,!!message.graph || message.cards.length>0 || !showDiagram);
    if(message.readRequest) workspace.readResult(message.readRequest,message.readReady);
    const selected=ui.querySelector('[role=option][aria-selected=true]');
    if(selected && selected!==lastSelected) {
      const list=selected.parentElement, row=selected.getBoundingClientRect(), box=list.getBoundingClientRect();
      if(row.top<box.top) list.scrollTop+=row.top-box.top;
      else if(row.bottom>box.bottom) list.scrollTop+=row.bottom-box.bottom;
    }
    lastSelected=selected;
  });
  channel.onDisconnect.addListener(()=>{
    void chrome.runtime.lastError;
    if(port!==channel) return;
    port=null;waiting();recover();
  });
}
function recover() {
  if(stopped) return;
  chrome.runtime.sendMessage({type:'floky-reconnect',tabId}).catch(()=>{});
  clearTimeout(retry);retry=setTimeout(connect,1000);
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='session' && changes[bindingKey]) connect();
});
function waiting() {
  clearTimeout(clickTimer);stopGlide();subflowRevision=0;
  viewport.update(null);
  explorer.update('',null);
  lastStep=null;panelGraph=null;armedStep=null;flowUrl='';boundDocument=null;
  workspace.bind('', '');
  resumeHint.hidden=true;
  if(content.firstElementChild?.getAttribute('role')==='status') return;
  const brand=document.createElement('strong');brand.textContent='Floky';toolbar.replaceChildren(brand);
  const note=document.createElement('p');note.setAttribute('role','status');note.textContent=chrome.i18n.getMessage('panelWaiting');
  content.replaceChildren(note);
}
let lastPane,pan,glideFrame=0;
const viewport=globalThis.flokyDiagramViewport(host,ui);
function stopGlide() {
  cancelAnimationFrame(glideFrame);glideFrame=0;
}
// Move both axes on one timeline even for calls many screens apart. A new
// destination starts at the current position, and manual input always wins.
function glideTo(pane,left,top,motion) {
  stopGlide();
  const x=pane.scrollLeft,y=pane.scrollTop;
  const dx=Math.max(0,Math.min(x+left,pane.scrollWidth-pane.clientWidth))-x;
  const dy=Math.max(0,Math.min(y+top,pane.scrollHeight-pane.clientHeight))-y;
  const screens=Math.hypot(dx/pane.clientWidth,dy/pane.clientHeight);
  if(!motion || screens<.015) {
    pane.scrollTo({left:x+dx,top:y+dy,behavior:'instant'});return;
  }
  const duration=Math.min(680,240+145*Math.sqrt(screens));
  let start;
  function tick(now) {
    glideFrame=0;
    if(!pane.isConnected || !pane.clientWidth) return;
    start??=now;
    const t=Math.min(1,(now-start)/duration),progress=t*t*(3-2*t);
    pane.scrollTo({left:x+dx*progress,top:y+dy*progress,behavior:'instant'});
    if(t<1) glideFrame=requestAnimationFrame(tick);
  }
  glideFrame=requestAnimationFrame(tick);
}
for(const type of ['pointerdown','wheel','keydown','touchstart'])
  ui.addEventListener(type,stopGlide,{capture:true,passive:true});
function revealSubflow(card,open,animate,revisit=false) {
  const pane=card.closest('.fk-diagram-scroll');
  if(!pane.clientWidth) return;
  const motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body=open && ui.getElementById(card.id+'-body');
  if(body && !revisit) viewport.fitPreview(card,body);
  const area=pane.getBoundingClientRect(),rect=card.getBoundingClientRect();
  if(!revisit) {armedStep=card.id;card.focus({preventScroll:true});}
  let left=rect.left-area.left+(rect.width-pane.clientWidth)/2;
  let top=rect.top-area.top-(open?24:(pane.clientHeight-rect.height)/2);
  if(body) {
    const branch=body.getBoundingClientRect();
    if(branch.top-rect.top>pane.clientHeight/3) top=branch.top-area.top-24;
    // Keep the caller alongside the first child when both fit. On a narrow
    // panel pan to the branch, with the caller still available via the path.
    const first=body.querySelector('.fk-node,.fk-empty').getBoundingClientRect();
    const right=branch.right-rect.left+48<=pane.clientWidth ? branch.right : first.right;
    left=right-rect.left+48<=pane.clientWidth ? (rect.left+right-pane.clientWidth)/2-area.left :
      first.left-area.left+(first.width-pane.clientWidth)/2;
    const path=ui.querySelector('.fk-path');
    path.scrollTop=path.scrollHeight;
    const tab=ui.querySelector('.fk-preview-tab [aria-controls="'+body.id+'"]');
    tab?.scrollIntoView({block:'nearest',inline:'nearest',behavior:motion?'smooth':'instant'});
  }
  if(body && motion && animate) {
    // Keep measured card geometry fixed while the preview opens to the right.
    body.animate([{clipPath:'inset(0 100% 0 0)',opacity:0},{clipPath:'inset(0)',opacity:1}],
      {duration:500,easing:'cubic-bezier(.22,.7,.3,1)'});
    for(const [index,child] of [...body.querySelectorAll('.fk-card-box')].slice(0,10).entries())
      child.animate([{opacity:0,clipPath:'inset(0 80% 0 0)'},{opacity:1,clipPath:'inset(0)'}],
        {delay:70+index*32,duration:240,easing:'ease-out',fill:'backwards'});
  }
  glideTo(pane,left,top,motion);
}
function centerStep(card,instant=false) {
  stopGlide();
  const pane=card.closest('.fk-diagram-scroll');
  if(!pane?.clientWidth) return;
  const box=pane.getBoundingClientRect(),node=card.getBoundingClientRect();
  pane.scrollBy({top:node.top-box.top+(node.height-pane.clientHeight)/2,
    left:node.left-box.left+(node.width-pane.clientWidth)/2,
    behavior:instant || matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
ui.addEventListener('pointerdown',event=>{
  const pane=event.target.closest('.fk-diagram-scroll');
  if(!pane || pan || event.button!==0 || event.pointerType!=='mouse' ||
      event.target.closest('button,.fk-properties') || event.target===pane) return;
  pan={id:event.pointerId,pane,x:event.clientX,y:event.clientY,left:pane.scrollLeft,top:pane.scrollTop};
  pane.setPointerCapture(event.pointerId);
  pane.focus({preventScroll:true});event.preventDefault();
});
ui.addEventListener('pointermove',event=>{
  if(pan?.id===event.pointerId) pan.pane.scrollTo(pan.left+pan.x-event.clientX,pan.top+pan.y-event.clientY);
});
ui.addEventListener('lostpointercapture',event=>{if(pan?.id===event.pointerId) pan=null;});
function toggleSubflow(card) {
  clearTimeout(clickTimer);
  port?.postMessage({type:'toggle-subflow',control:card.id,flowUrl});
}
ui.addEventListener('dblclick',event=>{
  const card=event.target.closest('button.fk-subflow');
  if(card && !event.button) {event.preventDefault();toggleSubflow(card);}
});
ui.addEventListener('click',event=>{
  clearTimeout(clickTimer);
  if(event.target.closest('#fk-locate')) {
    const current=ui.querySelector('.fk-node[aria-current=step]');
    if(current) centerStep(current);
    return;
  }
  const control=event.composedPath().find(node=>node.flokyControl);
  if(control && !control.matches('input[role=combobox]')) {
    armedStep=control.matches('.fk-node') ? control.id : null;
    updateHint();
    if(control.matches('.fk-preview-tab [aria-controls]')) {
      const body=ui.getElementById(control.getAttribute('aria-controls'));
      const card=body?.previousElementSibling?.querySelector('button.fk-subflow');
      if(card) revealSubflow(card,true,false,true);
    }
    if(control.matches('button.fk-subflow')) {
      if(control.classList.contains('fk-substep') && !event.detail) {toggleSubflow(control);return;}
      // A Studio selection recenters the map and can move the second click
      // off the card. Let a double-click finish before forwarding a single.
      if(event.detail) {
        const id=control.id,url=flowUrl;
        if(event.detail===1) clickTimer=setTimeout(()=>{
          if(armedStep===id && flowUrl===url && ui.getElementById(id)?.matches('button.fk-subflow'))
            port?.postMessage({type:'click',control:id,flowUrl});
        },320);
        return;
      }
    }
    if(control.matches('summary')) event.preventDefault();
    const finder=control.id==='layout' && ui.querySelector('#finder:not([hidden]) input[role=combobox]');
    const selection=finder ? [finder.selectionStart,finder.selectionEnd,finder.selectionDirection] : null;
    port?.postMessage({type:'click',control:control.flokyControl,selection,flowUrl});
  }
});
ui.addEventListener('input',event=>{
  if(event.target.matches('input[role=combobox]')) port?.postMessage({type:'input',control:event.target.flokyControl,value:event.target.value,revision:++revision});
});
ui.addEventListener('keydown',event=>{
  const card=event.target.closest('.fk-node');
  if(card?.matches('button.fk-subflow') && event.key==='Enter' && !event.isComposing &&
      !event.altKey && !event.shiftKey && (event.ctrlKey || event.metaKey || card.classList.contains('fk-substep'))) {
    event.preventDefault();
    if(!event.repeat) toggleSubflow(card);
    return;
  }
  if(event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      card && !card.classList.contains('fk-substep') && armedStep===card.id && !content.hidden && ui.getElementById(card.id+'-open')) {
    event.preventDefault();clearTimeout(clickTimer);
    if(!event.repeat) port?.postMessage({type:'open-step',control:card.id,flowUrl});
    return;
  }
  if(event.isComposing || !event.target.matches('input[role=combobox]') || !['ArrowUp','ArrowDown','Escape','Enter'].includes(event.key)) return;
  event.preventDefault();port?.postMessage({type:'key',control:event.target.flokyControl,key:event.key});
});
window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(retry);port?.disconnect();});
window.addEventListener('keydown',event=>{
  const diagram=ui.getElementById('diagram');
  if(diagram && !diagram.hidden && globalThis.flowKeysShortcuts.isDiagram(event)) {
    event.preventDefault();event.stopImmediatePropagation();
    if(!event.repeat) diagram.click();
    return;
  }
  if(!globalThis.flowKeysShortcuts.isActivation(event)) return;
  event.preventDefault();event.stopImmediatePropagation();
  if(!event.repeat) ui.getElementById('off')?.click();
},true);
waiting();connect();
