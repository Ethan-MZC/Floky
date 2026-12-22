// Shared review controls. Icons come from this fixed set, never from a saved row or model.
globalThis.flokyMapUI=({element,button,msg})=>{
  const shapes={
    spark:'sparkles',refresh:'refresh-cw',chevron:'chevron-right',down:'chevron-down',
    warning:'triangle-alert',jump:'external-link',play:'play',pause:'pause',prev:'step-back',
    next:'step-forward',replay:'rotate-ccw',start:'zap',end:'circle-stop',ask_for_approval:'clipboard-check',
    send_email:'mail',look_up_record:'search',update_record:'square-pen',create_record:'square-plus',
    log:'scroll-text',fork:'git-fork',action:'layers',tools:'sliders-horizontal'
  };
  const el=(tag,cls,text)=>{const node=element(tag,text);node.className=cls;return node;};
  function icon(key){
    const svg=globalThis.flokyLucide(shapes[key]);
    svg.setAttribute('class','fm-icon fm-i-'+key);
    return svg;
  }
  function label(btn,key,title,text=''){
    btn.title=title;btn.setAttribute('aria-label',title);
    btn.replaceChildren(icon(key));
    if(text)btn.append(el('span','',text));
  }
  function control(cls,key,title,click,text){
    const btn=button('',click);btn.className='fm-button '+cls;
    label(btn,key,title,text);return btn;
  }
  function disclosure(cls,key,title,body){
    const toggle=control(cls,key,title,()=>{
      set(body.hidden);
    });
    function set(open){
      toggle.setAttribute('aria-expanded',String(open));body.hidden=!open;
    }
    set(false);
    return {toggle,set};
  }
  function warning(count){
    const badge=el('span','fm-count');
    badge.append(icon('warning'),String(count));
    badge.title=msg('mapIssues',String(count));badge.setAttribute('aria-label',badge.title);
    return badge;
  }
  // Dots only live on an existing connector. All positions are relative to
  // that connector so a resize or scroll cannot detach the dot from the line.
  function tracker(){
    const dot=el('span','fm-dot');
    dot.setAttribute('aria-hidden','true');
    let motion,arriving;
    function clear(){
      if(motion){motion.onfinish=null;motion.cancel();motion=null;}
      dot.remove();
      arriving?.removeAttribute('data-arriving');
      arriving=null;
    }
    function travel(host,frames,duration,done){
      host.append(dot);
      motion=dot.animate(frames,{duration,easing:'ease-in-out'});
      motion.onfinish=()=>{clear();done?.();};
    }
    function fork(arms,speed){
      const split=arms.find(a=>a.getClientRects().length);
      const selected=split?.querySelector('button[aria-pressed=true]');
      if(!selected)return;
      const left=selected.dataset.arm==='true';
      const x=left?'var(--arm-center)':'100% - var(--arm-center)';
      const near=d=>'calc('+x+(left?' + ':' - ')+d+'px)';
      // Stem, horizontal wire, then the rounded 7px corner into the box.
      travel(split,[
        {offset:0,left:'50%',top:'0px',opacity:0},
        {offset:.16,left:'50%',top:'6.5px',opacity:1},
        {offset:.74,left:near(6.5),top:'6.5px'},
        {offset:.8,left:near(1.9),top:'8.4px'},
        {offset:.86,left:near(0),top:'13px',opacity:1},
        {offset:1,left:near(0),top:'16px',opacity:0}
      ],720/speed);
    }
    function move(source,target,arms,speed){
      clear();
      if(!speed)return;
      if(source?.nextElementSibling!==target)return fork(arms,speed);
      arriving=target;
      target.setAttribute('data-arriving','');
      travel(source,[
        {opacity:0,top:'calc(100% + 3px)'},
        {opacity:1,top:'calc(100% + 7px)'},
        {opacity:1,top:'calc(100% + 16px)'},
        {opacity:0,top:'calc(100% + 21px)'}
      ],420/speed,()=>fork(arms,speed));
    }
    return {move,clear};
  }
  return {icon,label,control,disclosure,warning,el,tracker};
};
