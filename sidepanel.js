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
const viewportLayers=new Set(['fk-wires','fk-overview','fk-map-space']);
let port,revision=0,stopped=false,retry,lastSelected,lastStep,lastReveal,panelGraph;
let flowUrl='',armedStep=null,boundDocument=null,connection=0,restoreDiagram=false;
function requestDiagram() {
  const control=ui.getElementById('diagram')?.flokyControl;
  if(control) port?.postMessage({type:'click',control,flowUrl});
}
const workspace=globalThis.flokySidebarWorkspace(ui,content,requestDiagram);
function updateHint() {
  resumeHint.textContent=armedStep && ui.activeElement?.id===armedStep && ui.getElementById(armedStep+'-open')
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
    if(message.opening) {
      if(document.hidden) return;
      const finder=message.finder && ui.querySelector('#finder:not([hidden]) input[role=combobox]');
      if(finder && !content.hidden && !ui.activeElement) {
        finder.focus({preventScroll:true});
        if(message.selection) finder.setSelectionRange(...message.selection);
      }
      port?.postMessage({type:'ready'});return;
    }
    flowUrl=message.flowUrl;
    const scheme=message.palette?.scheme || message.scheme;
    const themeChanged=host.dataset.diagramScheme!==scheme;
    host.dataset.scheme=message.scheme;
    host.dataset.diagramScheme=scheme;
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
    viewport.update(pane,!!message.graph || message.cards.length>0 || themeChanged);
    if(pane) pane.tabIndex=0;
    if(current && (lastStep!==current.id || lastReveal!==message.reveal)) centerStep(current,!lastStep);
    else if(pane && !current && !lastStep && pane!==lastPane) {
      const first=pane.querySelector('.fk-node');
      if(first) centerStep(first,true);
    }
    lastPane=pane;
    lastStep=current?.id;lastReveal=message.reveal;
    workspace.refresh();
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
  viewport.update(null);
  lastStep=null;panelGraph=null;armedStep=null;flowUrl='';boundDocument=null;
  workspace.bind('', '');
  resumeHint.hidden=true;
  if(content.firstElementChild?.getAttribute('role')==='status') return;
  const brand=document.createElement('strong');brand.textContent='Floky';toolbar.replaceChildren(brand);
  const note=document.createElement('p');note.setAttribute('role','status');note.textContent=chrome.i18n.getMessage('panelWaiting');
  content.replaceChildren(note);
}
let lastPane,pan;
const viewport=globalThis.flokyDiagramViewport(host,ui);
function centerStep(card,instant=false) {
  const pane=card.closest('.fk-diagram-scroll'),box=pane.getBoundingClientRect(),node=card.getBoundingClientRect();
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
ui.addEventListener('click',event=>{
  if(event.target.closest('#fk-locate')) {
    const current=ui.querySelector('.fk-node[aria-current=step]');
    if(current) centerStep(current);
    return;
  }
  const control=event.composedPath().find(node=>node.flokyControl);
  if(control && !control.matches('input[role=combobox]')) {
    armedStep=control.matches('.fk-node') ? control.id : null;
    updateHint();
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
  if(event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      card && armedStep===card.id && !content.hidden && ui.getElementById(card.id+'-open')) {
    event.preventDefault();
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
