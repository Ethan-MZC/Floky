// One reader per editor connection. Only expose data already rendered in the local diagram.
globalThis.flokyFlowReader=()=>{
  const session=crypto.randomUUID();
  let previous='',revision=0;
  function read(graph,name,selectionVersion) {
    const cards=Array.from(graph.querySelectorAll('.fk-graph button.fk-node:not(.fk-substep)'));
    const text=(el,selector)=>el.querySelector(selector)?.textContent || '';
    const steps=cards.map((card,index)=>{
      const unit=card.closest('.fk-unit');
      const parent=unit?.parentElement.closest('.fk-unit')?.querySelector(':scope > .fk-card-box > button.fk-node');
      const lane=card.closest('.fk-lane');
      return {
        ref:card.id,order:index+1,parent:parent?.id || null,
        number:text(card,'.fk-step-number'),title:text(card,'.fk-node-title'),
        kind:text(card,'.fk-node-kind'),branch:lane?.getAttribute('aria-label') || '',
        annotation:text(card,'.fk-node-annotation'),
        notes:Array.from(card.querySelectorAll('.fk-node-note'),n=>n.textContent)
      };
    });
    const selected=cards.find(card=>card.getAttribute('aria-current')==='step')?.id || null;
    const notice=text(graph,'.fk-diagram-notice');
    const trigger=steps.find(step=>step.kind==='Trigger')?.title || '';
    const signature=JSON.stringify([name,steps,selected,notice,selectionVersion]);
    if(signature!==previous) {previous=signature;revision++;}
    return {session,revision,name,steps,selected,notice,trigger};
  }
  return {read,invalidate(){previous='';}};
};

// The common selected-step request needs only a path. Keep free-form notes
// and unrelated branches local, even when the caller requests the old value.
globalThis.flokyFlowSelection=({session,revision,name,steps,selected},{annotation=false}={})=>{
  const compact=({ref,number,title,kind,branch})=>({ref,number,title,kind,branch});
  const byRef=new Map(steps.map(s=>[s.ref,s]));
  const current=byRef.get(selected);
  const step=current ? compact(current) : null;
  const ancestors=[];
  if(current) {
    if(annotation) step.annotation=current.annotation;
    byRef.delete(current.ref);
    for(let parent=byRef.get(current.parent);parent;parent=byRef.get(parent.parent)) {
      ancestors.push(compact(parent));
      byRef.delete(parent.ref);
    }
    ancestors.reverse();
  }
  return {session,revision,name,step,ancestors};
};

// This allowlist is the entire data boundary for the read-only native host.
globalThis.flokyMcpView=(context,scope)=>{
  const view=globalThis.flokyFlowSelection(context);
  if(scope==='outline') view.steps=context.steps.map(({ref,order,parent,number,title,kind,branch})=>
    ({ref,order,parent,number,title,kind,branch}));
  return view;
};

// Parse only explicit, selected-step requests. Numbers inside a note are literal.
globalThis.flokyAnnotationText=question=>{
  const command=question.match(/^(?:(?:주석|annotation)\s*[:：]|\/note(?:\s+|$))\s*([\s\S]*)$/i);
  if(command) return command[1].trim();
  const spoken=question.match(/^선택한\s*단계에\s*['"‘“](.+)['"’”]\s*(?:이?라고\s*)?주석(?:을)?\s*달아\s*줘[.!]?$/)
    || question.match(/^annotate (?:the )?selected step (?:with )?["“](.+)["”][.!]?$/i);
  return spoken ? spoken[1].trim() : null;
};

globalThis.flokyStepLabel=step=>[step.number && '#'+step.number,step.title].filter(Boolean).join(' · ');
globalThis.flokyFlowAnswer=(question,context,msg)=>{
  const {name,steps,selected,trigger,notice}=context;
  const label=globalThis.flokyStepLabel;
  function describe(step) {
    const parent=step.parent && steps.find(s=>s.ref===step.parent);
    return [label(step),[step.kind,parent && label(parent),step.branch].filter(Boolean).join(' · '),
      step.annotation,...step.notes].filter(Boolean).join('\n');
  }
  const named=/^#\s*\d+$/.test(question) ? [] : steps.filter(s=>s.title.toLowerCase()===question.toLowerCase());
  const number=question.match(/(?:#\s*|\bstep\s+|^\s*)(\d+)\b|(\d+)\s*번/i);
  if(question===msg('chatSelection') || !named.length && !number && /selected|current step|선택|현재 단계/i.test(question)) {
    const step=selected && steps.find(s=>s.ref===selected);
    return step ? describe(step) : msg('chatNoSelection');
  }
  if(question===msg('chatSummary') || !named.length && !number && /요약|summary|summari[sz]e|overview/i.test(question)) {
    if(!steps.length) return msg('diagramEmpty');
    const counts=new Map();
    for(const {kind} of steps) if(kind) counts.set(kind,(counts.get(kind)||0)+1);
    return [name,[...counts].map(([type,n])=>type+' '+n).join(' · '),
      trigger && 'Trigger · '+trigger,notice].filter(Boolean).join('\n');
  }
  const matches=named.length ? named : number ? steps.filter(s=>s.number===(number[1] || number[2])) : [];
  if(matches.length===1) return describe(matches[0]);
  if(matches.length>1) return [msg('chatAmbiguous'),...matches.map(s=>[label(s),s.branch].filter(Boolean).join(' · '))].join('\n');
  return msg(number?'chatMissingStep':'chatSupported');
};
