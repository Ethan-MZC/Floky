// Studio owns the artwork. Keep the source and the per-flow cache in the
// editor frame. The sidebar receives only small, locally drawn PNGs.
globalThis.flokyDiagramIcons=()=>{
  const paths={
    servicenow:'M12 2a10 10 0 0 0-6.8 17.33c.55.51 1.18.54 1.91.19a11.8 11.8 0 0 1 9.78 0c.73.35 1.36.32 1.91-.19A10 10 0 0 0 12 2Zm0 5a5.2 5.2 0 1 1 0 10.4A5.2 5.2 0 0 1 12 7Z',
    trigger:'M13.5 2 4 14h7l-.5 8L20 10h-7z',
    action:'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
    subflow:'M3 4h7v6H3zM14 14h7v6h-7zM6.5 10v7H12m-3-3 3 3-3 3M14 4h7v6h-7zM10 7h4',
    stage:'M5 22V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0',
    if:'M2 12h5m0 0 5-5 5 5-5 5-5-5Zm5-5V3h9m-3-3 3 3-3 3m-6 11v4h9m-3-3 3 3-3 3',
    elseif:'M2 7h5l4-4 4 4-4 4-4-4m8 0h7m-3-3 3 3-3 3m-8 1v6m-4 0 4-4 4 4-4 4-4-4Zm8 0h7m-3-3 3 3-3 3',
    else:'M4 4v10a3 3 0 0 0 3 3h13m-5-5 5 5-5 5M4 8h8m4 0h3',
    loop:'M3 10V8a3 3 0 0 1 3-3h13m-4-3 4 3-4 4M21 14v2a3 3 0 0 1-3 3H5m4-4-4 4 4 3',
    parallel:'M12 2v4M4 14V8h16v6M12 6v8M1 17h6v4H1zM9 17h6v4H9zM17 17h6v4h-6z',
    variables:'M3 5h12M3 9h9M3 13h6M18 5v9a4 4 0 0 1-4 4h-4m3-3-3 3 3 3',
    wait:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 7v5l4 2',
    script:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
    logic:'M12 2 2 12l10 10 10-10L12 2Zm-4 10h8m-4-4v8',
    end:'M7 4h10l5 8-5 8H7l-5-8 5-8Zm2 5 6 6m0-6-6 6',
    error:'M12 3 2 21h20L12 3Zm0 6v5m0 3v.5'
  };
  const iconSlots='.sect-image,.sect-icon,.spoke-icon,.spoke-image,.spoke-logo,.spokeIcon,.action-icon,.trigger-icon,.subflow-icon,.flow-logic-icon,.flowlogic-icon,.component-icon,.step-icon,[data-spoke-icon],[data-step-icon]';
  const candidates=iconSlots+',:is(.sect-image-gutter,.sect-main,.instanceOpener,[data-spoke],'+iconSlots+') :is(img,svg,now-icon),img[data-spoke-name]';
  const ignored='form,.inputFields,.icon-shortcuts,.sect-shortcuts,[id^="instancegroup_"],[id*="_icon_"],.if-then-child,.data_pill,.data-pill';
  const sources=new Map();
  const size=96;
  const viewBoxes=new Map();
  let serial=0;

  function fallback(kind,type,label,spoke) {
    if(kind==='logic' || kind==='action' && !spoke) {
      const operation=(type || label).replace(/[\s_-]/g,'');
      if(/^(?:setflowvariables?|setvariables?|플로우변수설정|흐름변수설정)/i.test(operation)) return 'variables';
      if(/^(?:waitfor|waituntil|waitduration|wait$|대기)/i.test(operation)) return 'wait';
      if(/^(?:runscript|script$|스크립트실행)/i.test(operation)) return 'script';
    }
    if(kind!=='action' && kind!=='trigger') return kind;
    if(spoke) return /^(?:service\s*now(?:\s+core)?|sn_core)$/i.test(spoke.trim()) ? 'servicenow' : kind;
    if(kind==='trigger' && /^(?:created(?: or updated)?|updated|deleted|record|incident created|catalog item requested)(?:\s|:|$)/i.test(label)) return 'servicenow';
    // Do not give an unidentified integration the ServiceNow mark.
    if(/^(?:record (?:created|updated|deleted)|request created|service catalog|scheduled|inbound email|(?:look up|create|update|delete|create or update|ask for) (?:.* )?(?:records?|approval)|send (?:email|notification)|log(?: error| message)?|레코드 (?:생성|조회|업데이트|삭제)|승인 요청|알림 보내기|로그)(?:\s|:|$)/i.test(label)) return 'servicenow';
    return kind;
  }

  // Read only the step's own leading artwork, never a child step, toolbar or
  // field picker. Also inspect icons inside Studio's component shadow roots.
  function collect(roots,ownerOf,ancestor) {
    const icons=new Map();
    for(const root of roots) {
      const inside=root.host && ancestor(root.host,n=>n.matches(iconSlots+',now-icon'));
      for(const el of root.querySelectorAll(candidates+(inside?',svg,img':''))) {
        const owner=ownerOf(el);
        if(!owner || icons.has(owner) || ancestor(el,n=>n===owner || n.matches(ignored))!==owner) continue;
        const source=artwork(el);
        if(source) icons.set(owner,source);
      }
    }
    // Some versions paint the icon directly on the gutter instead of a child.
    for(const root of roots) for(const el of root.querySelectorAll('.sect-image-gutter:not(.if-then-child)')) {
      const owner=ownerOf(el);
      if(owner && !icons.has(owner)) {
        const source=artwork(el);
        if(source) icons.set(owner,source);
      }
    }
    return icons;
  }
  function cached(key,load) {
    if(!sources.has(key)) {
      const asset={id:++serial,ready:load().catch(()=>null)};
      sources.set(key,asset);
    }
    return sources.get(key);
  }
  function artwork(el) {
    if(el.localName==='img') {
      const src=el.src || el.currentSrc;
      if(!src || !URL.canParse(src) || !(src.startsWith('data:image/') || new URL(src).origin===location.origin)) return;
      return cached(src,async()=>{await el.decode();return raster(el);});
    }
    if(el.localName==='svg') {
      const use=el.querySelector('use');
      const href=use?.getAttribute('href') || use?.getAttribute('xlink:href');
      if(href && !href.startsWith('#')) {
        const url=staticAsset(href);
        if(!url || !url.pathname.endsWith('.svg')) return;
        return cached(url.href,async()=>{
          const response=await fetch(url,{mode:'same-origin',redirect:'error',cache:'force-cache'});
          if(!response.ok) return null;
          const xml=new DOMParser().parseFromString(await response.text(),'image/svg+xml');
          return vector(xml.getElementById(url.hash.slice(1)) || xml.documentElement);
        });
      }
      const svg=href ? el.getRootNode().getElementById(href.slice(1)) : el;
      if(!svg || !svg.querySelector('path,circle,rect,polygon,polyline,line')) return;
      return cached(svg.outerHTML,async()=>vector(svg));
    }
    const style=getComputedStyle(el);
    const src=/^url\("([^"]+)"\)$/.exec(style.backgroundImage)?.[1];
    const image=src && (src.startsWith('data:image/') ? src : staticAsset(src)?.href);
    if(image) return cached(image,async()=>{
      const img=new Image();img.src=image;await img.decode();return raster(img);
    });
    const before=getComputedStyle(el,'::before');
    const glyph=/^"([\ue000-\uf8ff])"$/.exec(before.content)?.[1];
    if(glyph) return cached(before.fontFamily+glyph,async()=>{
      const font=Math.round(size*.72)+'px '+before.fontFamily;
      await document.fonts.load(font,glyph);
      const ctx=context();ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle='#fff';ctx.fillText(glyph,size/2,size/2);
      return pixels(ctx);
    });
  }
  // Never follow arbitrary URLs from the board. Loaded <img> pixels above
  // need no request. CSS artwork and external SVG symbols must be static files.
  function staticAsset(value) {
    if(!URL.canParse(value,location.href)) return;
    const url=new URL(value,location.href);
    if(url.origin===location.origin && !url.username && !url.password &&
      /^\/(?:images|styles|scripts|assets)\/[\w./-]+\.(?:svg|png|gif|webp|jpe?g|iix)$/i.test(url.pathname)) return url;
  }
  function context() {
    const c=document.createElement('canvas');c.width=c.height=size;
    return c.getContext('2d');
  }
  // Ignore the source's transparent margins. Fit the painted area, including
  // stroke caps, into the same square without changing its aspect ratio.
  function bounds(ctx) {
    const data=ctx.getImageData(0,0,size,size).data;
    let left=size,top=size,right=-1,bottom=-1,weight=0,light=0;
    for(let i=0;i<data.length;i+=4) if(data[i+3]>4) {
      const x=i/4%size,y=Math.floor(i/4/size);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      weight+=data[i+3];light+=data[i+3]*(data[i]*.21+data[i+1]*.72+data[i+2]*.07);
    }
    return weight ? {left,top,w:right-left+1,h:bottom-top+1,dark:light/weight>145} : null;
  }
  function pixels(ctx) {
    const area=bounds(ctx);
    if(!area) return null;
    const {left,top,w,h,dark}=area,scale=(size-2)/Math.max(w,h),out=context();
    out.imageSmoothingQuality='high';
    out.drawImage(ctx.canvas,left,top,w,h,(size-w*scale)/2,(size-h*scale)/2,w*scale,h*scale);
    return {png:out.canvas.toDataURL(),dark};
  }
  // Measure each fallback once and keep it as a vector at every zoom level.
  function viewBox(kind) {
    if(viewBoxes.has(kind)) return viewBoxes.get(kind);
    const ctx=context(),scale=size/32;
    if(!ctx) return '-2 -2 28 28';
    ctx.scale(scale,scale);ctx.translate(4,4);
    const path=new Path2D(paths[kind] || paths.action);
    ctx.lineWidth=1.75;ctx.lineJoin=ctx.lineCap='round';
    if(kind==='servicenow') ctx.fill(path,'evenodd');else ctx.stroke(path);
    const {left,top,w,h}=bounds(ctx);
    const side=Math.max(w,h)+2;
    const box=[(left+(w-side)/2)/scale-4,(top+(h-side)/2)/scale-4,side/scale,side/scale].join(' ');
    viewBoxes.set(kind,box);
    return box;
  }
  function raster(img) {
    const ctx=context(),w=img.naturalWidth,h=img.naturalHeight;
    if(!w || !h || Math.max(w/h,h/w)>3) return null;
    const scale=size/Math.max(w,h);
    ctx.drawImage(img,(size-w*scale)/2,(size-h*scale)/2,w*scale,h*scale);
    return pixels(ctx);
  }
  // Draw geometry only. No Studio markup, SVG links or event attributes are
  // inserted into the extension page.
  function vector(svg) {
    const box=(svg.getAttribute('viewBox') || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
    const [x,y,w,h]=box,scale=(size-8)/Math.max(w,h);
    if(box.length!==4 || !box.every(Number.isFinite) || w<=0 || h<=0) return null;
    const ctx=context();
    ctx.translate((size-w*scale)/2,(size-h*scale)/2);ctx.scale(scale,scale);ctx.translate(-x,-y);
    for(const el of svg.querySelectorAll('path,circle,rect,polygon,polyline,line')) {
      if(el.closest('defs,clipPath,mask')) continue;
      ctx.save();
      const transforms=[];
      for(let node=el;node && node!==svg;node=node.parentElement) {
        if(node.transform?.baseVal) transforms.unshift(...Array.from(node.transform.baseVal));
      }
      for(const {matrix:m} of transforms) ctx.transform(m.a,m.b,m.c,m.d,m.e,m.f);
      const n=a=>Number(el.getAttribute(a));
      const path=new Path2D(el.getAttribute('d') || '');
      if(el.localName==='circle') path.arc(n('cx'),n('cy'),n('r'),0,Math.PI*2);
      if(el.localName==='rect') path.rect(n('x'),n('y'),n('width'),n('height'));
      if(el.localName==='line') {path.moveTo(n('x1'),n('y1'));path.lineTo(n('x2'),n('y2'));}
      if(el.points) {
        for(const {x,y} of Array.from(el.points)) path.lineTo(x,y);
        if(el.localName==='polygon') path.closePath();
      }
      const paint=key=>el.closest('['+key+']')?.getAttribute(key);
      const fill=paint('fill'),stroke=paint('stroke');
      if(fill!=='none') {
        ctx.fillStyle=fill && fill!=='currentColor' ? fill : '#fff';
        ctx.fill(path,paint('fill-rule')==='evenodd'?'evenodd':'nonzero');
      }
      if(stroke && stroke!=='none') {
        ctx.strokeStyle=stroke==='currentColor'?'#fff':stroke;
        ctx.lineWidth=Number(paint('stroke-width')) || 1.5;ctx.lineJoin='round';ctx.lineCap='round';ctx.stroke(path);
      }
      ctx.restore();
    }
    return pixels(ctx);
  }
  function render(kind,asset) {
    const icon=document.createElement('span');
    icon.className='fk-step-icon fk-icon-'+kind;
    icon.setAttribute('aria-hidden','true');
    const mark=kind==='servicenow';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox',viewBox(kind));
    svg.setAttribute('fill',mark?'currentColor':'none');
    svg.setAttribute('stroke',mark?'none':'currentColor');
    svg.setAttribute('stroke-width','1.75');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[kind] || paths.action);svg.append(path);icon.append(svg);
    if(asset) asset.ready.then(result=>{
      if(!result || !icon.isConnected) return;
      icon.flokyPng=result.png;
      icon.classList.add('fk-icon-native',result.dark?'fk-icon-dark':'fk-icon-light');
    });
    return icon;
  }
  return {collect,fallback,render,clear:()=>sources.clear()};
};
