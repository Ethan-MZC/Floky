// Injected before editor.js in the extension's isolated world.
globalThis.flowKeysAppearance = (() => {
  const storageKey = 'appearance';
  const fonts = {
    apple: ['Apple System (SF Pro)', '-apple-system,BlinkMacSystemFont,"SF Pro Text","SF Pro Display","SF Pro","Segoe UI",sans-serif'],
    system: ['System Sans', 'system-ui,sans-serif'],
    arial: ['Arial', 'Arial,Helvetica,sans-serif'],
    verdana: ['Verdana', 'Verdana,Geneva,sans-serif'],
    tahoma: ['Tahoma', 'Tahoma,Verdana,sans-serif'],
    trebuchet: ['Trebuchet MS', '"Trebuchet MS",Arial,sans-serif'],
    georgia: ['Georgia', 'Georgia,"Times New Roman",serif'],
    times: ['Times New Roman', '"Times New Roman",Times,serif'],
    mono: ['System Mono', 'ui-monospace,Consolas,Menlo,monospace'],
    courier: ['Courier New', '"Courier New",Courier,monospace']
  };
  const roles = ['body','primary','header','secondary','accent'];
  const paletteLimit=10;
  const presets = [
    ['Orbital Luminous','apple','#0b0e14','#3b6fd9','#232a36','#f4f7fa','#64d2ff'],
    ['Mars Telemetry','mono','#0f1115','#f26a21','#272b33','#b66a50','#d8dee9'],
    ['Chrome Monolith','system','#08080a','#e2e5e9','#3a3f47','#16181d','#2e5bff'],
    ['Bio-Tech Horizon','verdana','#0d1917','#3ef2b6','#6aa84f','#1b2826','#edf2f0'],
    ['Stratosphere Light','arial','#f8f9fb','#121b2e','#3b6fd9','#dde3ec','#ff5e1a'],
    ['Quantum Lilac','georgia','#0d0c1d','#c7b8ea','#1f1d3a','#e8e9f3','#f25ca2'],
    ['Lunar Regolith','trebuchet','#1c1b1a','#ebe6df','#33302e','#b66a50','#e5a93c'],
    ['Neon Velocity','tahoma','#111318','#2962ff','#f26a21','#222630','#f0f4f8'],
    ['Solar Array','courier','#09111e','#e8c547','#182945','#8c9bb0','#ffffff'],
    ['Stealth Carbon','system','#121214','#f2f2f5','#242429','#787885','#f25ca2']
  ].map(([name,font,body,primary,header,secondary,accent]) => ({name,font,body,primary,header,secondary,accent}));
  const studio = {mode:'studio'};
  const corners = ['top-left','top-right','bottom-left','bottom-right'];
function locationValue(value,fallback) {
    if (corners.includes(value)) return value;
    if (value && typeof value==='object' && [value.x,value.y].every(n=>Number.isFinite(n) && n>=0 && n<=1))
      return {x:value.x,y:value.y};
    return fallback;
  }
  function place(el,value) {
    el.dataset.position=typeof value==='string' ? value : 'dragged';
    if (el.dataset.position==='dragged') {
      el.style.setProperty('--fk-x',value.x*100+'%');
      el.style.setProperty('--fk-y',value.y*100+'%');
    }
  }
  function draggable(el,handle,signal,onDrop,restore) {
    let gesture;
    handle.addEventListener('pointerdown',e=>{
      if(gesture || !e.isPrimary || e.button!==0 || e.target.closest('button')) return;
      const rect=el.getBoundingClientRect();
      gesture={id:e.pointerId,dx:e.clientX-rect.left,dy:e.clientY-rect.top,startX:e.clientX,startY:e.clientY};
      handle.setPointerCapture(e.pointerId);
    },{signal});
    handle.addEventListener('pointermove',e=>{
      if(gesture?.id!==e.pointerId) return;
      if(!gesture.point && Math.hypot(e.clientX-gesture.startX,e.clientY-gesture.startY)<3) return;
      const rect=el.getBoundingClientRect();
      const fraction=(offset,room)=>room>0 ? Math.max(0,Math.min(1,offset/room)) : 0;
      gesture.point={x:fraction(e.clientX-gesture.dx,document.documentElement.clientWidth-rect.width),
        y:fraction(e.clientY-gesture.dy,document.documentElement.clientHeight-rect.height)};
      place(el,gesture.point);
    },{signal});
    handle.addEventListener('pointerup',e=>{
      if(gesture?.id!==e.pointerId) return;
      const point=gesture.point;gesture=null;
      if(point) onDrop(point);
    },{signal});
    handle.addEventListener('lostpointercapture',()=>{
      if(gesture?.point) restore();
      gesture=null;
    },{signal});
  }
  function settings(value) {
    const panel = locationValue(value?.panel,'bottom-right');
    const modal = locationValue(value?.modal,'center');
    const native = {...studio,panel,modal};
    if (!value || value.mode==='studio' || !Object.hasOwn(fonts,value.font)) return native;
    // Previously saved three-color themes used the accent and a light label.
    const colors = {primary:value.accent,secondary:'#d3deea',...value};
    const result = {panel,modal,font:value.font};
    if(typeof value.paletteId==='string') result.paletteId=value.paletteId;
    for (const role of roles) {
      if (typeof colors[role]!=='string' || !/^#[0-9a-f]{6}$/i.test(colors[role])) return native;
      result[role]=colors[role].toLowerCase();
    }
    return result;
  }
  const channels = hex => hex.slice(1).match(/../g).map(pair => parseInt(pair,16));
  function luminance(hex) {
    const [r,g,b] = channels(hex).map(n => n/255).map(n => n<=0.04045 ? n/12.92 : ((n+0.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b;
  }
  function readable(background,preferred) {
    const bg = luminance(background), fg = luminance(preferred);
    if ((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)>=4.5) return preferred;
    return bg>.179 ? '#000000' : '#ffffff';
  }
  function tokens(value) {
    return {...value,scheme:brightness(value.body),font:fonts[value.font][1],text:readable(value.body,'#eef1f4'),
      title:readable(value.header,value.primary),label:readable(value.body,value.secondary),
      muted:readable(value.body,'#a7b4c2'),caption:readable(value.body,value.secondary),
      link:readable(value.body,value.accent)};
  }

// Companion colors for the opposite canvas brightness, in the same role order.
  const companions = {
    'Orbital Luminous':['#f2f6fc','#235397','#e0eaf8','#384b63','#116b91'],
    'Mars Telemetry':['#fcf6f0','#983e10','#f4e3d7','#654536','#a94317'],
    'Chrome Monolith':['#f5f6f8','#293440','#e2e5eb','#3a4759','#294db5'],
    'Bio-Tech Horizon':['#f2f9f5','#13664d','#dceee3','#334e40','#197348'],
    'Stratosphere Light':['#101829','#aac6ff','#233552','#d2dbed','#ff976d'],
    'Quantum Lilac':['#f8f5fd','#60428c','#eae2f5','#574b67','#a1336e'],
    'Lunar Regolith':['#faf6f0','#775134','#ece3d8','#574c41','#865513'],
    'Neon Velocity':['#f6f7fc','#294ab5','#e4e8f7','#3f4559','#9d4412'],
    'Solar Array':['#fbf8ed','#765815','#f0e8ca','#524c37','#806018'],
    'Stealth Carbon':['#f6f5f8','#363340','#e6e4eb','#504b5c','#a33067']
  };
  function variant(p,mode) {
    if (!p.name || brightness(p.body)===mode) return p;
    return {...p,...Object.fromEntries(roles.map((role,i)=>[role,companions[p.name][i]]))};
  }
  function brightness(hex) {return luminance(hex)>.179 ? 'light' : 'dark';}

  function watchMode(change,signal) {
    const media=matchMedia('(prefers-color-scheme: dark)');
    const docs=[document];
    try {
      let frame=window;
      while(frame!==frame.parent) {frame=frame.parent;docs.push(frame.document);}
    } catch { /* Cross-origin frames use their own canvas and browser preference. */ }
    const attrs=['class','style','data-theme','data-color-scheme','data-bs-theme','data-mode'];
    const observer=new MutationObserver(refresh);
    function refresh() {
      observer.disconnect();
      const nodes=new Set();
      for(const doc of docs) {
        for(let el=doc.querySelector('#app-floweditor') || doc.body;el;el=el.parentElement) nodes.add(el);
        nodes.add(doc.documentElement);
        if(doc.head) observer.observe(doc.head,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['media','href','disabled']});
      }
      for(const el of nodes) observer.observe(el,{attributes:true,attributeFilter:attrs,childList:true});
      // Prefer Studio's explicitly selected theme, including a same-origin shell.
      for(const el of nodes) {
        const value=[el.dataset.theme,el.dataset.colorScheme,el.dataset.bsTheme,el.dataset.mode,el.className].join(' ');
        const named=value.match(/(?:^|[\s_-])(dark|light)(?=$|[\s_-])/i);
        if(named) {change(named[1].toLowerCase());return;}
      }
      for(const el of nodes) {
        const style=getComputedStyle(el);
        const scheme=style.colorScheme.replace(/\bonly\b/g,'').trim();
        if(scheme==='dark' || scheme==='light') {change(scheme);return;}
        const rgb=style.backgroundColor.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
        if(rgb && Number(rgb[4] ?? 1)>=.95) {
          change(brightness('#'+rgb.slice(1,4).map(v=>Number(v).toString(16).padStart(2,'0')).join('')));return;
        }
      }
      change(media.matches?'dark':'light');
    }
    for(const doc of docs) doc.addEventListener('load',e=>{if(e.target?.matches?.('link[rel~=stylesheet]')) refresh();},{capture:true,signal});
    media.addEventListener('change',refresh,{signal});
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    refresh();
    return refresh;
  }


  function mount(ui,apply,signal,returnToCanvas) {
    const msg = key => chrome.i18n.getMessage(key);
    const opener = ui.getElementById('appearance');
    const dialog = document.createElement('dialog');
    dialog.id='fk-appearance';dialog.lang=msg('languageTag');
    dialog.setAttribute('aria-labelledby','fk-appearance-title');
    dialog.innerHTML = `
      <style>
#fk-appearance{--shell:#1b2027;--pane:#242a33;--edge:#414a57;--fg:#f2f4f7;--soft:#bec8d4;--brand:#91c9ff;--control:#303844;--hover:#3a4553;--selected:#344353;--on-brand:#132132;--error:#ffb4a9;color-scheme:dark;
  width:min(760px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:0;margin:auto;overflow:auto;
  border:1px solid var(--edge);border-radius:12px;background:var(--pane);color:var(--fg);box-shadow:0 18px 64px #0006;font:14px/1.45 system-ui,sans-serif}
#fk-appearance[data-scheme=light]{color-scheme:light;--shell:#f1f4f8;--pane:#fff;--edge:#aab5c3;--fg:#202b39;--soft:#47566a;--brand:#24599b;--control:#f7f9fc;--hover:#eaf0f7;--selected:#e1edfa;--on-brand:#fff;--error:#932b29}
#fk-edit-mode{margin:0 0 4px;color:var(--soft);font-size:13px}
#fk-appearance[data-position=dragged]{inset:var(--fk-y) auto auto var(--fk-x);margin:0;translate:calc(0% - var(--fk-x)) calc(0% - var(--fk-y))}
#fk-appearance-title{cursor:grab;touch-action:none;user-select:none}#fk-appearance-title:active{cursor:grabbing}
#fk-appearance::backdrop{background:#10151b66}
#fk-appearance[data-position^=top]{margin-top:12px}
#fk-appearance[data-position^=bottom]{margin-bottom:12px}
#fk-appearance[data-position$=left]{margin-left:12px}
#fk-appearance[data-position$=right]{margin-right:12px}
#fk-appearance form{display:grid;grid-template-columns:168px minmax(0,1fr);margin:0}
.fk-side{background:var(--shell);border-right:1px solid var(--edge);padding:20px 10px}
.fk-side h2{font-size:18px;line-height:1.4;margin:0 8px 18px}
.fk-side nav{display:grid;gap:5px}
#fk-appearance button,#fk-appearance select,#fk-appearance input{color:var(--fg);background:var(--control);border:1px solid var(--edge);font:inherit;border-radius:5px}
#fk-appearance button:hover{background:var(--hover)}
#fk-appearance :focus-visible{outline:2px solid var(--brand);outline-offset:2px}
#fk-appearance .fk-side button{background:transparent;border:0;text-align:start;display:flex;gap:9px;align-items:center;padding:8px 10px}
#fk-appearance .fk-side button[aria-current=page]{background:var(--selected);box-shadow:inset 3px 0 var(--brand)}
.fk-pane{min-width:0;padding:20px 22px}
.fk-pane h3{font-size:21px;font-weight:600;margin:0 0 12px}
.fk-gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.fk-palette{display:flex;align-items:stretch;min-width:0}
.fk-palette .fk-tile{flex:1;min-width:0;overflow-wrap:anywhere}
.fk-tools{display:flex;align-items:center;gap:2px}
.fk-tools button{padding:3px;min-width:25px}
@media(hover:hover){.fk-palette:not(:hover):not(:focus-within) .fk-tools{opacity:0}}
#fk-add-palette{font-weight:700}
#fk-color-editor{margin-top:12px}
#fk-appearance .fk-tile{border-radius:6px;text-align:left;padding:7px 9px;position:relative;font-size:13px}
#fk-appearance .fk-tile[aria-pressed=true]{border-color:var(--brand);background:var(--selected)}
#fk-appearance .fk-tile[aria-pressed=true]::after{content:'✓';position:absolute;right:6px;top:5px;color:var(--brand)}
#fk-appearance .fk-tile{padding-right:20px}
#fk-appearance .fk-native{grid-column:1/-1}
.fk-strip{display:flex;height:5px;margin-top:5px;border-radius:3px;overflow:hidden}
.fk-strip i{flex:1}
.fk-field{display:grid;gap:5px;margin:12px 0 0}
#fk-appearance select{padding:6px;width:100%}
.fk-colors{width:100%;border-spacing:4px;font-size:13px}
.fk-colors th{text-align:start;font-weight:500}.fk-colors td{width:14%}.fk-colors td:last-child{width:26%}
#fk-appearance .fk-colors input:invalid{border-color:var(--error)}
#fk-appearance .fk-colors input{padding:5px;width:100%;min-width:0}
.fk-swatch{display:inline-block;width:13px;height:13px;margin-inline-end:6px;vertical-align:-1px;border:1px solid #87929c;border-radius:3px}
.fk-sample{margin-top:14px;border:1px solid #637182;border-radius:5px;overflow:hidden;background:var(--surface);color:var(--text);font-family:var(--type)}
.fk-sample-title{padding:7px 10px;background:var(--header);color:var(--title);border-bottom:2px solid var(--accent);box-shadow:inset 3px 0 var(--primary);font-weight:600}
.fk-sample-body{padding:9px 10px}.fk-sample-body span{color:var(--label)}.fk-sample-row{padding:5px 10px;border-top:2px dashed var(--accent);color:var(--link)}
.fk-actions{grid-column:1/-1;display:flex;gap:7px;justify-content:flex-end;padding:10px 16px;background:var(--shell);border-top:1px solid var(--edge)}
.fk-actions button:first-child{margin-inline-end:auto}
#fk-appearance button[type=submit]{background:var(--brand);color:var(--on-brand)}
#fk-appearance [role=alert]:not(:empty){grid-column:1/-1;color:var(--error);padding:8px 16px}
@media(max-width:560px){#fk-appearance form{display:block}.fk-side{border-right:0;border-bottom:1px solid var(--edge);padding:10px}.fk-side h2{margin:0 4px 8px}.fk-side nav{display:flex;flex-wrap:wrap}.fk-pane{padding:14px}.fk-tile{overflow-wrap:anywhere}}
      </style>
      <form><div class="fk-side"><h2 id="fk-appearance-title" title="${msg('dragWindow')}">${msg('settings')}</h2>
        <nav aria-labelledby="fk-appearance-title"><button type="button" data-view="look"><span aria-hidden="true">◈</span>${msg('appearance')}</button>
        <button type="button" data-view="position"><span aria-hidden="true">⊞</span>${msg('positionSettings')}</button></nav></div>
        <div class="fk-pane"><p id="fk-edit-mode"></p>
          <div data-page="look"><h3>${msg('appearance')}</h3><div class="fk-gallery" role="group" aria-label="${msg('appearancePreset')}"></div>
          <div id="fk-color-editor" hidden><label class="fk-field">${msg('paletteName')}<input id="fk-palette-name" maxlength="60"></label>
          <table class="fk-colors"><thead><tr><th scope="col">${msg('appearanceColors')}</th><th>R</th><th>G</th><th>B</th><th>HEX</th></tr></thead><tbody></tbody></table></div>
          <label class="fk-field">${msg('appearanceFont')}<select id="fk-font"></select></label></div>
          <div data-page="position"><h3>${msg('positionSettings')}</h3><label class="fk-field">${msg('panelPosition')}<select id="fk-panel-position"></select></label>
          <label class="fk-field">${msg('dialogPosition')}<select id="fk-modal-position"></select></label></div>
          <div class="fk-sample" aria-label="${msg('appearancePreview')}" role="group"><div class="fk-sample-title">5 &nbsp; Ask For Approval</div>
          <div class="fk-sample-body"><span>Approval Reason</span> &nbsp; · &nbsp; Manager approval</div><div class="fk-sample-row">+ &nbsp; Add an Action</div></div></div>
        <div class="fk-actions"><button type="button" id="fk-default">${msg('appearanceReset')}</button>
          <button type="button" id="fk-cancel">${msg('cancel')}</button><button type="submit">${msg('appearanceSave')}</button></div>
        <div role="alert"></div>
      </form>`;
    ui.append(dialog);
    const form = dialog.querySelector('form'), font = form.querySelector('#fk-font');
    const sample = form.querySelector('.fk-sample'), alert = form.querySelector('[role=alert]');
    const gallery=form.querySelector('.fk-gallery');
    const editor=form.querySelector('#fk-color-editor'), paletteName=form.querySelector('#fk-palette-name');
    let library, initialLibrary, libraryRevision, buttons=[];
    function paletteColors(p) {return p.id ? p : variant(p,editMode);}
    function selectPalette(p,edit=false) {
      editor.hidden=!edit;
      paletteName.value=p.name || '';
      fill({...paletteColors(p),paletteId:p.id,panel:draft.panel,modal:draft.modal});
      if(edit) paletteName.focus();
    }
    function createPalette(base) {
      if(library.custom.length>=paletteLimit) return;
      let n=1;
      while(library.custom.some(p=>p.name===msg('customPalette')+' '+n)) n++;
      const p={id:crypto.randomUUID(),name:msg('customPalette')+' '+n,font:base.font};
      for(const role of roles) p[role]=base[role];
      library.custom.push(p);buildGallery();selectPalette(p,true);
    }
    function icon(symbol,label,click) {
      const b=document.createElement('button');b.type='button';b.textContent=symbol;b.title=label;b.setAttribute('aria-label',label);b.onclick=click;
      return b;
    }
    function buildGallery() {
      gallery.replaceChildren();
      buttons=[studio,...presets.filter(p=>!library.hidden.includes(p.name)),...library.custom].map(makeTile);
      const addButton=icon('+',msg('addPalette'),()=>createPalette(draft.mode==='studio'?variant(presets[0],editMode):draft));
      addButton.id='fk-add-palette';addButton.textContent='+ '+msg('customPalette')+' ('+library.custom.length+'/'+paletteLimit+')';
      addButton.disabled=library.custom.length>=paletteLimit;gallery.append(addButton);
    }
    function makeTile(p) {
      const button=document.createElement('button');
      button.type='button';button.className='fk-tile';button.textContent=p.name || msg('appearanceStudio');
      const tile=document.createElement('div');tile.className='fk-palette';tile.append(button);gallery.append(tile);
      if (p===studio) tile.classList.add('fk-native');
      else {
        const strip=document.createElement('span');strip.className='fk-strip';strip.setAttribute('aria-hidden','true');
        const colors=paletteColors(p);
        for (const role of roles) {const chip=document.createElement('i');chip.style.backgroundColor=colors[role];strip.append(chip);}
        button.append(strip);
        const tools=document.createElement('span');tools.className='fk-tools';
        const gear=icon('⚙',msg(p.id?'editPalette':'copyPalette')+' · '+p.name,()=>{
          if(p.id) selectPalette(p,true);
          else createPalette(button.getAttribute('aria-pressed')==='true'?draft:paletteColors(p));
        });
        gear.disabled=!p.id && library.custom.length>=paletteLimit;
        const remove=icon('×',msg('removePalette')+' · '+p.name,()=>{
          const selected=p.id ? draft.paletteId===p.id : button.getAttribute('aria-pressed')==='true';
          if(p.id) library.custom=library.custom.filter(item=>item.id!==p.id);
          else library.hidden.push(p.name);
          buildGallery();
          if(selected) selectPalette(studio);else fill(draft);
          gallery.querySelector('button').focus();
        });
        tools.append(gear,remove);tile.append(tools);
      }
      button.onclick=()=>selectPalette(p);
      return {p,button};
    }
    const panel=form.querySelector('#fk-panel-position'),modal=form.querySelector('#fk-modal-position');
    for(const select of [panel,modal]) {
      for(const id of (select===modal ? ['center',...corners] : corners))
        select.add(new Option(msg(id.replace('-','')),id));
      const custom=new Option(msg('draggedPosition'),'dragged');custom.disabled=true;select.add(custom);
      select.onchange=()=>{draft[select===modal?'modal':'panel']=select.value;};
    }
    let view='look';
    function showView(next) {
      view=next;
      for(const page of form.querySelectorAll('[data-page]')) page.hidden=page.dataset.page!==next;
      for(const button of form.querySelectorAll('[data-view]')) {
        if(button.dataset.view===next) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      }
      sample.hidden=draft.mode==='studio' || next==='position';
    }
    for(const button of form.querySelectorAll('[data-view]')) button.onclick=()=>showView(button.dataset.view);
    for (const [id,[name]] of Object.entries(fonts)) font.add(new Option(name,id));
    const rows = roles.map(role => {
      const label = msg('appearance'+role[0].toUpperCase()+role.slice(1));
      const row = form.querySelector('tbody').insertRow();
      const heading = document.createElement('th');heading.scope='row';
      const swatch = document.createElement('span');swatch.className='fk-swatch';
      heading.append(swatch,label);row.append(heading);
      const inputs = ['R','G','B'].map(channel => {
        const input = document.createElement('input');
        input.type='number';input.required=true;input.min='0';input.max='255';input.step='1';
        input.setAttribute('aria-label',label+' '+channel);
        row.insertCell().append(input);return input;
      });
      const hex=document.createElement('input');
      hex.type='text';hex.required=true;hex.pattern='#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})';
      hex.placeholder='#RRGGBB';hex.spellcheck=false;hex.setAttribute('aria-label',label+' HEX');
      row.insertCell().append(hex);
      return {role,inputs,hex,swatch};
    });
    let editMode, draft, saving=false;
    function render(edited=false) {
      const t=tokens(draft);
      for (const [key,val] of Object.entries({surface:t.body,primary:t.primary,header:t.header,accent:t.accent,type:t.font,text:t.text,label:t.label,title:t.title,link:t.link}))
        sample.style.setProperty('--'+key,val);
      for (const {role,swatch} of rows) swatch.style.backgroundColor=draft[role];
      for (const {p,button} of buttons) {
        const selected=draft.paletteId ? p.id===draft.paletteId : !p.id && roles.every(role=>paletteColors(p)[role]===draft[role]);
        button.setAttribute('aria-pressed',String(selected));
        if(edited && selected && p.id) {
          p.font=draft.font;
          button.querySelectorAll('.fk-strip i').forEach((chip,i)=>{
            const role=roles[i];p[role]=draft[role];chip.style.backgroundColor=p[role];
          });
        }
      }
    }
    function fill(value) {
      draft=settings(value);
      const native=draft.mode==='studio';
      font.closest('label').hidden=native;
      form.querySelector('.fk-colors').hidden=native;
      panel.value=typeof draft.panel==='string'?draft.panel:'dragged';modal.value=typeof draft.modal==='string'?draft.modal:'dragged';showView(view);
      for (const {inputs,hex} of rows) for (const input of [...inputs,hex]) input.disabled=native;
      if (native) {for(const {p,button} of buttons) button.setAttribute('aria-pressed',String(p===studio));return;}
      font.value=draft.font;
      for (const {role,inputs,hex} of rows) {
        hex.value=draft[role];
        channels(draft[role]).forEach((n,i)=>{inputs[i].value=n;});
      }
      render();
    }
    const keys={light:'appearanceLight',dark:'appearanceDark',position:'appearancePosition',panel:'panelPosition',modal:'modalPosition',library:'paletteLibrary'};
    const stored={}, revisions=new Map();
    let activeMode;
    function saved(mode) {
      const legacy=settings(stored[storageKey]);
      const positions=stored[keys.position] || legacy;
      let value=stored[keys[mode]];
      if(value?.paletteId) {
        const custom=stored[keys.library]?.custom?.find(p=>p.id===value.paletteId);
        value=custom ? {...custom,paletteId:custom.id} : {...value,paletteId:undefined};
      }
      if (!value && legacy.mode!=='studio') {
        const preset=presets.find(p=>roles.every(role=>p[role]===legacy[role]));
        if(preset) value={...variant(preset,mode),font:legacy.font};
        else if(brightness(legacy.body)===mode) value=legacy;
      }
      if (!value) {
        const otherMode=mode==='dark' ? 'light' : 'dark';
        const other=stored[keys[otherMode]];
        const paired=other && presets.find(p=>{
          const colors=variant(p,otherMode);
          return roles.every(role=>colors[role]===other[role]);
        });
        if(paired) value={...variant(paired,mode),font:other.font};
      }
      return settings({...value,panel:stored[keys.panel] ?? positions.panel,modal:stored[keys.modal] ?? positions.modal});
    }
    function applyCurrent() {
      const pref=saved(activeMode);
      apply(pref.mode==='studio' ? null : tokens(pref),activeMode);
      place(ui.host,pref.panel);place(dialog,pref.modal);
      dialog.dataset.scheme=activeMode;
    }
    const refreshMode=watchMode(mode=>{
      if(mode!==activeMode) {activeMode=mode;applyCurrent();}
    },signal);
    const names=[storageKey,...Object.values(keys)];
    function changed(changes,area) {
      if(area!=='local') return;
      const changedKeys=names.filter(k=>Object.hasOwn(changes,k));
      for(const key of changedKeys) {
        revisions.set(key,(revisions.get(key) || 0)+1);
        stored[key]=changes[key].newValue;
      }
      if(changedKeys.length) applyCurrent();
    }
    chrome.storage.onChanged.addListener(changed);
    signal.addEventListener('abort',()=>chrome.storage.onChanged.removeListener(changed),{once:true});
    opener.disabled=true;
    chrome.storage.local.get(names).then(data=>{
      if(signal.aborted) return;
      for(const key of names) if(!revisions.has(key)) stored[key]=data[key];
      applyCurrent();
    }).catch(()=>{}).finally(()=>{opener.disabled=false;});
    let initial;
    opener.onclick=()=>{
      refreshMode();
      editMode=activeMode;initial=saved(editMode);
      form.querySelector('#fk-edit-mode').textContent=msg(editMode==='light'?'lightAppearance':'darkAppearance');
      const savedLibrary=stored[keys.library];
      libraryRevision=savedLibrary?.revision ?? null;
      library={custom:(Array.isArray(savedLibrary?.custom)?savedLibrary.custom:[]).filter(p=>p?.id && typeof p.name==='string' && settings(p).mode!=='studio').slice(0,paletteLimit).map(p=>({...p})),
        hidden:presets.map(p=>p.name).filter(name=>savedLibrary?.hidden?.includes(name))};
      initialLibrary=JSON.stringify(library);
      buildGallery();editor.hidden=true;
      fill(initial);showView('look');alert.textContent='';dialog.showModal();form.querySelector('[data-view=look]').focus();
    };


    paletteName.onchange=()=>{
      const p=library.custom.find(item=>item.id===draft.paletteId);
      if(!p) return;
      p.name=paletteName.value.trim() || p.name;paletteName.value=p.name;
      const {button}=buttons.find(tile=>tile.p===p);
      button.firstChild.textContent=p.name;
      const tools=button.nextElementSibling.children;
      for(const [i,key] of ['editPalette','removePalette'].entries()) {
        tools[i].title=msg(key)+' · '+p.name;tools[i].setAttribute('aria-label',tools[i].title);
      }
    };
    font.onchange=()=>{draft.font=font.value;render(true);};
    for (const {role,inputs,hex} of rows) {
      for (const input of inputs) input.oninput=()=>{
        if (inputs.every(i=>i.validity.valid)) {
          hex.value=draft[role]='#'+inputs.map(i=>i.valueAsNumber.toString(16).padStart(2,'0')).join('');
          render(true);
        } else for (const {button} of buttons) button.setAttribute('aria-pressed','false');
      };
      hex.oninput=()=>{
        if(!hex.validity.valid) {
          for(const {button} of buttons) button.setAttribute('aria-pressed','false');
          return;
        }
        const digits=hex.value.replace('#','').toLowerCase();
        draft[role]='#'+(digits.length===3 ? [...digits].map(d=>d+d).join('') : digits);
        channels(draft[role]).forEach((n,i)=>{inputs[i].value=n;});
        render(true);
      };
      hex.onblur=()=>{if(hex.validity.valid) hex.value=draft[role];};
    }
    async function persist(value) {
      const before=new Map(revisions);
      if(value[keys.library]) {
        const result=await chrome.runtime.sendMessage({type:'save-palette-library',previousRevision:libraryRevision,value});
        if(result!=='saved') throw new Error(result==='conflict'?'paletteConflict':'appearanceSaveFailed');
      } else await chrome.storage.local.set(value);
      if(signal.aborted) return;
      for(const [key,entry] of Object.entries(value)) {
        if(revisions.get(key)===before.get(key)) stored[key]=entry;
      }
      applyCurrent();
    }
    function attachDrag(el,handle,key,select) {
      draggable(el,handle,signal,async point=>{
        try {
          await persist({[keys[key]]:point});
          if(dialog.open && draft) {initial[key]=point;draft[key]=point;select.value='dragged';}
        } catch {
          applyCurrent();
          (dialog.open ? alert : ui.querySelector('output')).textContent=msg('appearanceSaveFailed');
        }
      },applyCurrent);
    }
    attachDrag(ui.host,ui.querySelector('header'),'panel',panel);
    attachDrag(dialog,form.querySelector('#fk-appearance-title'),'modal',modal);
    async function commit(value,afterClose) {
      if(saving) return;
      saving=true;form.inert=true;
      try {
        await persist(value);
        if(!signal.aborted) {dialog.close();afterClose?.();}
      }
      catch(error) {alert.textContent=msg(error.message==='paletteConflict'?'paletteConflict':'appearanceSaveFailed');}
      finally {form.inert=false;saving=false;}
    }
    // Explicit defaults in both slots also override legacy and paired palettes.
    form.querySelector('#fk-default').onclick=()=>{
      const value={[keys.light]:studio,[keys.dark]:studio};
      const savedLibrary=stored[keys.library];
      if(savedLibrary?.hidden?.length) {
        value[keys.library]={...savedLibrary,hidden:[],revision:crypto.randomUUID()};
      }
      return commit(value,returnToCanvas);
    };
    form.querySelector('#fk-cancel').onclick=()=>dialog.close();
    dialog.addEventListener('cancel',e=>{if(saving) e.preventDefault();});
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    dialog.addEventListener('keyup',e=>e.stopPropagation());
    form.addEventListener('invalid',e=>{if(e.target.closest('.fk-colors')) {showView('look');editor.hidden=false;}},true);
    form.onsubmit=async e=>{
      e.preventDefault();if(saving) return;
      const {panel,modal,...theme}=settings(draft);
      const {panel:oldPanel,modal:oldModal,...oldTheme}=initial;
      const value={};
      if(JSON.stringify(library)!==initialLibrary) value[keys.library]={...library,revision:crypto.randomUUID()};
      if(JSON.stringify(theme)!==JSON.stringify(oldTheme)) value[keys[editMode]]=theme;
      if(JSON.stringify(panel)!==JSON.stringify(oldPanel)) value[keys.panel]=panel;
      if(JSON.stringify(modal)!==JSON.stringify(oldModal)) value[keys.modal]=modal;
      if(Object.keys(value).length) await commit(value,returnToCanvas);
      else {dialog.close();returnToCanvas();}
    };
    return dialog;
  }
  return {mount};
})();
