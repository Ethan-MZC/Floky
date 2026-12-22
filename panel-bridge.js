// Keep Studio's editor and its command handlers in their original frame.
globalThis.flokyPanelBridge = (ui,signal,deepActive,canvasFocus,diagram,palette,queueInputs,fillAnnotation,duplicateAction,panelNavigate,studioKey) => {
  const section=ui.querySelector('section');
  const layout=ui.getElementById('layout'),layoutKey=globalThis.flokyStorageKeys.panelLayout;
  let disconnectActive,switching=false,openingFocus=null,editReturn=null;
  function captureFocus() {
    const active=deepActive(),finder=ui.querySelector('input[role=combobox]');
    const el=active===finder || active && !ui.contains(active) && active!==document.body && active!==document.documentElement
      ? active : (!finder.closest('[hidden]') ? finder : canvasFocus());
    if(!el?.isConnected) return null;
    const selection=typeof el.selectionStart==='number' ? [el.selectionStart,el.selectionEnd,el.selectionDirection] : null;
    const dom=el.isContentEditable && el.ownerDocument.getSelection();
    const range=dom && el.contains(dom.anchorNode) && el.contains(dom.focusNode)
      ? [dom.anchorNode,dom.anchorOffset,dom.focusNode,dom.focusOffset] : null;
    return {el,selection,range,finder:el===finder};
  }
  function restoreFocus(saved) {
    if(document.hidden || signal.aborted) return;
    const el=saved?.el.isConnected && !saved.el.closest('[hidden],:disabled') ? saved.el : canvasFocus();
    if(!el?.isConnected) return;
    window.focus();el.focus({preventScroll:true});
    if(saved?.selection && saved.el===el) el.setSelectionRange(...saved.selection);
    if(saved?.range && saved.el===el) {
      const [anchor,start,focus,end]=saved.range;
      if(el.contains(anchor) && el.contains(focus) && start<=(anchor.length ?? anchor.childNodes.length) &&
          end<=(focus.length ?? focus.childNodes.length)) el.ownerDocument.getSelection()?.setBaseAndExtent(anchor,start,focus,end);
    }
  }
  function showDocked(docked) {
    ui.host.toggleAttribute('data-native-panel',docked);
    ui.getElementById('diagram').hidden=!docked;
    if(!docked) diagram.close();
    layout.title=chrome.i18n.getMessage(docked?'switchToFloating':'switchToSidebar');
    layout.setAttribute('aria-label',layout.title);
    layout.querySelector('path:last-child').setAttribute('d',docked?'M8 9h8v6H8z':'M15 5v14');
    ui.getElementById('activation-help').textContent=chrome.i18n.getMessage(docked?'turnOff':'openCommands');
    queueInputs();
  }
  layout.onmousedown=e=>e.preventDefault();
  layout.onclick=async()=>{
    if(switching) return;
    switching=true;
    const docked=ui.host.hasAttribute('data-native-panel');
    const returning=!docked && editReturn?.flowUrl===location.href;
    let opened=false;
    try {
      if(!docked) {
        openingFocus=captureFocus();
        opened=await chrome.runtime.sendMessage('floky-open-panel');
        if(!opened) throw new Error('panelOpenFailed');
      }
      if(!returning)await chrome.storage.local.set({[layoutKey]:docked?'floating':'sidebar'});
      if(docked) await chrome.runtime.sendMessage('floky-close-panel');
    } catch(error) {
      if(opened) chrome.runtime.sendMessage('floky-close-panel').catch(()=>{});
      ui.querySelector('output').textContent=chrome.i18n.getMessage(error.message==='panelOpenFailed'?'panelOpenFailed':'appearanceSaveFailed');
    } finally {switching=false;}
  };
  function changed(changes,area) {
    if(area==='local' && changes[layoutKey] && changes[layoutKey].newValue!=='sidebar' && disconnectActive && !switching)
      chrome.runtime.sendMessage('floky-close-panel').catch(()=>{});
  }
  chrome.storage.onChanged.addListener(changed);
  signal.addEventListener('abort',()=>chrome.storage?.onChanged?.removeListener(changed),{once:true});
  function connect(port) {
    if(port.name!=='floky-panel' || port.sender?.url?.split('?')[0]!==chrome.runtime.getURL('sidepanel.html')) return;
    disconnectActive?.();
    disconnectActive=disconnect;
    const flowUrl=location.href;
    const resume=editReturn?.flowUrl===flowUrl ? editReturn.view : null;
    editReturn=null;
    ui.host.removeAttribute('data-studio-edit');
    let focusOnOpen=openingFocus || captureFocus();openingFocus=null;
    // Chrome owns pane focus. A click on empty canvas can resume the old field
    // without letting the canvas background discard its caret on mousedown.
    let resumeTarget=focusOnOpen?.finder ? null : focusOnOpen, floatingFocus=null, fieldRequest=null;
    // Chrome can keep keyboard input in the pane even when the field in
    // the tab is document.activeElement. Yield the pane for this edit
    // without changing the saved layout or forwarding any text.
    function editInStudio(review) {
      if(floatingFocus || document.hidden || location.href!==flowUrl || ui.querySelector('dialog[open]'))return;
      const saved=captureFocus();
      if(!saved)return;
      floatingFocus=saved;
      editReturn={flowUrl,view:review?'review':ui.getElementById('fk-diagram').hidden?'panel':'diagram'};
      chrome.runtime.sendMessage('floky-close-panel').catch(()=>{
        if(disconnectActive===disconnect){floatingFocus=null;editReturn=null;}
      });
    }
    function rememberCanvas() {
      const saved=captureFocus();
      if(saved && !saved.finder) resumeTarget=saved;
    }
    function resumeOnFocus() {
      // Chrome's pane shortcut can land on the document rather than the old control.
      if(resumeTarget && deepActive()===document.body) restoreFocus(resumeTarget);
    }
    function resumeOnCanvas(event) {
      if(!resumeTarget || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const saved=resumeTarget;resumeTarget=null;
      const area=event.composedPath()[0];
      if(!area?.matches?.('main,div,section') || !area.closest('#app-floweditor') ||
          area.closest('form,article,button,a,label,[role=button],[role=treeitem],[tabindex],[contenteditable],[ng-click],[data-ng-click],.componentInstance,[data-step-id],.drop-target-wrapper')) return;
      if(!saved.el.isConnected || !saved.el.getClientRects().length) return;
      event.preventDefault();restoreFocus(saved);
    }
    function resumedTyping() {resumeTarget=null;focusOnOpen=null;fieldRequest=null;}
    window.addEventListener('blur',rememberCanvas);
    window.addEventListener('focus',resumeOnFocus);
    window.addEventListener('pointerdown',resumeOnCanvas,true);
    window.addEventListener('keydown',resumedTyping,true);
    const ids=new WeakMap();
    let controls=new Map(), sequence=0, acknowledged=0, pending=0, lastGraph=null;
    const changedCards=new Set();
    let title='',subject=null,selectionVersion=0;
    function snapshot(node) {
      if(node.nodeType===Node.TEXT_NODE) return node.textContent;
      const tag=node.localName;
      const view={tag,attrs:{},children:[]};
      if(node.flokyPng && node.classList.contains('fk-step-icon')) view.icon=node.flokyPng;
      for(const attr of node.attributes) {
        if(/^(id|class|role|lang|hidden|open|disabled|placeholder|title|type|for|scope|viewBox|d|cx|cy|r|fill|stroke|stroke-width|stroke-linejoin|transform|aria-[\w-]+|data-card|data-card-action|data-command)$/.test(attr.name))
          view.attrs[attr.name]=attr.value;
      }
      if(tag==='strong') delete view.attrs.title;
      if(node.matches('button.fk-node,button.fk-open')) {
        // The graph may redraw between a native panel click and its delivery.
        view.control=node.id;
      } else if(node.matches('button,input,summary,[data-index]')) {
        if(!ids.has(node)) ids.set(node,++sequence);
        view.control=ids.get(node);controls.set(view.control,node);
      }
      if(tag==='input') {view.value=node.value;view.checked=node.checked;}
      // The graph is sent separately. Its buttons use stable step IDs.
      if(node.classList.contains('fk-diagram-heading')) {
        view.attrs.title=title;view.children=[title || chrome.i18n.getMessage('flowDiagram')];
      } else if(!node.hidden && !node.classList.contains('fk-map-space')) view.children=Array.from(node.childNodes,snapshot);
      return view;
    }
    function readTitle() {
      const input=document.querySelector('#header-title-input')?.value.trim();
      if(input) return input;
      const fallback=document.title.replace(/^(?:Flow Designer\s*-\s*)?Flow Designer\s*:\s*/i,'').trim();
      return /^(?:Flow|Flow Designer|Workflow Studio)$/i.test(fallback)?'':fallback;
    }
    function send(readRequest) {
      pending=0;controls=new Map();
      const graph=diagram.graph;
      // A remounted Studio card may inherit the same diagram ID.
      const card=diagram.selectedCard;
      // Enter may arrive while a collapsed Studio branch is still mounting.
      // Resolve the request only against the very same selection and flow.
      if(fieldRequest && (diagram.ready || diagram.reviewId!==fieldRequest.control || location.href!==flowUrl)){
        const {control:id,studio}=fieldRequest;fieldRequest=null;
        if(card && location.href===flowUrl && (diagram.selectedId===id || diagram.reviewId===id) &&
           !ui.querySelector('dialog[open]')){
          ui.querySelector('#card-actions:not([hidden]) [data-card-action=field]')?.click();
          if(studio)editInStudio(true);
        }
      }
      if(subject!==card || graph!==lastGraph) {subject=card;selectionVersion++;}
      const fullGraph=graph && graph!==lastGraph ? snapshot(graph) : null;
      const cards=graph && graph===lastGraph ? [...changedCards].filter(el=>graph.contains(el)).map(snapshot) : [];
      title=readTitle();
      port.postMessage({flowUrl,title,section:snapshot(section),graph:fullGraph,cards,selected:diagram.selectedId,reviewId:diagram.reviewId,selectionVersion,
        studioKey:studioKey(),
        fieldKey:ui.querySelector('#card-actions:not([hidden]) [data-card-action=field] kbd')?.textContent,
        structure:readRequest ? diagram.structure : undefined,
        reviewStructure:fullGraph ? diagram.reviewStructure : undefined,
        readRequest,readReady:readRequest && diagram.ready && (!diagram.selectedId || !!card),
        subflow:diagram.subflowChange,dependencies:fullGraph ? diagram.dependencies : undefined,
        loadingStyle:ui.host.dataset.loading,scheme:ui.host.dataset.scheme,palette:palette(),reveal:diagram.revision,acknowledged});
      lastGraph=graph;changedCards.clear();
    }
    function schedule() {if(!pending) pending=requestAnimationFrame(()=>send());}
    // Studio assigns input.value after mounting the editor, without emitting
    // an input event or mutating the diagram subtree.
    const titleTimer=setInterval(()=>{
      if(!document.hidden && location.href===flowUrl && title!==readTitle()) schedule();
    },500);
    function sendLoading() {cancelAnimationFrame(pending);send();}
    function collectChanges(records) {
      for(const record of records) {
        if(record.attributeName==='aria-current') continue;
        const el=record.target.nodeType===Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        const card=el?.closest('button.fk-node');
        if(card) changedCards.add(card);
      }
    }
    const observer=new MutationObserver(records=>{collectChanges(records);schedule();});
    observer.observe(section,{attributes:true,childList:true,characterData:true,subtree:true});
    observer.observe(ui.host,{attributes:true,attributeFilter:['data-scheme','data-loading']});
    section.addEventListener('input',schedule);
    ui.host.addEventListener('floky-diagram-loading',sendLoading);
    ui.host.addEventListener('floky-diagram-follow',schedule);
    ui.host.addEventListener('floky-diagram-picked',rememberCanvas);
    async function duplicate(card,id,connected) {
      const rows=()=>Array.from(diagram.graph?.querySelectorAll('button.fk-node:not(.fk-substep)') || []);
      const label=el=>el.querySelector('.fk-node-title')?.textContent;
      const original=rows(),index=original.findIndex(el=>el.id===id);
      if(index<0 || !original[index].matches('.fk-action')) return 'unavailable';
      const name=label(original[index]),ids=original.map(el=>el.id);
      if(!duplicateAction(card)) return 'unavailable';
      const deadline=performance.now()+2800;
      while(connected() && performance.now()<deadline) {
        await new Promise(resolve=>setTimeout(resolve,80));
        if(!connected()) break;
        diagram.refresh();
        const next=rows(),copy=next[index+1];
        if(diagram.ready && next.length===ids.length+1 && copy?.matches('.fk-action') &&
            !ids.includes(copy.id) && label(copy)===name && label(next[index])===name &&
            next[index].closest('.fk-unit')?.parentElement===copy.closest('.fk-unit')?.parentElement &&
            ids.every((old,i)=>next[i+(i>index?1:0)]?.id===old)) return 'created';
      }
      return 'unknown';
    }
    async function applyEdit(event) {
      const connected=()=>disconnectActive===disconnect && location.href===flowUrl;
      let result='stale';
      try {
        const copy=event.operation==='duplicate_action';
        const note=event.operation==='set_annotation' && typeof event.value==='string' && event.value.trim() &&
          event.value.length<=2000 && !/[\r\n]/.test(event.value);
        if(subject && event.flowUrl===flowUrl && event.selectionVersion===selectionVersion &&
            event.control===diagram.selectedId && (copy || note)) {
          diagram.refresh();
          if(lastGraph===diagram.graph && subject===diagram.selectedCard) {
            const version=++selectionVersion;
            result=copy ? await duplicate(subject,event.control,connected) :
              await fillAnnotation(subject,event.before,event.value,()=>connected() && selectionVersion===version);
          }
        }
      } catch {result='unknown';}
      if(!connected()) return;
      port.postMessage({editResult:result,request:event.request});
      schedule();
    }
    port.onMessage.addListener(event=>{
      if(location.href!==flowUrl || (event.flowUrl && event.flowUrl!==flowUrl)) return;
      if(event.type==='validate-build') {
        diagram.refresh();
        const approved=event.flowUrl===flowUrl && event.selectionVersion===selectionVersion &&
          lastGraph===diagram.graph && diagram.ready && !ui.querySelector('dialog[open]') &&
          event.name===document.querySelector('#header-title-input')?.value && !document.hidden;
        port.postMessage({buildCheck:true,request:event.request,approved});
        return;
      }
      if(event.type==='read-flow' && event.flowUrl===flowUrl) {
        diagram.refresh();
        collectChanges(observer.takeRecords());
        cancelAnimationFrame(pending);
        send(event.request);
        return;
      }
      if(event.type==='apply-edit') {void applyEdit(event);return;}
      if(event.type==='ready') {
        if(focusOnOpen && !focusOnOpen.finder) restoreFocus(focusOnOpen);
        focusOnOpen=null;return;
      }
      if(event.type==='studio' && event.flowUrl===flowUrl){
        editInStudio(event.review);return;
      }
      if(event.type==='canvas-key' && event.flowUrl===flowUrl){
        panelNavigate(event.key,event.numbered===true);
        rememberCanvas();
        schedule();return;
      }
      const target=typeof event.control==='string' && /^fk-step-\d+(?:-open)?$/.test(event.control)
        ? ui.getElementById(event.control) : controls.get(event.control);
      if(!target || !section.contains(target) || target.closest('[hidden],:disabled') || target.id!=='off' && ui.querySelector('dialog[open]')) return;
      if(event.type==='toggle-subflow' && target.matches('button.fk-subflow')) {
        diagram.toggleSubflow(target.id);
      } else if(event.type==='open-step' && target.matches('button.fk-node') && ui.getElementById(target.id+'-open')) {
        diagram.openStep(target.id);
      } else if(event.type==='find-fields' && event.flowUrl===flowUrl && target.matches('button.fk-node:not(.fk-substep)') &&
          (target.id===diagram.reviewId || target.id===diagram.selectedId)) {
        fieldRequest=event;
      } else if(event.type==='input' && target.matches('input[role=combobox]')) {
        target.value=event.value;acknowledged=event.revision;
        target.dispatchEvent(new Event('input',{bubbles:true}));
      } else if(event.type==='key' && target.matches('input[role=combobox]') &&
          ['ArrowDown','ArrowUp','Enter','Escape','Tab'].includes(event.key)) {
        if(event.key==='Enter' || event.key==='Escape') window.focus();
        target.dispatchEvent(new KeyboardEvent('keydown',{key:event.key,bubbles:true,composed:true,cancelable:true}));
        if(event.studio && event.flowUrl===flowUrl && event.key==='Enter' && target.closest('[hidden]') &&
           deepActive()?.matches('input,textarea,select,[contenteditable=true],[role=textbox]'))editInStudio(event.review);
      } else if(event.type==='click') {
        if(target===layout) {
          floatingFocus=captureFocus() || resumeTarget;
          if(Array.isArray(event.selection)) {
            const finder=ui.querySelector('#finder:not([hidden]) input[role=combobox]');
            if(finder) floatingFocus={el:finder,selection:event.selection};
          }
        }
        if(target.matches('#appearance,[data-index],[data-command],[data-card-action],[data-bind]')) window.focus();
        target.click();
      }
      if(!signal.aborted) schedule();
    });
    function detach() {
      clearInterval(titleTimer);observer.disconnect();cancelAnimationFrame(pending);
      window.removeEventListener('blur',rememberCanvas);
      window.removeEventListener('focus',resumeOnFocus);
      window.removeEventListener('pointerdown',resumeOnCanvas,true);
      window.removeEventListener('keydown',resumedTyping,true);
      section.removeEventListener('input',schedule);
      ui.host.removeEventListener('floky-diagram-loading',sendLoading);
      ui.host.removeEventListener('floky-diagram-follow',schedule);
      ui.host.removeEventListener('floky-diagram-picked',rememberCanvas);
      signal.removeEventListener('abort',disconnect);
      if(disconnectActive===disconnect) {disconnectActive=null;showDocked(false);}
      if(floatingFocus && location.href===flowUrl) {
        ui.host.toggleAttribute('data-studio-edit',!!editReturn);
        const saved=floatingFocus;floatingFocus=null;
        restoreFocus(saved);
        // Chrome can reset focus to the document as the pane finishes closing.
        requestAnimationFrame(()=>{
          if(!disconnectActive && location.href===flowUrl && deepActive()===document.body)restoreFocus(saved);
        });
      }
    }
    function disconnect() {detach();port.disconnect();}
    signal.addEventListener('abort',disconnect,{once:true});
    port.onDisconnect.addListener(detach);
    showDocked(true);
    send();
    port.postMessage({opening:true,resume,finder:!!focusOnOpen?.finder,selection:focusOnOpen?.finder?focusOnOpen.selection:null});
  }
  chrome.runtime.onConnect.addListener(connect);
  // Studio can replace an embedded editor with a new frame while the shell stays open.
  chrome.runtime.sendMessage('floky-editor-ready').catch(()=>{});
  signal.addEventListener('abort',()=>chrome.runtime?.onConnect?.removeListener(connect),{once:true});
};
