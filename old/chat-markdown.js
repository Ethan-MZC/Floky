// Only message bodies use this renderer. Parse locally and build a small, fixed
// set of DOM elements. Never insert HTML, remote images or arbitrary attributes.
globalThis.flokyRenderMarkdown=(()=>{
  const tags=new Set('h1 h2 h3 h4 h5 h6 p blockquote ul ol li strong em s a table thead tbody tr th td'.split(' '));
  const msg=key=>chrome.i18n.getMessage(key);
  const add=(parent,tag,text)=>{
    const el=document.createElement(tag);
    if(text) el.textContent=text;
    parent.append(el);
    return el;
  };
  function webLink(href) {
    if(!/^https?:\/\//i.test(href) || !URL.canParse(href)) return false;
    const url=new URL(href);
    return !url.username && !url.password;
  }
  let parser;
  function codeBlock(parent,token) {
    const block=add(parent,'figure');
    const bar=add(block,'figcaption');
    add(bar,'span',token.info.trim().split(/\s+/,1)[0]);
    const copy=add(bar,'button',msg('chatCopyCode'));
    copy.type='button';
    copy.setAttribute('aria-live','polite');
    const code=add(add(block,'pre'),'code',token.content);
    let reset;
    copy.onclick=async()=>{
      try {
        await navigator.clipboard.writeText(code.textContent);
        copy.textContent=msg('chatCopied');
      } catch {copy.textContent=msg('chatCopyFailed');}
      clearTimeout(reset);
      reset=setTimeout(()=>{copy.textContent=msg('chatCopyCode');},2000);
    };
  }
  function render(parent,tokens) {
    const stack=[];
    for(const token of tokens) {
      if(token.hidden) continue; // Tight list paragraphs have implicit wrappers.
      const {type,tag,content,nesting}=token;
      if(nesting) {
        if(!tags.has(tag)) continue;
        if(nesting<0) {parent=stack.pop();continue;}
        stack.push(parent);
        if(tag==='table') {
          parent=add(parent,'div');
          parent.className='chat-table';
        }
        parent=add(parent,tag);
        if(tag==='a') {
          const href=token.attrGet('href');
          if(webLink(href)) {
            parent.href=href;
            parent.target='_blank';
            parent.rel='noopener noreferrer';
            parent.title=href;
          }
        } else if(tag==='ol' && token.attrGet('start')!==null) {
          parent.start=Number(token.attrGet('start'));
        } else if(tag==='th' || tag==='td') {
          const align=/^text-align:(left|center|right)$/.exec(token.attrGet('style'));
          if(align) parent.style.textAlign=align[1];
        }
      } else if(type==='inline') render(parent,token.children);
      else if(type==='code_inline') add(parent,'code',content);
      else if(type==='fence' || type==='code_block') codeBlock(parent,token);
      else if(type==='hardbreak' || type==='softbreak') add(parent,'br');
      else if(type==='hr') add(parent,'hr');
      else if(content) parent.append(content); // Text and image alt text only.
    }
  }
  return (body,text)=>{
    try {
      if(!parser) {
        parser=globalThis.markdownit({html:false});
        parser.validateLink=webLink;
      }
      const next=document.createDocumentFragment();
      render(next,parser.parse(text,{}));
      // Preserve finished blocks (including their scroll positions) as new
      // tokens arrive. Later lines can still change a paragraph into a table.
      let old=body.firstChild;
      while(old && old.isEqualNode(next.firstChild)) {
        next.firstChild.remove();
        old=old.nextSibling;
      }
      while(old) {const node=old;old=node.nextSibling;node.remove();}
      body.append(next);
      body.classList.add('chat-markdown');
    } catch {
      body.classList.remove('chat-markdown');
      body.textContent=text;
    }
  };
})();
