importScripts('storage-keys.js','shortcuts.js','subflow-reader.js');
const editorFiles=['storage-keys.js','shortcuts.js','designs.js','loading.js','panel-style.js','diagram-icons.js','diagram-tree.js','diagram.js','panel-bridge.js','appearance.js','editor.js'];
const keys=globalThis.flokyStorageKeys;
const idleTitle = chrome.i18n.getMessage("openCommands");
const busy = new Set();
const panelPath=tabId=>'sidepanel.html?tab='+tabId;
const editorKey=tabId=>'floky.editor.'+tabId;

async function closePanel(tabId) {
  if(chrome.sidePanel.close) {
    await chrome.sidePanel.close({tabId}).catch(()=>{});
  } else {
    const options=await chrome.sidePanel.getOptions({tabId});
    await chrome.sidePanel.setOptions({tabId,enabled:false});
    if(options.path) await chrome.sidePanel.setOptions({tabId,path:options.path,enabled:true});
  }
}

// Finish copying before removing old keys. After an interruption, the next
// activation keeps any prefixed values already written and completes cleanup.
function migrateSettings() {
  return navigator.locks.request('flow-keys-settings',async()=>{
    const versionKey='floky.storageVersion';
    const storage=chrome.storage.local;
    if((await storage.get(versionKey))[versionKey]>=1) return;
    const names=Object.values(keys).filter(name=>name!==keys.panelLayout && name!==keys.loadingStyle);
    const oldNames=names.map(name=>name.slice('floky.'.length));
    const state=await storage.get([...names,...oldNames]);
    const copies={}, obsolete=[];
    for(const [i,name] of names.entries()) {
      const oldName=oldNames[i];
      if(!Object.hasOwn(state,oldName)) continue;
      if(!Object.hasOwn(state,name)) copies[name]=state[oldName];
      obsolete.push(oldName);
    }
    if(Object.keys(copies).length) await storage.set(copies);
    if(obsolete.length) await storage.remove(obsolete);
    await storage.set({[versionKey]:1});
  });
}

