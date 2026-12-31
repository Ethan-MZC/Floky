// The native Diagram owns all nodes, selection, zoom and property displays.
// Only the validated structural indices and verdicts are shared with this view.
// The security document keeps its own rules, evidence, and request lifecycle.
globalThis.flokyIntegratedSecurity = (ui,tabId,trace,toggleSubflow) => {
  'use strict';
  const ko = document.documentElement.lang.startsWith('ko');
  const content = ui.getElementById('panel-content');
  const diagramButton = ui.getElementById('diagram');
  const styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = 'integrated-security.css';
  ui.append(styles);
  const security = document.createElement('button');
  security.id = 'fk-security';
  security.type = 'button';
  security.hidden = true;
  security.setAttribute('aria-pressed','false');
  security.setAttribute('aria-controls','fk-security-view');
  security.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 3.5 5.5v6c0 5.1 4.2 8.5 8.5 10.5 4.3-2 8.5-5.4 8.5-10.5v-6ZM8 12l2.7 2.7L16 9.4"/></svg>';
  const badge = document.createElement('span');
  badge.setAttribute('aria-hidden','true');
  security.append(badge);
  const labels = ko ? {deny:'위반',unknown:'미확인',lookup:'조회',review:'검토',allow:'허용',source:'출처',via:'경유',sink:'도착'} :
    {deny:'Violation',unknown:'Unknown',lookup:'Lookup',review:'Review',allow:'Allowed',source:'Source',via:'Via',sink:'Target'};
  let frame,key,info,route,graph,diagram,controls,list;
  let matches = new Map();
  const painted = new Set();
  const visible = () => !!frame && !frame.hidden;
  function clearMarks() {
    for (const node of painted) {
      delete node.dataset.fkPath;
      delete node.dataset.fkCaption;
      delete node.dataset.fkSecurity;
    }
    painted.clear();
    graph?.removeAttribute('data-fk-tracing');
  }
  function mark(node,caption) {
    node.dataset.fkCaption = caption;
    painted.add(node);
  }
  function draw(jump=false) {
    clearMarks();
    const open = visible();
    const sink = matches.get(route?.sink);
    if (info && !security.hidden) {
      // Findings arrive in priority order. Collapsed children share one badge.
      for (const {id,status} of info.marks) {
        const hit = matches.get(id);
        if (!hit || painted.has(hit.node)) continue;
        hit.node.dataset.fkSecurity = status;
        mark(hit.node,(hit.folded ? (ko?'하위 · ':'Nested · ') : '')+labels[status]);
      }
      if (open && route) {
        graph?.setAttribute('data-fk-tracing',route.status);
        const ids = [route.source,...route.via,route.sink].filter(id=>id!==null);
        // Do not draw a shortcut past an unresolved intermediate step.
        if (sink && ids.every(id=>matches.has(id))) {
          for (const id of ids) {
            const hit = matches.get(id);
            const kind = id===route.sink ? 'sink' : id===route.source ? 'source' : 'via';
            hit.node.dataset.fkPath = kind;
            mark(hit.node,kind==='sink' ?
              (hit.folded ? (ko?'하위 ':'Nested ')+'#'+id+' · ' : '')+labels[route.status] : labels[kind]);
          }
        }
        if (jump && sink) sink.node.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    }
    trace();
    return !sink ? 'unmatched' : sink.folded ?
      (sink.node.getAttribute('aria-expanded')==='true' ? 'container' : 'nested') :
      sink.node.parentElement.querySelector(':scope > .fk-open') ? 'matched' : 'focus';
  }
  function switchView(open) {
    if (!frame || open===visible() || (open && security.hidden)) return;
    route = null;
    frame.hidden = !open;
    security.setAttribute('aria-pressed',String(open));
    ui.host.toggleAttribute('data-security-open',open);
    frame.dispatchEvent(new Event('floky-view-change'));
    draw();
  }
  const observer = new MutationObserver(()=>sync());
  function sync() {
    const root = content.querySelector('#fk-diagram');
    const tools = root?.querySelector('.fk-view-controls');
    const rows = root?.querySelector('.fk-view-list');
    if (root!==diagram || tools!==controls || rows!==list) {
      observer.disconnect();
      diagram=root; controls=tools; list=rows;
      for (const el of [content,diagram,controls,list]) {
        if (el) observer.observe(el,{attributes:true,attributeFilter:['hidden']});
      }
      if (controls) controls.insertBefore(security,controls.querySelector('.fk-key-toggle'));
      else security.remove();
    }
    const next = root?.querySelector('.fk-graph');
    if (next!==graph) {clearMarks();graph=next;}
    security.hidden = !info || !graph || !controls || controls.hidden || diagram.hidden ||
      content.hidden || !!(list && !list.hidden) || document.hidden;
    if (security.hidden) switchView(false);
    matches = security.hidden ? new Map() :
      globalThis.flokySecurityDiagramMap(info.steps,diagram,frame?.flokyBinding.subflow);
    const state = draw();
    if (visible() && route) frame.dispatchEvent(new CustomEvent('floky-location',{detail:state}));
  }
  function notify(data) {
    info = !document.hidden && ['user','reviewer'].includes(data?.role) ? data : null;
    if (!info) route=null;
    const count=info?.denied || 0;
    badge.hidden=!count;
    badge.textContent=count ? String(count) : '';
    // Surface the automatic check at the entry point without a second workspace.
    if (count) diagramButton.dataset.fkDenied=String(count);
    else delete diagramButton.dataset.fkDenied;
    if (info) {
      const role = info.role==='reviewer' ? (ko?'보안 관리자':'Security reviewer') : (ko?'일반 사용자':'User');
      security.title='Security Check · '+role+(count?' · '+labels.deny+' '+count:'');
      security.setAttribute('aria-label',security.title);
    } else {
      security.removeAttribute('title');
      security.removeAttribute('aria-label');
    }
    sync();
  }
  security.onclick=()=>switchView(!visible());
  // Selecting a marked Studio card still performs the original editor action.
  // Never put evidence labels or policy details into serialized Studio commands.
  content.addEventListener('click',event=>{
    const node=event.target.closest('.fk-node[data-fk-security]');
    if (!node || !visible() || !info) return;
    if (matches.get(route?.sink)?.node===node) return;
    const entry=info.marks.find(m=>matches.get(m.id)?.node===node);
    if (entry) frame.dispatchEvent(new CustomEvent('floky-finding',{detail:entry.id}));
  },true);
  function inspect() {
    const hit = matches.get(route?.sink);
    if (!visible() || !hit?.node.isConnected || !graph?.contains(hit.node)) return;
    const node=hit.node;
    node.scrollIntoView({block:'center',inline:'nearest'});
    const properties=node.parentElement.querySelector(':scope > .fk-open');
    if (hit.folded) {
      // A single Studio click selects the call and can change the finding.
      // Use Diagram's existing preview command directly, like Ctrl+Enter.
      if (node.getAttribute('aria-expanded')==='false') toggleSubflow(node);
      else node.focus({preventScroll:true});
    } else if (properties && properties.getAttribute('aria-expanded')!=='true') properties.click();
    else if (!properties) node.focus({preventScroll:true});
  }
  function bind(documentId,url) {
    const token=documentId && url ? documentId+'|'+url : '';
    if (token===key) return;
    key=token;
    const old=frame;
    frame=null;old?.remove();
    security.setAttribute('aria-pressed','false');
    ui.host.removeAttribute('data-security-open');
    notify(null);
    if (!token || !Number.isSafeInteger(tabId) || tabId<1) return;
    let location;
    try {location=new URL(url);} catch {return;}
    const editor=location.hash.match(/^#\/(sub-)?flow-designer\/([a-f0-9]{32})\/?$/i);
    const flow=editor?.[2].toLowerCase();
    if (!flow || location.username || location.password || location.protocol!=='https:' ||
        !globalThis.flokySecurityConfig.instances.some(i=>i.origin===location.origin)) return;
    const view=frame=document.createElement('iframe');
    view.id='fk-security-view';
    view.title='Security Check';
    view.hidden=true;
    const valid=()=>view===frame && view.isConnected;
    view.flokyBinding=Object.freeze({
      tabId,documentId,flow,origin:location.origin,subflow:!!editor[1],
      notify(data) {if(valid()) notify(data);},
      select(path,jump) {
        if (!valid() || !visible()) return;
        route=path;
        return draw(jump);
      },
      inspect() {if(valid()) inspect();},
      back() {if(valid() && visible()) {switchView(false);security.focus();}}
    });
    view.src='security-panel.html';
    content.after(view);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) notify(null);});
  window.addEventListener('pagehide',()=>bind(null,''));
  return {bind,sync};
};
