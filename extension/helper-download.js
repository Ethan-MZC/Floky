// Platform detection stays in the extension. Only a user click opens a release asset.
globalThis.flokyHelperDownload=(()=>{
  const targets=new Map([
    ['win/x86-64',['Windows x64','Windows-x64','Install.cmd']],
    ['mac/arm64',['Mac · Apple Silicon','Mac-Apple-Silicon','Install.command']],
    ['mac/x86-64',['Mac · Intel','Mac-Intel','Install.command']]
  ]);
  function create(msg){
    const row=document.createElement('div'),select=document.createElement('select');
    const link=document.createElement('a'),hint=document.createElement('span');
    row.className='helper-download';
    select.setAttribute('aria-label',msg('helperPlatform'));
    select.add(new Option(msg('helperPlatform'),''));
    for(const [key,[label]] of targets)select.add(new Option(label,key));
    link.textContent=msg('helperDownload');
    link.target='_blank';link.rel='noopener noreferrer';
    row.append(select,link,hint);
    let revision=0;
    async function update(){
      const turn=++revision,target=targets.get(select.value);
      link.hidden=true;link.removeAttribute('href');link.removeAttribute('download');
      hint.textContent=msg('helperManual');
      if(!target)return;
      const [,label,installer]=target;
      const file='Floky-Helper-'+label+'.zip';
      const manifest=chrome.runtime.getManifest();
      // A checkout can use locally built ZIPs before a release exists.
      if(!manifest.update_url){
        const local=chrome.runtime.getURL('dist/'+file);
        try{
          const res=await fetch(local+'.sha256',{cache:'no-store'});
          if(res.ok && (await res.text()).trim().endsWith('  '+file)){
            if(turn!==revision)return;
            link.href=local;link.download=file;
          }
        }catch{ /* Distribution ZIPs contain only extension resources. */ }
      }
      if(turn!==revision)return;
      if(!link.hasAttribute('href')){
        link.href='https://github.com/Ethan-MZC/Floky/releases/download/v'+manifest.version+'/'+file;
      }
      link.hidden=false;
      hint.textContent=msg('helperRun',installer);
    }
    select.onchange=update;
    link.hidden=true;
    hint.textContent=msg('helperManual');
    (async()=>{
      const info=await chrome.runtime.getPlatformInfo();
      const key=info.os+'/'+info.arch;
      if(!revision && targets.has(key)){
        select.value=key;
        await update();
      }
    })().catch(()=>{}); // Unknown platforms and older runtimes keep the manual chooser.
    return row;
  }
  return create;
})();