// Runs in the Studio shell. Its lifetime is the top document that owns the
// user's activeTab grant. Execution details can replace the editor beneath it.
function watchEditor(url) {
  if(window.flowKeysStopWatching) return;
  let currentDoc,currentUrl,currentController,preparing=false;
  function eligible(child) {
    const href=child.location.href;
    if(child.location.origin!==location.origin || child.frameElement && !child.frameElement.checkVisibility()) return false;
    if(href===url) return true;
    return /^#\/(?:sub-)?flow-designer\/[\da-f]{32}\/?$/i.test(child.location.hash) ||
      /\/workflow[-_]studio\/builder(?:\/|$)/i.test(child.location.pathname) && !/[?&#]view=execution\b/i.test(href);
  }
  function findEditor(owner,expected) {
    for(let i=0;i<owner.frames.length;i++) {
      try {
        const child=owner.frames[i];
        if(child.location.origin!==location.origin || child.frameElement && !child.frameElement.checkVisibility()) continue;
        const editor=findEditor(child,expected);
        if(editor) return editor;
      } catch { /* Other origins are outside this editor. */ }
    }
    if(eligible(owner) && (!expected || owner.location.href.toLowerCase().includes(expected)) &&
        owner.document.querySelector('#app-floweditor .trigger-section,#app-floweditor .actionContainer')) return owner;
  }
  const timer=setInterval(async()=>{
    if(preparing || document.hidden) return;
    const expected=location.href.match(/(?:sysId%3D|[?&]sysId=)([a-f\d]{32})/i)?.[1].toLowerCase();
    const editor=findEditor(window,expected);
    const doc=editor?.document,href=editor?.location.href;
    if(currentDoc===doc && currentUrl===href && (!doc || doc.querySelector('[data-flowkeys-panel]'))) return;
    try {currentController?.suspend();} catch { /* Previous document is gone. */ }
    currentDoc=currentUrl=currentController=null;
    if(!doc) return;
    preparing=true;
    try {
      if(!editor.flowKeysController && !await chrome.runtime.sendMessage('flow-keys-prepare-editor')) return;
      if(window.flowKeysStopWatching!==stop || editor.document!==doc || editor.location.href!==href || !eligible(editor)) return;
      const controller=editor.flowKeysController;
      const state=controller?.probe();
      if(state?.active || state?.score>=10 && controller.invoke()) {
        currentDoc=doc;currentUrl=href;currentController=controller;
      }
    } catch { /* The frame may have navigated while it was loading. */ }
    finally {preparing=false;}
  },500);
  function stop() {clearInterval(timer);delete window.flowKeysStopWatching;}
  window.flowKeysStopWatching=stop;
}

async function reconnectPanel(tabId) {
  const [tab,options]=await Promise.all([chrome.tabs.get(tabId),chrome.sidePanel.getOptions({tabId})]);
  if(!options.enabled || !tab.active || !/^https:\/\/[^/]+\.service-now\.com\//i.test(tab.url || '')) return false;
  const shell=/^\/now\/workflow[-_]studio\//i.test(new URL(tab.url).pathname);
  const standalone=new URL(tab.url).hash.match(/^#\/(?:sub-)?flow-designer\/([a-f\d]{32})\/?$/i);
  if(!shell && !standalone)return false;
  if(shell)await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:watchEditor,args:[null]});
  // A Studio shell can place the active editor inside a shadow-hosted or nested frame.
  // Resolve its document ID from Chrome, even when the shell cannot enumerate that frame.
  const expected=(standalone?.[1] || tab.url.match(/(?:sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f\d]{32})/i)?.[1])?.toLowerCase();
  if(!expected) return false;
  const candidates=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:(id,route)=>{
    const hash=location.hash.toLowerCase().replace(/\/$/,'');
    if (route ? hash!==route : !['#/flow-designer/'+id,'#/sub-flow-designer/'+id].includes(hash)) return null;
    return document.querySelector('#app-floweditor .trigger-section,#app-floweditor .actionContainer') ? hash : null;
  },args:[expected,standalone?.[0].toLowerCase().replace(/\/$/,'') || null]});
  const matches=candidates.filter(frame=>frame.result);
  if(matches.length!==1)return false;
  const {documentId:doc,result:route}=matches[0];
  if(!doc || busy.has(tabId)) return false;
  const target={tabId,documentIds:[doc]};
  const [frame]=await chrome.scripting.executeScript({target,files:editorFiles});
  if(frame.result?.active) {await chrome.storage.session.set({[editorKey(tabId)]:doc});return true;}
  if(frame.result?.score<10 || !frame.result) return false;
  const [opened]=await chrome.scripting.executeScript({target,func:hash=>location.hash.toLowerCase().replace(/\/$/,'')===hash &&
    (flowKeysController.probe().active || flowKeysController.invoke()),args:[route]});
  return opened.result;
}

async function indicator(tabId, badge, title) {
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text: badge }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: badge === "ON" ? "#2d72d2" : "#1c2127" }),
    chrome.action.setTitle({ tabId, title })
  ]);
}

