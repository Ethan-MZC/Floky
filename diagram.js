// Read the mounted Studio canvas, including collapsed descendants, without opening any forms.
globalThis.flokyFlowDiagram=(ui,canvas,goTo,currentStep)=>{
  const button=ui.getElementById('diagram'),view=ui.getElementById('fk-diagram');
  const msg=key=>chrome.i18n.getMessage(key);
  const clean=value=>(value || '').replace(/\s+/g,' ').trim();
  const kindNames={action:'Action',trigger:'Trigger',stage:'Stage',subflow:'Subflow'};
  let signature='',frame=0,openingFrame=0,selected=null;
  const annotationFields=':is(input,textarea):is([aria-label*="annotation text field" i],[aria-label*="주석 텍스트"])';
  const conditionFields='[id="condition_name"],[data-condition-summary],.condition-summary,.condition-row,[data-condition-row]';
  const displayedAnnotations=new Map();
  const keys=new WeakMap();
  let serial=0,targets=new Map(),highlight=null,followRevision=0,jump=null,detailTarget=null,detailWasVisible=false;
  const notice=document.createElement('div');notice.className='fk-diagram-notice';notice.setAttribute('role','status');
  function highlightBoard(el) {
    if(highlight===el) return;
    highlight?.removeAttribute('data-floky-diagram-selected');highlight=el;
    el?.setAttribute('data-floky-diagram-selected','');
  }

  function properties(surfaces,el,ownerOf,{shown,groupLabel,fieldValue}) {
    const rows=[],seen=new Set();
    for(const surface of surfaces) {
      const local=el.contains(surface);
      const controls=surface.querySelectorAll('input,select,textarea,[contenteditable=true],[contenteditable=plaintext-only],.select2-container,.data-pill,.data_pill,.form-control-static,[data-property-value],[id^="picker2col_opener_select_"]');
      for(const control of controls) {
        if(!shown(control) || local && ownerOf(control)!==el ||
            control.matches('input:is([type=password],[type=file],[type=hidden],[type=button],[type=reset],[type=image],[type=submit]),.select2-focusser,.select2-offscreen') ||
            control.parentElement?.closest('.select2-container,.select2-drop,[contenteditable=true],.data-pill,.data_pill') ||
            control.closest('.condition-row,[data-condition-row]') || control.id==='condition_name') continue;
        if(control.type==='radio' && !control.checked) continue;
        const pill=control.matches('.data-pill,.data_pill'),group=control.closest('.form-group,.colrow,fieldset,[role=group]');
        const pickerType=control.id.match(/^picker2col_opener_select_(action|trigger|subflow)$/i)?.[1];
        const labelledBy=(control.getAttribute('aria-labelledby') || '').split(/\s+/)
          .map(id=>control.getRootNode().getElementById(id)?.textContent).filter(Boolean).join(' ');
        const label=groupLabel(control) || clean(labelledBy || control.getAttribute('aria-label') ||
          control.querySelector('.select2-focusser[aria-label]')?.getAttribute('aria-label') || pickerType || control.name || group?.querySelector('label')?.textContent);
        if(!label) continue;
        let value;
        if(control.type==='checkbox') value=String(control.checked);
        else if(control.type==='radio') value=control.value;
        else if(control.matches('.select2-container')) value=Array.from(control.querySelectorAll('.select2-chosen,.select2-search-choice > div')).map(n=>clean(n.textContent)).join(', ');
        else if(pickerType || pill || control.matches('.form-control-static,[data-property-value]')) value=clean(control.textContent);
        else value=fieldValue(control);
        const key=JSON.stringify([label,value]);
        if(seen.has(key)) continue;
        const meta=!!pickerType || /^(?:annotations?|annotation text field|주석|action|trigger|subflow)$/i.test(label);
        seen.add(key);rows.push({label,value:value || '—',pill,meta});
      }
    }
    return rows;
  }

  function read() {
    const context=canvas();
    const {roots,navigable,current,cards,studioHeader,triggerCard,logicCard,stageButton,addTrigger,
      pickers,parent,ancestor,canvasOrder,diagramPropertySurfaces}=context;
    const editors=roots.flatMap(root=>Array.from(root.querySelectorAll('#app-floweditor')));
    const editor=ancestor(current,el=>editors.includes(el)) || editors.find(el=>el.getClientRects().length);
    const items=new Set(navigable);
    for(const root of roots) for(const el of root.querySelectorAll(cards+','+stageButton)) items.add(el);
    const candidates=[...items].filter(el=>
      (!editor || ancestor(el,n=>n===editor)) &&
      !ancestor(el,n=>n.matches(pickers+',form,.instance-type-new') && !(editor && n.matches('[role=tree]') && ancestor(n,a=>a===editor))) &&
      !el.matches('.stage-container.isEmpty button') &&
      !(el.matches(triggerCard) && el.querySelector(addTrigger) && !el.querySelector(studioHeader))
    ).sort(canvasOrder);
    const all=new Set(candidates),ownerOf=el=>ancestor(el,n=>all.has(n));
    const headers=new Map(),conditions=new Map(),annotations=new Map();
    // Studio keeps a step's annotation in a text control even on a read-only board.
    for(const root of roots) {
      for(const header of root.querySelectorAll(studioHeader)) {
        const owner=ownerOf(header);
        if(owner && !headers.has(owner)) headers.set(owner,header);
      }
      for(const field of root.querySelectorAll(annotationFields)) {
        const owner=ownerOf(field),value=field.value.trim();
        if(owner && value) annotations.set(owner,value);
      }
      for(const field of root.querySelectorAll(conditionFields)) {
        const owner=ownerOf(field);
        if(!owner) continue;
        if(!conditions.has(owner)) conditions.set(owner,[]);
        conditions.get(owner).push(field);
      }
    }
    const models=new Map(),byId=new Map(),forest=[],errors=[];
    const depths=new Map(),loopHeaders=new Map();
    targets=new Map();
    let number=0;
    for(const el of candidates) {
      const stage=el.matches(stageButton);
      const header=headers.get(el);
      let label=clean(header?.textContent) || clean(header?.getAttribute('aria-label')) ||
        clean(stage ? el.textContent : '') || clean(el.getAttribute('aria-label'));
      if(!label) label=clean(Array.from(el.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join(' '));
      if(!label && !el.querySelector(cards)) label=clean(el.querySelector('.section-item,.sect-main,h2,h3')?.textContent);
      if(!label && el.querySelector(cards)) continue; // A wrapper around another step.
      if(stage && (!label || /^(?:add (?:a )?stage|stage 추가|단계 추가)$/i.test(label))) continue;
      label=label.replace(/^(?:expand|collapse)\s+(?:action|flow logic|subflow)\s+\d+\s*-\s*(?:[^-]+\s+-\s+)?/i,'').replace(/^\d+[.)]\s*/,'');
      // Studio renders most numbered steps as sibling rows. Its connector gutter
      // carries the logical depth even inside a shared Do Until container.
      const gutter=el.matches('.componentInstance') ? el.querySelector('.sect-image-gutter[data-depth]:not(.if-then-child)') : null;
      const position=(stage || el.matches('.componentInstance')) && el.closest('.actionContainer')?.getAttribute('data-position-depth');
      const depth=gutter?.getAttribute('data-depth') || (position && /^componentInstance_\d+_(\d+)$/.exec(position)?.[1]);
      depths.set(el,Number(depth || el.getAttribute('aria-level')));
      const studioType=gutter?.getAttribute('data-flow-logic-type');
      const type=clean(el.getAttribute('data-logic-type') || label).replace(/[_-]/g,' ');
      let kind='action';
      if(stage) kind='stage';
      else if(el.matches(triggerCard) || header?.id==='flow_trigger_expand_form') kind='trigger';
      else if(el.matches('.instance-type-subflow') || /^\s*(?:expand|collapse) subflow/i.test(header?.getAttribute('aria-label') || '')) kind='subflow';
      else if(el.matches('.sandwich-bottom')) kind='logic';
      else if(studioType==='END' || /^(?:end\s*flow|플로우 종료|흐름 종료)$/i.test(type) && (!el.matches('.instance-type-action') || el.hasAttribute('data-logic-type'))) kind='end';
      else if(el.matches('.instance-type-action')) kind='action';
      else if(studioType==='ELSEIF' || /^(?:else if|elseif|아니면 만약)(?:\b|\s|:|$)/i.test(type)) kind='elseif';
      else if(studioType==='ELSE' || /^(?:else|그 외|그렇지 않으면)(?:\b|\s|:|$)/i.test(type)) kind='else';
      else if(studioType==='IF' || /^(?:if|만약)(?:\b|\s|:|$)/i.test(type)) kind='if';
      else if(studioType==='DOUNTIL' || /^(?:for each|do the following until|while|각각에 대해)(?:\b|\s|:|$)/i.test(type)) kind='loop';
      else if(/^(?:do the following in parallel|parallel|병렬)(?:\b|\s|:|$)/i.test(type)) kind='parallel';
      else if(el.matches(logicCard)) kind='logic';
      const notes=[];
      if(['if','elseif','loop','logic'].includes(kind)) {
        for(const field of conditions.get(el) || []) {
          let text;
          if(field.matches('.condition-row,[data-condition-row]')) {
            const parts=[];
            for(const control of field.querySelectorAll('.select2-chosen,select,input:not([type]),input[type=text],input[type=number],.data-pill,.data_pill,[contenteditable=true]')) {
              if(control.matches('.select2-focusser,.select2-offscreen') || control.closest('.select2-drop')) continue;
              const value=clean(control.matches('select') ? control.selectedOptions[0]?.label : control.value ?? control.textContent);
              if(value && parts.at(-1)!==value) parts.push(value);
            }
            text=parts.join(' ');
          } else text=clean(field.value || field.getAttribute('data-condition-summary') || field.textContent);
          if(text && !notes.includes(text)) notes.push(text);
        }
      }
      if(!keys.has(el)) keys.set(el,'fk-step-'+(++serial));
      const id=keys.get(el);
      const key=el.dataset.stepId || el.dataset.actionInstanceId || header?.id || el.id;
      const root=el.getRootNode();
      const opener=header || Array.from(el.querySelectorAll('summary,[aria-controls][aria-expanded]')).find(control=>{
        if(ownerOf(control)!==el || control.closest('form')) return false;
        const region=control.matches('summary')?control.parentElement:root.getElementById(control.getAttribute('aria-controls'));
        return region && (region.matches('form,.inputFields,.action-properties,[data-step-properties]') ||
          region.querySelector('form.inputFields,.action-properties,[data-step-properties]'));
      });
      targets.set(id,{el,header,opener,key,root});
      let hasDetails=detailTarget && (detailTarget.el===el ||
        key && !detailTarget.el.isConnected && key===detailTarget.key && detailTarget.root===el.getRootNode());
      const surfaces=hasDetails || !opener ? diagramPropertySurfaces(el,opener) : [];
      if(hasDetails) {
        if(detailWasVisible && !surfaces.length && opener?.getAttribute('aria-expanded')==='false') {
          hasDetails=false;detailTarget=null;
        } else {
          detailTarget=targets.get(id);
          if(surfaces.length) detailWasVisible=true;
        }
      }
      let stepNumber=null;
      if(!stage && kind!=='trigger') {
        const count=Array.from(el.querySelectorAll('.sect-count,.order')).find(n=>ownerOf(n)===el && /^\s*\d+[.)]?\s*$/.test(n.textContent));
        const spoken=header?.getAttribute('aria-label')?.match(/^(?:expand|collapse)\s+(?:action|flow logic|subflow)\s+(\d+)\b/i);
        number=Number(spoken?.[1] || count?.textContent.match(/\d+/)?.[0]) || number+1;
        stepNumber=number;
      }
      const node={id,kind,label:label || 'Step',number:stepNumber,
        notes,children:[],canOpen:!!opener || !!surfaces.length,
        details:hasDetails ? properties(surfaces,el,ownerOf,context) : null};
      models.set(el,node);
      if(el.matches('.sandwich-top') && el.id) loopHeaders.set(el.id,el);
      for(const id of [el.dataset.stepId,el.dataset.actionInstanceId,el.id]) if(id) byId.set(id,el);
    }
    const levels=new Map(),wrapperOwners=new Map();
    for(const [el,node] of models) {
      const track=ancestor(el,n=>n.matches('.error-handler-section,.errorHandlerContainer,[data-error-handler]'))?errors:forest;
      if(!levels.has(track)) levels.set(track,new Map());
      const hierarchy=levels.get(track),level=depths.get(el);
      for(const depth of hierarchy.keys()) if(depth>=level) hierarchy.delete(depth);
      const explicit=byId.get(el.dataset.parentStepId || el.dataset.parentActionInstanceId);
      // Studio also wraps a step and its child container as siblings.
      const loopHeader=el.matches('.sandwich-bottom') && loopHeaders.get(el.id);
      let owner=loopHeader || explicit || hierarchy.get(level-1);
      if(!owner) {
        const container=ancestor(parent(el),n=>models.has(n) || n.matches('.instance-component-stage-container'));
        if(models.has(container)) owner=container;
        else if(container) {
          if(!wrapperOwners.has(container)) {
            const siblings=Array.from(container.children).filter(child=>models.has(child) && !child.matches(stageButton));
            wrapperOwners.set(container,siblings.length===1 ? siblings[0] : null);
          }
          owner=wrapperOwners.get(container);
        }
      }
      if(level>0 && node.kind!=='stage' && !loopHeader) hierarchy.set(level,el);
      if(owner && owner!==el && canvasOrder(owner,el)<0 && models.get(owner).kind!=='stage') models.get(owner).children.push(node);
      else track.push(node);
    }
    if(detailTarget && !models.has(detailTarget.el)) detailTarget=null;
    return {forest,errors,annotations};
  }

  function block(className,text) {
    const el=document.createElement('div');el.className=className;
    if(text) el.textContent=text;
    return el;
  }
  function fieldList(rows) {
    const fields=document.createElement('dl');fields.className='fk-fields';
    for(const row of rows) {
      const name=document.createElement('dt'),value=document.createElement('dd');
      name.textContent=row.label;value.textContent=row.value;
      if(row.pill) value.className='fk-reference';
      fields.append(name,value);
    }
    return fields;
  }
  function card(node) {
    const el=document.createElement('button');el.type='button';el.id=node.id;
    el.className='fk-node fk-'+node.kind;
    const type=document.createElement('span');type.className='fk-node-kind';
    type.textContent=node.kind==='end' && !/^end flow$/i.test(node.label) ? 'End Flow' : kindNames[node.kind] || 'Flow Logic';
    const title=document.createElement('span');title.className='fk-node-title';title.textContent=node.label;
    el.append(type,title);
    if(node.number) {
      const number=document.createElement('span');number.className='fk-step-number';number.textContent=String(node.number);
      el.prepend(number);
    }
    if(!node.details) for(const note of node.notes) el.append(block('fk-node-note',note));
    const box=block('fk-card-box');box.append(el);
    if(node.canOpen) {
      const open=document.createElement('button');open.type='button';open.className='fk-open';open.id=node.id+'-open';
      open.title=chrome.i18n.getMessage(node.details?'diagramHideDetails':'diagramOpenDetails',node.label);
      open.setAttribute('aria-label',open.title);open.setAttribute('aria-expanded',String(!!node.details));
      open.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 4h6v6m0-6-9 9M10 6H5v13h13v-5"/></svg>';
      box.append(open);
      if(node.details) {
        const info=block('fk-properties');info.id=node.id+'-properties';open.setAttribute('aria-controls',info.id);
        const title=(kindNames[node.kind] || 'Flow Logic')+' Properties';
        info.setAttribute('role','group');info.setAttribute('aria-label',title);info.append(block('fk-prop-heading',title));
        const meta=node.details.filter(row=>row.meta),inputs=node.details.filter(row=>!row.meta);
        if(meta.length) info.append(fieldList(meta));
        if(node.notes.length) {
          info.append(block('fk-prop-section','Conditions'));
          for(const note of node.notes) info.append(block('fk-prop-condition',note));
        }
        if(inputs.length) info.append(block('fk-prop-section','Inputs'),fieldList(inputs));
        if(!node.details.length && !node.notes.length) info.append(block('fk-prop-empty',msg('diagramNoDetails')));
        box.append(info);
      }
    }
    return box;
  }
  const legend=block('fk-legend');
  legend.append(block('fk-diagram-heading',msg('flowDiagram')));
  const types=block('fk-legend-types');types.setAttribute('role','group');types.setAttribute('aria-label',msg('diagramLegend'));
  types.append(block('fk-key fk-action','Action'),block('fk-key fk-logic','Flow Logic'),block('fk-key fk-end','End Flow'));
  const locate=document.createElement('button');locate.id='fk-locate';locate.type='button';
  locate.setAttribute('aria-label',msg('diagramLocate'));locate.title=msg('diagramLocate');
  locate.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg><span></span>';
  legend.append(types,locate);
  const scroll=block('fk-diagram-scroll');
  const space=block('fk-map-space');scroll.append(space);
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label',msg('diagramPan'));
  const layout=block('fk-diagram-layout');layout.append(legend,notice,scroll);
  const overview=block('fk-overview');
  layout.append(overview);
  view.addEventListener('click',async event=>{
    const control=event.target.closest('button');
    if(!control) return;
    const open=control.classList.contains('fk-open'),target=targets.get(open?control.id.slice(0,-5):control.id);
    if(!target) return;
    jump?.abort();
    if(open && detailTarget?.el===target.el) {detailTarget=null;refresh();return;}
    if(detailTarget?.el!==target.el) detailTarget=null;
    const request=new AbortController();jump=request;
    const selected=await goTo(target.el,open?target.opener:target.header,request.signal,open);
    if(request.signal.aborted) return;
    if(open && selected) {detailTarget=target;detailWasVisible=false;}
    jump=null;notice.textContent=selected ? '' : msg('diagramExpandBranch');
    schedule();
  });
  function lane(title,nodes,kind='') {
    const el=block('fk-lane '+kind),path=sequence(nodes);
    el.classList.toggle('fk-stops',path.classList.contains('fk-stops'));
    el.setAttribute('role','group');el.setAttribute('aria-label',title);
    el.append(block('fk-lane-label',title),path);return el;
  }
  function sequence(nodes) {
    const stack=block('fk-sequence');
    for(let i=0;i<nodes.length;i++) {
      const node=nodes[i],unit=block('fk-unit');
      if(stack.lastElementChild && !stack.lastElementChild.classList.contains('fk-stops')) {
        const edge=block('fk-edge');edge.setAttribute('aria-hidden','true');unit.append(edge);
      }
      unit.append(card(node));
      let stops=node.kind==='end';
      if(node.kind==='if' || node.kind==='elseif') {
        const alternatives=[];
        while(['elseif','else'].includes(nodes[i+1]?.kind)) {
          const next=nodes[++i];alternatives.push(next);if(next.kind==='else') break;
        }
        const split=block('fk-split');
        const yes=lane('true',node.children,'fk-true'),no=lane('false',alternatives,'fk-false');
        split.append(yes,no);
        stops=yes.classList.contains('fk-stops') && no.classList.contains('fk-stops');
        split.classList.toggle('fk-stops',stops);
        unit.append(split);
      } else if(node.kind==='parallel' && node.children.length>1) {
        const split=block('fk-split fk-parallel-lanes');
        node.children.forEach((child,index)=>split.append(lane('Path '+(index+1),[child])));
        stops=Array.from(split.children).every(path=>path.classList.contains('fk-stops'));
        split.classList.toggle('fk-stops',stops);
        unit.append(split);
      } else if(node.children.length || node.kind==='loop') {
        const body=block('fk-children');
        if(node.kind==='loop') body.append(block('fk-lane-label','Loop body'));
        const children=sequence(node.children);
        body.append(children);unit.append(body);
        if(node.kind==='else') stops=children.classList.contains('fk-stops');
      }
      if(stops) {unit.classList.add('fk-stops');stack.classList.add('fk-stops');}
      stack.append(unit);
    }
    return stack;
  }
  function selection() {
    if(view.hidden || openingFrame) return;
    const id=keys.get(currentStep()),target=targets.get(id);
    const current=target ? ui.getElementById(id) : null;
    highlightBoard(target?.header || target?.el || null);
    if(current===selected && locate.disabled===!current) return;
    selected?.removeAttribute('aria-current');selected=current;
    current?.setAttribute('aria-current','step');
    const number=current?.querySelector('.fk-step-number')?.textContent;
    const laneName=current?.closest('.fk-lane')?.getAttribute('aria-label');
    locate.disabled=!current;
    locate.lastElementChild.textContent=number ? [laneName,'#'+number].filter(Boolean).join(' · ') : msg('diagramSelection');
  }
  function setAnnotation(el,value) {
    if(value===(displayedAnnotations.get(el) || '')) return;
    const card=ui.getElementById(keys.get(el));
    if(!card) return;
    let note=card.querySelector('.fk-node-annotation');
    if(!value) {note?.remove();displayedAnnotations.delete(el);return;}
    if(!note) {
      note=document.createElement('span');note.className='fk-node-annotation';
      card.querySelector('.fk-node-title').after(note);
    }
    note.textContent=value;displayedAnnotations.set(el,value);
  }
  function refresh() {
    if(view.hidden || openingFrame) return;
    const {forest,errors,annotations}=read(),next=JSON.stringify([forest,errors]);
    if(next!==signature) {
      signature=next;
      const graph=block('fk-graph');
      if(forest.length) graph.append(sequence(forest));
      if(errors.length) graph.append(block('fk-lane-label','Error Handler'),sequence(errors));
      if(!graph.childElementCount) graph.append(block('fk-empty',msg('diagramEmpty')));
      graph.append(block('fk-wires'));space.replaceChildren(graph);
      displayedAnnotations.clear();
      if(!view.contains(layout)) view.replaceChildren(layout);
    }
    for(const el of displayedAnnotations.keys()) if(!annotations.has(el)) setAnnotation(el,'');
    for(const [el,value] of annotations) setAnnotation(el,value);
    selection();
  }
  function input(event) {
    if(view.hidden || openingFrame) return;
    const path=event.composedPath(),field=path[0];
    if(path.includes(ui.host)) return;
    const owner=field.matches?.(annotationFields) && stepAt(path);
    if(owner && !detailTarget) setAnnotation(owner,field.value.trim());
    else if(detailTarget || path.some(el=>el.matches?.(conditionFields))) schedule();
  }
  function schedule() {
    if(!view.hidden && !openingFrame && !frame) frame=requestAnimationFrame(()=>{frame=0;refresh();});
  }
  function close() {
    jump?.abort();jump=null;
    cancelAnimationFrame(frame);cancelAnimationFrame(openingFrame);frame=openingFrame=0;view.hidden=true;
    view.removeAttribute('aria-busy');displayedAnnotations.clear();selected=null;
    button.setAttribute('aria-pressed','false');signature='';view.replaceChildren();space.replaceChildren();
    highlightBoard(null);targets.clear();detailTarget=null;notice.textContent='';
  }
  button.onclick=()=>{
    if(!view.hidden) {close();return;}
    ui.getElementById('help').hidden=true;
    ui.getElementById('guide').setAttribute('aria-expanded','false');
    view.hidden=false;button.setAttribute('aria-pressed','true');
    const loading=block('fk-diagram-loading',msg('diagramLoading'));loading.setAttribute('role','status');
    view.setAttribute('aria-busy','true');view.replaceChildren(loading);
    ui.host.dispatchEvent(new Event('floky-diagram-loading'));
    // Let the panel paint the pending state before reading a large Studio board.
    openingFrame=requestAnimationFrame(()=>{openingFrame=requestAnimationFrame(()=>{
      openingFrame=0;
      try {refresh();}
      catch(error) {
        signature='';loading.textContent=msg('diagramReadFailed');loading.className='fk-empty';view.replaceChildren(loading);
        console.error('Floky could not read the Studio diagram',error);
      } finally {view.removeAttribute('aria-busy');}
    });});
  };
  function follow() {
    if(view.hidden) return;
    jump?.abort();jump=null;
    if(detailTarget && detailTarget.el!==currentStep()) {detailTarget=null;schedule();}
    followRevision++;if(notice.textContent) notice.textContent='';selection();
    ui.host.dispatchEvent(new Event('floky-diagram-follow'));
  }
  function stepAt(path) {
    if(view.hidden) return null;
    return path.find(el=>targets.has(keys.get(el)));
  }
  return {refresh,input,selection,close,follow,stepAt,get graph(){return space.firstElementChild;},
    get selectedId(){return selected?.id;},get revision(){return followRevision;}};
};
