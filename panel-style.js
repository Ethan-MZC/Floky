globalThis.flokyPanelStyle = `:host{all:initial;--fk-ui-font:"Floky UI",system-ui,sans-serif;--blue:#2d72d2;--ink:#1c2127;--line:#c5cbd3;--muted:#f6f7f9;
          position:fixed;right:12px;bottom:12px;z-index:2147483646;color-scheme:light;
          font:14px/1.45 var(--fk-ui-font,system-ui,sans-serif);color:var(--ink)}
        :host([data-scheme=dark]){color-scheme:dark;--ink:#edf1f6;--line:#647182;--muted:#29323d;--blue:#315f9d}
        :host([data-scheme=dark]) :is(section,button,input){background:#202833}
        :host([data-scheme=dark]){--subtle:#bac5d2}
        :host([data-scheme=dark]) #fk-results [aria-selected=true]{background:var(--blue);color:white}
        :host([data-position=dragged]){inset:var(--fk-y) auto auto var(--fk-x);margin:0;translate:calc(0% - var(--fk-x)) calc(0% - var(--fk-y))}
        header{cursor:grab;touch-action:none;user-select:none}header:active{cursor:grabbing}
        :host([data-position^=top]){top:12px;bottom:auto}
        :host([data-position$=left]){left:12px;right:auto}
        header button{display:grid;place-items:center;width:32px;padding:0}
        header button svg{width:19px;height:19px;pointer-events:none;stroke-linejoin:round;stroke-linecap:round}
        #guide[aria-expanded=true]{background:#183c35;color:#beffdd}
        .fk-finder-label,#fk-input-preview{display:none}
        *,*::before,*::after{box-sizing:border-box}
        [hidden]{display:none!important}
        section{width:min(416px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;
          border:1px solid var(--line);border-radius:8px;background:#fff;box-shadow:0 4px 16px #0002}
        header{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 12px;background:#111418;color:white}
        strong{margin-right:auto;font-size:18px;line-height:1.2;font-weight:600}
        header strong{display:inline-flex;align-items:center;gap:8px}
        header strong::before{content:"";width:26px;height:26px;border-radius:7px;background:#081227 url("${chrome.runtime.getURL('icons/floky-48.png')}") center/cover}
        button{font:inherit;font-weight:600;background:#fff;border:1px solid var(--line);border-radius:4px;min-height:30px;
          padding:4px 12px;color:var(--ink);cursor:pointer;transition:background-color .25s cubic-bezier(.4,0,.2,1)}
        button:hover{background:var(--muted)}
        :host header button,:host([data-scheme=dark]) header button{color:#edf5f4;background:transparent;border:0;border-radius:6px;font-size:12px}
        :host header button:hover,:host([data-scheme=dark]) header button:hover{background:#ffffff1a}
        :focus-visible{outline:2px solid var(--blue);outline-offset:2px}
        header :focus-visible{outline-color:#8abbff}
        output{display:block;padding:8px 12px;background:var(--muted);overflow-wrap:anywhere;font-size:13px}
        #key-hint{display:block;padding:7px 12px;border-top:1px solid var(--line);color:var(--subtle,#52606e);font-size:12px}
        #commands,#help,#finder{padding:10px 12px}
        .command-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,116px),1fr));gap:4px}
        .command-grid button{display:flex;align-items:center;justify-content:space-between;gap:5px;min-width:0;text-align:start;
          font-size:13px;font-weight:400;padding:5px 8px;background:transparent;border:1px solid var(--line);border-radius:5px}
        .command-grid button:hover{background:var(--muted);border-color:var(--subtle,#52606e)}
        kbd{display:inline-block;flex:none;padding:0 4px;font:700 12px/17px var(--fk-ui-font);text-align:center;min-width:19px;
          background:var(--muted);color:var(--ink);border:1px solid var(--line);border-radius:4px}
        #help dl{display:grid;grid-template-columns:max-content 1fr;align-items:baseline;gap:5px 10px;margin:0 0 10px}
        #help dd{margin:0;font-size:13px}
        #help small{display:block;border-top:1px solid var(--line);padding-top:8px;margin-bottom:6px}
        #help button{margin:2px;font-size:13px}
        input{width:100%;padding:8px 10px;border:1px solid #777;border-radius:4px;background:#fff;color:var(--ink);font:inherit}
        input:focus{border-color:var(--blue);caret-color:var(--blue);outline:2px solid var(--blue);outline-offset:-2px}
        #card-actions{padding:8px 12px}
        #card-actions summary,.fk-pill-filter{color:var(--subtle,#52606e);font-size:12px;cursor:pointer}
        #card-actions[open] summary{margin-bottom:6px}
        #card-actions[data-card] summary{display:none}
        .fk-pill-filter{display:flex;gap:6px;align-items:center;width:fit-content;margin:0 0 6px}
        .fk-pill-filter input{width:auto;margin:0;accent-color:var(--blue)}
        #fk-results{margin-top:6px;max-height:min(32vh,242px);overflow:auto;overscroll-behavior:contain}
        [role=option]{padding:7px 9px;border-radius:4px;cursor:pointer;overflow-wrap:anywhere}
        #fk-results [role=option]{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
        #fk-results .fk-field-value{max-width:52%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
          background:transparent;color:inherit;border:0;padding:0;margin:0;font-size:12px}
        [role=option]:hover{background:var(--muted)}
        [role=option][aria-selected=true]{background:var(--blue);color:#fff;font-weight:600}
        .fk-field-value{display:inline-block;max-width:100%;margin-block:1px;padding:1px 6px;border:1px solid var(--line);
          border-radius:4px;background:var(--muted);color:var(--ink);font-weight:700;white-space:pre-wrap;overflow-wrap:anywhere;vertical-align:baseline}
        .fk-pill{display:inline-block;width:18px;height:18px;vertical-align:middle;margin-inline-start:6px;fill:currentColor;color:var(--blue);pointer-events:none}
        [aria-selected=true] .fk-pill{color:inherit}
        :host([data-design]){
          --ink:var(--fk-bodyText);--muted:var(--fk-header);--subtle:var(--fk-secondary);--line:var(--fk-inputBorder);--blue:var(--fk-focusRing);
          --fk-hover:color-mix(in srgb,var(--ink) 7%,var(--fk-body));
          --fk-selected:color-mix(in srgb,var(--fk-primary) 11%,var(--fk-body))}
        :host([data-design=Floky][data-scheme=dark]){--line:#262626;--fk-selected:var(--fk-pillBackground);--fk-hover:#171717}
        :host(:is([data-design=Threads],[data-design=Anthropic],[data-design="Tailwind CSS"])){--fk-selected:var(--fk-pillBackground)}
        :host([data-design="Tailwind CSS"][data-scheme=light]){--line:#ededee}
        :host([data-design]) > section{background:var(--fk-body);border-radius:var(--fk-radius);box-shadow:0 8px 24px #00000014}
        :host([data-design=Anthropic]) > section{box-shadow:none}
        :host([data-design]) header{background:var(--fk-header);color:var(--fk-headerText);border-bottom:1px solid var(--line)}
        :host([data-design]) header strong,:host([data-design]) .chat-empty h2,:host([data-design]) .fk-diagram-heading{
          font-family:var(--fk-heading);font-weight:var(--fk-headingWeight);letter-spacing:var(--fk-tracking);color:var(--fk-headerText)}
        :host([data-design]) header button{background:transparent;color:var(--ink)}
        :host([data-design]) header button:hover{background:var(--fk-hover)}
        :host([data-design]) header :is(#guide[aria-expanded=true],#diagram[aria-pressed=true],#fk-chat[aria-pressed=true]){
          color:var(--blue);background:var(--fk-selected)}
        :host([data-design]) header :focus-visible{outline-color:var(--blue)}
        :host([data-design]) :is(.command-grid,#help) button{border-radius:var(--fk-buttonRadius);font-weight:var(--fk-buttonWeight);background:var(--fk-body)}
        :host([data-design=Anthropic]) :is(.command-grid,#help) button:not(:hover){background:var(--fk-pillBackground)}
        :host([data-design]) :is(.command-grid,#help) button:hover{background:var(--fk-hover)}
        :host([data-design]) kbd{font:500 11px/17px var(--fk-mono);border-color:var(--fk-inputBorder)}
        :host([data-design]) #fk-query{border-color:var(--fk-inputBorder);background:var(--fk-inputBackground);color:var(--fk-headerText);border-radius:var(--fk-fieldRadius)}
        :host([data-design="Tailwind CSS"]) #fk-query{border-radius:999px;padding-inline:16px}
        :host([data-design]) #fk-query:focus{border-color:var(--blue)}
        :host([data-design]) #fk-results [role=option][aria-selected=true]{background:var(--fk-selected);color:var(--ink);box-shadow:inset 2px 0 var(--blue)}
        :host([data-design]) output .fk-field-value{background:var(--fk-pillBackground);color:var(--fk-pillText);border-radius:var(--fk-pillRadius);font-weight:500}
        :host([data-design="Tailwind CSS"]) output .fk-field-value{font-family:var(--fk-mono);border-color:transparent}
        @media(prefers-reduced-motion:reduce){button{transition:none}}
        @media(forced-colors:active){[aria-selected=true]{outline:2px solid Highlight;outline-offset:-2px}}`;