chrome.action.onClicked.addListener(tab=>{
  if(!tab.id || busy.has(tab.id)) return;
  busy.add(tab.id);
  // Chrome requires a user gesture to open its panel. Request it before the
  // asynchronous frame probes and script injection consume the toolbar click.
  let panels,settings;
  function invokeAction() {
    if(!panels || !settings) return;
    const supported=/^https:\/\/[^/]+\.service-now\.com\//i.test(tab.url || '');
    const isOpen=panels.some(panel=>panel.documentUrl===chrome.runtime.getURL(panelPath(tab.id)));
    if(!supported){
      // The empty state lives in Chrome. Never inject an editor on an unrelated site.
      if(isOpen) closePanel(tab.id).finally(()=>busy.delete(tab.id));
      else{
        chrome.storage.session.remove(editorKey(tab.id)).catch(()=>{});
        chrome.sidePanel.setOptions({tabId:tab.id,path:panelPath(tab.id),enabled:true}).catch(()=>{});
        chrome.sidePanel.open({tabId:tab.id}).then(()=>indicator(tab.id,'',idleTitle),
          ()=>indicator(tab.id,'!',chrome.i18n.getMessage('panelOpenFailed'))).finally(()=>busy.delete(tab.id));
      }
      return;
    }
    if(isOpen) {
      activate(tab,true);
      return;
    }
    if(settings[keys.panelLayout]==='sidebar' || !/workflow[-_]studio|flow[-_]designer/i.test(tab.url) || /\/home(?:[/?#]|$)/i.test(tab.url)) {
      chrome.sidePanel.setOptions({tabId:tab.id,path:panelPath(tab.id),enabled:true}).catch(()=>{});
      chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});
    }
    activate(tab,false);
  }
  chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']},value=>{panels=value;invokeAction();});
  chrome.storage.local.get(keys.panelLayout,value=>{settings=value;invokeAction();});
});
async function activate(tab,toggleSidebar) {
  try {
    await migrateSettings();
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true }, files: editorFiles
    });
    const active = results.find(frame => frame.result?.active);
    const frame = active || results.filter(f => f.result?.score > 0)
      .sort((a, b) => b.result.score - a.result.score)[0];
    if (!frame) {
      await chrome.storage.session.remove(editorKey(tab.id));
      if(toggleSidebar)await closePanel(tab.id);
      else{
        await chrome.sidePanel.setOptions({tabId:tab.id,path:panelPath(tab.id),enabled:true});
        await chrome.sidePanel.open({tabId:tab.id}).catch(()=>{});
      }
      await indicator(tab.id, "", idleTitle);
      return;
    }
    if(active) await chrome.sidePanel.setOptions({tabId:tab.id,path:panelPath(tab.id),enabled:true});
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [frame.documentId] },
      func: toggle=>globalThis.flowKeysController.invoke(toggle),args:[toggleSidebar]
    });
    if(result.result && frame.frameId!==0 && frame.result.url && /workflow[-_]studio/i.test(tab.url)) {
      await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:watchEditor,args:[frame.result.url]});
    }
    await indicator(tab.id, result.result ? "ON" : "", result.result ? chrome.i18n.getMessage("activeTitle") : idleTitle);
  } catch {
    await indicator(tab.id, "!", chrome.i18n.getMessage("cannotRun")).catch(() => {});
  } finally {
    busy.delete(tab.id);
  }
}

