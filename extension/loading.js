// Both the Studio shadow root and Chrome's sidebar render these same small,
// self-contained marks. Only the SVG primitives allowed by panel-bridge are used.
globalThis.flokyLoading = (() => {
  const ribbon='M4 32 C42 32 50 6 78 18 S122 61 152 39 Q174 24 196 32';
  const path=(d,cls)=>`<path class="${cls}" d="${d}"/>`;
  const dot=(x,y,r,cls)=>`<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
  const shapes={
    ribbon: path(ribbon,'fl-line fl-far')+path(ribbon,'fl-line fl-back')+
      path(ribbon,'fl-line fl-front')+path(ribbon,'fl-line fl-light'),
    branch: [false,true].map(lower=>{
      const y=lower?51:13;
      const d=`M17 32 H46 C66 32 62 ${y} 83 ${y} H117 C138 ${y} 134 32 154 32 H183`;
      return path(d,'fl-track')+path(d,'fl-signal'+(lower?' fl-lower':''))+
        dot(100,y,4.5,'fl-node'+(lower?' fl-lower':''));
    }).join('')+dot(17,32,4,'fl-end')+dot(183,32,4,'fl-end'),
    orbit: dot(32,32,26,'fl-track')+dot(32,32,26,'fl-arc')+dot(32,32,26,'fl-tip')+
      path('M21 48V37L28 30V43Z M21 28V24L28 17V24L43 30H28V34Z','fl-fold')+
      path('M21 24L27 18Q28 17 30 17H47L43 24H28L21 29Z M21 38L28 30H43L39 37H28L21 41Z','fl-logo')
  };
  function icon(style){
    const key=Object.hasOwn(shapes,style)?style:'ribbon';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox',key==='orbit'?'0 0 64 64':'0 0 200 64');
    svg.setAttribute('class','fk-pulse fl-'+key);
    svg.setAttribute('aria-hidden','true');
    svg.innerHTML=shapes[key];
    return svg;
  }
  // Replacing a status's text on success, failure or cancellation also removes
  // its animation. Progress updates keep the original SVG and animation phase.
  function show(el,message){
    const style=el.getRootNode().host?.dataset.loading;
    if(el.firstElementChild?.matches('svg.fk-pulse') && el.lastChild.nodeType===Node.TEXT_NODE)
      el.lastChild.data=message;
    else el.replaceChildren(icon(style),message);
  }
  const css=`
    .fk-pulse {
      --fl-mint:var(--fk-focusRing,var(--diagram-focus,var(--action,#007a62)));
      --fl-aqua:color-mix(in srgb,var(--fl-mint) 44%,#009faf);
      --fl-core:color-mix(in srgb,var(--fl-mint) 70%,#69efba);
      --fl-glow:color-mix(in srgb,var(--fl-mint) 32%,transparent);
      display:inline-block;flex:none;width:auto;height:1.25em;vertical-align:-.32em;
      margin-inline-end:.55em;pointer-events:none;overflow:visible;fill:none;
      stroke:var(--fl-mint);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;
      filter:drop-shadow(0 0 2px var(--fl-glow)) drop-shadow(0 0 6px var(--fl-glow))
    }
    :host(:is([data-scheme=dark],[data-diagram-scheme=dark])) .fk-pulse {
      --fl-mint:var(--fk-focusRing,var(--diagram-focus,var(--action,#00dc82)));
      --fl-aqua:color-mix(in srgb,var(--fl-mint) 34%,#2bcad4);
      --fl-core:color-mix(in srgb,var(--fl-mint) 36%,#d1ffef)
    }
    :host([data-native-panel]) > section .fk-pulse {display:none}
    .fl-ribbon {mask-image:linear-gradient(90deg,transparent,#000 19% 81%,transparent)}
    .fl-far {stroke:var(--fl-aqua);opacity:.55;transform:translateY(19px) scaleY(.42)}
    .fl-back {stroke:var(--fl-aqua);stroke-width:2;transform:translateY(64px) scaleY(-1)}
    .fl-front {stroke-width:3}
    .fl-light {stroke:var(--fl-core);stroke-width:1.7;stroke-dasharray:36 224;stroke-dashoffset:-81}
    .fl-track {opacity:.24;stroke-width:1.7}
    .fl-signal {stroke-width:3;stroke-dasharray:52 196;stroke-dashoffset:-67}
    .fl-signal.fl-lower {stroke:var(--fl-aqua)}
    .fl-node,.fl-end {fill:var(--fl-mint);stroke:none}
    .fl-node.fl-lower {fill:var(--fl-aqua)}
    .fl-arc,.fl-tip {transform-origin:center;stroke-dasharray:58 110}
    .fl-tip {stroke:var(--fl-core);stroke-dasharray:4 164;stroke-dashoffset:-54}
    .fl-logo {stroke:none;fill:var(--fl-mint)}
    .fl-fold {stroke:none;fill:var(--fl-aqua)}
    @media(prefers-reduced-motion:no-preference) {
      .fl-line {animation:fl-wave 4.8s ease-in-out infinite}
      .fl-back {animation-delay:-.65s}
      .fl-far {animation-delay:-2.4s}
      .fl-light {animation:fl-wave 4.8s ease-in-out infinite,fl-slide 2.4s ease-in-out infinite}
      .fl-signal {animation:fl-route 3s ease-in-out infinite}
      .fl-node {animation:fl-visit 3s ease-in-out infinite}
      .fl-lower {animation-delay:-1.5s}
      .fl-arc,.fl-tip {animation:fl-orbit 1.9s linear infinite}
    }
    @keyframes fl-wave {
      0%,100% {d:path("${ribbon}")}
      33% {d:path("M4 32 C44 48 68 4 98 18 S140 58 166 40 Q182 29 196 32")}
      67% {d:path("M4 32 C24 24 45 10 68 25 S105 62 139 33 Q168 14 196 32")}
    }
    @keyframes fl-slide {from{stroke-dashoffset:41}to{stroke-dashoffset:-219}}
    @keyframes fl-route {0%{stroke-dashoffset:54}55%,100%{stroke-dashoffset:-194}}
    @keyframes fl-visit {0%,13%,42%,100%{opacity:.46;r:4px}27%{opacity:1;r:6px}}
    @keyframes fl-orbit {to{transform:rotate(1turn)}}
    @media(forced-colors:active) {
      .fk-pulse {filter:none;--fl-mint:CanvasText;--fl-core:Highlight;--fl-aqua:CanvasText}
    }
  `;
  return {show,icon,css};
})();
