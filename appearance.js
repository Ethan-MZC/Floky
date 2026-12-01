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
  const presets = [
    ['Midnight Blue','apple','#1c2127','#253345','#8abbff'],
    ['Graphite Mint','system','#202625','#253b34','#85dfbc'],
    ['Deep Teal','verdana','#122a30','#19424a','#87dce4'],
    ['Indigo Mist','tahoma','#232335','#34334e','#c3b6ff'],
    ['Amber Terminal','mono','#26231d','#393124','#ffd386'],
    ['Paper Blue','arial','#f7f9fc','#e2ebf7','#245a9b'],
    ['Sage Linen','trebuchet','#f3f6f0','#dfeadb','#346442'],
    ['Warm Ivory','georgia','#fcf7ec','#f0e3cc','#80532a'],
    ['Rose Paper','times','#fbf5f5','#efdee2','#883f58'],
    ['Silver Slate','courier','#f0f2f4','#dce2e7','#405b70']
  ].map(([name,font,body,header,accent]) => ({name,font,body,header,accent}));
  const roles = ['body','header','accent'];
  const studio = {mode:'studio'};
  function settings(value) {
    if (!value || value.mode==='studio' || !Object.hasOwn(fonts,value.font)) return studio;
    const result = {font:value.font};
    for (const role of roles) {
      if (typeof value[role] === 'string' && /^#[0-9a-f]{6}$/i.test(value[role])) result[role] = value[role].toLowerCase();
      else return studio;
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
    return {...value,font:fonts[value.font][1],text:readable(value.body,'#eef1f4'),
      title:readable(value.header,'#eef1f4'),label:readable(value.body,'#d3deea'),
      muted:readable(value.body,'#a7b4c2'),caption:readable(value.body,'#c7d5e4'),
      link:readable(value.body,value.accent)};
  }

  function mount(ui,apply,signal) {
    const msg = key => chrome.i18n.getMessage(key);
    const opener = ui.getElementById('appearance');
    const dialog = document.createElement('dialog');
    dialog.id='fk-appearance';dialog.lang=msg('languageTag');
    dialog.setAttribute('aria-labelledby','fk-appearance-title');
    dialog.innerHTML = `
      <style>
        #fk-appearance{margin:auto;width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 32px);overflow:auto;
          border:1px solid #abb3bf;border-radius:8px;padding:20px;background:#fff;color:#1c2127;font:14px/1.45 system-ui,sans-serif}
        #fk-appearance::backdrop{background:rgb(17 20 24 / 48%)}
        #fk-appearance h2{font-size:19px;margin:0 0 14px}
        #fk-appearance select{display:block;width:100%;font:inherit;color:inherit;background:white;border:1px solid #84909b;border-radius:4px;padding:5px}
        .fk-choices{display:grid;grid-template-columns:1fr 1fr;gap:10px}
        .fk-colors{width:100%;border-spacing:4px;margin:12px 0;font-size:13px}
        .fk-colors th{text-align:start;font-weight:600}.fk-colors td{width:18%}
        .fk-colors input{padding:4px;width:100%;min-width:0}
        .fk-swatch{display:inline-block;width:14px;height:14px;margin-inline-end:6px;vertical-align:-2px;border:1px solid #888;border-radius:3px}
        .fk-sample{border-radius:4px;overflow:hidden;background:var(--surface);color:var(--text);font-family:var(--type)}
        .fk-sample-title{padding:8px 12px;background:var(--header);color:var(--title);border-bottom:2px solid var(--accent);font-weight:600}
        .fk-sample-body{padding:12px}.fk-sample-row{padding:6px 12px;border-top:2px dashed var(--accent);color:var(--link)}
        .fk-actions{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-top:16px}
        .fk-actions button:first-child{margin-inline-end:auto}.fk-actions button[type=submit]{background:#215db0;color:#fff}
      </style>
      <form><h2 id="fk-appearance-title">${msg('appearance')}</h2>
        <div class="fk-choices"><label>${msg('appearancePreset')}<select id="fk-preset"></select></label>
          <label>${msg('appearanceFont')}<select id="fk-font"></select></label></div>
        <table class="fk-colors"><thead><tr><th scope="col">${msg('appearanceColors')}</th><th>R</th><th>G</th><th>B</th></tr></thead><tbody></tbody></table>
        <div class="fk-sample" aria-label="${msg('appearancePreview')}" role="group"><div class="fk-sample-title">5 &nbsp; Ask For Approval</div>
          <div class="fk-sample-body">Approval Reason &nbsp; · &nbsp; Manager approval</div>
          <div class="fk-sample-row">+ &nbsp; Add an Action</div></div>
        <div class="fk-actions"><button type="button" id="fk-default">${msg('appearanceReset')}</button>
          <button type="button" id="fk-cancel">${msg('cancel')}</button><button type="submit">${msg('appearanceSave')}</button></div>
        <div role="alert"></div>
      </form>`;
    ui.append(dialog);
    const form = dialog.querySelector('form'), preset = form.querySelector('#fk-preset'), font = form.querySelector('#fk-font');
    const sample = form.querySelector('.fk-sample'), alert = form.querySelector('[role=alert]');
    preset.add(new Option(msg('appearanceStudio'),'studio'));
    const custom = new Option(msg('appearanceCustom'),'');
    custom.disabled=true;preset.add(custom);
    for (const p of presets) preset.add(new Option(p.name,p.name));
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
      return {role,inputs,swatch};
    });
    let current = studio, draft, revision=0, saving=false;
    function render() {
      const t=tokens(draft);
      for (const [key,val] of Object.entries({surface:t.body,header:t.header,accent:t.accent,type:t.font,text:t.text,title:t.title,link:t.link}))
        sample.style.setProperty('--'+key,val);
      for (const {role,swatch} of rows) swatch.style.backgroundColor=draft[role];
      preset.value=presets.find(p=>p.font===draft.font && roles.every(role=>p[role]===draft[role]))?.name || '';
    }
    function fill(value) {
      draft=settings(value);
      const native=draft.mode==='studio';
      font.closest('label').hidden=native;
      form.querySelector('.fk-colors').hidden=native;
      sample.hidden=native;
      for (const {inputs} of rows) for (const input of inputs) input.disabled=native;
      if (native) {preset.value='studio';return;}
      font.value=draft.font;
      for (const {role,inputs} of rows) channels(draft[role]).forEach((n,i)=>{inputs[i].value=n;});
      render();
    }
    function update(value) {current=settings(value);apply(current.mode==='studio' ? null : tokens(current));}
    function changed(changes,area) {
      if (area==='local' && Object.hasOwn(changes,storageKey)) {revision++;update(changes[storageKey].newValue);}
    }
    chrome.storage.onChanged.addListener(changed);
    signal.addEventListener('abort',()=>chrome.storage.onChanged.removeListener(changed),{once:true});
    opener.disabled=true;
    chrome.storage.local.get(storageKey).then(data=>{
      if (!revision && !signal.aborted) update(data[storageKey]);
    }).catch(()=>{}).finally(()=>{opener.disabled=false;});
    opener.onclick=()=>{fill(current);alert.textContent='';dialog.showModal();preset.focus();};
    preset.onchange=()=>{fill(presets.find(p=>p.name===preset.value) || studio);};
    font.onchange=()=>{draft.font=font.value;render();};
    for (const {role,inputs} of rows) for (const input of inputs) input.oninput=()=>{
      if (inputs.every(i=>i.validity.valid)) {
        draft[role]='#'+inputs.map(i=>i.valueAsNumber.toString(16).padStart(2,'0')).join('');
        render();
      } else preset.value='';
    };
    form.querySelector('#fk-default').onclick=()=>fill(studio);
    form.querySelector('#fk-cancel').onclick=()=>dialog.close();
    dialog.addEventListener('cancel',e=>{if(saving) e.preventDefault();});
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    dialog.addEventListener('keyup',e=>e.stopPropagation());
    form.onsubmit=async e=>{
      e.preventDefault();if(saving) return;
      const value=settings(draft);
      saving=true;form.inert=true;
      try {await chrome.storage.local.set({[storageKey]:value});if(!signal.aborted){update(value);dialog.close();}}
      catch {alert.textContent=msg('appearanceSaveFailed');}
      finally {form.inert=false;saving=false;}
    };
    return dialog;
  }
  return {mount};
})();