// Classic Select2 keeps the record key on the result node in page-world jQuery.
// Return only identifiers for the displayed rows of the active assignee picker.
function visibleAssigneeIds() {
  const field = document.querySelector('.select2-dropdown-open.select2-reference[id^="s2id_field_values_assigned_to_"]');
  const results = document.querySelector('.select2-drop-active .select2-results');
  const input = results?.closest('.select2-drop-active')?.querySelector('input[aria-owns]');
  if (!field || !input || input.getAttribute('aria-owns') !== results.id ||
      field.querySelector('.select2-focusser')?.id + '_search' !== input.id) return [];
  const jquery = window.$j || window.jQuery;
  if (typeof jquery !== 'function') return [];
  return [...results.querySelectorAll('li.select2-result-selectable')].slice(0, 100).flatMap(row => {
    const label = row.querySelector('.select2-result-label[id]');
    const record = jquery(row).data('select2-data');
    const key = record?.sys_id || record?.id;
    if (!label || typeof key !== 'string' || !/^[a-f0-9]{32}$/i.test(key)) return [];
    return [{option: label.id, text: label.textContent.trim(), key,
      login: typeof record.user_name === 'string' ? record.user_name.slice(0, 160) : ''}];
  });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if(message?.type==='floky-subflow' && sender.tab?.id && sender.documentId &&
      /^https:\/\/[^/]+\.service-now\.com\//i.test(sender.url || '')) {
    const {flow,part}=message;
    if(!/^[a-f0-9]{32}$/i.test(flow) || !['calls','legacyCalls','steps'].includes(part)) return;
    chrome.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},
      world:'MAIN',func:readSubflow,args:[flow,part]})
      .then(results=>respond(results[0]?.result),()=>respond(null));
    return true;
  }
  if(sender.tab?.id && message==='floky-editor-ready') {
    Promise.all([chrome.storage.session.set({[editorKey(sender.tab.id)]:sender.documentId}),
      chrome.sidePanel.setOptions({tabId:sender.tab.id,path:panelPath(sender.tab.id),enabled:true})])
      .then(()=>respond(true),()=>respond(false));
    return true;
  }
  if(sender.tab?.id && message==='floky-open-panel') {
    chrome.sidePanel.open({tabId:sender.tab.id}).then(()=>respond(true),()=>respond(false));
    return true;
  }
  if(sender.tab?.id && message==='floky-close-panel') {
    closePanel(sender.tab.id).then(()=>respond(true),()=>respond(false));
    return true;
  }
  if(message?.type==='save-settings' && sender.tab?.id) {
    // The extension worker shares a lock across Studio tabs and instance origins.
    navigator.locks.request('flow-keys-settings',async()=>{
      const value=message.value;
      const current=await chrome.storage.local.get([keys.library,keys.shortcuts]);
      const library=value[keys.library], shortcuts=value[keys.shortcuts];
      if(library) {
        if((current[keys.library]?.revision ?? null)!==message.previousRevision) return 'paletteConflict';
        if(!Array.isArray(library.custom) || library.custom.length>10) return 'error';
      }
      if(shortcuts) {
        if(!flowKeysShortcuts.valid(shortcuts)) return 'error';
        const saved=flowKeysShortcuts.read(current[keys.shortcuts]);
        if(Object.keys(saved).some(id=>saved[id]!==message.initialShortcuts?.[id])) return 'shortcutConflict';
      }
      if(keys.loadingStyle in value && !['ribbon','branch','orbit'].includes(value[keys.loadingStyle]))return 'error';
      if(Object.keys(value).some(k=>![keys.library,keys.light,keys.dark,keys.panel,keys.modal,keys.panelLayout,keys.shortcuts,keys.loadingStyle].includes(k))) return 'error';
      await chrome.storage.local.set(value);
      return 'saved';
    }).then(respond,()=>respond('error'));
    return true;
  }
  if (message === "flow-keys-off" && sender.tab?.id) {
    chrome.storage.session.remove(editorKey(sender.tab.id)).catch(()=>{});
    chrome.sidePanel.setOptions({tabId:sender.tab.id,enabled:false}).catch(()=>{});
    indicator(sender.tab.id, "", idleTitle).catch(() => {});
  }
  if(message?.type==='floky-close-empty' && Number.isInteger(message.tabId) &&
      sender.url===chrome.runtime.getURL(panelPath(message.tabId))){
    closePanel(message.tabId).then(()=>respond(true),()=>respond(false));
    return true;
  }
  if(message?.type==='floky-reconnect' && sender.url===chrome.runtime.getURL(panelPath(message.tabId))) {
    reconnectPanel(message.tabId).then(respond,()=>respond(false));
    return true;
  }
  if(message==='flow-keys-prepare-editor' && sender.tab?.id && sender.frameId===0 &&
      /^https:\/\/[^/]+\.service-now\.com\/now\/workflow[-_]studio\//i.test(sender.url || '')) {
    chrome.scripting.executeScript({target:{tabId:sender.tab.id,allFrames:true},files:editorFiles})
      .then(()=>respond(true),()=>respond(false));
    return true;
  }
  if (message !== 'flow-keys-assignee-ids' || !sender.tab?.id || !sender.documentId ||
      !/^https:\/\/[^/]+\.service-now\.com\//i.test(sender.url || '')) return;
  chrome.scripting.executeScript({target: {tabId: sender.tab.id, documentIds: [sender.documentId]},
    world: 'MAIN', func: visibleAssigneeIds}).then(rows => respond(rows[0]?.result || []), () => respond([]));
  return true;
});
