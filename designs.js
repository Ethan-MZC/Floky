// Shared by the Studio frame and Chrome's side panel. Each design has a
// companion for the opposite Studio scheme (Floky starts dark, the rest light).
globalThis.flokyDesigns = (() => {
  const inter='"Floky Inter",system-ui,sans-serif';
  const outfit='"Floky Outfit",'+inter;
  const serif='"Floky Source Serif 4",Georgia,serif';
  const mono='ui-monospace,Consolas,monospace';
  const fonts={
    inter:['Inter',inter],outfitInter:['Outfit + Inter',inter,outfit],
    serifInter:['Source Serif 4 + Inter',inter,serif],
    system:['System Sans','system-ui,sans-serif']
  };
  const defaults={radius:'12px',fieldRadius:'6px',buttonRadius:'6px',pillRadius:'999px',
    headingWeight:500,buttonWeight:500,tracking:'-.025em',mono};
  function palette(colors) {
    return {accent:colors.focusRing,inputBackground:colors.body,inputText:colors.headerText,
      buttonBackground:colors.primary,buttonText:'#171717',...colors};
  }
  const presets=[
    {name:'Supabase',font:'inter',style:defaults,
      light:palette({body:'#ffffff',bodyText:'#171717',header:'#fafafa',headerText:'#171717',secondary:'#707070',
        inputBorder:'#dfdfdf',primary:'#3ecf8e',focusRing:'#087750',pillBackground:'#fafafa',pillText:'#212121'}),
      dark:palette({body:'#1c1c1c',bodyText:'#ededed',header:'#202020',headerText:'#ffffff',secondary:'#b2b2b2',
        inputBorder:'#404040',primary:'#3ecf8e',focusRing:'#3ecf8e',pillBackground:'#292929',pillText:'#ededed'})},
    {name:'Floky',font:'outfitInter',style:{...defaults,radius:'8px',pillRadius:'6px'},
      light:palette({body:'#ffffff',bodyText:'#262626',header:'#f5f5f5',headerText:'#0a0a0a',secondary:'#525252',
        inputBorder:'#d4d4d4',primary:'#00dc82',focusRing:'#007749',pillBackground:'#e6fcf3',pillText:'#00683f'}),
      dark:palette({body:'#0a0a0a',bodyText:'#e5e5e5',header:'#111111',headerText:'#ffffff',secondary:'#a1a1a1',
        inputBorder:'#404040',primary:'#00dc82',focusRing:'#00dc82',pillBackground:'#091f16',pillText:'#00dc82'})},
    {name:'Threads',font:'system',
      style:{...defaults,radius:'16px',fieldRadius:'16px',buttonRadius:'10px',headingWeight:700,buttonWeight:600,tracking:'0',mono:fonts.system[1]},
      light:palette({body:'#ffffff',bodyText:'#000000',header:'#f5f5f5',headerText:'#000000',secondary:'#424242',
        inputBackground:'#fafafa',inputBorder:'#d9d9d9',primary:'#000000',buttonText:'#ffffff',
        accent:'#006bb3',focusRing:'#1877f2',pillBackground:'#f0f0f0',pillText:'#006bb3'}),
      dark:palette({body:'#101010',bodyText:'#f3f3f3',header:'#181818',headerText:'#ffffff',secondary:'#b5b5b5',
        inputBackground:'#1e1e1e',inputBorder:'#383838',primary:'#ffffff',buttonText:'#000000',
        focusRing:'#72bcff',pillBackground:'#262626',pillText:'#85c8ff'})},
    {name:'Anthropic',font:'serifInter',
      style:{...defaults,fieldRadius:'8px',buttonRadius:'10px',tracking:'-.01em',mono:'"Floky JetBrains Mono",'+mono},
      light:palette({body:'#faf9f5',bodyText:'#141413',header:'#f5f4ed',headerText:'#141413',secondary:'#5e5d59',
        inputBackground:'#f5f4ed',inputBorder:'#dedcd1',primary:'#141413',buttonText:'#faf9f5',
        focusRing:'#30302e',pillBackground:'#e8e6dc',pillText:'#30302e'}),
      dark:palette({body:'#141413',bodyText:'#faf9f5',header:'#262624',headerText:'#faf9f5',secondary:'#c2c0b6',
        inputBackground:'#262624',inputBorder:'#3d3d3a',primary:'#faf9f5',buttonText:'#141413',
        focusRing:'#e8e6dc',pillBackground:'#30302e',pillText:'#faf9f5'})},
    {name:'Tailwind CSS',font:'inter',
      style:{...defaults,radius:'8px',fieldRadius:'8px',buttonRadius:'32px',tracking:'-.04em',mono:'"Floky IBM Plex Mono",'+mono},
      light:palette({body:'#ffffff',bodyText:'#364153',header:'#fafafa',headerText:'#030712',secondary:'#4a5565',
        inputBorder:'#d9dadc',primary:'#000000',buttonText:'#ffffff',accent:'#00598a',
        focusRing:'#007bb5',pillBackground:'#e1f4fb',pillText:'#00598a'}),
      dark:palette({body:'#030712',bodyText:'#e5e7eb',header:'#1c202a',headerText:'#ffffff',secondary:'#b5bfce',
        inputBorder:'#364153',primary:'#ffffff',buttonText:'#030712',accent:'#74d4ff',
        focusRing:'#00a6f4',pillBackground:'#082f49',pillText:'#74d4ff'})}
  ];
  function styleFor(name) {return presets.find(p=>p.name===name)?.style;}
  // Keep the live preview independent from the currently saved panel design.
  function decorate(el,name) {
    const style=styleFor(name);
    if(style) el.dataset.design=name;
    else delete el.dataset.design;
    for(const key of Object.keys(defaults)) {
      if(style) el.style.setProperty('--fk-'+key,style[key]);
      else el.style.removeProperty('--fk-'+key);
    }
  }
  // A panel only receives a preset name. Resolve chrome colors locally so
  // editable canvas colors never affect the legibility of Settings.
  function apply(host,name,mode) {
    const preset=presets.find(p=>p.name===name);
    const colors=preset?.[mode];
    decorate(host,name);
    if(preset) {
      const [,font,heading=font]=fonts[preset.font];
      host.style.setProperty('--fk-ui-font',font);
      host.style.setProperty('--fk-heading',heading);
    } else {
      host.style.removeProperty('--fk-ui-font');
      host.style.removeProperty('--fk-heading');
    }
    for(const role of ['body','bodyText','header','headerText','secondary','primary','buttonText','focusRing','inputBackground','inputBorder','pillBackground','pillText']) {
      const property='--fk-'+role;
      if(colors) host.style.setProperty(property,colors[role]);
      else host.style.removeProperty(property);
    }
  }
  return {presets,fonts,apply,decorate,styleFor};
})();
