// Shared by the settings dialog, editor and extension worker.
globalThis.flowKeysShortcuts = (() => {
  const commands={add:'N',field:'F',done:'E',cancel:'C',delete:'X',duplicate:'D',annotation:'A'};
  const defaults={...commands,fieldTyping:'F2',studio:'Mod+Enter',finish:'Mod+Enter'};
  const labels={add:'addStep',field:'findFields',fieldTyping:'helpFindWhileTyping',studio:'helpStudio',finish:'helpFinish'};
  const enterChord=id=>id==='studio'||id==='finish';
  function allowed(id,key) {
    if(typeof key!=='string') return false;
    if(id==='fieldTyping') return /^F(?:[1-9]|1[0-2])$/.test(key);
    if(enterChord(id)) return ['Mod+Enter','Mod+Shift+Enter'].includes(key);
    return /^[A-Z]$/.test(key);
  }
  function eventKey(event) {
    if(/^[a-z]$/i.test(event.key)) return event.key.toUpperCase();
    return (event.code || event.key || '').replace(/^Key/,'');
  }
  function capture(id,event) {
    const mac=/mac/i.test(navigator.platform);
    if(enterChord(id) && event.key==='Enter' && !event.altKey && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey))
      return event.shiftKey?'Mod+Shift+Enter':'Mod+Enter';
    if(event.ctrlKey || event.metaKey || event.altKey) return '';
    const key=eventKey(event);
    return allowed(id,key) && (id!=='fieldTyping' || !event.shiftKey) ? key : '';
  }
  function valid(map) {
    return Object.keys(defaults).every(id=>allowed(id,map?.[id])) &&
      new Set(Object.keys(commands).map(id=>map[id])).size===Object.keys(commands).length;
  }
  function read(value) {
    const map=Object.fromEntries(Object.entries(defaults).map(([id,key])=>[id,value?.[id] ?? key]));
    return valid(map) ? map : {...defaults};
  }
  function display(key) {return key.replace('Mod+',/mac/i.test(navigator.platform)?'⌘+':'Ctrl+');}
  function isActivation(e) {
    return !e.isComposing && e.code==='KeyK' && e.shiftKey && !e.altKey &&
      (/mac/i.test(navigator.platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
  }
  function isDiagram(e) {
    return !e.isComposing && e.code==='KeyG' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;
  }
  function isStepMove(e) {
    return !e.isComposing && e.keyCode!==229 && !e.altKey && !e.shiftKey &&
      (e.key==='ArrowUp'||e.key==='ArrowDown') &&
      (/mac/i.test(navigator.platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
  }
  return {defaults,labels,eventKey,enterChord,capture,valid,read,display,isActivation,isDiagram,isStepMove};
})();
