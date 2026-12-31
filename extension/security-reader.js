// The editor is only a locator. Never inspect cards, field values, scripts or annotations.
globalThis.flokySecurityReader = (() => {
  const route = /^\/api\/(?!now\/)[a-z][a-z0-9_]{0,63}\/[a-z][a-z0-9_]{0,63}\/security$/;
  function studio(raw,instances) {
    let url;
    try { url = new URL(raw); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const instance = instances.find(i => i.origin === url.origin);
    if (!instance || !route.test(instance.endpoint) || !['A','B'].includes(instance.environment)) return null;
    const standalone = url.hash.match(/^#\/(sub-)?flow-designer\/([0-9a-f]{32})\/?$/i);
    const shell = /^\/now\/workflow[-_]studio\//i.test(url.pathname);
    if ((!standalone && !shell) || /(?:[?&#]|%26)view(?:=|%3d)execution\b/i.test(raw)) return null;
    const id = standalone?.[2] || raw.match(/(?:sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f\d]{32})(?![a-f\d])/i)?.[1];
    return {instance,expected:id?.toLowerCase() || null,expectedSubflow:standalone ? !!standalone[1] : null};
  }

  // Each injected function runs in a specific Chrome document, never in the panel.
  function probe(origin,expected) {
    if (location.origin !== origin) return null;
    const route = location.hash.match(/^#\/(sub-)?flow-designer\/([0-9a-f]{32})\/?$/i);
    const flow = route?.[2].toLowerCase();
    if (!flow || (expected && flow !== expected) ||
        !document.querySelector('#app-floweditor .trigger-section,#app-floweditor .actionContainer')) return null;
    if (!globalThis.flokySaveSignal) {
      const signal = globalThis.flokySaveSignal = {serial:0,at:0};
      const changed = () => { signal.serial++; signal.at = Date.now(); };
      addEventListener('hashchange',changed);
      addEventListener('click',event => {
        if (event.isTrusted && event.composedPath().some(el => el.matches?.(
          'button[aria-label="Save" i],button[aria-label="저장"],button[title="Save" i],button[title="저장"],#save-flow,[data-test-id="save-flow"],'+
          '#app-floweditor button[aria-label^="Done " i],#app-floweditor button[aria-label="Done" i],#app-floweditor button[aria-label^="완료"]'
        ))) changed();
      },true);
      addEventListener('keydown',event => {
        if (event.isTrusted && (event.ctrlKey || event.metaKey) && event.code === 'KeyS') changed();
      },true);
    }
    const {serial,at} = globalThis.flokySaveSignal;
    return {flow,subflow:!!route[1],serial,settling:Date.now()-at < 1200};
  }
  async function locate(binding) {
    const [tab] = await chrome.tabs.query({currentWindow:true,active:true});
    if (binding && tab?.id !== binding.tabId) return null;
    const match = studio(tab?.url,globalThis.flokySecurityConfig.instances);
    if (!match) return null;
    const {instance,expected,expectedSubflow} = match;
    if (binding && (instance.origin !== binding.origin || (expected && binding.flow !== expected))) return null;
    const frames = await chrome.scripting.executeScript({
      target:{tabId:tab.id,allFrames:true},world:'ISOLATED',func:probe,args:[instance.origin,expected]
    });
    const candidates = frames.filter(f => f.documentId && f.result);
    if (candidates.length !== 1) return null;
    const {documentId,result:{flow,subflow,serial,settling}} = candidates[0];
    if (expectedSubflow !== null && subflow !== expectedSubflow) return null;
    if (binding && (documentId !== binding.documentId || flow !== binding.flow ||
        subflow !== (binding.subflow === undefined ? false : binding.subflow))) return null;
    const documentKey = [tab.id,documentId,subflow?'subflow':'flow',flow].join('/');
    return {instance,flow,subflow,serial,settling,documentKey,key:documentKey+'/'+serial,
      target:{tabId:tab.id,documentIds:[documentId]}};
  }
  // The anti-CSRF token is a page global. Only pass it back to the same document's
  // isolated fetch. It never belongs to the result, storage, logs, or DOM.
  function pageToken(origin,expectedHash) {
    if (location.origin !== origin || location.hash.toLowerCase().replace(/\/$/,'') !== expectedHash) return null;
    const token = window.g_ck;
    return typeof token === 'string' && /^[\x21-\x7e]{1,512}$/.test(token) ? token : null;
  }
  async function request(origin,path,flow,serial,token,expectedHash,patch) {
    const active = () => location.origin === origin && globalThis.flokySaveSignal?.serial === serial &&
      location.hash.toLowerCase().replace(/\/$/,'') === expectedHash;
    if (!active()) return {error:'stale'};
    if (patch && !token) return {error:'denied'};
    const limit = patch ? 1024 : 524288;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(),10000);
    try {
      const headers = {Accept:'application/json','X-Floky-Fields':'1'};
      if (patch) headers['Content-Type'] = 'application/json';
      else headers['X-Floky-Bindings'] = '1';
      if (token) headers['X-UserToken'] = token;
      const res = await fetch(origin+path+'/'+flow+(patch?'/fields':''),{
        ...(patch ? {method:'POST',body:JSON.stringify(patch)} : {method:'GET'}),
        headers,credentials:'same-origin',mode:'same-origin',referrerPolicy:'no-referrer',
        redirect:'error',cache:'no-store',signal:ctrl.signal
      });
      if (res.status === 401 || res.status === 403) return {error:'denied'};
      if (res.status === 409 || !active()) return {error:'stale'};
      if (patch && (res.status === 400 || res.status === 422)) return {error:'invalid'};
      if (res.status !== 200 || !/^application\/json(?:;|$)/i.test(res.headers.get('Content-Type') || '') ||
          !/\bno-store\b/i.test(res.headers.get('Cache-Control') || '') ||
          res.headers.get(patch ? 'X-Floky-Applied' : 'X-Floky-Projection') !== '1' ||
          Number(res.headers.get('Content-Length')) > limit) return {error:'unavailable'};
      const reader = res.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true});
      let bytes = 0, json = '';
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) return {error:'unavailable'};
        json += decoder.decode(value,{stream:true});
      }
      const body = JSON.parse(json+decoder.decode());
      if (!active()) return {error:'stale'};
      if (patch) return globalThis.flokySecurityModel.applied(body,patch.revision)
        ? {revision:body.result.revision} : {error:'unavailable'};
      const model = globalThis.flokySecurityModel.parse(body,flow);
      return model ? {model} : {error:'unavailable'};
    } catch {
      return {error:'unavailable'};
    } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
  }
  async function send({target,instance,flow,serial,subflow=false},patch=null) {
    const {origin,endpoint} = instance;
    // The same ID can stay in the shell while the editor changes routes.
    // Pin the route probed above in both injection worlds and after the response.
    const expectedHash = (subflow ? '#/sub-flow-designer/' : '#/flow-designer/')+flow;
    await chrome.scripting.executeScript({target,world:'ISOLATED',files:['security-model.js']});
    const [auth] = await chrome.scripting.executeScript({target,world:'MAIN',func:pageToken,args:[origin,expectedHash]});
    const [frame] = await chrome.scripting.executeScript({target,world:'ISOLATED',func:request,
      args:[origin,endpoint,flow,serial,auth?.result || null,expectedHash,patch]});
    const data = frame?.result;
    if (patch) {
      if (data?.revision === patch.revision+1 && Object.keys(data).length === 1) return {revision:data.revision};
      return {error:['denied','stale','invalid'].includes(data?.error) ? data.error : 'unavailable'};
    }
    if (globalThis.flokySecurityModel.valid(data?.model,flow)) return {model:data.model};
    return {error:['denied','stale'].includes(data?.error) ? data.error : 'unavailable'};
  }
  // Automatic scans always use GET. Only the explicit Apply action can
  // submit a patch. Resolve the target again instead of trusting a cached URL.
  const read = editor => send(editor);
  async function apply(editor,model,changes) {
    try {
      const patch = globalThis.flokySecurityModel.fieldPatch(model,editor?.flow,changes);
      if (!patch) return {error:'invalid'};
      const binding = {tabId:editor.target.tabId,documentId:editor.target.documentIds[0],
        origin:editor.instance.origin,flow:editor.flow,subflow:editor.subflow};
      const current = await locate(binding);
      if (!current || current.settling || current.key !== editor.key ||
          current.instance.endpoint !== editor.instance.endpoint) return {error:'stale'};
      const result = await send(current,patch);
      if (result.error) return result;
      const after = await locate(binding);
      return after?.key === current.key && !after.settling ? result : {error:'stale'};
    } catch {
      // Network or navigation failure can happen after a successful write.
      // The caller can read again, never retry the mutation automatically.
      return {error:'unavailable'};
    }
  }
  return {studio,locate,read,apply};
})();
