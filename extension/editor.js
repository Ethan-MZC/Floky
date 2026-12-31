(() => {
  // Keep a running session, but install the current script when reactivating a draft.
  if (globalThis.flowKeysController?.probe().active) return {active:true, url:location.href};

  const msg = (key, ...values) => chrome.runtime?.id ? chrome.i18n.getMessage(key, values.map(String)) : '';
  const controls = 'button,select,[role="button"],[role="combobox"],[aria-haspopup],input,[tabindex],a[href],[ng-click],[data-ng-click]';
  const cards = '.trigger-section .componentInstance,.actionContainer .componentInstance,[data-step-id],[data-action-instance-id],[data-flow-step],.flow-step,.flow-action-card,.action-instance,[class*="flow-step-card"],[class*="action-instance-card"],sn-fd-action-instance,sn-fd-flow-step,[role="treeitem"]';
  const studioHeader = '#flow_trigger_expand_form,[id^="flow_action_"][id$="_expand_form"]';
  const actionCard = '.instance-type-action,[data-action-instance-id],.flow-action-card,.action-instance,sn-fd-action-instance';
  const logicCard = '.instance-type-flowlogic';
  const triggerCard = '.trigger-section .componentInstance';
  const stepCommands = [
    {id:'duplicate',label:msg('duplicate'),selector:'[id*="_duplicate_component_instance_icon_"]'},
    {id:'annotation',label:msg('annotation'),selector:'[id*="_add_comments_icon_"]'},
    {id:'done',label:msg('done'),selector:'#flow_action_btnDone,#flow_trigger_btnDone,#flow_trigger_btn_done'},
    {id:'cancel',label:msg('cancel'),selector:'#flow_action_btnCancel,#flow_trigger_btnCancel,#flow_trigger_btn_cancel'},
    {id:'delete',label:msg('delete'),selector:'#flow_action_btnDelete,#flow_trigger_btnDelete,#flow_trigger_btn_delete,[id*="_delete_icon_"]'}
  ];
  const doneCommand=stepCommands.find(command=>command.id==='done');
  const fieldButtons = '.dot_walk_btn,[id^="picker2col_opener_"],.select2-container,select,[role="combobox"]';
  const templateGroup = '.template_picker,[id$="_template_fields"]';
  const addFieldButton = '.btn-add-fv,.template_picker button[aria-label*="add a new row and pick a field" i]';
  const pillName = /^(?:data\s*pill\s*picker|데이터\s*필\s*선택기)(?:\s+for\s+|\s*[:·-]\s*)?/i;
  const groupSelector = '.form-group,.colrow,[data-condition-row],fieldset,[role="group"]';
  const categoryButtons = '#flow_action_newAction,#flow_action_newFlowLogic,#flow_action_newSubflow';
  // The text link is the keyboard opener. Studio removes it when a trigger exists.
  const stageButton = 'button[id^="addStageBtn-"]';
  const stageCreate = 'button[id^="btn_StagesCreateNewPopover_"]';
  const stageForm = '.stages-create-new-popover';
  const addTrigger = '#flow_trigger_text_toggle';
  const hoverInsertion = '.drop-target-wrapper .addInstanceBtn [role="button"][data-isdroppable="true"][aria-label]';
  const logicList = '.flowlogic-picker-list';
  const searchableMenu = '.action-picker-component,.flowlogic-picker-choices,.subflow-picker-component,#picker2col_choices_select_subflow,.trigger-picker-component,.dot-walk-picker,.select2-drop';
  const triggerResults='button.rm-btn-action,button.rm-btn-trigger,button.button-left[data-index][data-name]';
  const stepSearch = '#action-picker-search-input,#picker2col_search_select_subflow,.subflow-picker-component input';
  const textSearch = 'input:not([type]),input[type=text],input[type=search]';
  const fields = /(?:\b(?:select|choose|pick|add) (?:a |an )?(?:field|data pill)|\bfield(?: picker)?\b|pill picker|data pill picker|dot.walk|필드|데이터\s*필)/i;
  const additions = /(?:add|insert).{0,25}(?:an? action|flow logic|subflow|a step|new step|action here)|(?:액션|작업|동작|단계|플로우 로직|서브플로우).{0,15}(?:추가|삽입)/i;
  const interactive = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="searchbox"]';
  const surfaces = '.select2-drop,.dot-walk-picker';
  const pickers = surfaces + ',[role="dialog"],[role="listbox"],[role="menu"],[role="tree"],[popover]:popover-open';
  const search = 'input:not([type]),input[type="search"],input[type="text"],[role="searchbox"],[role="textbox"]';
  const options = '[role="option"],[role="menuitem"],[role="treeitem"],button,[role="button"]';
  const mac = /mac/i.test(navigator.platform);
  const prefix = mac ? '⌘+Shift+K' : 'Ctrl+Shift+K';
  const marks = {card:'data-flowkeys-card', field:'data-flowkeys-focus'};
  function cardKey(el) {
    for (const attr of ['data-step-id','data-action-instance-id','id']) {
      if (el.getAttribute(attr)) return attr+'='+el.getAttribute(attr);
    }
    if (el.matches('.trigger-section .componentInstance')) return 'studio-trigger';
    return null;
  }
  const appearance = globalThis.flowKeysAppearance;
  const navigationSheet = `
    .select2-result-label[data-flowkeys-identity]::after{content:" · " attr(data-flowkeys-identity);font-size:.9em}
    [data-flowkeys-focus][id^="addStageBtn-"],
    .stage-container:has([data-flowkeys-focus]),.stage-content:has([data-flowkeys-focus]){opacity:1!important;visibility:visible!important}
    [data-flowkeys-focus]{outline:3px solid currentColor!important;outline-offset:1px!important}
    :is(input,select,textarea,button,[role=combobox],[contenteditable],.select2-choice,.select2-choices,.tag_input_wrapper)[data-flowkeys-focus]{
      outline-width:2px!important;outline-offset:-2px!important}
    .tag_input_wrapper[data-flowkeys-focus] [contenteditable]:focus{outline:none!important}
    [data-flowkeys-insertion-row] .addInstanceBtn [data-isdroppable="true"]{opacity:1!important}
    [data-flowkeys-row-relative]{position:relative!important}
    [data-flowkeys-row-caption]{box-sizing:border-box;display:block;min-width:0;max-width:100%;padding:4px 12px;
      text-align:end;overflow-wrap:anywhere;pointer-events:none;user-select:none}
    [data-flowkeys-row-caption]:not([data-inline]){width:100%;grid-column:1/-1;flex:0 0 100%}
    [data-flowkeys-row-caption]>span{display:inline-block;max-width:100%}
    [data-flowkeys-row-caption][data-inline]{position:absolute;right:0;top:50%;transform:translateY(-50%);white-space:nowrap}
  `;
  // These rules are scoped to the active Studio card. Leave the native layout
  // and the geometry of the original color-only presets intact.
  function designSheet(t) {
    const style=globalThis.flokyDesigns.styleFor(t.design);
    if(!style) return '';
    const secondary=t.design==='Anthropic' ? t.pillBackground : t.inputBackground;
    const pillBorder=t.design==='Floky' ? `color-mix(in srgb,${t.primary} 25%,${t.body})`
      : t.design==='Tailwind CSS' ? 'transparent' : t.inputBorder;
    return `
      :scope{border-radius:${style.radius}!important;box-shadow:0 0 0 1px ${t.inputBorder}!important}
      :scope > :has(:is(${studioHeader})):not(:has(form,.inputFields,:is(${cards}))),
      :scope > .section-item:has(.instanceOpener){
        border-radius:inherit!important;border-end-start-radius:0!important;border-end-end-radius:0!important;
        border-bottom:1px solid ${t.inputBorder}!important}
      :is(${studioHeader}),:is(${studioHeader}) span{font-weight:${style.headingWeight}!important;letter-spacing:${style.tracking}!important}
      :is(input:not([type]),input:is([type=text],[type=number],[type=search],[type=date]),textarea,select,
        .form-control,.picker-opener,.select2-choice,.select2-choices){border-radius:${style.fieldRadius}!important}
      :is(.btn-default,.btn-inline-form,form.inputFields button:not(.select2-choice,.picker-opener)){
        font-family:${t.font}!important;font-weight:${style.buttonWeight}!important;border-radius:${style.buttonRadius}!important;
        background-color:${secondary}!important;color:${t.design==='Anthropic'?t.pillText:t.inputText}!important;border-color:${t.inputBorder}!important}
      :is(${doneCommand.selector},.btn-primary):not(:disabled){
        background:${t.buttonBackground}!important;color:${t.buttonText}!important;border-color:transparent!important;
        font-family:${t.font}!important;font-weight:${style.buttonWeight}!important;border-radius:${style.buttonRadius}!important}
      :is(${doneCommand.selector},.btn-primary):not(:disabled):active{
        background:${t.buttonBackground==='#3ecf8e'?'#24b47e':`color-mix(in srgb,${t.buttonBackground} 84%,${t.buttonText})`}!important}
      button:disabled{color:${t.muted}!important}
      :is(.data_pill,.data-pill){border-radius:${style.pillRadius}!important;border-color:${pillBorder}!important}
      :is(.data_pill,.data-pill,.pill-text){font-family:${t.design==='Tailwind CSS'?style.mono:t.font}!important;font-weight:500!important}
    `;
  }
  const selectionSheet = (t,mode) => navigationSheet + `
    [data-floky-diagram-selected]{outline:2px solid ${t?.focusRing || (mode==='dark'?'#96bcff':'#315fc2')}!important;outline-offset:2px!important;border-radius:4px}
    @media(prefers-reduced-motion:no-preference){
      [data-floky-diagram-selected]{animation:floky-step-arrive .38s ease-out}
      @keyframes floky-step-arrive{from{box-shadow:0 0 0 6px color-mix(in srgb,${t?.focusRing || (mode==='dark'?'#96bcff':'#315fc2')} 35%,transparent)}}
    }
    [data-flowkeys-insertion-row],[data-flowkeys-insertion-target]{--fk-insertion-ink:${t?.link || (mode==='dark'?'#a5d2ff':'#205a9e')}}
    [data-flowkeys-insertion-row]{outline:2px dashed var(--fk-insertion-ink)!important;outline-offset:-2px!important}
    :is(${addTrigger},[data-flowkeys-insertion-target])[data-flowkeys-insertion-target]{
      outline:2px solid var(--fk-insertion-ink)!important;outline-offset:2px!important}
  ` + (t ? `
    @scope ([data-flowkeys-card]:not([data-flowkeys-preview-origin])) to (:is(${cards},${pickers},${searchableMenu})) {
      :scope{color-scheme:${t.scheme}!important;background:${t.body}!important;color:${t.text}!important;font-family:${t.font}!important}
      :scope > :has(:is(${studioHeader})):not(:has(form,.inputFields,:is(${cards}))),
      :scope > .section-item:has(.instanceOpener){
        background:${t.header}!important;color:${t.title}!important;border-bottom:2px solid ${t.accent}!important;box-shadow:inset 3px 0 ${t.primary}!important}
      :scope:has(> a:is(${studioHeader})){background:linear-gradient(to bottom,${t.header} 1.6em,${t.accent} 1.6em calc(1.6em + 2px),${t.body} calc(1.6em + 2px))!important}
      :is(.sect-main,.sect-count,.sect-shortcuts,.instanceOpener,.order,.icon-shortcuts),
      :is(${studioHeader}), :is(${studioHeader}) span{
        background:transparent!important;color:${t.title}!important}
      :is(.sect-shortcuts,.sect-main) :is(a,button){color:${t.title}!important}
      :is(form,.section-item:has(> form),.sect-header){background:${t.body}!important;color:${t.text}!important}
      :is(label,legend,.form-label,.header-text){color:${t.label}!important}
      :is(${studioHeader},label,legend,input,textarea,select){font-family:${t.font}!important}
      ${t.heading!==t.font?`:is(${studioHeader}),:is(${studioHeader}) span{font-family:${t.heading}!important}`:''}
      :is(input:not([type]),input:is([type=text],[type=number],[type=search],[type=date]),textarea,select,
        [contenteditable=true],[contenteditable=plaintext-only],.form-control,.picker-opener,.select2-choice){
        background-color:${t.inputBackground}!important;background-image:none!important;color:${t.inputText}!important;border-color:${t.inputBorder}!important}
      :is(.builder-wrapper,.select2-choices){background-color:${t.inputBackground}!important;color:${t.inputText}!important;border-color:${t.inputBorder}!important}
      :is(.btn-default,.btn-inline-form,form.inputFields button:not(.select2-choice,.picker-opener)){
        background-color:${t.buttonBackground}!important;color:${t.buttonText}!important;border-color:${t.inputBorder}!important}
      :is(.data_pill,.data-pill,.pill-text,.pill-start,.pill-end){background-color:${t.pillBackground}!important;color:${t.pillText}!important;border-color:${t.inputBorder}!important}
      :is(.select2-chosen,.select2-arrow,.picker-choice,.picker-arrow,.pill-arrow,.data-pill-label-caret){
        color:inherit!important}
      :is(.select2-container-disabled .select2-choice,input:disabled,button:disabled,select:disabled){color:${t.muted}!important}
      :is(input,textarea)::placeholder{color:${t.muted}!important;opacity:1!important}
      :is(input,textarea,[contenteditable=true]){caret-color:${t.inputText}!important}
      :is(input,textarea)::selection{background:${t.link};color:${t.body}}
      ${designSheet(t)}
      [data-flowkeys-focus]{outline-color:${t.focusRing}!important}
    }
    [data-flowkeys-focus]{outline-color:${t.focusRing}!important}
    .picker-filter input[id="action-picker-search-input"]:focus,
    .action-picker-component input[id="action-picker-search-input"]:focus{
      background-color:light-dark(#fff,#1c2127)!important;color:light-dark(#1c2127,#fff)!important;
      caret-color:currentColor!important;cursor:text;
      outline:2px solid light-dark(#2d72d2,#8abbff)!important;outline-offset:-2px!important}
    .flowlogic-picker-list [data-flowkeys-focus]{background:#2d72d2!important;color:white!important;outline-offset:-2px!important}
    .flowlogic-picker-list [data-flowkeys-focus] button{background:transparent!important;color:inherit!important}
    [data-flowkeys-insertion-row]{box-sizing:border-box!important;border-top:2px dashed ${t.accent}!important;background:${t.body}!important;color:${t.link}!important;font-family:${t.font}!important}
    [data-flowkeys-insertion-row] > div,[data-flowkeys-insertion-row] .addInstanceBtn{background-color:transparent!important;color:inherit!important}
    [data-flowkeys-insertion-row] :is(a,button,[role=button]){color:${t.link}!important;background-color:${t.body}!important}
    [data-flowkeys-row-caption]{color:${t.caption};background:${t.body};font:600 13px/1.5 ${t.font}}
  ` : '') + `
    @media(forced-colors:active){[data-flowkeys-insertion-row],[data-flowkeys-insertion-target]{--fk-insertion-ink:Highlight}
      [data-flowkeys-focus]{outline-color:Highlight!important}}
  `;
  let session;

  function studio() {
    let url = location.href;
    try { url = decodeURIComponent(url); } catch {}
    return /(?:workflow[-_]studio|flow[-_]designer)/i.test(url);
  }
  function parent(el) { return el?.assignedSlot || el?.parentElement || el?.getRootNode()?.host || null; }
  function ancestor(el, match) {
    for (; el; el = parent(el)) if (match(el)) return el;
    return null;
  }
  function shadow(el) {
    return el.shadowRoot || (el.localName.includes('-') && chrome.dom?.openOrClosedShadowRoot?.(el)) || null;
  }
  function deepActive() {
    let el = document.activeElement;
    while (el && shadow(el)?.activeElement) el = shadow(el).activeElement;
    return el;
  }
  function shown(el) {
    if(!el.isConnected || !el.getClientRects().length || ancestor(el,n=>n.matches('[hidden],[inert],[aria-hidden="true"]'))) return false;
    if(el.checkVisibility({visibilityProperty:true,opacityProperty:true})) return true;
    if(el.matches(stageButton)) {
      if(el.checkVisibility({visibilityProperty:true})) return true;
      const slot=el.closest('.stage-container.isEmpty');
      return !!slot?.parentElement?.checkVisibility({visibilityProperty:true,opacityProperty:true});
    }
    // Studio makes the between-step + transparent until hover or keyboard focus.
    return el.matches(hoverInsertion) && el.checkVisibility({visibilityProperty:true}) &&
      el.parentElement.checkVisibility({visibilityProperty:true,opacityProperty:true});
  }
  function enabled(el) {
    return shown(el) && !ancestor(el,n=>n.matches(':disabled,.select2-container-disabled,[aria-disabled=true],[readonly],[aria-readonly=true],[data-read-only=true]'));
  }
  function name(el) {
    const labelled = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id=>el.getRootNode().getElementById?.(id)?.textContent || '').join(' ').trim();
    return (el.getAttribute('aria-label') || labelled || el.getAttribute('title') || el.getAttribute('data-original-title') ||
      el.getAttribute('placeholder') || el.textContent || '').trim().replace(/\s+/g,' ').slice(0,120);
  }
  function roots(container, omit) {
    const list = [container];
    for (const root of list) {
      for (const el of root.querySelectorAll('*')) {
        if (el === omit) continue;
        const child = shadow(el);
        if (child) list.push(child);
      }
    }
    return list;
  }
  function probe() {
    if (session) return {active:true};
    if (!/^https:$/.test(location.protocol) ||
        (!location.hostname.endsWith('.service-now.com') && !globalThis.flokyOnPremiseOrigin?.(location.href))) return {score:0};
    let inherited = false;
    try { inherited = window !== top && /workflow[-_]studio|flow[-_]designer/i.test(top.location.href); } catch {}
    if (!studio() && !inherited) return {score:0};
    const docRoots = roots(document);
    const hasCards = docRoots.some(r=>Array.from(r.querySelectorAll(cards)).some(shown));
    const hasAdd = docRoots.some(r=>Array.from(r.querySelectorAll(controls)).some(el=>(el.matches(addTrigger) || additions.test(name(el))) && shown(el)));
    const home = /\/home(?:[/?#]|$)/i.test(location.pathname + location.hash);
    return {url:location.href, score: (hasCards || hasAdd) ? 10 + Number(hasCards) + Number(hasAdd) + Number(studio()) : (studio() && !home ? 1 : 0)};
  }

  function start() {
    const bindings=globalThis.flowKeysShortcuts;
    let keyMap=bindings.defaults, finishKeys=bindings.display(keyMap.finish);
    // Reloading an unpacked build leaves its old isolated world's UI in Studio.
    // Only reclaim our own root-level shell, including the older unmarked layout.
    for(const old of document.documentElement.querySelectorAll(':scope > div[data-flowkeys-panel]')){
      if(old.dataset.flokyOwner && old.dataset.flokyOwner!==chrome.runtime.id)continue;
      if(!old.childNodes.length && old.shadowRoot?.querySelector('section[aria-label="Floky"] #fk-diagram') &&
         old.shadowRoot.querySelector('button[data-bind="card"]'))old.remove();
    }
    const host=document.createElement('div');
    host.setAttribute('data-flowkeys-panel','');
    host.dataset.flokyOwner=chrome.runtime.id;
    document.documentElement.append(host);
    const ui=host.attachShadow({mode:'open'});
    function headerButton(id,key,icon,attributes='') {
      const label=msg(key);
      return `<button type="button" id="${id}" aria-label="${label}" title="${label}" ${attributes}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${icon}</svg></button>`;
    }
    ui.innerHTML=`
      <style>${globalThis.flokyPanelStyle}
        :host([data-native-panel]) > section{position:fixed;left:0;top:0;width:1px;height:1px;border:0;overflow:hidden;clip-path:inset(100%);pointer-events:none}
      </style>
      <section aria-label="Floky" lang="${msg('languageTag')}"><header><strong title="${msg('dragWindow')}">Floky</strong>${headerButton('appearance','settings','<path d="M3 7h5m5 0h8M3 17h10m5 0h3"/><circle cx="10.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>','aria-haspopup="dialog"')}
        ${headerButton('layout','switchToSidebar','<path d="M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Z"/><path d="M15 5v14"/>')}
        ${headerButton('diagram','flowDiagram','<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M7 7v10m0-3h5a6 6 0 0 0 6-4"/>','hidden aria-pressed="false" aria-controls="fk-diagram"')}
        ${headerButton('guide','help','<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9a2.6 2.6 0 1 1 4 2.3c-1 .6-1.5 1.2-1.5 2.5m0 2.5h.01"/>')}
        ${headerButton('off','turnOff','<path d="m6 6 12 12M18 6 6 18"/>')}</header>
        <div id="fk-diagram" role="region" aria-label="${msg('flowDiagram')}" hidden></div>
        <output role="status"></output><small id="key-hint" hidden></small><div id="help" hidden><dl></dl><small>${msg('manualHelp')}</small>
        <button data-bind="card">${msg('linkCard')}</button><button data-bind="add">${msg('linkInsertion')}</button><button data-bind="field">${msg('linkField')}</button></div></section>`;
    const get=id=>ui.getElementById(id);
    get('diagram').setAttribute('aria-keyshortcuts','Alt+Shift+G');
    get('diagram').title+=' ('+(mac?'Option':'Alt')+'+Shift+G)';
    get('guide').setAttribute('aria-controls','help');
    get('guide').setAttribute('aria-expanded','false');
    const shortcuts=get('help').querySelector('dl');
    for(const [keys,label,id] of [['↑ ↓','helpNavigate'],[bindings.display('Mod+↑ ↓'),'helpNumbered'],[keyMap.add,'addStep','add'],[keyMap.field,'findFields','field'],[keyMap.fieldTyping,'helpFindWhileTyping','fieldTyping'],
        ['Enter','helpStageValue'],[bindings.display(keyMap.studio),'helpStudio','studio'],[finishKeys,'helpFinish','finish'],[prefix,'openCommands']]) {
      const term=document.createElement('dt'),keycap=document.createElement('kbd'),description=document.createElement('dd');
      if(id) keycap.dataset.key=id;
      if(label==='openCommands') description.id='activation-help';
      keycap.textContent=keys;term.append(keycap);description.textContent=msg(label);shortcuts.append(term,description);
    }
    const commands=document.createElement('div');
    commands.id='commands';commands.className='command-grid';commands.hidden=true;
    const cardCommands=[{id:'field',label:msg('findFields')},{id:'add',label:msg('addStep')},...stepCommands];
    for(const {id,label} of cardCommands) {
      const b=document.createElement('button');b.dataset.command=id;
      const shortcut=document.createElement('kbd');shortcut.dataset.key=id;shortcut.textContent=keyMap[id];
      b.append(label,shortcut);commands.append(b);
    }
    let commandCard=null, commandOrigin=null, closingForm=null;
    const cardActions=document.createElement('details');cardActions.id='card-actions';cardActions.hidden=true;
    const actionsTitle=document.createElement('summary');actionsTitle.textContent=msg('stepActions');
    const actionGrid=document.createElement('div');actionGrid.className='command-grid';
    cardActions.append(actionsTitle,actionGrid);
    for(const spec of cardCommands) {
      const button=commands.querySelector('[data-command='+spec.id+']').cloneNode(true);
      button.removeAttribute('data-command');button.dataset.cardAction=spec.id;actionGrid.append(button);
    }
    get('key-hint').before(cardActions);
    let deletion=null, annotationCard=null, annotationTimer=0;
    cardActions.before(commands);
    function pillIcon(button) {
      const ns='http://www.w3.org/2000/svg';
      const icon=document.createElementNS(ns,'svg');
      icon.setAttribute('class','fk-pill');
      icon.setAttribute('role','img');icon.setAttribute('aria-label',msg('pillPicker'));
      const source=button.querySelector('svg use');
      const href=source?.getAttribute('href') || source?.getAttributeNS('http://www.w3.org/1999/xlink','href');
      const url=href && URL.canParse(href,button.baseURI) && new URL(href,button.baseURI);
      const use=document.createElementNS(ns,'use');
      use.setAttribute('href',url && url.origin===location.origin && url.hash ? url.href : '/images/icon-data-pill-picker.svg#icon');
      icon.append(use);return icon;
    }
    let editingField=null;
    function appendValue(container,value,separator=' · ') {
      if(!value) return;
      const badge=document.createElement('b');
      badge.className='fk-field-value';badge.textContent=value;
      container.append(separator,badge);
    }
    function say(message,pill=null,suffix='',loading=false) {
      editingField=null;
      const output=ui.querySelector('output');
      if(loading)globalThis.flokyLoading.show(output,message);
      else output.textContent=message;
      if(pill) output.append(pillIcon(pill));
      if(suffix) output.append(suffix);
      updateHint();
    }
    const rowCaption=document.createElement('div');
    rowCaption.setAttribute('data-flowkeys-row-caption','');
    rowCaption.setAttribute('aria-hidden','true');
    const captionText=document.createElement('span');
    rowCaption.append(captionText);
    let insertionRow=null, insertionTarget=null;
    const state = {card:null, field:null, position:null, choices:null, picker:null, binding:null};
    const manual={card:new Set(), add:new Set(), field:new Set()};
    const fieldBindings=new Map();
    const observed=new Map(), styleNodes=new Map();
    let cache=null, repaint=0, pending=0, lastUrl=location.href;
    const abort=new AbortController();
    let sheet=selectionSheet(null), lastCanvasFocus=null;
    let diagramPalette=null;
    const appearanceDialog=appearance.mount(ui,(theme,mode)=>{
      diagramPalette=theme && {surface:theme.body,ink:theme.text,focus:theme.focusRing,scheme:theme.scheme,design:theme.design};
      host.dataset.scheme=mode;
      globalThis.flokyDesigns.apply(host,theme?.design,mode);
      sheet=selectionSheet(theme,mode);
      for(const style of styleNodes.values()) style.textContent=sheet;
    },abort.signal,()=>{
      cache=null;
      const previous=state.card?.contains(lastCanvasFocus) && (lastCanvasFocus===state.card || state.field?.contains(lastCanvasFocus)) && lastCanvasFocus;
      const target=[!finder.hidden && query,state.picker?.searchInput,state.position,previous,state.field,state.card].find(el=>el?.isConnected && enabled(el));
      if(target) focus(target);
    },map=>{
      keyMap=map;finishKeys=bindings.display(map.finish);
      for(const cap of ui.querySelectorAll('kbd[data-key]')) cap.textContent=bindings.display(map[cap.dataset.key]);
      updateHint();
    });
    const on=(target,event,fn,capture=false)=>target.addEventListener(event,fn,{capture,signal:abort.signal});
    const finder=document.createElement('div');
    finder.id='finder';finder.hidden=true;
    finder.innerHTML='<label class="fk-finder-label" for="fk-query"></label><label class="fk-pill-filter" hidden><input type="checkbox">'+msg('includePills')+'</label><input id="fk-query" role="combobox" aria-expanded="true" aria-controls="fk-results"><div id="fk-results" role="listbox"></div>';
    commands.after(finder);
    const query=finder.querySelector('[role=combobox]'), pillFilter=finder.querySelector('.fk-pill-filter'), includePills=pillFilter.firstChild;
    const results=get('fk-results');
    const inputPreview=document.createElement('div');inputPreview.id='fk-input-preview';inputPreview.hidden=true;
    const previewTitle=document.createElement('strong');previewTitle.textContent=msg('stepInputs');
    const previewList=document.createElement('dl');inputPreview.append(previewTitle,previewList);cardActions.after(inputPreview);
    let previewFrame=0,previousInputs='';
    function queueInputs() {
      if(abort.signal.aborted || previewFrame || !host.hasAttribute('data-native-panel') && inputPreview.hidden) return;
      previewFrame=requestAnimationFrame(()=>{
        previewFrame=0;
        const rows=host.hasAttribute('data-native-panel') && finder.hidden && get('fk-diagram').hidden && state.card?.isConnected
          ? diagram.inputsFor(state.card,cardOf) : [];
        const signature=JSON.stringify(rows);
        if(signature===previousInputs) return;
        previousInputs=signature;inputPreview.hidden=!rows.length;
        previewList.replaceChildren(...rows.map(row=>{
          const pair=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');
          label.textContent=row.label;value.textContent=row.value;pair.append(label,value);return pair;
        }));
      });
    }
    abort.signal.addEventListener('abort',()=>cancelAnimationFrame(previewFrame),{once:true});
    let catalog=[], matches=[], cursor=0, origin=null, fieldCard=null;
    const finderHistory=[];
    const lastFieldSearch=new WeakMap();
    const normalize=s=>s.normalize('NFKC').toLocaleLowerCase().replace(/[_\s]+/g,' ').trim();
    function hideFinder() {
      if(!finder.hidden) {
        if(fieldCard) lastFieldSearch.set(fieldCard,{value:query.value,selected:matches[cursor],scroll:results.scrollTop,includePills:includePills.checked});
        mark('field',null);
        releaseViewport();
      }
      finder.hidden=true;fieldCard=null;catalog=[];matches=[];query.value='';results.replaceChildren();
      query.removeAttribute('aria-activedescendant');
    }
    function highlightResult() {
      const selected=results.children[cursor];
      for(const item of results.children) item.setAttribute('aria-selected',String(item===selected));
      if(selected) {
        query.setAttribute('aria-activedescendant',selected.id);
        scrollWithin(results,selected);
      } else query.removeAttribute('aria-activedescendant');
      // Mirror the active result on the canvas while the combobox keeps keyboard focus.
      const target=matches[cursor]?.el;
      if(target && enabled(target) && cardOf(target)===state.card) {
        mark('field',target);
        reveal(target);
      } else {
        mark('field',null);
        releaseViewport();
      }
    }
    function filterResults(previous=null) {
      const needle=normalize(query.value);
      const logic=fieldCard?.matches(logicCard);
      const locationPattern=/(group|condition|그룹|조건)\s*(\d+)/g;
      const locationTerms=logic ? [...needle.matchAll(locationPattern)].map(([,type,n]) =>
        normalize(msg(type==='group' || type==='그룹'?'rowGroup':'rowCondition',n))) : [];
      const terms=(logic?needle.replace(locationPattern,' '):needle).split(' ').filter(Boolean);
      matches=catalog.filter(entry=>locationTerms.every(term=>entry.location?.split(' · ').some(part=>normalize(part)===term)) &&
        terms.every(term=>logic && (term==='and' || term==='or') ? entry.join===term : entry.key.includes(term)));
      pillFilter.hidden=true;
      if(!needle && !logic) {
        const inputsByGroup=new Map();
        for(const entry of matches) {
          const group=entry.el.closest(groupSelector);
          if(entry.pill || !group) continue;
          if(!inputsByGroup.has(group)) inputsByGroup.set(group,new Set());
          inputsByGroup.get(group).add(entry.label);
        }
        const paired=matches.filter(entry=>entry.pill && inputsByGroup.get(entry.el.closest(groupSelector))?.has(entry.label));
        pillFilter.hidden=!paired.length;
        if(!includePills.checked && paired.length) {
          const hidden=new Set(paired);matches=matches.filter(entry=>!hidden.has(entry));
        }
      }
      if(needle) {
        const rank=entry=>entry.label===needle?0:entry.label.startsWith(needle)?1:2;
        matches.sort((a,b)=>rank(a)-rank(b));
        const destinations=new Map();
        for(const entry of catalog) {
          if(entry.blank || entry.addRow && !destinations.has(entry.template)) destinations.set(entry.template,entry);
        }
        for(const entry of destinations.values()) {
          if(matches.includes(entry)) continue;
          const scope=entry.section ? entry.section+' · ' : '';
          matches.push({...entry,title:scope+msg('searchNewField',query.value.trim()),seed:query.value.trim()});
        }
      }
      const fragment=document.createDocumentFragment();
      for(const [i,entry] of matches.entries()) {
        const row=document.createElement('div');
        row.id='fk-opt-'+i;row.setAttribute('role','option');row.dataset.index=String(i);
        const label=document.createElement('span');label.textContent=entry.title;row.append(label);
        appendValue(row,entry.value,' ');
        if(entry.value) {row.title=entry.title+' · '+entry.value;row.setAttribute('aria-label',row.title);}
        if(entry.pill) {
          row.title=entry.accessible;
          row.setAttribute('aria-label',entry.accessible);
          row.append(pillIcon(entry.el));
        }
        fragment.append(row);
      }
      cursor=previous ? Math.max(0,matches.findIndex(v=>v.el===previous.el && v.option===previous.option && v.choice===previous.choice)) : 0;
      results.replaceChildren(fragment);highlightResult();
      say(matches.length ? msg('resultsFound',matches.length) : msg('noMatches'));
    }
    function showFinder(entries,returnTo=deepActive(),owner=null,prompt='',frame=null) {
      commands.hidden=true;fieldCard=owner;
      const logic=owner?.matches(logicCard);
      const label=prompt || (logic?msg('findConditions'):msg('findFields'));
      query.setAttribute('aria-label',label);finder.querySelector('.fk-finder-label').textContent=label;
      query.placeholder=prompt || (logic?msg('findConditionsHint'):msg('findFieldsHint'));
      origin=returnTo;catalog=entries;finder.hidden=false;query.value=frame?.value || '';
      includePills.checked=!!frame?.includePills;
      filterResults(frame?.selected);if(frame) {results.scrollTop=frame.scroll;scrollWithin(results,results.children[cursor] || results);}query.focus({preventScroll:true});
    }
    function backToFinder() {
      const frame=finderHistory.pop();
      if(!frame || !state.card?.isConnected || frame.card!==state.card) {finderHistory.length=0;return false;}
      const entries=frame.owner ? editorEntries(frame.owner) : frame.entries.filter(v=>enabled(v.el));
      showFinder(entries,frame.origin,frame.owner,frame.prompt,frame);
      return true;
    }
    function chooseResult(i) {
      const entry=matches[i];
      if(!entry || !enabled(entry.el) || cardOf(entry.el)!==state.card) {
        say(msg('editorChanged',keyMap.field));hideFinder();focus(state.card);return;
      }
      if(!entry.press) finderHistory.push({card:state.card,owner:fieldCard,entries:catalog,origin,
        prompt:query.getAttribute('aria-label'),value:query.value,selected:entry,scroll:results.scrollTop,includePills:includePills.checked});
      hideFinder();
      if(entry.addRow) {
        const card=state.card;
        pendingFieldRow={card,template:entry.template,buttonId:entry.el.id,seed:entry.seed,until:performance.now()+3000};
        focus(entry.el);entry.el.click();cache=null;followFieldRow();invalidate();
      } else if(entry.choice) {
        const {el,choice}=entry;
        const select=choiceSelect(el);
        if(!select || select.disabled || choice.closest('select')!==select || !availableChoice(choice)) {
          say(msg('listChanged'));focus(state.card);return;
        }
        if(el===select) {
          applyOption(select,choice);focus(select);
        } else openPicker(el,'field','',entry.title,choice);
      } else if(entry.option) {
        const {el,option}=entry;
        if(option.closest('select')!==el || option.matches(':disabled') || option.hidden) {
          say(msg('operatorsChanged',keyMap.field));focus(state.card);return;
        }
        applyOption(el,option);
        cache=null;
        const value=logicControls(state.card).find(item=>item.location===entry.location && item.valueInput);
        if(value && showChoiceValues(value.el)) return;
        if(value?.el.matches('.select2-container')) {openPicker(value.el,'field','',value.title);return;}
        focus(value?.el || (el.isConnected ? el : state.card));
        say(entry.title+(value?' · '+msg('enterConditionValue'):''));
      } else if(entry.press) {
        const card=state.card;
        focus(entry.el);entry.el.click();invalidate();
        if((entry.structure || entry.remove && !entry.el.isConnected) && card.isConnected && shown(card)) {
          cache=null;
          const entries=editorEntries(card);
          if(entries.length) showFinder(entries,card,card);
        }
      } else if(entry.edit) {
        focus(entry.el);
        if(editingField?.el!==entry.el) showEditingField(entry);
      }
      else if((entry.valueInput || state.card.matches(triggerCard)) && showChoiceValues(entry.el)) return;
      else openPicker(entry.el,'field',entry.seed,entry.title);
    }
    function applyOption(select,option) {
      if(option.selected) return;
      select.selectedIndex=option.index;
      select.dispatchEvent(new Event('input',{bubbles:true}));
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function choiceSelect(el) {
      if(el.matches('select')) return el;
      const select=el.nextElementSibling;
      return el.matches('.select2-container') && select?.matches('select') && select.id && el.id==='s2id_'+select.id ? select : null;
    }
    function availableChoice(option) {
      return option.label.trim() && !option.matches(':disabled,[hidden]') && !option.closest('optgroup[hidden]');
    }
    function showChoiceValues(el) {
      const select=choiceSelect(el);
      if(!select || select.disabled || select.multiple) return false;
      const entries=Array.from(select.options).filter(availableChoice).map(choice=>{
        const title=choice.label.trim();
        return {el,choice,title,label:normalize(title),key:normalize(title+' '+choice.value)};
      });
      if(!entries.length) return false;
      reveal(el);showFinder(entries,el,null,msg('findValues'));return true;
    }
    on(query,'input',()=>filterResults());
    on(includePills,'change',()=>{filterResults(matches[cursor]);query.focus({preventScroll:true});});
    on(query,'keydown',e=>{
      if(e.isComposing || e.keyCode===229) return;
      if(e.key==='Tab' && e.shiftKey && !pillFilter.hidden) return;
      if(!['ArrowUp','ArrowDown','Enter','Escape','Tab'].includes(e.key)) return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape' || e.key==='Tab') {
        if(e.repeat) return;
        hideFinder();
        if(e.key==='Escape' && backToFinder()) return;
        finderHistory.length=0;
        focus(e.key==='Escape' && state.card ? state.card : origin?.isConnected && origin!==host ? origin : state.card);
        if(state.card) say(stepTitle(state.card));
        return;
      }
      if(e.key==='Enter') {if(matches.length && !e.repeat) chooseResult(cursor);return;}
      cursor=Math.max(0,Math.min(matches.length-1,cursor+(e.key==='ArrowDown'?1:-1)));highlightResult();
    });
    on(results,'mousedown',e=>e.preventDefault());
    on(results,'click',e=>{const row=e.target.closest('[data-index]');if(row) chooseResult(Number(row.dataset.index));});
    function invalidate() {
      cache=null;
      if (!pending) pending=setTimeout(()=>{
        pending=0;
        if (location.href!==lastUrl) { leaveEditor(); return; }
        if (state.card && !state.card.isConnected) {
          const oldKey=state.cardKey;
          const matches=oldKey ? index().cards.filter(c=>cardKey(c)===oldKey) : [];
          select(matches.length===1 ? matches[0] : null);
          closeChoices();
          if (!state.card) say(msg('pageChanged'));
        }
        if (state.position && !state.position.isConnected) closeChoices();
        followInsertionReturn();
        if (state.picker?.returnCategory) returnToCategories(state.picker);
        else if (state.picker?.surface && !shown(state.picker.surface)) restore();
        else if (state.picker && !state.picker.committed && (!state.picker.ready ||
          state.picker.searchUntil>performance.now() && !state.picker.searchInput?.isConnected)) focusPicker();
        updateReference(state.picker);
        if (pendingEnter) resolveSearchEnter();
        followFieldRow();
        followNewForm();
        syncDeleteModal();
        if(closingForm) {
          const {card,button,until}=closingForm;
          if(!button.isConnected || !shown(button)) {
            closingForm=null;
            if(card.isConnected && (deepActive()===document.body || card.contains(deepActive()))) {
              select(card);focus(card);say(stepTitle(card));
            }
          } else if(performance.now()>until) closingForm=null;
        }
        if(annotationCard) focusAnnotation(annotationCard);
        if(fieldCard) {
          if(!fieldCard.isConnected || fieldCard!==state.card) hideFinder();
          else {
            const updated=editorEntries(fieldCard);
            if(updated.length!==catalog.length || updated.some((v,i)=>v.el!==catalog[i].el || v.option!==catalog[i].option || v.key!==catalog[i].key || v.value!==catalog[i].value)) {
              const current=matches[cursor];
              catalog=updated;filterResults(current);
            }
          }
        }
        syncStage();draw();scheduleReveal();diagram.refresh();queueInputs();
      },75);
    }
    function index() {
      if (cache) return cache;
      const rr=roots(document,host);
      for (const [r,o] of observed) if (!rr.includes(r)) { o.disconnect(); observed.delete(r); }
      for (const r of rr) if (!observed.has(r)) {
        const ob=new MutationObserver(invalidate);
        ob.observe(r,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-expanded','aria-disabled','disabled','readonly','aria-label','class','style',
          'aria-level','data-parent-step-id','data-parent-action-instance-id','data-logic-type','data-condition-summary',
          'data-position-depth','data-depth','data-flow-logic-type','data-spoke','data-spoke-name','src','href','xlink:href']});
        observed.set(r,ob);
      }
      const all=q=>rr.flatMap(r=>Array.from(r.querySelectorAll(q))).filter(el=>el!==host && shown(el));
      const buttons=all(controls+',.select2-container');
      const named=new Set(all(cards).filter(el=>!el.matches('.instance-type-new') &&
        !(el.matches(triggerCard) && el.querySelector(addTrigger) && !el.querySelector(studioHeader)) &&
        !ancestor(parent(el),p=>p.matches(pickers))));
      // Numbered, expandable step headers are a fallback when card classes vary.
      for (const b of buttons) if (b.hasAttribute('aria-expanded') && /^(?:(?:step|단계)\s*)?\d+[.)\s:：-]+\S/i.test(name(b)) && !ancestor(b,n=>named.has(n))) named.add(b.parentElement || b);
      const visibleCards=[...new Set([...manual.card,...named])].filter(shown);
      cache={roots:rr,all,buttons,cards:visibleCards,cardSet:new Set(visibleCards)};
      return cache;
    }
    function cardOf(el) { const cs=index().cardSet; return ancestor(el,n=>cs.has(n)); }
    function fieldTarget(el) {
      return ancestor(el,n=>n.matches('.select2-container')) || ancestor(el,n=>n.matches(controls)) || el;
    }
    function fieldLabel(el) {
      if(el.matches('select')) return el.selectedOptions[0]?.text.trim() || name(el);
      if (el.matches('.select2-container')) {
        const label=el.querySelector('.select2-chosen');
        return label?.textContent.trim() || name(el);
      }
      return name(el);
    }
    function fieldValue(el) {
      if(el.matches('.select2-container')) return el.querySelector('.select2-default') ? '' : el.querySelector('.select2-chosen')?.textContent.trim() || '';
      if(el.matches('select')) return Array.from(el.selectedOptions).filter(o=>o.value).map(o=>o.label).join(', ');
      if(el.matches('textarea,input:not([type=password],[type=file],[type=hidden],[type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=image])')) return el.value;
      return el.isContentEditable ? el.innerText : '';
    }
    function groupLabel(el) {
      const group=el.closest(groupSelector);
      const direct=Array.from(el.labels || []).find(n=>shown(n) && !n.contains(el) && !n.matches('.select2-offscreen'));
      const label=direct || (group && Array.from(group.querySelectorAll('.control-label,legend,label:not(.select2-offscreen)'))
        .find(n=>n.closest(groupSelector)===group && !n.closest('.select2-container') && shown(n)));
      return (label?.innerText || '').trim().replace(/\s+/g,' ').replace(/\s*\*$/,'').trim();
    }
    function fieldDescription(el,rowLabel='') {
      const current=fieldLabel(el);
      const pill=el.matches('.dot_walk_btn') || pillName.test(current);
      const owner=rowLabel || groupLabel(el);
      if(pill) {
        const target=rowLabel || (pillName.test(current) && current.replace(pillName,'').trim()) || owner;
        const label=target || msg('dataPill');
        return {label,title:label,pill:true,accessible:label+' · '+msg('pillPicker')};
      }
      const value=fieldValue(el);
      const label=owner || (value && current===value ? el.getAttribute('aria-label') || el.name : current) || msg('fieldPicker');
      const detail=current && current!==value && normalize(owner)!==normalize(current) ? current : '';
      return {label,title:owner && detail ? owner+' · '+detail : label,value,pill:false};
    }
    function styleRoot(el) {
      const r=el.getRootNode();
      if (!styleNodes.has(r)) {
        const style=document.createElement('style');style.textContent=sheet;
        (r.head || r).append(style);styleNodes.set(r,style);
      }
    }
    function fieldSurface(el) {
      if(!el) return null;
      const box=el.closest('.select2-container');
      if(box) return box.querySelector(':scope > .select2-choice,:scope > .select2-choices') || box;
      return el.closest('.tag_input_wrapper.form-control') || el;
    }
    let markedField=null;
    function mark(kind,el) {
      const field=kind==='field', prev=field?markedField:state[kind], surface=field?fieldSurface(el):el;
      state[kind]=el;
      if(prev===surface) return;
      prev?.removeAttribute(marks[kind]);
      if(field) markedField=surface;
      if(surface) {styleRoot(surface);surface.setAttribute(marks[kind],'');}
    }
    function select(el) {if(el!==state.card) finderHistory.length=0;mark('card',el);state.cardKey=el && cardKey(el);mark('field',null);}
    function focus(el,context=null,revealTarget=true) {
      if (!el || !shown(el)) return;
      if (el.tabIndex<0 && !el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex','-1');tempFocus.add(el);
      }
      el.focus({preventScroll:true});
      if(revealTarget) reveal(el,context);
    }
    // Measure each scrollport after moving its child. Picker lists, the canvas
    // and the document can all have different visible bounds in the same frame.
    function scrollWithin(box,anchor,context=null,padding=0) {
      const root=box===document.scrollingElement;
      const top=root ? 0 : box.getBoundingClientRect().top+box.clientTop;
      const height=root ? innerHeight : box.clientHeight;
      if(!height || box.scrollHeight<=height) return;
      const margin=Math.min(padding,height*0.1);
      const room=height-2*margin;
      const rect=anchor.getBoundingClientRect();
      let start=rect.top, end=Math.min(rect.bottom,start+room);
      if(context && context!==anchor) {
        const area=context.getBoundingClientRect();
        if(area.height && Math.max(end,area.bottom)-Math.min(start,area.top)<=room) {
          start=Math.min(start,area.top);end=Math.max(end,area.bottom);
        } else if(context.matches(groupSelector)) {
          const label=context.querySelector('label')?.getBoundingClientRect();
          if(label?.height && label.top<=start && end-label.top<=room) start=label.top;
        } else if(context.matches(searchableMenu) && anchor.matches(textSearch)) {
          // A large Action menu needs the search box and a few visible results.
          end=Math.max(end,Math.min(area.bottom,rect.bottom+140,start+room));
        }
      }
      const above=start-top-margin, below=end-(top+height-margin);
      const delta=above < -1 ? above : below > 1 ? below : 0;
      if(delta) box.scrollBy({top:delta,behavior:'instant'});
    }
    let viewportTarget=null, viewportFrame=0, viewportTimer=0;
    const viewportSize=new ResizeObserver(scheduleReveal);
    function releaseViewport() {
      viewportTarget=null;viewportSize.disconnect();
      clearTimeout(viewportTimer);cancelAnimationFrame(viewportFrame);viewportFrame=0;
    }
    function placeViewport() {
      if(!viewportTarget) return;
      const {anchor,context}=viewportTarget;
      if(!anchor.isConnected || !shown(anchor)) {releaseViewport();return;}
      for(let box=parent(anchor);box;box=parent(box)) {
        const style=getComputedStyle(box), root=box===document.scrollingElement;
        const scrollable=/^(auto|scroll|overlay)$/;
        if(root || box.scrollHeight>box.clientHeight && scrollable.test(style.overflowY)) {
          scrollWithin(box,anchor,context?.isConnected && !context.contains(box) ? context : null,20);
        }
        if(box.scrollWidth>box.clientWidth && (root || scrollable.test(style.overflowX))) {
          const left=root ? 0 : box.getBoundingClientRect().left+box.clientLeft;
          const rect=anchor.getBoundingClientRect();
          const right=left+box.clientWidth;
          if(rect.left>left+1 && rect.right>right+1) {
            box.scrollBy({left:Math.min(rect.left-left,rect.right-right),behavior:'instant'});
          } else if(rect.left<left-1 && rect.right<right-1) {
            box.scrollBy({left:Math.max(rect.left-left,rect.right-right),behavior:'instant'});
          }
        }
        if(style.position==='fixed') break;
      }
    }
    function scheduleReveal() {
      if(viewportTarget && !viewportFrame) viewportFrame=requestAnimationFrame(()=>{
        viewportFrame=0;placeViewport();
      });
    }
    function reveal(el,context=null) {
      releaseViewport();
      let anchor=fieldSurface(el);
      if(anchor.matches(cards)) anchor=anchor.querySelector(studioHeader) || anchor;
      context ||= anchor.matches(textSearch) && anchor.closest(searchableMenu) ||
        (!anchor.closest(pickers+', '+searchableMenu) && anchor.closest(groupSelector)) || null;
      viewportTarget={anchor,context};
      viewportSize.observe(anchor);
      if(context && context!==anchor) viewportSize.observe(context);
      placeViewport();scheduleReveal();
      viewportTimer=setTimeout(releaseViewport,1500);
    }
    const tempFocus=new Set();
    function clearRow() {
      rowSize.disconnect();
      insertionTarget?.removeAttribute('data-flowkeys-insertion-target');insertionTarget=null;
      insertionRow?.removeAttribute('data-flowkeys-insertion-row');
      insertionRow?.removeAttribute('data-flowkeys-row-relative');
      insertionRow=null;rowCaption.remove();rowCaption.removeAttribute('data-inline');
    }
    function closeChoices() {
      state.card?.removeAttribute('data-flowkeys-preview-origin');
      state.position=null;state.choices=null;state.choiceKind=null;state.quickOrigin=null;state.previewOrigin=null;clearRow();
    }
    function stepTitle(card) {
      const header=card?.matches(studioHeader) ? card : card?.querySelector(studioHeader);
      const title=header ? name(header) : card && (card.getAttribute('aria-label') || card.innerText);
      return (title || '').replace(/^(?:expand|collapse)\s+(?:action|flow logic|subflow)\s+(\d+)\s*-\s*(?:[^-]+\s+-\s+)?/i,'$1. ').trim().slice(0,80);
    }
    function relativePosition(label) {
      if(/before first action/i.test(label)) return msg('beforeFirst');
      const match=label.match(/\b(child of|inside|after|before)\s+(.+)/i);
      if(!match) return '';
      const title=match[2].replace(/^(\d+)\s*-\s*/, '$1. ');
      const relation={'child of':'insideBranch','inside':'insideBranch','after':'afterStep','before':'beforeStep'};
      return msg(relation[match[1].toLowerCase()],title);
    }
    function insertionPosition(el) {
      if(el.matches(addTrigger)) return 'Add Trigger';
      const direct=relativePosition(name(el));
      if(direct) return direct;
      const row=el.closest('.instance-type-new') || el;
      // Studio replaces a + with a temporary row. Its adjacent drop target
      // still describes the original branch or numbered action.
      for(let n=row;n && !n.matches('.section,#app-floweditor');n=n.parentElement) {
        const prev=n.previousElementSibling;
        if(prev?.matches('.drop-target-wrapper')) {
          const opener=prev.querySelector('.addInstanceBtn [aria-label]');
          const text=opener && relativePosition(name(opener));
          if(text) return text;
        }
        if(n.matches('.actionContainer')) {
          const header=n.querySelector(studioHeader);
          if(header && n.contains(row)) return msg('insideBranch',stepTitle(header));
        }
      }
      const owner=cardOf(el);
      if(owner) return msg('insideStep',stepTitle(owner));
      const steps=index().cards.filter(c=>c.getRootNode()===row.getRootNode() && !c.matches('[role=treeitem]') && !c.contains(row) && !row.contains(c));
      const prev=steps.filter(c=>c.compareDocumentPosition(row)&Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
      if(prev) return msg('afterStep',stepTitle(prev));
      return steps.length ? msg('beforeStep',stepTitle(steps[0])) : msg('firstStep');
    }
    function draw() {
      const el=state.position || state.picker?.categories?.find(enabled);
      if(!el || !shown(el)) {if(insertionTarget) clearRow();return;}
      const row=el.closest(el.matches(addTrigger) ? '.trigger-section' : '.instance-type-new,.drop-target-wrapper');
      if(!rowCaption.isConnected || insertionRow!==row || insertionTarget!==el) {
        clearRow();styleRoot(el);insertionRow=row;insertionTarget=el;
        el.setAttribute('data-flowkeys-insertion-target','');
        if(row) {
          if(getComputedStyle(row).position==='static') row.setAttribute('data-flowkeys-row-relative','');
          row.setAttribute('data-flowkeys-insertion-row','');row.append(rowCaption);rowSize.observe(row);
        } else el.after(rowCaption);
      }
      if(!row) return;
      const buttons=Array.from(row.querySelectorAll('button,a,[role=button]')).filter(shown);
      const rect=row.getBoundingClientRect();
      const right=Math.max(el.getBoundingClientRect().right,...buttons.map(b=>b.getBoundingClientRect().right));
      const inline=rect.right-right>captionText.scrollWidth+32 && el.getBoundingClientRect().height>=24 && row.matches('.instance-type-new');
      rowCaption.toggleAttribute('data-inline',inline);
      if(inline && rowCaption.parentElement!==row) row.append(rowCaption);
      else if(!inline && row.nextElementSibling!==rowCaption) row.after(rowCaption);
    }
    function preview(i) {
      const el=state.choices[i];state.position=el;
      const description=msg('insertion')+' · '+insertionPosition(el)+' ('+(i+1)+'/'+state.choices.length+')';
      captionText.textContent=description;draw();
      state.card?.setAttribute('data-flowkeys-preview-origin','');
      mark('field',null);
      focus(el,rowCaption);
      const quick=state.quickOrigin && !el.matches(addTrigger);
      say(description+(quick?' · '+msg('quickInsertKeys'):' · '+msg('chooseKeys')));
    }
    function localButtons(card) {return index().buttons.filter(b=>cardOf(b)===card && enabled(b));}
    function stepButton(card,spec) {
      if(!card?.isConnected || !shown(card)) return null;
      const buttons=Array.from(card.querySelectorAll(spec.selector)).filter(el=>
        cardOf(el)===card && el.matches('button,a,[role=button]') && el.getClientRects().length &&
        el.checkVisibility({visibilityProperty:true}) && !ancestor(el,n=>n.matches(':disabled,[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[data-read-only=true]')));
      // Prefer the open editor's Delete button over its hover toolbar icon.
      return buttons.find(b=>b.id.endsWith('_btnDelete') || b.id==='flow_trigger_btn_delete') || buttons[0];
    }
    function annotationEditors(card) {
      return Array.from(card.querySelectorAll('input[aria-label*="annotation text field" i],textarea[aria-label*="annotation" i],:is(input,textarea)[aria-label*="주석 텍스트"]'))
        .filter(el=>enabled(el) && cardOf(el)===card);
    }
    function focusAnnotation(card) {
      const [editor]=annotationEditors(card);
      if(!editor) return false;
      annotationCard=null;clearTimeout(annotationTimer);
      focus(editor);say(stepTitle(card)+' · '+msg('annotationKeys'));return true;
    }
    // Leave committing to Studio. Never infer a save from our own input event.
    async function fillAnnotation(card,before,value,connected) {
      const current=()=>connected() && !abort.signal.aborted && card===diagram.selectedCard && card===state.card &&
        cardKey(card)===state.cardKey && !state.picker && !deletion && !ui.querySelector('dialog[open]');
      if(!current()) return 'stale';
      let fields=annotationEditors(card);
      if(!fields.length && !before && !card.querySelector('[aria-label*="annotation text field" i],[aria-label*="주석 텍스트"]')) {
        const command=stepCommands.find(spec=>spec.id==='annotation');
        const button=stepButton(card,command);
        if(!button) return 'unavailable';
        const expanded=()=>{
          const header=card.querySelector(studioHeader);
          return header?.getAttribute('aria-expanded')==='true' || /^collapse\b/i.test(header?.getAttribute('aria-label') || '');
        };
        let opening=!expanded();
        window.focus();focus(button);
        if(!current() || !button.isConnected) return 'stale';
        clickAnnotation(button);
        // Studio may mount the editor after the toolbar gesture. Only wait
        // for this exact card, and never overwrite a value entered meanwhile.
        const started=performance.now();
        while(current() && !(fields=annotationEditors(card)).length && performance.now()-started<1500) {
          // In Studio the first gesture on a collapsed action can open only
          // its properties. Retry once on a confirmed expansion of this card.
          if(opening && expanded() && performance.now()-started>350) {
            opening=false;
            const opened=stepButton(card,command);
            if(opened && !card.querySelector('[aria-label*="annotation text field" i],[aria-label*="주석 텍스트"]'))
              clickAnnotation(opened);
          }
          await new Promise(resolve=>setTimeout(resolve,40));
        }
        if(!current()) return 'stale';
      }
      const field=fields[0];
      if(fields.length!==1 || !field.matches('textarea,input:not([type]),input[type=text]') ||
          !/annotation text field|주석 텍스트/i.test(field.getAttribute('aria-label')) ||
          field.maxLength>=0 && value.length>field.maxLength) return 'unavailable';
      if(field.value.trim()!==before) return 'stale';
      window.focus();focus(field);
      if(!current() || deepActive()!==field || !enabled(field) || cardOf(field)!==card ||
          field.value.trim()!==before) return 'stale';
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
      return current() && field.isConnected && field.value===value ? 'filled' : 'unknown';
    }
    function duplicateAction(card) {
      if(card!==diagram.selectedCard || card!==state.card || cardKey(card)!==state.cardKey ||
          abort.signal.aborted || state.picker || state.choices || deletion || ui.querySelector('dialog[open]')) return false;
      if(!card.matches(actionCard) || card.matches(triggerCard+','+logicCard) || card.querySelector(cards)) return false;
      const button=stepButton(card,stepCommands.find(spec=>spec.id==='duplicate'));
      if(!button) return false;
      expectForm();
      button.click();
      return true;
    }
    function clickAnnotation(button) {
      // Studio's annotation control also uses the primary mouse gesture.
      const mouse={view:window,bubbles:true,cancelable:true,composed:true,button:0,detail:1};
      button.dispatchEvent(new MouseEvent('mousedown',{...mouse,buttons:1}));
      button.dispatchEvent(new MouseEvent('mouseup',mouse));
      button.dispatchEvent(new MouseEvent('click',mouse));
    }
    function openAnnotation(card,button) {
      if(focusAnnotation(card)) return;
      annotationCard=card;
      clickAnnotation(button);
      if(!focusAnnotation(card)) {
        say(stepTitle(card)+' · Annotation');
        clearTimeout(annotationTimer);
        annotationTimer=setTimeout(()=>{
          if(annotationCard===card && deepActive()===button) say(stepTitle(card)+' · '+msg('openAnnotation'));
          annotationCard=null;
        },1200);
      }
    }
    function deleteModal(card) {
      for(const root of new Set([card.getRootNode(),document])) {
        const dialog=Array.from(root.querySelectorAll('.instanceDeleteModal[role=dialog]')).find(shown);
        if(!dialog) continue;
        const cancel=dialog.querySelector('#instanceDeleteModal_cancelButton');
        const confirm=dialog.querySelector('#instanceDeleteModal_confirmButton');
        if(cancel && confirm) return {dialog,cancel,confirm};
      }
      return null;
    }
    function syncDeleteModal() {
      if(!deletion) return;
      const {card,title,dialog,neighbor,ordinal,count,confirmed}=deletion;
      if(dialog) {
        if(shown(dialog)) return;
        const cards=index().cards.slice().sort(canvasOrder);
        // Studio can dismiss the dialog and return focus to Delete before it
        // removes the row. It can also reuse the row for the following action.
        if(confirmed && cards.includes(card) && cards.length>=count) {
          if(deepActive()===document.body) {select(card);focus(card);}
          return;
        }
        const active=deepActive();
        const current=cardOf(active);
        const removed=confirmed || !cards.includes(card);
        let target=removed ? neighbor : card;
        if(!cards.includes(target)) {
          const key=target && cardKey(target);
          target=(key && cards.find(c=>cardKey(c)===key)) || cards[Math.min(ordinal,cards.length-1)];
        }
        const add=target ? [] : insertionTargets();
        // A redraw can briefly leave the canvas empty. Wait for its replacement.
        if(confirmed && !target && !add.length) return;
        clearTimeout(deletion.timer);deletion=null;
        if(current && current!==card && active.matches(interactive)) return;
        if(target) {
          closeChoices();select(target);focus(target);
          say(removed ? title+' · '+msg('removed')+' · '+stepTitle(target) : msg('deleteClosed'));
        } else if(add.length) {
          select(null);closeChoices();state.choices=add;state.choiceKind='add';
          const next=card.matches(triggerCard) ? add.find(b=>b.matches(addTrigger)) : add.find(b=>!b.matches(addTrigger));
          preview(Math.max(0,add.indexOf(next)));
        }
        return;
      }
      const modal=deleteModal(card);
      if(!modal) return;
      clearTimeout(deletion.timer);Object.assign(deletion,modal);
      const active=deepActive();
      if(active!==modal.cancel && enabled(modal.cancel)) focus(modal.cancel);
      say(title+' · '+msg('deleteKeys'));
    }
    function awaitDeleteModal(card) {
      if(deletion) clearTimeout(deletion.timer);
      const cards=index().cards.slice().sort(canvasOrder);
      const others=cards.filter(el=>el!==card && !card.contains(el));
      const neighbor=others.find(el=>canvasOrder(card,el)<0) || others.at(-1);
      const pendingDelete={card,title:stepTitle(card),neighbor,ordinal:Math.max(0,cards.indexOf(card)),count:cards.length};
      deletion=pendingDelete;
      pendingDelete.timer=setTimeout(()=>{
        if(deletion===pendingDelete && !deletion.dialog) {
          deletion=null;say(msg('checkDelete'));
        }
      },3500);
    }
    function runStep(spec,card=commandCard) {
      const button=card===state.card && stepButton(card,spec);
      if(!button) {say(msg('commandUnavailable',spec.label));return;}
      const title=stepTitle(card) || msg('currentStep');
      button.focus({preventScroll:true});reveal(button);
      if(!button.isConnected || !card.isConnected) {say(msg('stepChanged'));return;}
      if(spec.id==='delete') {
        say(title+' · '+msg('openDelete'));
        button.click();syncDeleteModal();return;
      }
      if(spec.id==='annotation') {openAnnotation(card,button);return;}
      if(spec.id==='duplicate') expectForm();
      if(spec.id==='done' || spec.id==='cancel') {finderHistory.length=0;closingForm={card,button,until:performance.now()+1500};}
      say(title+' · '+spec.label);button.click();
      if((spec.id==='done' || spec.id==='cancel') && card.isConnected &&
          (!button.isConnected || !shown(button)) && deepActive()===document.body) focus(card);
    }
    function insertionTargets() {
      const idx=index();
      if(idx.insertions) return idx.insertions;
      const list=idx.buttons.filter(b=>!idx.cardSet.has(b) && enabled(b) && (additions.test(name(b)) ||
        (cardOf(b) && /^\+$/.test(name(b)))) && !ancestor(parent(b),p=>p.matches(pickers)));
      const canonical=list.filter(b=>!b.matches(categoryButtons)).map(b=>
        b.closest('.instance-type-new')?.querySelector('#flow_action_btnToggleAction') || b);
      const trigger=index().buttons.find(el=>el.matches(addTrigger) && enabled(el));
      idx.insertions=uniqueControls([...(trigger ? [trigger] : []),...manual.add,...canonical].filter(enabled));
      return idx.insertions;
    }
    function beginAdd(quickOrigin=null,placement='') {
      const candidates=insertionTargets();
      if (!candidates.length) {say(msg('noInsertion'));return;}
      state.previewOrigin=quickOrigin || (ui.contains(deepActive()) ? state.card : deepActive());
      state.choices=candidates;
      state.quickOrigin=quickOrigin;
      state.choiceKind='add';
      const title=stepTitle(state.card);
      const after=title && (candidates.find(b=>b.matches(hoverInsertion) && relativePosition(name(b))===msg('afterStep',title)) ||
        candidates.find(b=>b.closest('.new-component-last') && insertionPosition(b)===msg('afterStep',title)));
      const previous=placement && candidates.find(b=>insertionPosition(b)===placement);
      const first=previous || after ? candidates.indexOf(previous || after) : candidates.findIndex(b=>cardOf(b)===state.card);
      if (candidates.length===1 && !quickOrigin) openPicker(candidates[0],'add');
      else preview(Math.max(0,first));
    }
    function uniqueControls(list) {
      const unique=[...new Set(list)];
      return unique.filter(el=>!unique.some(other=>other!==el && ancestor(other,n=>n===el)));
    }
    function fieldEntries(card,candidates) {
      const entries=new Map();
      function add(el,label,detail,value='',edit=false,description=null) {
        if(!el || entries.has(el) || !enabled(el) || cardOf(el)!==card) return;
        const title=description?.title || [label,detail].filter(Boolean).join(' · ');
        const aliases=description?.pill?'Data Pill Picker 데이터 필 선택기':description?.alias;
        entries.set(el,{...description,el,title,value,edit,label:normalize(label),key:normalize([title,aliases,description?.section,description?.internalName,value,el.id].join(' '))});
      }
      for(const button of card.querySelectorAll(addFieldButton)) {
        const template=button.closest('.template_picker') || button.closest(templateGroup);
        if(!template) continue;
        const section=groupLabel(button) || msg('fieldValues');
        const title=section+' · '+(button.innerText.trim() || msg('addFieldValue'));
        add(button,section,'','',false,{title,section,template,addRow:true,internalName:'필드 값 추가'});
      }
      for(const row of card.querySelectorAll('.template_picker .colrow,[id$="_template_fields"] .colrow')) {
        const valueBox=row.querySelector('.colfield,[id$="_colfield"]');
        const field=Array.from(row.querySelectorAll('.select2-container')).find(el=>!valueBox?.contains(el));
        if(!field || !shown(field)) continue;
        const label=fieldLabel(field) || msg('field');
        const template=row.closest('.template_picker') || row.closest(templateGroup);
        const section=groupLabel(template) || msg('fieldValues');
        const internalName=field.nextElementSibling?.matches('select') ? field.nextElementSibling.value : '';
        const context={template,section,internalName};
        if(valueBox) {
          const value=Array.from(valueBox.querySelectorAll('.select2-container,textarea,[contenteditable="true"],[contenteditable="plaintext-only"],input:not([type="hidden"],[type="password"],[type="button"],.select2-offscreen),select:not(.select2-offscreen)')).find(enabled);
          if(value) {
            const picker=value.matches('.select2-container,select,[role=combobox]');
            add(value,label,'Value',fieldValue(value),!picker,{...context,valueInput:picker,alias:msg('value')});
          }
        }
        add(field,label,'Select field','',false,{...context,alias:msg('pickField'),blank:!!field.querySelector('.select2-choice.select2-default')});
        const pill=valueBox?.querySelector('.dot_walk_btn');
        if(pill) add(pill,label,'','',false,{...context,...fieldDescription(pill,label)});
      }
      for(const el of candidates) {
        if(entries.has(el) || el.id==='picker2col_opener_select_action' ||
            el.closest(templateGroup) && !manual.field.has(el)) continue;
        const description=fieldDescription(el);
        const edit=el.matches('input,textarea,[contenteditable=true],[contenteditable=plaintext-only],[role=textbox]') && !el.matches('[role=combobox]');
        add(el,description.label,'',description.value,edit,description);
      }
      return [...entries.values()];
    }
    let pendingFieldRow=null;
    function followFieldRow() {
      const pending=pendingFieldRow;
      if(!pending) return;
      const {card,buttonId,seed}=pending;
      if(card!==state.card || !card.isConnected || performance.now()>pending.until) {pendingFieldRow=null;return;}
      if(pending.opened?.isConnected) return;
      let template=pending.template;
      if(!template.isConnected && buttonId) template=card.querySelector('#'+CSS.escape(buttonId))?.closest(templateGroup);
      if(!template) return;
      const field=Array.from(template.querySelectorAll('.colrow .select2-container')).find(el=>
        !el.closest('.colfield,[id$="_colfield"]') && el.querySelector('.select2-choice.select2-default') && enabled(el));
      if(!field) return;
      // Studio may replace the initial Select2 control while loading table metadata.
      // Reopen the replacement in the same row, without adding a second row.
      const rowIndex=Array.from(template.querySelectorAll('.colrow')).indexOf(field.closest('.colrow'));
      if(pending.opened) {
        pendingFieldRow=null;
        if(rowIndex!==pending.rowIndex) return;
      } else {
        pending.opened=field;pending.rowIndex=rowIndex;
      }
      openPicker(field,'field',seed,fieldLabel(field));
    }
    function actionFields(card) {
      const inputs=formInputs(card).map(el=>el.closest('.select2-container') || el);
      const openers=localButtons(card).filter(b=>b.matches('[id^="picker2col_opener_"]'));
      const linked=Array.from(manual.field).filter(el=>cardOf(el)===card);
      return fieldEntries(card,[...new Set([...inputs,...openers,...linked])].filter(el=>
        !el.closest('[id="picker2col_opener_select_action"]') &&
        !/annotation text field/i.test(el.getAttribute('aria-label') || '')));
    }
    function logicControls(card) {
      const form=Array.from(card.querySelectorAll('form.inputFields')).find(el=>shown(el) && cardOf(el)===card);
      if(!form) return [];
      const rowSelector='.condition-row,[data-condition-row]';
      const rows=Array.from(form.querySelectorAll(rowSelector));
      const rowNames=new Map(rows.map((row,i)=>{
        const description=row.querySelector('.and-btn,.or-btn,[aria-label*="condition set" i]')?.getAttribute('aria-label') || '';
        const numbers=description.match(/condition set\s+(\d+).*?condition\s+(\d+)/i);
        return [row,numbers?msg('rowGroup',numbers[1])+' · '+msg('rowCondition',numbers[2]):msg('rowCondition',i+1)];
      }));
      const entries=[];
      const visited=new Set();
      for(const node of form.querySelectorAll(controls+',textarea,[contenteditable=true],[contenteditable=plaintext-only],.select2-container')) {
        const el=node.closest('.select2-container') || node;
        if(visited.has(el) || cardOf(el)!==card || !enabled(el) || el.closest(pickers) ||
            el.matches('.select2-offscreen,input[type=hidden]')) continue;
        visited.add(el);
        const row=el.closest(rowSelector);
        const comparison=row && (row.querySelector('.colselect select,select[name="col2"]') || row.querySelector('select'));
        const pill=el.matches('.dot_walk_btn') || pillName.test(name(el));
        const select=el.matches('select,.select2-container,[role=combobox]');
        const press=el.matches('button,a,[role=button],[role=checkbox],[role=radio],input[type=checkbox],input[type=radio],input[type=button],input[type=submit],[ng-click],[data-ng-click]');
        const edit=el.matches('input,textarea,[contenteditable=true],[contenteditable=plaintext-only],[role=textbox]');
        if(!pill && !select && !press && !edit) continue;
        const location=rowNames.get(row);
        if(el===comparison) {
          for(const option of el.options) {
            if(option.matches(':disabled') || option.hidden || option.closest('optgroup[hidden]')) continue;
            const label=option.label.trim();
            const title=location+' · Operator · '+label;
            entries.push({el,option,location,title,label:normalize(label),key:normalize([title,msg('operator'),option.value].join(' '))});
          }
          continue;
        }
        const valueInput=!!(comparison && (comparison.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING) &&
          (select || edit) && !press && !pill);
        const native=name(el), text=el.innerText?.trim() || '';
        let label=el.getAttribute('aria-label') || groupLabel(el) || el.getAttribute('placeholder') || text || el.id || el.name;
        const and=el.matches('.and-btn'), or=el.matches('.or-btn');
        const group=el.matches('[id$="btnAddConditionsSet"]') || /add another condition set/i.test(native);
        const remove=/remove condition/i.test(native);
        let alias='';
        if(and || or) label=and?'AND':'OR';
        else if(group) {label='OR · Add a new condition group';alias=msg('newGroup');}
        else if(remove) {label='Delete condition';alias=msg('removeCondition');}
        else if(pill && row && /for condition set/i.test(native)) {label='Condition field';alias=msg('conditionField');}
        else if(el.id==='condition_name') {label='Condition Label';alias=msg('conditionLabel');}
        else if((pill && row) || valueInput) {label='Condition value';alias=msg('enterConditionValue')+' '+msg('conditionValue');}
        else if(press) label=text || native || label;
        if(!label) continue;
        const title=[location,label].filter(Boolean).join(' · ');
        const accessible=pill?title+' · '+msg('pillPicker'):title;
        const value=(edit || select) && !press && !pill ? fieldValue(el) : '';
        entries.push({el,title,value,pill,accessible,location,valueInput,join:and?'and':or || group?'or':'',label:normalize(label),
          key:normalize([accessible,value,alias,pill?'데이터 필 선택기':'',native,el.id,group?'group set':'',remove?'remove delete':''].join(' ')),
          edit:edit && !press && !select && !pill,press:press && !select && !pill,structure:and || or || group,remove});
      }
      return entries;
    }
    function editorEntries(card) {
      if(card.matches(triggerCard)) {
        const entries=actionFields(card);
        const toggle=card.querySelector('#adv_trigger_toggle_button');
        if(toggle && enabled(toggle)) {
          const expanded=toggle.getAttribute('aria-expanded')==='true';
          const title='Advanced Options · '+(expanded?'Collapse':'Expand');
          entries.push({el:toggle,title,label:'advanced options',key:normalize(title+' 고급 옵션 '+msg(expanded?'collapse':'expand')),press:true,structure:true});
        }
        for(const spec of stepCommands.filter(s=>['done','cancel','delete'].includes(s.id))) {
          const el=stepButton(card,spec);
          if(el && enabled(el)) entries.push({el,title:spec.id[0].toUpperCase()+spec.id.slice(1),label:spec.id,key:normalize(spec.id+' '+spec.label),press:true});
        }
        return entries;
      }
      return card.matches(logicCard)?logicControls(card):actionFields(card);
    }
    function singleLineField(el) {
      return el?.matches?.('input:not([type]),input:is([type=text],[type=url],[type=email],[type=tel]),[contenteditable][aria-multiline=false]:not([contenteditable=false])') &&
        !!el.closest('form.inputFields') && !el.closest(pickers+','+searchableMenu+','+stageForm+',.select2-container') &&
        !el.matches('[list],[aria-haspopup],[aria-autocomplete],[role=combobox],[role=searchbox],[readonly],[aria-readonly=true],.select2-offscreen') &&
        !/annotation/i.test(el.getAttribute('aria-label') || '');
    }
    function advanceFromField(el) {
      const entries=editorEntries(state.card);
      const selected=entries.find(entry=>entry.el===el && entry.edit);
      if(!selected) return false;
      const fields=new Set(entries.filter(entry=>!entry.press).map(entry=>entry.el));
      const next=Array.from(el.closest('form').querySelectorAll(inputSelector+',[id^="picker2col_opener_"]')).find(field=>
        fields.has(field) && (el.compareDocumentPosition(field)&Node.DOCUMENT_POSITION_FOLLOWING));
      if(next) {
        const proxy=next.matches('.select2-container') && Array.from(next.querySelectorAll('.select2-focusser,.select2-choice')).find(enabled);
        focus(proxy || next);
      } else {
        finderHistory.length=0;
        showFinder(entries,state.card,state.card,'',{value:'',selected,scroll:0});
      }
      return true;
    }
    function showEditingField(entry) {
      say(entry.title);
      editingField=entry;
      appendValue(ui.querySelector('output'),fieldValue(entry.el));
    }
    function fieldChanged(e) {
      const el=e.composedPath()[0];
      if(!ui.contains(el)) queueInputs();
      if(fieldCard?.contains(el)) invalidate();
      if(!editingField || editingField.el!==el) return;
      const output=ui.querySelector('output'),value=fieldValue(el);
      const badge=output.querySelector('.fk-field-value');
      if(badge && value) badge.textContent=value;
      else {
        output.textContent=editingField.title;
        appendValue(output,value);
      }
    }
    function beginField(fromField=false) {
      finderHistory.length=0;
      const active=deepActive(), card=state.card;
      if (!card) {say(msg('selectConditionStep'));return;}
      for (const el of manual.field) if (!el.isConnected) manual.field.delete(el);
      for (const id of fieldBindings.get(cardKey(card)) || []) {
        const replacement=card.querySelector('#'+CSS.escape(id));
        if (replacement && cardOf(replacement)===card) manual.field.add(replacement);
      }
      if(fromField || card.matches(actionCard+', '+logicCard) || card.matches(triggerCard) && card.querySelector('#adv_trigger_toggle_button,#flow_trigger_btn_done')) {
        const entries=editorEntries(card);
        if(entries.length) {
          const last=lastFieldSearch.get(card);
          showFinder(entries,active,card,'',last);
          if(last?.value) query.select();
          return;
        }
      }
      const automatic=localButtons(card).filter(b=>!b.matches('select.select2-offscreen,[id$="-script"]') && (fields.test(name(b)) || b.matches(fieldButtons)));
      const candidates=uniqueControls([...manual.field,...automatic].map(fieldTarget)
        .filter(b=>cardOf(b)===card && enabled(b)));
      if(card.querySelector('[id$="_template_fields"]')) {
        const entries=fieldEntries(card,candidates);
        if(entries.length) {showFinder(entries);return;}
      }
      const row=ancestor(active,n=>n.matches('[role=row],tr,[data-condition-row],[class*="condition-row"]'));
      const sameRow=row && candidates.filter(b=>ancestor(b,n=>n===row));
      const picks=sameRow?.length ? sameRow : candidates;
      const bound=picks.filter(b=>manual.field.has(b));
      const seen=new Set();
      const repeated=picks.some(b=>{
        const label=normalize(fieldLabel(b));
        if(seen.has(label)) return true;
        seen.add(label);return false;
      });
      if(bound.length!==1 && repeated) {showFinder(fieldEntries(card,picks));return;}
      let target=(bound.length===1 && bound[0]) || picks.find(b=>ancestor(active,n=>n===b)) || (picks.length===1 ? picks[0] : null);
      if (!target && picks.length) {
        const explicit=picks.filter(b=>b.matches('.dot_walk_btn') || fields.test(name(b)));
        if (explicit.length===1) target=explicit[0];
      }
      if (!target && picks.length) {
        showFinder(fieldEntries(card,picks));return;
      }
      if (!target) {say(msg('noFieldPicker'));return;}
      openPicker(target,'field');
    }
    function openPicker(el,kind,seed='',title='',choice=null,preferredCategory='') {
      if (!enabled(el)) {closeChoices();say(msg('targetChanged'));return;}
      const owner=cardOf(el) || state.card;
      const placement=kind==='add' ? insertionPosition(el) : '';
      const quickOrigin=state.quickOrigin;
      closeChoices();
      const description=kind==='field' && fieldDescription(el);
      if(description) {title=title || description.title;reveal(el);}
      const before=new Set(index().all(pickers+', '+search));
      state.picker={el,kind,owner,before,seed,placement,choice,quickOrigin,preferredCategory,cardsBefore:new Set(index().cards),ready:false,surface:null};
      if(kind==='add' && el.matches(addTrigger)) {
        state.picker.trigger=true;
        state.picker.triggerScope=el.closest('.trigger-section');
        reveal(el);el.click();invalidate();focusPicker();return;
      }
      if(kind==='add' && (el.id==='flow_action_btnToggleAction' || el.closest('#app-floweditor'))) {
        const p=state.picker;
        const local=el.closest('.instance-type-new') || el.parentElement;
        p.categoryScope=local;
        p.previousCategories=new Set(index().all(categoryButtons));
        const alreadyOpen=Array.from(local.querySelectorAll(categoryButtons)).some(enabled);
        reveal(el);
        if(!alreadyOpen) el.click();
        invalidate();focusPicker();return;
      }
      if (el.matches('.select2-container')) {
        const opener=el.querySelector('.select2-choice,.select2-choices');
        if (!opener) {state.picker=null;say(msg('noTable'));return;}
        // Select2 3.x opens on primary mousedown, before a click is delivered.
        opener.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,view:window,button:0,buttons:1}));
        invalidate();
        focusPicker();
        if(!choice) say(msg('pickField')+' · '+title);
        return;
      }
      focus(el);
      if (el.matches('select')) {
        try {el.showPicker();} catch {el.focus();}
        state.picker=null;return;
      }
      el.click();invalidate();focusPicker();
      say(kind==='add'?msg('chooseStep'):msg('pickField')+' · '+title,description?.pill && el);
    }
    function updateReference(p) {
      if(!p?.el.matches('.select2-reference') || !p.surface?.matches('.select2-drop-active')) return;
      const surface=p.surface;
      const notice=surface.querySelector('.select2-no-results,.select2-searching,.select2-error,.select2-searching-error,[role=alert]');
      const text=notice?.textContent.trim() || '';
      const labels=[...surface.querySelectorAll('li.select2-result-selectable .select2-result-label')];
      let message;
      if(/forbidden|access denied|permission denied|insufficient (?:access|permission)|unauthorized|\b40[13]\b|권한/i.test(text)) message=msg('referenceDenied');
      else if(notice?.matches('.select2-error,.select2-searching-error,[role=alert]') || /failed|error|오류/i.test(text)) message=msg('referenceFailed');
      else if(notice?.matches('.select2-no-results')) message=msg('referenceEmpty');
      else if(notice?.matches('.select2-searching') || surface.querySelector('input.select2-active')) message=msg('referenceLoading');
      else if(labels.length) message=msg('referenceKeys');
      if(message && p.notice!==message) {p.notice=message;say(message,null,'',message===msg('referenceLoading'));}
      if(!p.el.id.startsWith('s2id_field_values_assigned_to_') || !labels.length) return;
      const seen=new Set(), repeated=new Set();
      for(const label of labels) {
        const name=normalize(label.textContent);
        if(seen.has(name)) repeated.add(name);
        seen.add(name);
      }
      const duplicates=labels.filter(label=>repeated.has(normalize(label.textContent)));
      if(!duplicates.length || duplicates.every(label=>p.requestedIds?.has(label))) return;
      p.requestedIds ||= new WeakSet();
      for(const label of duplicates) p.requestedIds.add(label);
      void identifyAssignees(p,duplicates);
    }
    async function identifyAssignees(p,labels) {
      try {
        const records=await chrome.runtime.sendMessage('flow-keys-assignee-ids');
        const byOption=new Map((records || []).map(r=>[r.option,r]));
        const matched=labels.map(label=>({label,record:byOption.get(label.id)})).filter(({label,record})=>
          record?.text===label.textContent.trim() && /^[a-f0-9]{32}$/i.test(record.key));
        const current=()=>!abort.signal.aborted && state.picker===p && shown(p.surface);
        if(!current()) return;
        if(matched.length<labels.length) say(msg('missingUserId'));
        const mark=(label,record,value)=>{
          if(!p.surface.contains(label) || label.id!==record.option || label.textContent.trim()!==record.text) return;
          p.identityLabels ||= new Map();
          if(!p.identityLabels.has(label)) p.identityLabels.set(label,label.getAttribute('aria-label'));
          label.dataset.flowkeysIdentity=value;
          label.setAttribute('aria-label',record.text+' · '+value);
        };
        for(const {label,record} of matched) mark(label,record,record.login || record.key);
        const keys=[...new Set(matched.filter(({record})=>!record.login).map(({record})=>record.key))];
        if(!keys.length) return;
        const params=new URLSearchParams({sysparm_query:'sys_idIN'+keys.join(','),sysparm_fields:'sys_id,user_name',sysparm_limit:String(keys.length)});
        const res=await fetch('/api/now/table/sys_user?'+params,{signal:abort.signal,credentials:'same-origin',redirect:'error',headers:{Accept:'application/json'}});
        if(!current() || !res.ok) return;
        const body=await res.json();
        if(!current() || !Array.isArray(body.result)) return;
        const users=new Map(body.result.map(r=>[r.sys_id,r.user_name]));
        for(const {label,record} of matched) {
          const login=users.get(record.key);
          if(typeof login==='string' && login) mark(label,record,login.slice(0,160));
        }
      } catch { /* Studio keeps its native search available if identity lookup fails. */ }
    }
    function focusPicker() {
      const p=state.picker;if (!p) return;
      if(p.categoryScope) {
        const categories=index().all(categoryButtons).filter(b=>enabled(b) &&
          (p.categoryScope.contains(b) || !p.previousCategories.has(b)));
        if(categories.length) {
          p.categories=categories;p.ready=true;
          captionText.textContent=msg('insertion')+' · '+p.placement;draw();
          const action=categories.find(b=>b.id==='flow_action_newAction');
          focus(categories.find(button=>button.id===p.preferredCategory) || action || categories[0],rowCaption);
          say(msg('categoryKeys'));return;
        }
        // The insertion control and the three category buttons can render in different updates.
        return;
      }
      if(p.category || p.property || p.trigger) {
        if(p.category?.id==='flow_action_newFlowLogic') {
          const local=p.category.closest('.instance-type-new') || p.category.parentElement;
          const list=Array.from(local?.querySelectorAll(logicList) || []).find(shown) ||
            index().all(logicList).find(el=>!p.before.has(el));
          const surface=list?.closest('.flowlogic-picker-choices') || list?.parentElement;
          const input=surface?.querySelector(textSearch);
          if(!input || !enabled(input)) return;
          p.surface=surface;p.searchInput=input;p.ready=true;
          focus(input);
          if(p.logicSeed) {
            input.setRangeText(p.logicSeed,input.selectionStart,input.selectionEnd,'end');p.logicSeed='';
            input.dispatchEvent(new Event('input',{bubbles:true}));
          }
          say(msg('typeToSearch')+' · '+msg('backToTypes'));return;
        }
        const opener=p.category || p.el;
        const local=p.trigger ? p.triggerScope : p.property ? p.owner || opener.parentElement : opener.closest('.instance-type-new') || opener.parentElement;
        const input=Array.from(local?.querySelectorAll(stepSearch) || []).find(el=>el.matches(textSearch) && enabled(el)) ||
          index().all(stepSearch).find(el=>!p.before.has(el));
        if(!input) return;
        p.surface=(p.trigger && input.closest('#picker2col_wrapper_select_trigger')) || input.closest(searchableMenu) || input;
        p.searchInput=input;
        p.ready=true;p.searchUntil ??= performance.now()+700;
        focus(input);
        say(msg('typeToSearch')+(p.category?' · '+msg('backToTypes'):''));return;
      }
      const id=p.el.getAttribute('aria-controls');
      const linked=id && p.el.getRootNode().getElementById?.(id);
      const fresh=index().all(pickers+', '+search).filter(el=>!p.before.has(el));
      const surface=fresh.find(el=>el.matches(surfaces)) || (linked && shown(linked) && linked) || fresh.find(el=>el.matches(pickers));
      const input=index().all(search).find(el=>surface ? ancestor(el,n=>n===surface) : fresh.includes(el));
      if (!surface && !input) return;
      p.surface=surface || input;
      if(p.choice && surface?.matches('.select2-drop')) {
        const select=choiceSelect(p.el);
        const choice=p.choice;
        const resultId=p.el.querySelector('[aria-owns]')?.getAttribute('aria-owns') || surface.querySelector('input[aria-owns]')?.getAttribute('aria-owns');
        const list=resultId && surface.querySelector('#'+CSS.escape(resultId));
        if(!list || !list.children.length) return;
        const siblings=select && Array.from(select.options).filter(o=>availableChoice(o) && o.label.trim()===choice.label.trim());
        const candidates=Array.from(list.querySelectorAll('.select2-result-selectable')).filter(li=>
          (li.querySelector('.select2-result-label')?.textContent || '').trim()===choice.label.trim());
        const target=siblings?.length===candidates.length && candidates[siblings.indexOf(choice)];
        if(!target && surface.querySelector('.select2-searching,.select2-active')) return;
        p.ready=true;p.choice=null;
        if(!target) {say(msg('studioListChanged'));return;}
        const label=target.querySelector('.select2-result-label');
        for(const type of ['mousemove','mouseup']) label.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,view:window,button:0}));
        say(msg('selectedValue',choice.label));invalidate();return;
      }
      if (input) {
        p.searchInput=input;
        p.ready=true;focus(input);
        if(p.seed && input instanceof HTMLInputElement) {
          input.value=p.seed;p.seed='';
          input.dispatchEvent(new Event('input',{bubbles:true}));
          input.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true}));
        }
      }
    }
    function resumeSearch(e,el) {
      const k=e.key;
      if(e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
          !(k.length===1 && k!==' ' || k==='Backspace' || k==='Dead' || k==='Process' || e.keyCode===229)) return false;
      if(!(el instanceof Element) || el.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]')) return false;
      const menu=el.closest(searchableMenu);
      const picker=state.picker;
      const tracked=picker?.surface?.contains(el) && picker.searchInput;
      const input=(tracked && (!menu || menu.contains(tracked)) && tracked.isConnected && enabled(tracked) && tracked.matches(textSearch))
        ? tracked : menu && Array.from(menu.querySelectorAll(textSearch)).find(n=>n.closest(searchableMenu)===menu && enabled(n));
      if(!input) return false;
      input.focus({preventScroll:true});
      if(deepActive()!==input) return false;
      reveal(input,menu);
      e.stopImmediatePropagation();
      if(k==='/' && e.keyCode!==229) {
        e.preventDefault();input.select();
      } else {
        input.setSelectionRange(input.value.length,input.value.length);
        // Chrome delivers the native edit (including the first IME keystroke)
        // to the newly focused input. The picker receives its normal input events.
      }
      return true;
    }
    function logicItems(list,query) {
      if(!list) return [];
      const needle=normalize(query);
      return Array.from(list.querySelectorAll('[role=option],li')).filter(item=>{
        const button=item.querySelector('button,[role=button]');
        return item.closest(logicList)===list && enabled(item) && !item.matches('.disabled') && (!button || enabled(button)) &&
          (!needle || normalize(name(button || item)).includes(needle));
      });
    }
    function focusLogic(item) {
      focus(item);mark('field',item);
      say('Flow Logic · '+name(item.querySelector('button') || item)+' · '+msg('logicKeys'));
    }
    function commitResult(p,button) {
      if(p.committed) return;
      // Trigger selection can populate an existing placeholder card. Its click
      // handler snapshots that card before Studio renders the selected inputs.
      if(p.trigger) {button.click();return;}
      p.committed=true;
      expectForm(null,false,[...p.cardsBefore],p.category?.id==='flow_action_newAction');
      button.click();
    }
    // Keep one Enter tied to the input, query and open menu that received it.
    // A filter can briefly leave the previous rows, an empty list or a loading row.
    let pendingEnter=null;
    const browsedChoices=new WeakSet();
    function resolveSearchEnter() {
      const {input,menu,query:term,picker,until}=pendingEnter;
      const needle=normalize(term);
      const choice=menu.matches('.select2-drop');
      if(!input.isConnected || deepActive()!==input || input.value!==term || !shown(menu) ||
          (!choice && picker!==state.picker) || performance.now()>until) {pendingEnter=null;return;}
      if(choice && menu.querySelector('.select2-searching,.select2-active')) return;
      const hits=Array.from(menu.querySelectorAll(choice ? '.select2-result-selectable .select2-result-label' :
        picker?.trigger ? triggerResults : 'button.rm-btn-action')).filter(enabled);
      const title=b=>normalize(b.dataset.name || b.textContent || '');
      const exact=hits.filter(b=>title(b)===needle);
      const matched=hits.filter(b=>title(b).includes(needle));
      const target=exact.length===1 ? exact[0] : choice && matched.length===1 && hits.length===1 ? matched[0] : null;
      if(!target) {
        if(!choice && matched.length && matched.length===hits.length) {pendingEnter=null;focus(matched[0]);}
        return;
      }
      pendingEnter=null;
      if(choice) {
        for(const type of ['mousemove','mouseup']) target.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,view:window,button:0}));
      } else commitResult(picker,target);
    }
    const inputSelector='input:not([type=hidden],[type=button],[type=submit],[type=reset]),textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],[role="combobox"],.select2-container,.dot_walk_btn';
    function formInputs(card) {
      const form=Array.from(card.querySelectorAll('form.inputFields')).find(shown) || card;
      return Array.from(form.querySelectorAll(inputSelector)).filter(el=>
        cardOf(el)===card && !el.closest(pickers+',.select2-drop') && !el.matches('.select2-offscreen') && enabled(el));
    }
    let follow=null, followTimer=0, tabFrame=0;
    function cancelFollow() {clearTimeout(followTimer);follow=null;}
    function expectForm(card=null,changing=false,before=index().cards,action=false) {
      cancelFollow();
      follow={card,action,key:card && cardKey(card),before:new Set(before),keys:new Set(before.map(cardKey).filter(Boolean)),
        previous:changing ? new Set(formInputs(card)) : null,landed:false};
      followTimer=setTimeout(cancelFollow,8000);
      invalidate();
    }
    function followNewForm() {
      if(!follow) return;
      const f=follow;
      let card=f.card;
      if(f.trigger) {
        const triggers=index().cards.filter(c=>c.matches(triggerCard) && c.querySelector(studioHeader));
        if(triggers.length!==1) return;
        card=triggers[0];
      }
      if(!card?.isConnected) {
        const candidates=index().cards.filter(c=>f.card ? f.key && cardKey(c)===f.key :
          !f.before.has(c) && !f.keys.has(cardKey(c)));
        const studioCards=candidates.filter(c=>c.matches('.componentInstance') && c.querySelector(studioHeader));
        const added=studioCards.length ? studioCards : candidates.filter(c=>!c.matches('[role=treeitem]'));
        if(added.length!==1) return;
        card=added[0];
      }
      if(state.picker?.committed) state.picker=null;
      const inputs=formInputs(card).filter(el=>!f.previous?.has(el));
      if(f.previous && !inputs.length && !f.trigger) return;
      const active=deepActive();
      if(f.editing && !(f.trigger && (active===document.body || active===card)) && !(active?.closest('#picker2col_opener_select_action,#picker2col_opener_select_trigger') && card.contains(active))) return;
      const editor=inputs[0];
      if(f.action || card.matches(actionCard+', '+logicCard)) {
        const entries=editorEntries(card);
        if(entries.length) {
          cancelFollow();select(card);
          showFinder(entries,f.origin?.isConnected ? f.origin : card,card);return;
        }
      }
      if(!editor && f.landed) return;
      f.card=card;f.key=cardKey(card);f.landed=true;
      select(card);
      if(!editor) {focus(card);say(msg('newStepFocused'));return;}
      if(!f.editing) {clearTimeout(followTimer);followTimer=setTimeout(cancelFollow,650);}
      f.editing=true;
      const target=editor.matches('.select2-container') ? editor.querySelector('.select2-focusser,.select2-choice') || editor : editor;
      if(active && inputs.includes(active)) {mark('field',active.closest('.select2-container') || active);reveal(active);}
      else focus(target);
      say(msg('editStep')+' · '+(groupLabel(deepActive()) || fieldLabel(deepActive()) || msg('input')));
    }
    function clearIdentities(p) {
      for(const [label,original] of p?.identityLabels || []) {
        delete label.dataset.flowkeysIdentity;
        if(original===null) label.removeAttribute('aria-label');
        else label.setAttribute('aria-label',original);
      }
      p?.identityLabels?.clear();
    }
    function insertionFor(p) {
      cache=null;
      const candidates=insertionTargets();
      if(candidates.includes(p.el)) return p.el;
      const matches=candidates.filter(el=>(!p.el.matches(hoverInsertion) || el.matches(hoverInsertion)) &&
        insertionPosition(el)===p.placement);
      return matches.length===1 ? matches[0] : null;
    }
    function returnToCategories(p) {
      if(state.picker!==p || !p.returnCategory) return;
      const id=p.returnCategory;
      const buttons=Array.from(p.row?.querySelectorAll(categoryButtons) || []).filter(enabled);
      const previous=buttons.find(button=>button.id===id);
      if(previous) {
        if(p.surface && shown(p.surface)) {
          if(!p.closingMenu) {p.closingMenu=true;previous.click();invalidate();}
          return;
        }
        p.category=null;p.categoryScope=null;p.categories=buttons;p.ready=true;
        p.surface=null;p.searchInput=null;p.returnCategory=null;p.closingMenu=false;
        captionText.textContent=msg('insertion')+' · '+p.placement;draw();focus(previous,rowCaption);
        say(msg('categoryKeys'));return;
      }
      // Some Studio rows are removed along with their menu. Reopen the same slot.
      const slot=insertionFor(p);
      if(slot) {
        state.quickOrigin=p.quickOrigin || p.owner || document.body;
        openPicker(slot,'add','','',null,id);
      } else restore();
    }
    function returnToInsertion(p) {
      state.picker=null;closeChoices();
      insertionReturn={picker:p,until:performance.now()+1600};
      followInsertionReturn();
      invalidate();
    }
    // Closing an inline row restores its transparent + in a later Studio render.
    // Keep the requested destination until the replacement has received focus.
    let insertionReturn=null;
    function followInsertionReturn() {
      if(!insertionReturn) return;
      const {picker:p,until}=insertionReturn;
      const origin=p.quickOrigin?.isConnected ? p.quickOrigin : p.owner?.isConnected ? p.owner : document.body;
      if(performance.now()>until) {
        insertionReturn=null;
        if(!state.position) {focus(origin);say(msg('positionChanged'));}
        return;
      }
      const slot=insertionFor(p);
      if(!slot) {invalidate();return;}
      if(state.position===slot && deepActive()===slot) return;
      state.quickOrigin=origin;state.choices=insertionTargets();state.choiceKind='add';
      preview(state.choices.indexOf(slot));
    }
    function restore() {
      const p=state.picker;state.picker=null;
      clearIdentities(p);
      clearRow();
      if (!p) return;
      cache=null;
      // Studio may open the next native picker before the observer sees the
      // previous one close. Its active search must keep keyboard ownership.
      const activeMenu=deepActive()?.closest(surfaces);
      if(activeMenu && activeMenu!==p.surface && shown(activeMenu)) return;
      if(p.escape && backToFinder()) return;
      if(p.backToPreview && p.quickOrigin?.isConnected) {
        const toggle=p.categoryScope?.querySelector('#flow_action_btnToggleAction') ||
          (p.category || p.categories?.[0])?.closest('.instance-type-new')?.querySelector('#flow_action_btnToggleAction');
        if(toggle && enabled(toggle) && /close/i.test(name(toggle))) toggle.click();
        focus(p.quickOrigin);beginAdd(p.quickOrigin,p.placement);return;
      }
      if(p.committed) {followNewForm();return;}
      if(p.trigger && p.escape) {returnToInsertion(p);return;}
      const current=cardOf(deepActive());
      if (p.kind==='add') {
        const added=index().cards.filter(c=>!p.cardsBefore.has(c));
        if (added.length===1) {select(added[0]);focus(added[0]);say(msg('newStepFocused'));return;}
      }
      if (current && current!==p.owner) {select(current);return;}
      if (p.owner?.isConnected) select(p.owner);
      const owner=p.owner?.isConnected ? p.owner :
        state.card && p.owner && cardKey(p.owner) && cardKey(state.card)===cardKey(p.owner) ? state.card : null;
      let field=p.el;
      if(!field.isConnected && field.matches('.select2-reference') && owner && field.id) {
        const replacements=owner.querySelectorAll('.select2-reference#'+CSS.escape(field.id));
        if(replacements.length===1) field=replacements[0];
      }
      const returnTo=field.matches('.select2-container') ? field.querySelector('.select2-focusser') : null;
      focus(shown(field)?(returnTo || field):owner);
    }
    let stage=null;
    function trackStage(control,opened) {
      const holder=control.closest('.instance-component-stage-container') || control.parentElement;
      stage={holder,root:holder.getRootNode(),header:holder.querySelector(studioHeader)?.id,button:control,opened};
    }
    function stageGesture(target) {
      for(const type of ['mousedown','mouseup','click']) target.dispatchEvent(
        new MouseEvent(type,{view:window,bubbles:true,cancelable:true,button:0,buttons:type==='mousedown'?1:0}));
    }
    function syncStage() {
      if(!stage) return;
      const holder=stage.holder.isConnected ? stage.holder :
        stage.header && stage.root.getElementById(stage.header)?.closest('.instance-component-stage-container');
      if(!holder) {stage=null;return;}
      const opener=holder.querySelector(stageButton);
      if(opener && enabled(opener)) {
        if(!stage.opened && opener===stage.button) return;
        if(stage.reopenChooser) {
          opener.click();
          if(stage) stage.returnToCreate=true;
          invalidate();return;
        }
        stage=null;mark('field',opener);focus(opener);say(name(opener)+' · '+msg('stageKeys'));return;
      }
      const create=holder.querySelector(stageCreate);
      if(!create || !shown(create)) return;
      const form=holder.querySelector(stageForm);
      if(form && shown(form)) {
        const label=form.querySelector('input[name=label]');
        if(label && enabled(label) && stage.form!==form) {
          stage.form=form;
          const active=deepActive();
          if(active===document.body || active===create) focus(label);
        }
        stage.opened=true;
        return;
      }
      stage.form=null;
      if(stage.returnToCreate && !create.matches('[aria-expanded=true]')) {
        stage.returnToCreate=false;stage.opened=true;focus(create);say(msg('stageEditKeys'));return;
      }
      if(!stage.opened) {
        stage.opened=true;
        focus(holder.querySelector('.stage-container .select2-container:not(.select2-container-disabled) .select2-focusser') || create);
        say(msg('stageEditKeys'));
      }
    }
    function handleStageKey(e,el,take,finish) {
      const form=el.closest(stageForm);
      if(form && finish) {
        take();logicKeyups.add(e.code);
        const done=Array.from(form.querySelectorAll('button')).find(b=>
          enabled(b) && ['Done','완료',msg('done')].includes(b.textContent.trim()));
        if(done && !e.repeat) done.click();
        return true;
      }
      if(e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return !!el.closest('.stage-container');
      if(el.matches(stageButton)) {
        if(['ArrowDown','ArrowUp'].includes(e.key)) {take();navigate(e.key);return true;}
        if(e.key==='Enter') {take();if(!e.repeat) el.click();return true;}
      }
      const area=el.closest('.stage-container');
      if(!area || !area.querySelector(stageCreate) || el.closest('.select2-drop')) return false;
      if(!stage) trackStage(area.querySelector(stageCreate),true);
      if(form && e.key==='Enter' && !e.shiftKey && el.matches('input[name=label]')) {
        const value=form.querySelector('input[name=value]');
        if(value && enabled(value)) {
          take();logicKeyups.add(e.code);
          if(!e.repeat) {focus(value);value.select();}
        }
        return true;
      }
      if(e.key==='Escape') {
        take();logicKeyups.add(e.code);
        // Studio owns a transient popover inside a transient chooser. Dismiss the
        // native editor, then reopen its chooser at the same step when backing out of the form.
        stage.reopenChooser=!!el.closest(stageForm) || area.querySelector(stageCreate)?.getAttribute('aria-expanded')==='true';
        const canvas=area.closest('#app-floweditor') || document.body;
        stageGesture(canvas);
        invalidate();
      }
      return true;
    }
    function navigationTarget(el) {
      return el===document.body || el===document.documentElement || cardShortcutTarget(el) ||
        el.matches(stageButton) || el===state.position || insertionTargets().includes(el);
    }
    function navigate(key,numbered=false) {
      const insertions=insertionTargets();
      const {cards,buttons,cardSet}=index();
      const stops=[...new Set([...cards,...insertions,...buttons.filter(b=>b.matches(stageButton) && enabled(b))])].sort(canvasOrder);
      if(!stops.length) {say(msg('noStops'));return;}
      const active=deepActive();
      const current=active?.matches(stageButton) ? active : state.position || (insertions.includes(active) ? active : state.card);
      const i=stops.indexOf(current);
      const direction=key==='ArrowDown'?1:-1;
      // Keep the current Stage or insertion in the ordering as a starting point.
      let j=i<0?0:i+direction;
      if(numbered) while(stops[j]){
        const card=stops[j];
        const footer=card.matches('.sandwich-bottom') && card.id && cards.some(other=>
          other.id===card.id && other.matches('.sandwich-top'));
        if(cardSet.has(card) && !footer && !card.matches(triggerCard) && !card.querySelector('#flow_trigger_expand_form'))break;
        j+=direction;
      }
      const next=stops[j];
      if(!next || next===current) return;
      if(next.matches(stageButton)) {
        closeChoices();mark('field',next);focus(next);say(name(next)+' · '+msg('stageKeys'));return;
      }
      if(insertions.includes(next)) {
        if(!state.choices) state.quickOrigin=cardShortcutTarget(active) ? active : state.card || document.body;
        state.choices=insertions;state.choiceKind='add';preview(insertions.indexOf(next));return;
      }
      closeChoices();select(next);focus(next);diagram.follow();say(stepTitle(next) || msg('selectedStep'));
    }
    // Compare hosts at shadow boundaries so a nested canvas stays in page order.
    function canvasOrder(a,b) {
      if(a===b) return 0;
      if(a.getRootNode()===b.getRootNode()) return a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      const path=el=>{
        const chain=[el];
        while(el.getRootNode().host) {
          el=el.getRootNode().host;
          chain.unshift(el);
        }
        return chain;
      };
      const left=path(a), right=path(b);
      let i=0;
      while(i<left.length && i<right.length && left[i]===right[i]) i++;
      if(i===left.length || i===right.length) return left.length-right.length;
      return left[i].compareDocumentPosition(right[i])&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    }
    function cardShortcutTarget(el) {
      if(!state.card || !(el instanceof Element) || ancestor(el,n=>n.matches(interactive+', '+pickers))) return false;
      return el===state.card || !!el.closest(studioHeader) && cardOf(el)===state.card;
    }
    function fieldSearchShortcut(el) {
      if(!state.card || !finder.hidden || !commands.hidden || state.binding || state.choices || deletion?.dialog ||
          !(el instanceof Element) || el.closest(stageForm) || cardOf(el)!==state.card || ancestor(el,n=>n.matches(pickers+', '+searchableMenu))) return '';
      const field=fieldTarget(el);
      const p=state.picker;
      if(p && (p.kind!=='field' || p.el!==field || p.surface && shown(p.surface))) return '';
      if(el.matches('[aria-expanded="true"]') || field.matches('[aria-expanded="true"],.select2-dropdown-open') ||
          field.matches('select') && CSS.supports('selector(select:open)') && field.matches(':open') ||
          index().all(surfaces).length) return '';
      // Select2's focus proxy receives keys after selection. Multi-select search accepts text.
      const editor=ancestor(el,n=>n.matches('textarea,[role="textbox"],[role="searchbox"],[contenteditable]:not([contenteditable="false"]),input:not([type]),input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number])'));
      if(editor && !editor.matches('.select2-focusser,[readonly],[aria-readonly="true"]')) return keyMap.fieldTyping;
      if(field.matches(fieldButtons+', input,[role="checkbox"],[role="radio"],[role="switch"]') ||
          field.matches('button,[role="button"],[aria-haspopup]') && (field.closest('form,'+groupSelector) || pillName.test(name(field)))) return keyMap.field;
      return '';
    }
    function updateHint() {
      queueInputs();
      const hint=get('key-hint'), active=deepActive();
      // Header controls must stay under the pointer from pointer-down through click.
      if(active && ui.contains(active) && active.closest('header')) return;
      const showActions=state.card && commands.hidden && !state.position && !state.binding && !state.choices && !state.picker && !deletion?.dialog;
      cardActions.hidden=!showActions;
      if(showActions) {
        for(const [i,spec] of cardCommands.entries()) {
          actionGrid.children[i].hidden=spec.selector ? !stepButton(state.card,spec) : spec.id==='add' && !insertionTargets().length;
        }
        if(cardActions.hasAttribute('data-card')!==finder.hidden) {
          cardActions.toggleAttribute('data-card',finder.hidden);
          cardActions.open=finder.hidden;
        }
      }
      // Keep the bottom-anchored panel still between pointer-down and click.
      if(active && ui.contains(active) && active!==query && finder.hidden && commands.hidden) return;
      let message='';
      if(active?.closest(stageForm)) {
        message=msg('stageFormKeys',finishKeys);
      } else if(!finder.hidden) {
        message=msg('finderKeys');
      } else if(finderHistory.length) {
        message=msg('escTo',msg('fieldList'));
      } else if(commands.hidden && finder.hidden && !state.binding && !state.choices && !state.picker && !deletion?.dialog) {
        if(cardShortcutTarget(active)) message=msg('cardKeys',bindings.display('Mod+↑↓'));
        else if(active && state.card && cardOf(active)===state.card && active.matches(interactive)) message=msg('inputKeys');
      }
      const shortcut=fieldSearchShortcut(active);
      if(host.hasAttribute('data-studio-edit') && cardShortcutTarget(active) && !stepButton(state.card,doneCommand))
        message+=' · '+msg('returnSidebar',bindings.display(keyMap.studio));
      if(shortcut) message=[shortcut+' '+msg('findFields'),message].filter(Boolean).join(' · ');
      if(singleLineField(active) && editingField?.el===active) message=['Enter '+msg('nextField'),message].filter(Boolean).join(' · ');
      if(active?.matches(interactive) && state.card && cardOf(active)===state.card && !state.picker &&
          !active.closest(pickers+','+stageForm) && stepButton(state.card,doneCommand)) {
        message+=' · '+finishKeys+' '+msg('done');
      }
      if(hint.textContent!==message) {
        hint.replaceChildren();
        for(const [i,text] of message.split(/((?:Ctrl|⌘)\+(?:Shift\+)?Enter|↑↓|\b(?:Enter|Esc|Tab|F\d+|[A-Z])\b)/g).entries()) {
          if(i%2) {const cap=document.createElement('kbd');cap.textContent=text;hint.append(cap);}
          else hint.append(text);
        }
      }
      hint.hidden=!message;
    }
    function track(e) {
      if (e.composedPath().includes(host) || state.binding) return;
      const el=e.composedPath().find(v=>v instanceof Element);
      if (!el) return;
      if(!e.isTrusted && el.matches('a[id^="instancegroup_"]')) return;
      if(e.type==='focusin') lastCanvasFocus=el;
      if(e.type==='focusin' && editingField && el!==editingField.el) say(stepTitle(state.card));
      if(state.position && e.type==='focusin') {
        if(el===state.position) return;
        // Studio may focus the enclosing insertion row just after closing it.
        if(el.matches('.sect-main') && el.contains(state.position)) {
          const slot=state.position;
          queueMicrotask(()=>{if(state.position===slot && deepActive()===el && enabled(slot)) focus(slot,rowCaption);});
          return;
        }
        closeChoices();
      }
      if(fieldCard && e.type==='focusin' && fieldCard.contains(el) && el.closest('#picker2col_opener_select_action')) {
        queueMicrotask(()=>{if(fieldCard && deepActive()===el) {query.focus({preventScroll:true});scheduleReveal();}});
        return;
      }
      if(follow?.editing && e.type==='focusin' && el.closest('#picker2col_opener_select_action,#picker2col_opener_select_trigger')) invalidate();
      // Keep the owning card highlighted when the native picker is portalled.
      const picker=state.picker;
      if(e.type==='focusin' && picker?.searchUntil>performance.now() && picker.searchInput?.isConnected &&
          el!==picker.searchInput && (el===picker.category || el===picker.el || picker.surface?.contains(el) ||
            picker.trigger && el.id==='picker2col_opener_select_trigger')) {
        queueMicrotask(()=>{
          if(state.picker===picker && picker.searchUntil>performance.now() && deepActive()===el && enabled(picker.searchInput)) focus(picker.searchInput);
        });
        return;
      }
      if (picker && (ancestor(el,n=>n.matches(pickers) || n===picker.surface) || !cardOf(el))) {
        if (e.type==='focusin') mark('field',el);
        return;
      }
      const diagramStep=diagram.stepAt(e.composedPath());
      if(diagramStep?.matches(stageButton)) {
        mark('field',diagramStep);
        if(e.type==='click' && e.isTrusted) diagram.follow();
        return;
      }
      const card=diagramStep || cardOf(el);
      if (card) {
        if (card!==state.card) select(card);
        if(e.type==='click' && e.isTrusted) diagram.follow();
        if (e.type==='focusin') {
          mark('field',el===card?null:ancestor(el,n=>n.matches('.select2-container')) || el);
          if(el.matches(interactive) && el.closest('form.inputFields') && !el.closest('.select2-container,'+stageForm)) {
            const entry=editorEntries(card).find(v=>v.el===el && v.edit);
            if(entry) showEditingField(entry);
          }
        }
      }
    }
    function key(e) {
      if(e.composedPath()[0]===get('layout') && (e.key==='Enter' || e.key===' ')) return;
      if(host.hasAttribute('data-native-panel') && bindings.isActivation(e)) {
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat) stop(true);
        return;
      }
      if(!e.repeat) pendingEnter=null;
      if(appearanceDialog.open) return;
      if(!e.defaultPrevented && !get('diagram').hidden && bindings.isDiagram(e)) {
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat) get('diagram').click();
        return;
      }
      if(e.repeat && logicKeyups.has(e.code)) {e.preventDefault();e.stopImmediatePropagation();return;}
      if(!e.repeat) {insertionReturn=null;closingForm=null;}
      pendingFieldRow=null;
      if (e.defaultPrevented) return;
      const el=e.composedPath()[0], k=e.key;
      const searching=el===query || el===state.picker?.searchInput;
      if(!searching || k.length!==1 && !e.isComposing && !['Backspace',msg('delete'),'Process','Dead'].includes(k)) releaseViewport();
      if(state.picker?.ready) state.picker.searchUntil=0;
      if(deletion) {
        syncDeleteModal();
        const modal=deletion;
        if(modal?.confirmed && !shown(modal.dialog) && el!==document.body && !e.repeat) deletion=null;
        if(modal?.dialog && shown(modal.dialog)) {
          if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
          if(!modal.dialog.contains(el) && el!==modal.dialog.parentElement) return;
          if(['Escape','ArrowLeft','ArrowRight'].includes(k) || k==='Enter' && e.repeat) {
            e.preventDefault();e.stopImmediatePropagation();
            if(k==='Escape' && !e.repeat && enabled(modal.cancel)) modal.cancel.click();
            if(k==='ArrowLeft') focus(modal.cancel);
            if(k==='ArrowRight' && enabled(modal.confirm)) focus(modal.confirm);
          }
          return;
        }
      }
      if(commands.hidden && !state.binding && !e.composedPath().includes(host) && resumeSearch(e,el)) return;
      const plainKey=!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey ? bindings.eventKey(e) : '';
      if((plainKey===keyMap.field || plainKey===keyMap.fieldTyping) && !e.isComposing && e.keyCode!==229) {
        let target=el;
        // A portalled picker can disappear one event before Studio restores focus.
        if(el===document.body && state.picker?.kind==='field' && state.picker.surface && !shown(state.picker.surface)) {
          restore();target=deepActive();
        }
        if(fieldSearchShortcut(target)===plainKey) {
          e.preventDefault();e.stopImmediatePropagation();
          if(!e.repeat) {
            if(state.picker) restore();
            beginField(true);
          }
          return;
        }
      }
      if(e.isComposing || e.keyCode===229) return;
      cancelFollow();
      if(k==='Escape' && e.repeat) {e.preventDefault();e.stopImmediatePropagation();return;}
      if(k==='Escape') state.triggerChoice=null;
      if(k==='Tab' && !e.composedPath().includes(host)) {
        cancelAnimationFrame(tabFrame);
        tabFrame=requestAnimationFrame(()=>{
          const next=deepActive();
          if(next!==el && cardOf(next) && next.matches(controls+',textarea,[contenteditable="true"]') && !next.closest(pickers)) reveal(next);
        });
      }
      const take=()=>{e.preventDefault();e.stopImmediatePropagation();};
      if(k==='Enter' && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && el.matches?.('input') && el.value.trim()) {
        const menu=el.closest('.select2-drop');
        const p=state.picker;
        const actionSearch=p?.searchInput===el && !p.committed && (p.trigger || p.category?.id==='flow_action_newAction');
        // References can have identical labels. Keep their native identity selection.
        const owner=menu && Array.from(document.querySelectorAll('.select2-dropdown-open')).find(box=>
          box.querySelector('.select2-focusser')?.id+'_search'===el.id);
        if(actionSearch || menu && owner && choiceSelect(owner) && !owner.matches('.select2-reference') && !browsedChoices.has(el)) {
          take();logicKeyups.add(e.code);
          pendingEnter={input:el,menu:menu || p.surface,query:el.value,picker:p,until:performance.now()+3000};
          const request=pendingEnter;
          resolveSearchEnter();
          if(pendingEnter) setTimeout(()=>{
            if(pendingEnter!==request) return;
            pendingEnter=null;
            if(deepActive()!==el || el.value!==request.query || !shown(request.menu)) return;
            if(actionSearch && state.picker===p) {
              const hit=Array.from(request.menu.querySelectorAll(p.trigger ? triggerResults : 'button.rm-btn-action'))
                .find(b=>enabled(b) && normalize(b.dataset.name || b.textContent).includes(normalize(el.value)));
              if(hit) focus(hit);
            }
          },3000);
          return;
        }
      }
      if((k==='ArrowDown' || k==='ArrowUp') && el.matches?.('.select2-drop input')) browsedChoices.add(el);
      if (bindings.isActivation(e)) {
        take();if (!e.repeat) arm();return;
      }
      if (!commands.hidden) {
        const id=Array.from(commands.children).find(button=>keyMap[button.dataset.command]===plainKey)?.dataset.command;
        if (id) {
          take();if(!e.repeat) run(id);return;
        }
        if (k==='Escape') {take();commands.hidden=true;focus(commandOrigin?.isConnected && !ui.contains(commandOrigin) ? commandOrigin : state.card);say(state.card ? stepTitle(state.card) : msg('openWith',prefix));return;}
        if (!['Control','Meta','Shift','Alt','Tab'].includes(k) && !e.composedPath().includes(commands)) commands.hidden=true;
      }
      if (e.composedPath().includes(host)) return;
      const chord=k==='Enter' && bindings.capture('finish',e);
      const finish=chord===keyMap.finish;
      if(chord===keyMap.studio && host.hasAttribute('data-studio-edit') && finder.hidden &&
          !state.binding && !state.picker && cardShortcutTarget(el) && !stepButton(state.card,doneCommand)) {
        take();if(!e.repeat)get('layout').click();return;
      }
      if(bindings.isStepMove(e) && !state.picker && !state.binding && finder.hidden && navigationTarget(el)) {
        take();navigate(k,true);return;
      }
      if(handleStageKey(e,el,take,finish)) return;
      if(finish && !state.picker && !state.choices && cardOf(el)===state.card && state.card &&
          !ancestor(el,n=>n.matches(pickers)) && stepButton(state.card,doneCommand)) {
        take();if(!e.repeat) runStep(doneCommand,state.card);return;
      }
      if(k==='Enter' && !e.repeat && !state.picker && !state.choices && el.closest?.(studioHeader)) {
        const owner=cardOf(el);
        if(owner?.matches(logicCard+', '+actionCard) && !Array.from(owner.querySelectorAll('form.inputFields')).some(shown)) expectForm(owner);
      }
      if (k==='Escape' && (state.binding || state.choices)) {
        take();const origin=state.quickOrigin || state.previewOrigin;state.binding=null;closeChoices();
        if(origin?.isConnected) focus(origin);
        say(msg('cancelled'));return;
      }
      if (state.picker?.surface && !shown(state.picker.surface)) restore();
      if (state.picker) {
        const p=state.picker;
        if(k==='Escape' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
            !p.committed && (p.category && (p.row?.contains(el) || p.surface?.contains(el) || el===document.body) || p.categories?.includes(el))) {
          if(e.repeat || p.returnCategory) {take();return;}
          logicKeyups.add(e.code);
          if(p.category) {
            // Studio dismisses the list on Escape. Keep its parent and suppress
            // its delayed search autofocus while the old surface disappears.
            p.returnCategory=p.category.id;p.searchUntil=0;
            setTimeout(()=>returnToCategories(p),0);
          } else {
            take();
            const row=el.closest('.instance-type-new') || el.parentElement;
            const toggle=row.querySelector('#flow_action_btnToggleAction');
            if(toggle && enabled(toggle)) toggle.click();
            returnToInsertion(p);
          }
          return;
        }
        if(!p.ready && p.category?.id==='flow_action_newFlowLogic' && el===p.category &&
            !e.altKey && !e.ctrlKey && !e.metaKey && (k.length===1 || k==='Backspace')) {
          take();p.logicSeed=k==='Backspace'?p.logicSeed.slice(0,-1):p.logicSeed+k;return;
        }
        if(p.category?.id==='flow_action_newFlowLogic' && p.surface && (p.surface.contains(el) || el===p.category) && !e.altKey && !e.ctrlKey && !e.metaKey) {
          const items=logicItems(p.surface.querySelector(logicList),p.searchInput.value);
          const i=el===p.searchInput ? 0 : items.indexOf(el.closest('[role=option],li'));
          if(el===p.searchInput && !items.length && k==='Enter') {take();return;}
          if(items.length && ['ArrowDown','ArrowUp','Home','End','Enter'].includes(k)) {
            take();logicKeyups.add(e.code);
            if(k==='Enter') {
              if(i>=0 && !e.repeat) (items[i].querySelector('button,[role=button]') || items[i]).click();
            } else {
              const next=k==='Home'?0:k==='End'?items.length-1:k==='ArrowDown'?i+1:i-1;
              focusLogic(items[Math.max(0,Math.min(items.length-1,next))]);
            }
            return;
          }
        }
        if(p.categories && !e.altKey && !e.ctrlKey && !e.metaKey) {
          const group=p.categories.filter(enabled);
          const active=ancestor(el,n=>group.includes(n));
          if(active && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(k)) {
            take();const step=['ArrowLeft','ArrowUp'].includes(k)?-1:1;
            focus(group[(Math.max(0,group.indexOf(active))+step+group.length)%group.length]);return;
          }
          if(k==='Enter' && active) {take();if(!e.repeat) active.click();return;}
        }
        if((p.category || p.trigger) && p.surface && ancestor(el,n=>n===p.surface) && !e.altKey && !e.ctrlKey && !e.metaKey) {
          const input=p.searchInput;
          if(p.trigger && k==='Enter' && el===input && (!input.value.trim() || !Array.from(p.surface.querySelectorAll(triggerResults)).some(enabled))) {
            take();logicKeyups.add(e.code);return;
          }
          if((input?.value.trim() || p.trigger && el.matches(triggerResults)) && ['ArrowDown','ArrowUp','Enter'].includes(k)) {
            const hits=Array.from(p.surface.querySelectorAll(p.trigger ? triggerResults : 'button.rm-btn-action')).filter(enabled);
            const i=hits.indexOf(el);
            if(hits.length && (el===input || i>=0)) {
              take();
              if(k==='Enter') {
                if(e.repeat) return;
                if(p.trigger) logicKeyups.add(e.code);
                if(i>=0) {commitResult(p,hits[i]);return;}
                const q=normalize(input.value);
                const exact=hits.filter(b=>normalize(b.dataset.name || name(b))===q);
                if(exact.length===1) commitResult(p,exact[0]);
                else focus(hits[0]);
              } else if(i<0) focus(k==='ArrowDown'?hits[0]:hits[hits.length-1]);
              else focus(hits[(i+(k==='ArrowDown'?1:-1)+hits.length)%hits.length]);
              return;
            }
          }
        }
        if (k==='Escape') {
          p.escape=true;logicKeyups.add(e.code);
          p.backToPreview=!!p.quickOrigin;
          setTimeout(()=>{if(state.picker===p) restore();},0);return;
        }
        if (p.surface && p.surface.matches(pickers) && ['ArrowDown','ArrowUp'].includes(k) && !e.altKey && !e.ctrlKey) {
          // Give native combobox navigation the first chance to handle the event.
          const active=deepActive(), previous=active?.getAttribute('aria-activedescendant');
          setTimeout(()=>{
            if (!session || state.picker!==p || e.defaultPrevented || deepActive()!==active ||
                active?.getAttribute('aria-activedescendant')!==previous || previous) return;
            const items=uniqueControls(index().all(options).filter(b=>b!==p.surface && ancestor(b,n=>n===p.surface) && enabled(b) && !b.matches(interactive)));
            if (!items.length) return;
            const i=items.indexOf(active), next=k==='ArrowDown'?i+1:(i<0?items.length-1:i-1);
            p.fallbackItem=items[(next+items.length)%items.length];focus(p.fallbackItem);
          },0);
          return;
        } else if (k==='Enter' && p.fallbackItem && p.fallbackItem===el && !el.matches('button,a,input,select')) {
          take();if(!e.repeat) el.click();invalidate();return;
        } else if (k==='Tab' || k==='Enter') {invalidate();return;}
        else if (!e.altKey && el!==state.card) return;
      }
      if (state.choices && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
          (['ArrowUp','ArrowDown','Enter'].includes(k) || state.quickOrigin && k==='ArrowRight')) {
        take();if (e.repeat && k==='Enter') return;
        if (k==='Enter' || k==='ArrowRight') {
          if(k==='Enter') logicKeyups.add(e.code);
          openPicker(state.position,state.choiceKind);
        }
        else navigate(k);
        return;
      }
      if(k==='Enter' && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !state.picker && !state.binding &&
          singleLineField(el) && state.card && cardOf(el)===state.card && advanceFromField(el)) {
        take();logicKeyups.add(e.code);return;
      }
      if (k==='Escape' && state.card && el!==state.card && cardOf(el)===state.card && !ancestor(el,n=>n.matches(pickers))) {
        if(finderHistory.length) {take();backToFinder();return;}
        if(!el.matches('select,[role=combobox],.select2-focusser') && !el.closest('.select2-container') && !/annotation/i.test(el.getAttribute('aria-label') || '')) {
          take();focus(state.card);say(stepTitle(state.card));return;
        }
        setTimeout(()=>{if(session && !e.defaultPrevented && deepActive()===el) focus(state.card);},0);
        return;
      }
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || ancestor(el,n=>n.matches(interactive)) || ancestor(el,n=>n.matches(pickers))) return;
      const onCard=cardShortcutTarget(el);
      if(onCard && !state.binding && !state.choices && !state.picker && finder.hidden) {
        const spec=stepCommands.find(s=>plainKey===keyMap[s.id]);
        if(spec) {take();if(!e.repeat) runStep(spec,state.card);return;}
      }
      if(onCard && !state.binding && !state.choices && !state.picker && finder.hidden && [keyMap.add,keyMap.field].includes(plainKey)) {
        take();if(e.repeat) return;
        if(plainKey===keyMap.add) beginAdd(el);
        else findCardFields(el);
        return;
      }
      if (['ArrowUp','ArrowDown'].includes(k) &&
          (onCard || el===document.body || el===document.documentElement || insertionTargets().includes(el))) {take();navigate(k);}
      if (k==='Enter' && state.card && el===state.card && enterCard(e.repeat)) take();
    }
    function enterCard(repeat=false) {
      const buttons=localButtons(state.card);
      const header=buttons.find(b=>b.matches(studioHeader));
      if(header && diagram.openingCard===state.card) {
        if(!repeat) findCardFields(state.card);
        return true;
      }
      if(header && !Array.from(state.card.querySelectorAll('form.inputFields')).some(shown)) {
        if(!repeat) clickStudioHeader(header);
        return true;
      }
      if(header && state.card.matches(actionCard+', '+logicCard+', '+triggerCard)) {
        const entries=editorEntries(state.card);
        if(entries.length) {showFinder(entries,state.card,state.card);return true;}
      }
      const first=formInputs(state.card)[0] || buttons.find(b=>b.matches(interactive)) || buttons[0];
      const expand=!header && buttons.find(b=>b.getAttribute('aria-expanded')==='false' && !b.hasAttribute('aria-haspopup') && !fields.test(name(b)));
      if(!expand && !first)return false;
      if(expand)expand.click();
      focus(expand||first);
      return true;
    }
    // The native Chrome pane may receive the first key after it opens.
    // Only resume canvas commands, never replay keystrokes into a form.
    function panelNavigate(key,numbered) {
      if(document.hidden || appearanceDialog.open || !finder.hidden || !commands.hidden ||
          state.picker || state.binding || deletion?.dialog) return;
      const active=deepActive();
      // Chrome can report focus in both Studio and the native panel. An explicit
      // step shortcut from the panel is unambiguous even with a saved caret.
      const fromField=(numbered || !document.hasFocus()) && key!=='Enter' && active?.closest('form.inputFields') &&
        state.card && cardOf(active)===state.card;
      if(!active || !fromField && !navigationTarget(active))return;
      cancelFollow();
      if(key==='ArrowUp'||key==='ArrowDown')navigate(key,numbered);
      else if(key==='Enter'){
        if(state.position) openPicker(state.position,state.choiceKind);
        else if(active.matches(stageButton)) active.click();
        else if(state.card?.isConnected) enterCard();
      }
    }
    const logicKeyups=new Set();
    // Studio exposes both the Select2 caption and the bound record key. A clear
    // can paint the placeholder before the reference directive publishes its key.
    const clearedReferences=new WeakMap();
    let pendingDone=null;
    function rememberClear(e) {
      if(state.binding || e.composedPath().includes(host)) return;
      const target=e.composedPath()[0];
      const box=target.closest?.('.select2-reference');
      const input=box?.nextElementSibling;
      if(!input?.matches('input[sn-atf-component-value]') || !/^(?:field_)?values_(?:assignment_group|assigned_to)_\d+$/.test(input.id)) return;
      const card=cardOf(box);
      if(!card) return;
      if(!target.closest('.select2-search-choice-close')) {
        clearedReferences.get(card)?.delete(input.id);return;
      }
      if(!clearedReferences.has(card)) clearedReferences.set(card,new Set());
      clearedReferences.get(card).add(input.id);
    }
    function waitForClears(button,e) {
      const card=cardOf(button), ids=clearedReferences.get(card);
      if(!ids?.size) return;
      e.preventDefault();e.stopImmediatePropagation();
      const request={};pendingDone=request;
      const until=performance.now()+1500;
      function saveWhenReady() {
        if(pendingDone!==request || abort.signal.aborted || !card.isConnected || !enabled(button)) return;
        const inputs=Array.from(card.querySelectorAll('input[sn-atf-component-value]')).filter(input=>ids.has(input.id));
        if(inputs.every(input=>!input.value && !input.getAttribute('sn-atf-component-value'))) {
          pendingDone=null;clearedReferences.delete(card);button.click();
        } else if(performance.now()<until) setTimeout(saveWhenReady,30);
        else {pendingDone=null;focus(button);say(msg('referenceClearPending'));}
      }
      setTimeout(saveWhenReady,0);
    }
    on(window,'pointerdown',e=>{pendingDone=null;rememberClear(e);},true);
    on(window,'mousedown',rememberClear,true);
    on(window,'keydown',e=>{
      pendingDone=null;
      if(['Enter',' '].includes(e.key)) rememberClear(e);
      key(e);
    },true);
    on(window,'keyup',e=>{
      if(logicKeyups.delete(e.code)) {e.preventDefault();e.stopImmediatePropagation();}
    },true);
    on(document,'pointerdown',e=>{
      if(e.composedPath().includes(get('layout'))) return;
      pendingEnter=null;
      if(appearanceDialog.open) return;
      insertionReturn=null;closingForm=null;
      const el=e.composedPath()[0];
      if(deletion?.confirmed && !deletion.dialog.contains(el)) {clearTimeout(deletion.timer);deletion=null;}
      if(stage && !el.closest?.('.stage-container,.select2-drop')) stage=null;
      if(!e.composedPath().includes(host) && !el.closest?.(pickers)) finderHistory.length=0;
      pendingFieldRow=null;
      releaseViewport();cancelFollow();annotationCard=null;
      if(state.picker?.ready) state.picker.searchUntil=0;
      if(!e.composedPath().includes(host)) {
        commands.hidden=true;
        if(!finder.hidden) hideFinder();
      }
    },true);
    on(document,'input',e=>{pendingEnter=null;browsedChoices.delete(e.target);if(e.isTrusted) pendingFieldRow=null;},true);
    on(document,'input',fieldChanged,true);
    on(document,'change',fieldChanged,true);
    function userScroll() {
      releaseViewport();cancelFollow();
      if(state.picker) state.picker.searchUntil=0;
    }
    on(window,'wheel',userScroll,true);
    on(window,'touchmove',userScroll,true);
    on(window,'transitionend',scheduleReveal,true);
    on(document,'focusin',track,true);
    on(document,'focusin',()=>queueMicrotask(updateHint),true);
    // Swallow the complete registration gesture. Legacy pickers handle mousedown
    // and may replace the original target before its click reaches the document.
    for (const event of ['pointerdown','mousedown','pointerup','mouseup']) {
      on(window,event,e=>{
        if (state.binding && e.button===0 && !e.composedPath().includes(host)) {
          e.preventDefault();e.stopImmediatePropagation();
        }
      },true);
    }
    on(window,'click',e=>{
      if(globalThis.flokyBuilding && !e.isTrusted) return;
      if(e.composedPath().includes(host)) return;
      const chosen=e.composedPath().find(n=>n instanceof Element && n.matches(categoryButtons));
      const p=state.picker;
      const raw=e.composedPath()[0];
      if(!state.binding && raw.closest?.(doneCommand.selector)) {
        waitForClears(raw.closest(doneCommand.selector),e);
        if(e.defaultPrevented) return;
      }
      if(raw.closest?.(stepCommands.find(s=>s.id==='cancel').selector)) clearedReferences.delete(cardOf(raw));
      if(deletion && raw.closest?.('#instanceDeleteModal_confirmButton')) {
        const modal=deleteModal(deletion.card);
        if(modal?.confirm.contains(raw)) {
          Object.assign(deletion,modal,{confirmed:true});
          clearTimeout(deletion.timer);
        }
      }
      const stageOpener=raw.closest?.(stageButton);
      if(stageOpener) {
        trackStage(stageOpener,false);
        invalidate();
      }
      const triggerOpener=raw.closest?.(addTrigger);
      if(triggerOpener && !p?.trigger && !state.binding) {
        const scope=triggerOpener.closest('.trigger-section');
        if(scope && !Array.from(scope.querySelectorAll(stepSearch)).some(shown)) {
          state.picker={el:triggerOpener,kind:'add',trigger:true,triggerScope:scope,owner:cardOf(triggerOpener),
            before:new Set(index().all(stepSearch)),cardsBefore:new Set(index().cards)};
          invalidate();
        }
      }
      const property=raw.closest?.('#picker2col_opener_select_action');
      if(property && !state.binding) {
        if(p?.el===property && p.surface && shown(p.surface)) {state.picker=null;return;}
        const picker={kind:'field',property:true,el:property,owner:cardOf(property),before:new Set(index().all('#action-picker-search-input'))};
        state.picker=picker;
        queueMicrotask(()=>{if(state.picker===picker && !picker.ready) {cache=null;focusPicker();}});
        invalidate();return;
      }
      const deleteButton=raw.closest?.(stepCommands.find(s=>s.id==='delete').selector);
      if(deleteButton && !state.binding) {
        const owner=cardOf(deleteButton);
        if(owner && !deleteModal(owner)) awaitDeleteModal(owner);
      }
      if(state.choices && !e.composedPath().includes(host)) closeChoices();
      if(p?.categories && raw.closest?.('#flow_action_btnToggleAction') && !chosen) {
        state.picker=null;clearRow();return;
      }
      if(!state.binding && raw instanceof Element && !e.composedPath().includes(host)) {
        const result=raw.closest('.rm-btn-action,.rm-btn-trigger,#picker2col_wrapper_select_trigger button.button-left[data-index][data-name],.flowlogic-picker-list li,[role="option"],[role="menuitem"],[role="treeitem"]');
        const trigger=p?.trigger ? cardOf(raw) || cardOf(p.el) : state.triggerChoice;
        if(raw.closest('#picker2col_opener_select_trigger')) state.triggerChoice=cardOf(raw);
        else if(result && (p?.surface?.contains(result) || result.closest('.action-picker-component,.trigger-picker-component') || trigger && result.closest(pickers))) {
          const triggerCard=trigger || (p?.el.id==='picker2col_opener_select_trigger' && p.owner);
          if(triggerCard?.isConnected || !p || p.kind==='add') {
            if(!p?.committed || !follow) {
              if(p) p.committed=true;
              expectForm(triggerCard || null,Boolean(triggerCard),p?.kind==='add' ? [...p.cardsBefore] : index().cards,p?.category?.id==='flow_action_newAction' || !!result.closest('.rm-btn-action') && !p?.trigger && !triggerCard && !p?.category);
            }
          }
          if(follow && (p?.trigger || result.closest('#picker2col_wrapper_select_trigger'))) follow.trigger=true;
          state.triggerChoice=null;
        } else if(raw.closest(studioHeader) || raw.closest('[role=button]')?.querySelector(studioHeader) ||
            !raw.closest('a,button,input,select,textarea,[role=button]') && raw.closest('.section-item')?.querySelector(studioHeader)) {
          const owner=cardOf(raw);
          if(owner && !Array.from(owner.querySelectorAll('form.inputFields')).some(shown)) expectForm(owner);
          state.triggerChoice=null;
        } else if(!raw.closest('.action-picker-component,.trigger-picker-component,'+pickers)) state.triggerChoice=null;
      }
      if(chosen && !state.binding && (p?.categories?.includes(chosen) || chosen.closest('.instance-type-new'))) {
        if(p?.closingMenu && chosen===p.category) return;
        if(chosen===p?.category && chosen.id==='flow_action_newFlowLogic' && p.surface && shown(p.surface)) {
          p.returnCategory=chosen.id;invalidate();return;
        }
        const scope=chosen.closest('.instance-type-new') || chosen.parentElement;
        const picker=p?.kind==='add' ? p : {kind:'add',el:scope.querySelector('#flow_action_btnToggleAction') || chosen,owner:state.card,cardsBefore:new Set(index().cards)};
        picker.placement ||= insertionPosition(picker.el);
        captionText.textContent=msg('insertion')+' · '+picker.placement;clearRow();
        state.picker=picker;
        picker.row=scope;picker.category=chosen;picker.categoryScope=null;picker.categories=null;picker.ready=false;picker.surface=null;
        picker.searchInput=null;
        picker.before=new Set(index().all(stepSearch+','+logicList));
        picker.searchUntil=undefined;
        picker.logicSeed='';
        queueMicrotask(()=>{if(state.picker===picker && !picker.ready) {cache=null;focusPicker();}});
        invalidate();return; // Let Studio open its native picker.
      }
      if (!state.binding || e.composedPath().includes(host)) {track(e);return;}
      e.preventDefault();e.stopImmediatePropagation();
      const kind=state.binding;state.binding=null;
      const owner=cardOf(raw);
      const el=kind==='card' ? owner || ancestor(raw,n=>n.matches('article,li,[role=group]') && !n.querySelector(cards+',main,section,form + form')) :
        fieldTarget(raw);
      if (!el || (kind==='field' && (!owner || !enabled(el)))) {
        say(msg('linkFailed'));return;
      }
      manual[kind].add(el);cache=null;
      if(kind==='card') {select(el);focus(el);}
      if(kind==='field') {
        select(owner);mark('field',el);
        if (state.cardKey && el.id) {
          if (!fieldBindings.has(state.cardKey)) fieldBindings.set(state.cardKey,new Set());
          fieldBindings.get(state.cardKey).add(el.id);
        }
      }
      const description=kind==='field' && fieldDescription(el);
      const linkedLabel=description && (description.pill || groupLabel(el)) ? description.title : fieldLabel(el);
      say(msg('linked')+' · '+linkedLabel.slice(0,75),description?.pill && el,
        ' · '+(kind==='card'?msg('moveKeys'):msg('thenKey',prefix,keyMap[kind])));
    },true);
    on(ui,'click',e=>{
      const action=e.target.closest('[data-card-action]');
      if(action) {
        commandCard=state.card;cancelFollow();finderHistory.length=0;
        const id=action.dataset.cardAction;
        if(id==='field' || id==='add') {
          hideFinder();focus(commandCard);
          if(id==='field') findCardFields(commandCard);
          else beginAdd(commandCard);
        } else run(id);
        return;
      }
      const command=e.target.closest('[data-command]');
      if (command) {run(command.dataset.command);return;}
      const button=e.target.closest('button');
      if (button?.id==='off') {stop(true);return;}
      if (button?.id==='guide') {
        diagram.close();
        get('help').hidden=!get('help').hidden;
        get('guide').setAttribute('aria-expanded',String(!get('help').hidden));
      }
      if (e.target.dataset.bind) {commands.hidden=true;state.binding=e.target.dataset.bind;say(msg('chooseLink'));focus(state.card || document.body);}
    });
    const redraw=()=>{cancelAnimationFrame(repaint);repaint=requestAnimationFrame(draw);};
    const rowSize=new ResizeObserver(redraw);
    on(window,'scroll',redraw,true);on(window,'resize',redraw);
    on(window,'pagehide',leaveEditor);on(window,'popstate',invalidate);on(window,'hashchange',invalidate);
    // Some read-only headers are links to "#". Let Studio handle the click,
    // but never let the link replace the editor's #/flow-designer/... route.
    function clickStudioHeader(header) {
      if(!header.closest('a[href]'))return header.click();
      const preventNavigation=event=>event.preventDefault();
      header.addEventListener('click',preventNavigation,{capture:true,once:true});
      try {header.click();}
      finally {header.removeEventListener('click',preventNavigation,true);}
    }
    function findCardFields(origin) {
      const header=state.card.querySelector(studioHeader);
      // Verify has already clicked the header. Reuse the form observer so a
      // quick Enter neither collapses the step nor misses delayed controls.
      if(header && diagram.openingCard===state.card && !editorEntries(state.card).length) {
        expectForm(state.card,false,index().cards,true);
        follow.origin=origin;
        return;
      }
      if(header && state.card.matches(actionCard+', '+logicCard) && !formInputs(state.card).length &&
          !Array.from(state.card.querySelectorAll('form.inputFields')).some(shown)) {
        clickStudioHeader(header);
        if(follow) follow.origin=origin;
      } else beginField(!get('fk-diagram').hidden && diagram.selectedCard===state.card && !state.card.matches(triggerCard));
    }
    function arm() {
      if(appearanceDialog.open) return;
      if(deletion?.dialog && shown(deletion.dialog)) return;
      commandOrigin=deepActive();
      pendingFieldRow=null;finderHistory.length=0;
      cancelFollow();hideFinder();closeChoices();state.binding=null;commands.hidden=false;
      commandCard=state.card;
      for(const spec of stepCommands) commands.querySelector('[data-command='+spec.id+']').hidden=!stepButton(commandCard,spec);
      if (!document.hasFocus() && state.card) focus(state.card);
      say(state.card?(stepTitle(state.card) || msg('currentStep'))+' · '+msg('commandKeys'):msg('stepUnrecognized',keyMap.add));
    }
    function run(kind) {
      clearIdentities(state.picker);hideFinder();commands.hidden=true;state.picker=null;cache=null;
      if(kind==='add') beginAdd();
      else if(kind==='field') beginField();
      else {
        const spec=stepCommands.find(s=>s.id===kind);
        if(spec) runStep(spec);
      }
    }
    async function goToDiagramStep(el,header,signal,openDetails=false) {
      if(!el.isConnected) return false;
      if(!shown(el)) {
        // Open native disclosures and explicitly associated branch toggles only.
        const key=cardKey(el),until=performance.now()+900;
        const path=[];
        for(let p=parent(el);p;p=parent(p)) path.push(p);
        let expanded=false;
        for(const p of path.reverse()) {
          if(p.matches('details:not([open])')) {p.open=true;expanded=true;}
          if(p.id && !shown(p)) {
            const toggle=p.getRootNode().querySelector('[aria-expanded=false][aria-controls~="'+CSS.escape(p.id)+'"]');
            if(toggle && shown(toggle)) {toggle.click();expanded=true;}
          }
        }
        while(expanded && !shown(el) && !signal.aborted && performance.now()<until) {
          await new Promise(resolve=>setTimeout(resolve,30));
          if(!el.isConnected && key) {
            const matches=index().cards.filter(c=>cardKey(c)===key);
            if(matches.length===1) {el=matches[0];header=el.querySelector(studioHeader);}
          }
        }
        if(signal.aborted || !shown(el)) return false;
      }
      cancelFollow();hideFinder();closeChoices();commands.hidden=true;
      clearIdentities(state.picker);state.picker=null;state.binding=null;
      const stage=el.matches(stageButton);
      if(stage) mark('field',el);else select(el);
      releaseViewport();focus(el,null,false);lastCanvasFocus=el;
      const anchor=header && shown(header) ? header : el;
      // Some Studio headers report their state only through the action label.
      // Never toggle an already-open form when replay visits the same step.
      if(openDetails && header && !header.matches(':disabled,[aria-disabled=true],[aria-expanded=true]') &&
         !/^collapse\s+(?:action|flow logic|subflow)\s+\d+\b/i.test(header.getAttribute('aria-label')||'') &&
         !diagramPropertySurfaces(el,header).length) {
        clickStudioHeader(header);cancelFollow();
      }
      if(anchor.isConnected) anchor.scrollIntoView({block:'center',inline:'nearest',
        behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      say(stepTitle(el) || name(el));
      host.dispatchEvent(new Event('floky-diagram-picked'));
      return true;
    }
    function diagramPropertySurfaces(el,header) {
      const surfaces=Array.from(el.querySelectorAll('form,.inputFields,.action-properties,[data-step-properties]'))
        .filter(node=>ancestor(parent(node),n=>n===el || n.matches(cards))===el && shown(node));
      for(const id of (header?.getAttribute('aria-controls') || '').split(/\s+/).filter(Boolean)) {
        const surface=header.getRootNode().getElementById(id);
        if(surface && surface!==el && !surface.contains(el) && shown(surface)) surfaces.push(surface);
      }
      return [...new Set(surfaces)].filter(node=>!surfaces.some(other=>other!==node && other.contains(node)));
    }
    const currentDiagramStep=()=>state.field?.matches(stageButton)?state.field:state.card;
    const diagram=globalThis.flokyFlowDiagram(ui,()=>({
      roots:index().roots, navigable:index().cards, current:currentDiagramStep(), cards, studioHeader, triggerCard, logicCard,
      stageButton, addTrigger, pickers, parent, ancestor, canvasOrder, shown, groupLabel, fieldValue, diagramPropertySurfaces
    }),goToDiagramStep,currentDiagramStep);
    on(document,'input',diagram.input,true);on(document,'change',diagram.input,true);
    on(document,'focusin',diagram.selection,true);
    abort.signal.addEventListener('abort',diagram.close,{once:true});
    globalThis.flokyPanelBridge(ui,abort.signal,deepActive,()=>[state.position,lastCanvasFocus,state.field,state.card].find(el=>el?.isConnected && shown(el)),diagram,()=>diagramPalette,queueInputs,fillAnnotation,duplicateAction,panelNavigate,()=>keyMap.studio);
    session={arm,docked:()=>host.hasAttribute('data-native-panel'),end(){
      clearIdentities(state.picker);
      clearTimeout(deletion?.timer);clearTimeout(annotationTimer);
      abort.abort();clearTimeout(pending);releaseViewport();cancelFollow();cancelAnimationFrame(tabFrame);cancelAnimationFrame(repaint);
      for(const ob of observed.values()) ob.disconnect();
      for(const el of tempFocus) if(el.getAttribute('tabindex')==='-1') el.removeAttribute('tabindex');
      closeChoices();select(null);for(const style of styleNodes.values()) style.remove();host.remove();state.picker=null;
    }};
    const lifetime=new MutationObserver(()=>{
      if(!host.isConnected || !chrome.runtime?.id)stop(false);
    });
    lifetime.observe(document.documentElement,{childList:true});
    abort.signal.addEventListener('abort',()=>lifetime.disconnect(),{once:true});
    const initialFocus=deepActive(),initialCard=cardOf(initialFocus);
    const first=initialCard || index().cards[0];
    if(first) {
      select(first);
      if(initialFocus!==first && (initialCard || initialFocus?.matches(interactive))) {
        lastCanvasFocus=initialFocus;
        if(initialCard && initialFocus.matches(interactive)) mark('field',initialFocus);
      }
      else focus(first);
      say(stepTitle(first) || msg('selectedStep'));
    }
    else if(insertionTargets().length) beginAdd(document.body);
    else arm();
  }
  function leaveEditor() {
    let watched=false;
    try {watched=window!==top && !!top.flowKeysStopWatching;} catch { /* Separate origin. */ }
    stop(!watched && !session?.docked());
  }
  function stop(notify=false) {
    session?.end();session=null;
    if(notify) {
      try {top.flowKeysStopWatching?.();} catch { /* No same-origin Studio shell. */ }
      chrome.runtime?.sendMessage('flow-keys-off').catch(()=>{});
    }
  }
  globalThis.flowKeysController={probe,suspend:()=>stop(false),invoke(toggleSidebar=false){
    if(toggleSidebar && session?.docked()) {stop(true);return false;}
    if(session) session.arm();else start();
    return true;
  }};
  return probe();
})();

