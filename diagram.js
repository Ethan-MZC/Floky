// Read the mounted Studio canvas, including collapsed descendants, without opening any forms.
globalThis.flokyFlowDiagram=(ui,canvas,goTo,currentStep)=>{
  const button=ui.getElementById('diagram'),view=ui.getElementById('fk-diagram');
  const msg=key=>chrome.i18n.getMessage(key);
  const clean=value=>(value || '').replace(/\s+/g,' ').trim();
  const kindNames={action:'Action',trigger:'Trigger',stage:'Stage',subflow:'Subflow'};
  let signature='',frame=0,openingFrame=0,selected=null;
  const annotationFields=':is(input,textarea):is([aria-label*="annotation text field" i],[aria-label*="주석 텍스트"])';
  const conditionRow='.condition-row,[data-condition-row],[aria-label*="individual predicate row" i]';
  const conditionSummary='[data-condition-summary],.condition-summary';
  const conditionFields='[id="condition_name"],'+conditionSummary+','+conditionRow;
  const propertyField='input,select,textarea,[contenteditable=true],[contenteditable=plaintext-only],.select2-container,.data-pill,.data_pill,.form-control-static,[data-property-value],[role=combobox],[role=checkbox],[role=switch],[id^="picker2col_opener_select_"]';
  const omitted='input:is([type=password],[type=file],[type=hidden],[type=button],[type=reset],[type=image],[type=submit]),.select2-focusser,.select2-offscreen,.select2-hidden-accessible,.select2-drop,.select2-dropdown,[role=listbox]';
  const mappingRow='.template_picker .colrow,[id$="_template_fields"] .colrow';
  const pillActionName=/^(?:Delete pill:\s*|Open transform function picker for\s+)(.+)$/i;
  const pillActions=['aria-label','title','data-original-title'].flatMap(attr=>
    ['Delete pill:','Open transform function picker for '].map(start=>'['+attr+'^="'+start+'" i]')).join(',');
  const displayedAnnotations=new Map();
  const keys=new WeakMap();
  const stableIds=new Map();
  let history=new Map(),activeEditor,activeUrl,scan=null;
  const failedFolds=new Set();
  let serial=0,targets=new Map(),highlight=null,followRevision=0,jump=null,detailTarget=null,detailWasVisible=false;
  const notice=document.createElement('div');notice.className='fk-diagram-notice';notice.setAttribute('role','status');
  function highlightBoard(el) {
    if(highlight===el) return;
    highlight?.removeAttribute('data-floky-diagram-selected');highlight=el;
    el?.setAttribute('data-floky-diagram-selected','');
  }

  // Studio's predicate editor nests its field, operator and value in web components.
  function within(surface,selector,context) {
    const nodes=Array.from(surface.querySelectorAll(selector));
    for(const root of context.roots) {
      if(root.host && context.ancestor(root.host,n=>n===surface)) nodes.push(...root.querySelectorAll(selector));
    }
    return nodes.sort(context.canvasOrder);
  }
  function displayValue(control,context) {
    if(control.type==='checkbox') return String(control.checked);
    if(control.hasAttribute('aria-checked')) return control.getAttribute('aria-checked');
    if(control.type==='radio') return control.labels?.[0]?.textContent.trim() || control.value;
    if(control.matches('.select2-container')) {
      if(control.querySelector('.select2-default,.select2-selection__placeholder')) return '';
      return Array.from(control.querySelectorAll('.select2-chosen,.select2-search-choice > div,.select2-selection__choice,.select2-selection--single .select2-selection__rendered'),
        n=>clean(n.title || n.textContent)).filter(Boolean).join(', ');
    }
    if(control.matches('.data-pill,.data_pill')) return pillPath(control.querySelector(pillActions)) || clean(control.textContent);
    if(control.matches('input,select,textarea,[contenteditable]')) return context.fieldValue(control);
    return clean(control.getAttribute('aria-valuetext') || control.innerText || control.getAttribute('data-property-value'));
  }
  function pillPath(action) {
    if(!action) return '';
    for(const attr of ['aria-label','title','data-original-title']) {
      const match=pillActionName.exec(clean(action.getAttribute(attr)));
      if(match) return match[1];
    }
    return '';
  }
  function mappedValue(box,context) {
    function text(node) {
      if(node.nodeType===Node.TEXT_NODE) return node.textContent;
      if(node.nodeType!==Node.ELEMENT_NODE || node.matches(omitted+',script,style,[hidden],[aria-hidden=true]')) return '';
      if(!context.shown(node) && getComputedStyle(node).display!=='contents') return '';
      if(node.matches('.data-pill,.data_pill,input,select,textarea,.select2-container')) return displayValue(node,context);
      if(node.matches('button,svg,[role=button]')) return '';
      return Array.from(node.childNodes,text).join('');
    }
    return clean(text(box));
  }
  function conditionValue(row,context) {
    // The accessible name of the predicate's remove button contains Studio's own
    // formatted expression, including read-only choices and full data-pill paths.
    const parts=[],collapsed=!context.shown(row);
    let summary='';
    for(const control of within(row,propertyField+',button,[aria-label],[data-condition-field],[data-condition-operator],[data-condition-value]',context)) {
      if(!collapsed && !context.shown(control) || context.ancestor(control,n=>n.matches(omitted))) continue;
      const label=control.getAttribute('aria-label') || '';
      const remove=/^Remove\s+(.+)$/i.exec(label);
      if(remove && !/^(?:condition|predicate)(?:\s+(?:set\b.*|\d+))?$/i.test(remove[1])) summary=clean(remove[1]);
      const field=/^Field has (.+) value$/i.exec(label);
      if(!field && !control.matches(propertyField+',[data-condition-field],[data-condition-operator],[data-condition-value]')) continue;
      if(context.ancestor(context.parent(control),n=>n!==row && n.matches('.select2-container,.data-pill,.data_pill,[contenteditable=true]'))) continue;
      const value=field?.[1] || displayValue(control,context);
      if(value) parts.push(value);
    }
    const expression=summary || parts.join(' ') || mappedValue(row,context),tokens=[...new Set(expression.match(/\{\{[^{}]+\}\}/g))];
    if(!tokens.length) return expression;
    // A predicate's value editor can live in light DOM projected into its shadow row.
    const actions=within(row,pillActions,context);
    for(const slot of within(row,'slot',context)) for(const node of slot.assignedElements({flatten:true})) {
      if(node.matches(pillActions)) actions.push(node);
      actions.push(...within(node,pillActions,context));
    }
    if(!actions.length) {
      const group=context.ancestor(row,n=>n.matches('.form-group,fieldset'));
      if(group && within(group,conditionRow,context).length===1) actions.push(...within(group,pillActions,context));
    }
    const paths=[...new Set(actions.map(pillPath).filter(Boolean))];
    if(tokens.length!==paths.length) return expression;
    const labels=new Map(tokens.map((token,i)=>[token,paths[i]]));
    return expression.replace(/\{\{[^{}]+\}\}/g,token=>labels.get(token));
  }
  function scriptLabel(control,surface) {
    for(let box=control.parentElement;box && box!==surface;box=box.parentElement) {
      const buttons=box.querySelectorAll('[id$="-script"][aria-label]');
      if(buttons.length) return buttons.length===1 && /^Toggle scripting (?:on|off) for (.+)$/i.exec(buttons[0].getAttribute('aria-label'))?.[1] || '';
    }
    return '';
  }
  function properties(surfaces,el,ownerOf,context) {
    const {shown,groupLabel,parent,ancestor}=context;
    const rows=[],seen=new Set();
    for(const surface of surfaces) {
      const local=el.contains(surface);
      const controls=within(surface,propertyField+','+conditionRow+','+conditionSummary+','+mappingRow,context);
      for(const control of controls) {
        if(!shown(control) || local && ownerOf(control)!==el || ancestor(control,n=>n.matches(omitted)) ||
            ancestor(parent(control),n=>n.matches(conditionRow+','+mappingRow+',.select2-container,[contenteditable=true],.data-pill,.data_pill')) ||
            control.id==='condition_name') continue;
        if(control.matches(mappingRow)) {
          const box=control.querySelector('.colfield,[id$="_colfield"]');
          const field=control.querySelector('.colselect .select2-container,.colselect select,.select2-container,select');
          const fieldName=field && displayValue(field,context);
          if(box && fieldName) {
            const section=control.closest('.template_picker,[id$="_template_fields"]');
            const label=groupLabel(section) || msg('fieldValues');
            rows.push({label:label+' · '+fieldName,value:mappedValue(box,context) || '—',meta:false});
          }
          continue;
        }
        if(control.matches(conditionRow+','+conditionSummary)) {
          const value=control.matches(conditionRow) ? conditionValue(control,context) : clean(control.dataset.conditionSummary || control.textContent);
          if(value) {
            const group=ancestor(control,n=>n.matches('.form-group,fieldset'));
            const label=(group && groupLabel(group.querySelector('label,legend') || group)) || msg('diagramConditions');
            rows.push({label,value,condition:true});
          }
          continue;
        }
        if(control.type==='radio' && !control.checked) continue;
        const pill=control.matches('.data-pill,.data_pill');
        const pickerType=control.id.match(/^picker2col_opener_select_(action|trigger|subflow)$/i)?.[1];
        const labelledBy=(control.getAttribute('aria-labelledby') || '').split(/\s+/)
          .map(id=>control.getRootNode().getElementById(id)?.textContent).filter(Boolean).join(' ');
        const label=groupLabel(control) || (pickerType && (kindNames[pickerType] || pickerType)) || clean(labelledBy || control.getAttribute('aria-label') ||
          control.querySelector('.select2-focusser[aria-label]')?.getAttribute('aria-label') || control.name || scriptLabel(control,surface));
        if(!label) continue;
        const value=displayValue(control,context);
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
    if(activeEditor!==editor || activeUrl!==location.href) {
      scan?.abort();jump?.abort();jump=null;
      activeEditor=editor;activeUrl=location.href;stableIds.clear();history.clear();failedFolds.clear();
    }
    const items=new Set(navigable);
    for(const root of roots) for(const el of root.querySelectorAll(cards+','+stageButton)) items.add(el);
    const candidates=[...items].filter(el=>
      (!editor || ancestor(el,n=>n===editor)) &&
      !ancestor(el,n=>n.matches(pickers+',form,.instance-type-new') && !(editor && n.matches('[role=tree]') && ancestor(n,a=>a===editor))) &&
      !el.matches('.stage-container.isEmpty button') &&
      !(el.matches(triggerCard) && el.querySelector(addTrigger) && !el.querySelector(studioHeader))
    ).sort(canvasOrder);
    const all=new Set(candidates),ownerOf=el=>ancestor(el,n=>all.has(n));
    const headers=new Map(),conditions=new Map(),annotationFieldsByOwner=new Map(),folds=new Map();
    // Studio keeps a step's annotation in a text control even on a read-only board.
    for(const root of roots) {
      for(const header of root.querySelectorAll(studioHeader)) {
        const owner=ownerOf(header);
        if(owner && !headers.has(owner)) headers.set(owner,header);
      }
      for(const field of root.querySelectorAll(annotationFields)) {
        const owner=ownerOf(field),value=field.value.trim();
        if(owner && value) annotationFieldsByOwner.set(owner,value);
      }
      for(const control of root.querySelectorAll('a[id^="instancegroup_"]')) {
        const match=/^instancegroup_(true|false)(\d+)$/.exec(control.id);
        if(match && (!editor || ancestor(control,n=>n===editor))) {
          const header=root.getElementById('flow_action_'+match[2]+'_expand_form');
          const owner=(header && ownerOf(header)) || ownerOf(control);
          if(owner) folds.set(owner,{control,root,owner,editor,url:activeUrl,index:match[2],expanded:match[1]==='true'});
        }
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
          if(field.matches(conditionRow)) text=conditionValue(field,context);
          else text=clean(field.value || field.getAttribute('data-condition-summary') || field.textContent);
          if(text && !notes.includes(text)) notes.push(text);
        }
      }
      const drag=el.querySelector('[id$="ActionDragSource"]');
      const instance=el.dataset.stepId || el.dataset.actionInstanceId ||
        (drag && ownerOf(drag)===el && drag.id.match(/_([\w-]+)ActionDragSource$/)?.[1]) || el.id;
      const identity=instance || (header?.id && header.id+' '+label);
      const stable=identity && kind+'|'+identity+'|'+el.matches('.sandwich-bottom');
      if(!keys.has(el)) {
        const old=stable && stableIds.get(stable);
        keys.set(el,old && !targets.has(old) ? old : 'fk-step-'+(++serial));
      }
      const id=keys.get(el);
      if(stable) stableIds.set(stable,id);
      const key=el.dataset.stepId || el.dataset.actionInstanceId || header?.id || el.id;
      const root=el.getRootNode();
      const opener=header || Array.from(el.querySelectorAll('summary,[aria-controls][aria-expanded]')).find(control=>{
        if(ownerOf(control)!==el || control.closest('form')) return false;
        const region=control.matches('summary')?control.parentElement:root.getElementById(control.getAttribute('aria-controls'));
        return region && (region.matches('form,.inputFields,.action-properties,[data-step-properties]') ||
          region.querySelector('form.inputFields,.action-properties,[data-step-properties]'));
      });
      targets.set(id,{el,header,opener,key,root,fold:folds.get(el)});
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
    const next=new Map(),annotations=new Map(),missing=[];
    function remember(node,path) {
      const old=history.get(node.id);
      let target=targets.get(node.id);
      const mounted=!!target?.el;
      if(!mounted) {target={};targets.set(node.id,target);node.details=null;}
      target.path=path;
      const fold=target.fold;
      let complete=mounted ? !!fold?.expanded && node.children.length>0 : old?.complete;
      if(fold && !fold.expanded) {
        complete=old?.complete;
        if(complete) {
          const live=new Map(node.children.map(child=>[child.id,child]));
          const remembered=[];
          for(const child of old.node.children) {
            if(live.has(child.id)) {remembered.push(live.get(child.id));live.delete(child.id);}
            else if(!targets.has(child.id)) remembered.push(child);
          }
          node.children=remembered.concat([...live.values()]);
        } else if(!failedFolds.has(node.id)) missing.push(fold);
      }
      const note=mounted ? annotationFieldsByOwner.get(target.el) : old?.note;
      if(note) annotations.set(node.id,note);
      next.set(node.id,{node,note,complete});
      const childPath=fold || !mounted && old?.complete ? [...path,node.id] : path;
      for(const child of node.children) remember(child,childPath);
    }
    for(const node of [...forest,...errors]) remember(node,[]);
    history=next;
    return {forest,errors,annotations,missing};
  }

  // Studio's numbered gutter link toggles the branch. The title opens a properties form.
  function foldControl(fold,expanded) {
    if(fold.url!==location.href || fold.editor!==activeEditor) return null;
    fold=targets.get(keys.get(fold.owner))?.fold || fold;
    if(!fold.owner.isConnected) return null;
    const id='instancegroup_'+expanded+fold.index;
    if(fold.control.isConnected && fold.control.id===id) return fold.control;
    const el=fold.root.getElementById(id);
    if(!el || !fold.owner.contains(el) &&
        !fold.owner.contains(fold.root.getElementById('flow_action_'+fold.index+'_expand_form'))) return null;
    return el;
  }
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function waitUntil(check,signal) {
    const deadline=performance.now()+1400;
    while(!signal?.aborted) {
      if(check()) return true;
      if(performance.now()>=deadline) break;
      await pause(35);
    }
    return false;
  }
  // Re-index a large board only after Studio changes the rows or their fold state.
  async function waitForRows(folds,ready,signal) {
    let dirty=true;
    const observer=new MutationObserver(()=>{dirty=true;});
    for(const root of new Set(folds.map(fold=>fold.root)))
      observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['id','class','hidden']});
    try {
      return await waitUntil(()=>{
        if(dirty) {dirty=false;read();}
        return ready();
      },signal);
    } finally {observer.disconnect();}
  }
  async function discover(missing) {
    const request=new AbortController(),opened=[],attempted=new Set();
    scan=request;view.setAttribute('aria-busy','true');
    try {
      while(missing.length && !request.signal.aborted) {
        const batch=[];
        for(const fold of missing) {
          const id=keys.get(fold.owner),control=foldControl(fold,false);
          if(attempted.has(id) || !control) {failedFolds.add(id);continue;}
          attempted.add(id);opened.push(fold);batch.push(fold);control.click();
        }
        if(!batch.length) break;
        // The acknowledgement and the children's DOM can arrive in separate renders.
        const loaded=fold=>foldControl(fold,true) && history.get(keys.get(fold.owner))?.node.children.length;
        await waitForRows(batch,()=>batch.every(loaded),request.signal);
        if(request.signal.aborted) break;
        for(const fold of batch) if(!loaded(fold)) failedFolds.add(keys.get(fold.owner));
        missing=read().missing;
      }
    } catch(error) {
      for(const id of attempted) failedFolds.add(id);
      console.error('Floky could not read the collapsed branches',error);
    } finally {
      // Wait for delayed acknowledgements even if the user closes the diagram.
      // Restore the deepest batch first while its parent rows are still mounted.
      if(request.signal.aborted && opened.length)
        await waitUntil(()=>opened.every(fold=>!fold.owner.isConnected || foldControl(fold,true)));
      for(const fold of opened.reverse()) {
        const control=foldControl(fold,true);
        if(control) {
          control.click();
          await waitUntil(()=>!control.isConnected || foldControl(fold,false));
        }
      }
      scan=null;
      if(!view.hidden) {view.removeAttribute('aria-busy');schedule();}
    }
  }
  async function revealStep(id,path,signal) {
    for(let i=0;i<path.length;i++) {
      const fold=targets.get(path[i])?.fold;
      if(!fold) return null;
      const control=foldControl(fold,false);
      const next=path[i+1] || id;
      if(!control && foldControl(fold,true) && targets.get(next)?.el?.isConnected) continue;
      control?.click();
      const mounted=await waitForRows([fold],()=>foldControl(fold,true) && targets.get(next)?.el?.isConnected,signal);
      if(!mounted) return null;
    }
    return targets.get(id);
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
      open.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>';
      box.append(open);
      if(node.details) {
        const info=block('fk-properties');info.id=node.id+'-properties';open.setAttribute('aria-controls',info.id);
        const title=(kindNames[node.kind] || 'Flow Logic')+' Properties';
        info.setAttribute('role','group');info.setAttribute('aria-label',title);info.append(block('fk-prop-heading',title));
        const meta=node.details.filter(row=>row.meta),inputs=node.details.filter(row=>!row.meta);
        if(meta.length) info.append(fieldList(meta));
        const notes=node.notes.filter(note=>!inputs.some(row=>row.condition && row.value===note));
        if(notes.length) {
          info.append(block('fk-prop-section','Conditions'));
          for(const note of notes) info.append(block('fk-prop-condition',note));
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
  locate.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/></svg><span></span>';
  legend.append(types,locate);
  const scroll=block('fk-diagram-scroll');
  const space=block('fk-map-space');scroll.append(space);
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label',msg('diagramPan'));
  const layout=block('fk-diagram-layout');layout.append(legend,notice,scroll);
  const overview=block('fk-overview');
  layout.append(overview);
  view.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control) return;
    const open=control.classList.contains('fk-open'),id=open?control.id.slice(0,-5):control.id;
    pick(id,open);
  });
  async function pick(id,open,openOnly=false) {
    if(openOnly && jump?.step===id) {jump.openDetails=true;return;}
    let target=targets.get(id);
    if(!target || scan || view.hidden) return;
    jump?.abort();
    jump=null;
    if(open && detailTarget && detailTarget.el===target.el) {
      if(!openOnly) {detailTarget=null;refresh();}
      return;
    }
    if(detailTarget?.el!==target.el) detailTarget=null;
    const request=new AbortController();jump=request;request.step=id;request.openDetails=open;
    if(target.path?.length) target=await revealStep(id,target.path,request.signal);
    if(request.signal.aborted) return;
    const details=request.openDetails;
    let selected=target?.el?.isConnected && await goTo(target.el,details?target.opener:target.header,request.signal,details);
    if(selected && !details && request.openDetails && !request.signal.aborted)
      selected=await goTo(target.el,target.opener,request.signal,true);
    if(request.signal.aborted) return;
    if(request.openDetails && selected) {detailTarget=target;detailWasVisible=false;}
    jump=null;notice.textContent=selected ? '' : msg('diagramExpandBranch');
    schedule();
  }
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
  function setAnnotation(id,value) {
    if(value===(displayedAnnotations.get(id) || '')) return;
    const card=ui.getElementById(id);
    if(!card) return;
    let note=card.querySelector('.fk-node-annotation');
    if(!value) {note?.remove();displayedAnnotations.delete(id);return;}
    if(!note) {
      note=document.createElement('span');note.className='fk-node-annotation';
      card.querySelector('.fk-node-title').after(note);
    }
    note.textContent=value;displayedAnnotations.set(id,value);
  }
  function refresh() {
    if(view.hidden || openingFrame || scan || jump) return;
    const {forest,errors,annotations,missing}=read();
    if(missing.length) {
      void discover(missing);return;
    }
    for(const id of failedFolds) if(!history.has(id) || targets.get(id)?.fold?.expanded) failedFolds.delete(id);
    const incomplete=msg('diagramIncomplete');
    if(failedFolds.size && !notice.textContent) notice.textContent=incomplete;
    else if(!failedFolds.size && notice.textContent===incomplete) notice.textContent='';
    const next=JSON.stringify([forest,errors]);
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
    for(const id of displayedAnnotations.keys()) if(!annotations.has(id)) setAnnotation(id,'');
    for(const [id,value] of annotations) setAnnotation(id,value);
    selection();
  }
  function input(event) {
    if(view.hidden || openingFrame) return;
    const path=event.composedPath(),field=path[0];
    if(path.includes(ui.host)) return;
    const owner=field.matches?.(annotationFields) && stepAt(path);
    if(owner && !detailTarget) {
      const id=keys.get(owner),value=field.value.trim();
      if(history.has(id)) history.get(id).note=value;
      setAnnotation(id,value);
    }
    else if(detailTarget || path.some(el=>el.matches?.(conditionFields))) schedule();
  }
  function schedule() {
    if(!view.hidden && !openingFrame && !frame) frame=requestAnimationFrame(()=>{frame=0;refresh();});
  }
  function close() {
    jump?.abort();jump=null;scan?.abort();
    history.clear();failedFolds.clear();stableIds.clear();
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
      } finally {if(!scan) view.removeAttribute('aria-busy');}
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
  function inputsFor(card,ownerOf) {
    const context=canvas(),surfaces=context.diagramPropertySurfaces(card,card.querySelector(context.studioHeader));
    return properties(surfaces,card,ownerOf,context).filter(row=>!row.meta);
  }
  return {refresh,input,selection,close,follow,stepAt,inputsFor,openStep:id=>pick(id,true,true),get graph(){return space.firstElementChild;},
    get selectedId(){return selected?.id;},get revision(){return followRevision;}};
};
