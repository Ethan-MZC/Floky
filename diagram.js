// Read the mounted Studio canvas, including collapsed descendants, without opening any forms.
globalThis.flokyFlowDiagram=(ui,canvas,goTo,currentStep)=>{
  const button=ui.getElementById('diagram'),view=ui.getElementById('fk-diagram');
  const msg=key=>chrome.i18n.getMessage(key);
  const clean=value=>(value || '').replace(/\s+/g,' ').trim();
  const kindNames={action:'Action',trigger:'Trigger',stage:'Stage',subflow:'Subflow'};
  const icons=globalThis.flokyDiagramIcons();
  let signature='',frame=0,openingFrame=0,selected=null,structure=[];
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
  // Key previews by call site, including repeated calls to the same definition.
  const previews=new Map(),pendingCalls=new Map();
  // Cache only source data in this editor document. Each expansion builds
  // fresh display nodes so focus, expanded inputs and descendants stay local.
  const subflowReads=new Map(),refreshes=new Map();
  let previewCaller=null,refreshedFlow=null,refreshTimer;
  let path=[],subflowRevision=0,anchor=null,animatePreview=false,detailRevision=0;
  const expanded=id=>previews.get(id);
  const ownerOfStep=id=>[...previews.values()].find(level=>level.nodes.has(id));
  function routeTo(level) {
    const route=[];
    for(;level;level=level.parent) route.unshift(level);
    return route;
  }
  function resetSubflows() {
    path=[];pendingCalls.clear();previews.clear();subflowReads.clear();anchor=null;
    refreshes.clear();clearTimeout(refreshTimer);refreshedFlow=previewCaller=null;
    notice.textContent='';renderPath();
  }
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
      resetSubflows();
      activeEditor=editor;activeUrl=location.href;stableIds.clear();history.clear();failedFolds.clear();icons.clear();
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
    const artwork=icons.collect(roots,ownerOf,ancestor);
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
    // A reusable stage may occur on several arms with the same DOM id.
    // Tie each occurrence to the next actual card, never to its caption.
    const stageTargets=new Map();
    let following;
    for(let i=candidates.length-1;i>=0;i--){
      const candidate=candidates[i];
      if(candidate.matches(stageButton))stageTargets.set(candidate,following);
      else following=candidate;
    }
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
      const gutter=el.matches('.componentInstance') ? Array.from(el.querySelectorAll('.sect-image-gutter:not(.if-then-child)')).find(n=>ownerOf(n)===el) : null;
      const position=(stage || el.matches('.componentInstance')) && el.closest('.actionContainer')?.getAttribute('data-position-depth');
      const depth=gutter?.getAttribute('data-depth') || (position && /^componentInstance_\d+_(\d+)$/.exec(position)?.[1]);
      depths.set(el,Number(depth || el.getAttribute('aria-level')));
      const studioType=(gutter?.dataset.flowLogicType || el.dataset.flowLogicType || '').replace(/[\s_-]/g,'').toUpperCase();
      const type=clean(el.getAttribute('data-logic-type') || label).replace(/[_-]/g,' ');
      let kind='action';
      if(stage) kind='stage';
      else if(el.matches(triggerCard) || header?.id==='flow_trigger_expand_form') kind='trigger';
      else if(el.matches('.instance-type-subflow') || /^\s*(?:expand|collapse) subflow/i.test(header?.getAttribute('aria-label') || '')) kind='subflow';
      else if(el.matches('.sandwich-bottom')) kind='logic';
      else if(/^exit[_ -]?loop$/i.test(studioType) || /^exit\s*loop$/i.test(type) &&
          (!el.matches('.instance-type-action') || el.hasAttribute('data-logic-type'))) kind='exitloop';
      else if(['END','ENDFLOW'].includes(studioType) || /^(?:end\s*flow|플로우 종료|흐름 종료)$/i.test(type) && (!el.matches('.instance-type-action') || el.hasAttribute('data-logic-type'))) kind='end';
      else if(el.matches('.instance-type-action')) kind='action';
      else if(studioType==='ELSEIF' || /^(?:else if|elseif|아니면 만약)(?:\b|\s|:|$)/i.test(type)) kind='elseif';
      else if(studioType==='ELSE' || /^(?:else|그 외|그렇지 않으면)(?:\b|\s|:|$)/i.test(type)) kind='else';
      else if(studioType==='IF' || /^(?:if|만약)(?:\b|\s|:|$)/i.test(type)) kind='if';
      else if(['DOUNTIL','FOREACH','WHILE'].includes(studioType) || /^(?:for each|do the following until|while|각각에 대해)(?:\b|\s|:|$)/i.test(type)) kind='loop';
      else if(['PARALLEL','DOINPARALLEL'].includes(studioType) || /^(?:do the following in parallel|parallel|병렬)(?:\b|\s|:|$)/i.test(type)) kind='parallel';
      else if(el.matches(logicCard) || studioType || el.dataset.logicType) kind='logic';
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
        (drag && ownerOf(drag)===el && drag.id.match(/^flow_action_\d+_([\w-]+)ActionDragSource$/)?.[1]) ||
        el.id.replace(/_actionUiUId$/i,'');
      const nextCard=stageTargets.get(el);
      const stageAnchor=nextCard?.dataset.stepId || nextCard?.dataset.actionInstanceId || nextCard?.id;
      const identity=stage && stageAnchor ? instance+'|before|'+stageAnchor : instance || (header?.id && header.id+' '+label);
      const stable=identity && kind+'|'+identity+'|'+el.matches('.sandwich-bottom');
      // Studio can recycle rows. Never inherit a ref from a different instance.
      if(!keys.has(el) || instance && stableIds.get(stable)!==keys.get(el)) {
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
        const count=Array.from(el.querySelectorAll('.sect-count,.order')).find(n=>ownerOf(n)===el &&
          /^\s*\d+(?:\s*➛\s*\d+)?[.)]?\s*$/.test(n.textContent));
        const spoken=header?.getAttribute('aria-label')?.match(/^(?:expand|collapse)\s+(?:action|flow logic|subflow)\s+(\d+(?:\s*➛\s*\d+)?)\b/i);
        const ordinal=spoken?.[1] || count?.textContent;
        number=Number(ordinal?.match(/\d+/g)?.at(-1)) || number+1;
        stepNumber=number;
      }
      const spoke=el.dataset.spokeName || el.dataset.spoke || header?.dataset.spokeName || gutter?.dataset.spokeName ||
        header?.getAttribute('aria-label')?.match(/^(?:expand|collapse)\s+action\s+\d+\s+-\s+(.+?)\s+-\s+/i)?.[1];
      const node={id,kind,label:label || 'Step',number:stepNumber,asset:artwork.get(el),
        instance:instance || null,studioType,spoke:spoke || '',
        icon:icons.fallback(kind,studioType || el.dataset.logicType,label,spoke),
        notes,children:[],canOpen:!!opener || !!surfaces.length,
        details:hasDetails ? properties(surfaces,el,ownerOf,context) : null};
      if(kind==='subflow') node.call=el.querySelector('[data-instanceid]')?.dataset.instanceid ||
        instance?.replace(/_actionUiUId$/i,'');
      models.set(el,node);
      if(el.matches('.sandwich-top') && el.id) loopHeaders.set(el.id,el);
      for(const id of [el.dataset.stepId,el.dataset.actionInstanceId,el.id]) if(id) byId.set(id,el);
    }
    const levels=new Map(),wrapperOwners=new Map();
    for(const [el,node] of models) {
      const track=ancestor(el,n=>n.matches('.error-handler-section,.errorHandlerContainer,[data-error-handler]'))?errors:forest;
      if(!levels.has(track)) levels.set(track,new Map());
      // Stage markers are presentation only. In Studio they often have no
      // gutter, so popping the parent stack here would orphan the next action.
      const hierarchy=levels.get(track),stage=node.kind==='stage';
      const level=stage ? depths.get(stageTargets.get(el)) ?? depths.get(el) : depths.get(el);
      if(!stage)for(const depth of hierarchy.keys()) if(depth>=level) hierarchy.delete(depth);
      const explicit=byId.get(el.dataset.parentStepId || el.dataset.parentActionInstanceId);
      // Studio also wraps a step and its child container as siblings.
      const loopHeader=el.matches('.sandwich-bottom') && loopHeaders.get(el.id);
      // A Do Until renders a second control for its condition. Keep it on the
      // canvas, but count the matched pair only once in read-only review.
      if(loopHeader && models.get(loopHeader).kind==='loop' && models.get(loopHeader).number===node.number) {
        node.loopFooter=true;
        node.loopOwner=models.get(loopHeader).id;
      }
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
    const passive=node.remote && node.kind!=='subflow' && !node.canOpen;
    const el=document.createElement(passive?'div':'button');el.id=node.id;
    if(!passive) el.type='button';
    el.className='fk-node fk-'+node.kind+(node.remote?' fk-substep':'');
    if(node.remote && node.canOpen && node.kind!=='subflow') {
      el.setAttribute('aria-expanded',String(!!node.details));
      if(node.details) el.setAttribute('aria-controls',node.id+'-properties');
    }
    if(node.kind==='subflow') {
      const open=!!expanded(node.id);
      el.setAttribute('aria-expanded',String(open));
      if(open) el.setAttribute('aria-controls',node.id+'-body');
      el.title=msg(open?'subflowCollapse':'subflowExpand');
      el.setAttribute('aria-description',el.title);
    }
    const type=document.createElement('span');type.className='fk-node-kind';
    type.textContent=node.kind==='end' && !/^end flow$/i.test(node.label) ? 'End Flow' : kindNames[node.kind] || 'Flow Logic';
    const title=document.createElement('span');title.className='fk-node-title';title.textContent=node.label;
    el.append(icons.render(node.icon,node.asset),type,title);
    if(node.note) el.append(block('fk-node-annotation',node.note));
    if(node.number) {
      const number=document.createElement('span');number.className='fk-step-number';number.textContent=String(node.number);
      el.prepend(number);
    }
    if(!node.details) for(const note of node.notes) el.append(block('fk-node-note',note));
    const box=block('fk-card-box');box.append(el);
    if(node.canOpen) {
      const open=document.createElement('button');open.type='button';open.className='fk-open';open.id=node.id+'-open';
      open.title=chrome.i18n.getMessage(node.details?'diagramHideDetails':node.remote?'subflowDetails':'diagramOpenDetails',node.label);
      open.setAttribute('aria-label',open.title);open.setAttribute('aria-expanded',String(!!node.details));
      open.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>';
      box.append(open);
      if(node.details) {
        const info=block('fk-properties');info.id=node.id+'-properties';open.setAttribute('aria-controls',info.id);
        const title=(kindNames[node.kind] || 'Flow Logic')+' Properties';
        info.setAttribute('role','group');info.setAttribute('aria-label',title);info.append(block('fk-prop-heading',title));
        const meta=node.details.filter(row=>row.meta),inputs=node.details.filter(row=>!row.meta && !(node.remote && row.condition));
        if(meta.length) info.append(fieldList(meta));
        const notes=node.notes.filter(note=>!inputs.some(row=>row.condition && row.value===note));
        if(node.remote) for(const row of node.details) if(row.condition) notes.push(row.value);
        if(notes.length) {
          info.append(block('fk-prop-section','Conditions'));
          for(const note of notes) info.append(block('fk-prop-condition',note));
        }
        if(inputs.length) info.append(block('fk-prop-section','Inputs'),fieldList(inputs));
        if(node.unavailable) info.append(block('fk-prop-empty',msg('subflowUnavailable')));
        else if(!node.details.length && !node.notes.length) info.append(block('fk-prop-empty',msg('diagramNoDetails')));
        box.append(info);
      }
    }
    return box;
  }
  const legend=block('fk-legend');
  const heading=block('fk-diagram-heading',msg('flowDiagram'));
  const crumbs=block('fk-path');crumbs.hidden=true;crumbs.setAttribute('role','navigation');
  crumbs.setAttribute('aria-label',msg('subflowPath'));
  const pathRow=block('fk-path-row'),reload=document.createElement('button');
  reload.id='fk-subflow-refresh';reload.type='button';
  reload.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 10a8 8 0 1 0-.4 5M20 4v6h-6"/></svg><span aria-live="polite"></span>';
  reload.hidden=true;pathRow.append(crumbs,reload);
  const tabs=block('fk-previews');tabs.hidden=true;tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label',msg('subflowOpenList'));
  legend.append(heading,pathRow,tabs);
  const types=block('fk-legend-types');types.setAttribute('role','group');types.setAttribute('aria-label',msg('diagramLegend'));
  for(const [kind,name] of [['action','Action'],['logic','Flow Logic'],['end','End Flow']]) {
    const key=block('fk-key fk-'+kind,name);
    key.prepend(icons.render(kind));types.append(key);
  }
  const locate=document.createElement('button');locate.id='fk-locate';locate.type='button';
  locate.setAttribute('aria-label',msg('diagramLocate'));locate.title=msg('diagramLocate');
  locate.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/></svg><span></span>';
  legend.append(types,locate);
  const scroll=block('fk-diagram-scroll');
  const space=block('fk-map-space');scroll.append(space);
  scroll.setAttribute('role','region');scroll.setAttribute('aria-label',msg('diagramPan'));
  const layout=block('fk-diagram-layout');
  layout.append(legend,block('fk-explorer-tools'),notice,block('fk-explorer-body'),scroll);
  const overview=block('fk-overview');
  layout.append(overview);
  view.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control) return;
    if(control===reload) {refreshDefinition();return;}
    if(crumbs.contains(control)) {closePreview(path[control.depth]);return;}
    if(tabs.contains(control)) {
      const level=expanded(control.preview);
      if(level) {
        if(control.closePreview) closePreview(level,false,true);
        else {
          // The panel can pan to an existing card without rebuilding the graph.
          path=routeTo(level);renderPath();syncCaller(level);
        }
      }
      return;
    }
    const open=control.classList.contains('fk-open'),id=open?control.id.slice(0,-5):control.id;
    const owner=ownerOfStep(id),step=owner?.nodes.get(id);
    if(step) {
      if(step.kind==='subflow' && !open) syncCaller(owner);
      else if(step.canOpen) {
        step.details=step.details?null:step.inputs;
        path=routeTo(owner);renderPath();detailRevision++;schedule();
      }
      return;
    }
    pick(id,open);
  });
  function syncCaller(level) {
    // Only the outermost call exists on the current Studio board.
    const root=routeTo(level)[0];
    if(root) pick(root.id,false,false,true);
  }
  function renderRefresh() {
    const level=path.at(-1);
    if(!level) return;
    const busy=refreshes.has(level.flow),done=refreshedFlow===level.flow;
    reload.disabled=busy;reload.setAttribute('aria-busy',String(busy));
    reload.title=chrome.i18n.getMessage('subflowRefreshTitle',level.label);
    reload.setAttribute('aria-label',reload.title);
    if(busy)globalThis.flokyLoading.show(reload.lastElementChild,msg('subflowRefreshing'));
    else reload.lastElementChild.textContent=msg(done?'subflowRefreshed':'subflowRefresh');
  }
  function renderPath() {
    tabs.hidden=previews.size<2;tabs.replaceChildren();
    if(!tabs.hidden) for(const level of previews.values()) {
      // Keep the bridge control IDs stable across tab switches. A second
      // click may reach Studio before the panel receives the updated path.
      if(!level.tab) {
        const jump=document.createElement('button'),close=document.createElement('button');
        jump.type=close.type='button';jump.preview=close.preview=level.id;close.closePreview=true;
        jump.setAttribute('aria-controls',level.id+'-body');close.textContent='×';
        level.tab=block('fk-preview-tab');level.tab.append(jump,close);
      }
      const [jump,close]=level.tab.children;
      const route=routeTo(level),name='#'+route.map(item=>item.number).join('.')+' '+level.label;
      jump.textContent=name;jump.title=route.map(item=>'#'+item.number+' '+item.label).join(' › ');
      jump.setAttribute('aria-pressed',String(path.at(-1)===level));
      close.title=chrome.i18n.getMessage('subflowClose',name);close.setAttribute('aria-label',close.title);
      tabs.append(level.tab);
    }
    heading.hidden=!!path.length;reload.hidden=crumbs.hidden=!path.length;crumbs.replaceChildren();
    if(!path.length) return;
    renderRefresh();
    const names=[document.querySelector('#header-title-input')?.value || document.title || msg('flowDiagram'),
      ...path.map(level=>level.label)];
    for(const [depth,name] of names.entries()) {
      if(depth) {
        const separator=block('fk-path-divider','›');separator.setAttribute('aria-hidden','true');crumbs.append(separator);
      }
      const current=depth===path.length;
      const item=document.createElement(current?'span':'button');
      if(current) item.setAttribute('aria-current','page');
      else {item.type='button';item.depth=depth;}
      item.textContent=name;item.title=name;crumbs.append(item);
    }
  }
  function activatePreview(level,id,animate=false) {
    path=routeTo(level);anchor=id;animatePreview=animate;
    if(pendingCalls.size)globalThis.flokyLoading.show(notice,msg('subflowLoading'));
    else notice.textContent='';
    subflowRevision++;renderPath();schedule();
  }
  function closePreview(level,removed=false,fromTab=false) {
    if(!level) return;
    const active=path.includes(level);
    for(const [id,item] of previews) if(routeTo(item).includes(level)) previews.delete(id);
    for(const [id,item] of pendingCalls) if(routeTo(item.parent).includes(level)) pendingCalls.delete(id);
    const next=active ? level.parent || [...previews.values()].at(-1) : path.at(-1);
    activatePreview(next,fromTab && next?next.id:removed || !active?null:level.id);
  }
  function savedField(field,byId) {
    // Split the encoded query before expanding pills. Preserve escaped carets,
    // OR groups, and the distinct top-level OR introduced by ^NQ.
    const references=[];
    const pill=(_,reference)=>{
      const [source,...parts]=reference.split('.');
      const step=byId.get(source);
      if(step && parts.length) references.push({source,output:parts.join(' → ')});
      const name=step?'#'+step.order+' '+step.label:source==='subflow'?'Subflow':source;
      return [name,...parts].join(' → ');
    };
    const resolve=text=>text.replace(/\{\{([^{}]+)\}\}/g,pill);
    if(!field.condition && !field.template) return {...field,value:resolve(field.value),references};
    const groups=[[[]]];
    for(let term of field.value.replace(/\^\^/g,'\u0000').split('^')) {
      if(!term || term==='EQ') continue;
      if(term.startsWith('NQ')) {groups.push([[]]);term=term.slice(2);}
      const group=groups.at(-1);
      if(term.startsWith('OR') && !term.startsWith('ORDERBY')) term=term.slice(2);
      else if(group.at(-1).length) group.push([]);
      term=term.replaceAll('\u0000','^').replace(/(!=|>=|<=|=|>|<|ISNOTEMPTY|ISEMPTY|NOT LIKE|LIKE|NOT IN|STARTSWITH|ENDSWITH)/,' $1 ').trim();
      group.at(-1).push(resolve(term));
    }
    const value=groups.map(group=>group.map(terms=>terms.length>1?'('+terms.join('\nOR ')+')':terms[0])
      .join(field.template?'\n':'\nAND ')).join('\nOR\n');
    return {...field,value:value || field.value,references};
  }
  function savedSteps(steps,previous) {
    const forest=[],nodes=new Map(),byId=new Map(steps.map(step=>[step.id,step]));
    const prior=new Map(Array.from(previous?.nodes.values() || [],node=>[node.call,node]));
    for(const step of steps) {
      const type=step.label.toLowerCase().replace(/[\s_-]/g,'');
      const kind=step.type!=='logic'?step.type:({
        if:'if',elseif:'elseif',else:'else',foreach:'loop',dountil:'loop',while:'loop',
        parallel:'parallel',dothefollowinginparallel:'parallel',end:'end',endflow:'end',endsubflow:'end',exitloop:'exitloop'
      })[type] || 'logic';
      const inputs=(step.inputs || []).map(field=>savedField(field,byId));
      const old=prior.get(step.id);
      const node={id:old?.id || 'fk-step-'+(++serial),kind,label:step.label,number:step.order,call:step.id,target:step.target,
        inputs,unavailable:step.unavailable,canOpen:!!inputs.length || step.unavailable,
        remote:true,note:step.note,icon:icons.fallback(kind,type,step.label),notes:[],children:[]};
      if(old?.details && old.kind===kind && node.canOpen) node.details=inputs;
      const owner=nodes.get(step.parent);
      if(step.parent && !owner) throw new Error('Invalid Subflow hierarchy');
      (owner?owner.children:forest).push(node);
      nodes.set(step.id,node);
    }
    const dependencies=[];
    for(const node of nodes.values()) for(const input of node.inputs) {
      for(const ref of input.references) dependencies.push({
        source:nodes.get(ref.source).id,output:ref.output,consumer:node.id,input:input.label
      });
    }
    return {forest,nodes:new Map([...nodes.values()].map(node=>[node.id,node])),dependencies};
  }
  async function refreshDefinition() {
    const flow=path.at(-1)?.flow;
    if(!flow || refreshes.has(flow)) return;
    // Stage the new definition before replacing the last good copy. A failed
    // read or an invalid hierarchy must leave every open call usable.
    const request=chrome.runtime.sendMessage({type:'floky-subflow',flow,part:'steps'}).catch(()=>null);
    refreshes.set(flow,request);refreshedFlow=null;notice.textContent='';renderRefresh();
    try {
      const result=await request;
      if(refreshes.get(flow)!==request || activeUrl!==location.href) return;
      if(result?.flow!==flow || !Array.isArray(result.steps)) throw new Error('Invalid Subflow response');
      const updates=[...previews.values()].filter(level=>level.flow===flow)
        .map(level=>[level,savedSteps(result.steps,level)]);
      subflowReads.set('steps:'+flow,request);
      for(const part of ['calls','legacyCalls']) subflowReads.delete(part+':'+flow);
      for(const [level,data] of updates) {
        Object.assign(level,data);
        for(const child of previews.values()) if(child.parent===level) {
          const node=level.nodes.get(child.id);
          if(node?.kind!=='subflow' || node.target!==child.flow) closePreview(child,true);
          else {child.number=node.number;child.label=node.label;}
        }
        for(const [id,call] of pendingCalls) if(call.parent===level) pendingCalls.delete(id);
      }
      // Keep the user's current branch and viewport, even if they switched
      // tabs while the request was pending.
      detailRevision++;renderPath();schedule();
      refreshedFlow=flow;clearTimeout(refreshTimer);
      refreshTimer=setTimeout(()=>{refreshedFlow=null;renderRefresh();},1800);
    } catch {
      if(refreshes.get(flow)===request && path.at(-1)?.flow===flow) notice.textContent=msg('subflowRefreshFailed');
    } finally {
      if(refreshes.get(flow)===request) {refreshes.delete(flow);renderRefresh();}
    }
  }
  function readSaved(flow,part) {
    const key=part+':'+flow;
    if(subflowReads.has(key)) return subflowReads.get(key);
    // Store the in-flight request too. Two cards can be expanded before
    // either request finishes. Never retain errors or empty definitions.
    const request=chrome.runtime.sendMessage({type:'floky-subflow',flow,part}).catch(()=>null);
    subflowReads.set(key,request);
    request.then(result=>{
      const valid=part==='steps'?result?.flow===flow && result.steps?.length:result?.calls?.length;
      if(!valid && subflowReads.get(key)===request) subflowReads.delete(key);
    });
    return request;
  }
  async function resolveCall(flow,node,active) {
    if(node.target) return {flow:node.target};
    for(const part of ['calls','legacyCalls']) {
      const key=part+':'+flow,known=subflowReads.has(key);
      let request=readSaved(flow,part),result=await request;
      if(!active() || !result?.calls) return {error:'subflowFailed'};
      let matches=result.calls.filter(call=>call.id===node.call);
      // Studio may have saved a new or renamed call since the index was read.
      if(known && (!matches.length || matches[0].name && clean(matches[0].name)!==clean(node.label))) {
        if(subflowReads.get(key)===request) subflowReads.delete(key);
        result=await readSaved(flow,part);
        if(!active() || !result?.calls) return {error:'subflowFailed'};
        matches=result.calls.filter(call=>call.id===node.call);
      }
      if(matches.length===1) return matches[0];
      if(matches.length>1) break;
    }
    return {error:'subflowMissing'};
  }
  async function toggleSubflow(id) {
    if(view.hidden || scan || !ui.getElementById(id)?.matches('button.fk-subflow')) return;
    if(expanded(id)) {closePreview(expanded(id));return;}
    if(pendingCalls.delete(id)) {if(!pendingCalls.size) notice.textContent='';return;}
    const parent=ownerOfStep(id),node=parent?parent.nodes.get(id):history.get(id)?.node;
    if(node?.kind!=='subflow') return;
    const root=location.href.match(/(?:#\/flow-designer\/|sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f0-9]{32})\b/i)?.[1];
    const ancestors=[root,...routeTo(parent).map(level=>level.flow)];
    const request={parent};pendingCalls.set(id,request);
    const active=()=>pendingCalls.get(id)===request && location.href===activeUrl && !view.hidden;
    // Cached expansions finish before the next frame without flashing a loading banner.
    const loading=setTimeout(()=>{if(active())globalThis.flokyLoading.show(notice,msg('subflowLoading'));},120);
    try {
      if(!root || !node.call) {notice.textContent=msg('subflowMissing');return;}
      const ref=await resolveCall(ancestors.at(-1),node,active);
      if(!active()) return;
      if(!/^[a-f0-9]{32}$/i.test(ref.flow) || ref.name && clean(ref.name)!==clean(node.label)) {
        notice.textContent=msg(ref.error || 'subflowMissing');return;
      }
      if(ancestors.includes(ref.flow)) {notice.textContent=msg('subflowCycle');return;}
      const result=await readSaved(ref.flow,'steps');
      if(!active()) return;
      if(!result?.steps || !result.steps.length) {
        notice.textContent=msg(result?.error || (result?.steps?'subflowEmpty':'subflowFailed'));return;
      }
      const current=parent ? node : history.get(id)?.node;
      if(current?.call!==node.call || current.label!==node.label || result.flow!==ref.flow) {
        notice.textContent=msg('subflowMissing');return;
      }
      const level={id,parent,flow:result.flow,label:node.label,number:current.number,call:node.call,...savedSteps(result.steps)};
      pendingCalls.delete(id);previews.set(id,level);
      activatePreview(level,id,true);syncCaller(level);
    } catch {if(pendingCalls.get(id)===request) notice.textContent=msg('subflowFailed');}
    finally {clearTimeout(loading);if(pendingCalls.get(id)===request) pendingCalls.delete(id);}
  }
  async function pick(id,open,openOnly=false,fromPreview=false) {
    if(openOnly && jump?.step===id) {jump.openDetails=true;return;}
    let target=targets.get(id);
    if(!target || scan || view.hidden) return;
    previewCaller=fromPreview?id:null;
    jump?.abort();
    jump=null;
    // An explicit Studio jump must recheck the live header. The user may have
    // collapsed the form or scrolled away since we rendered its details.
    if(open && !openOnly && detailTarget?.el===target.el) {
      detailTarget=null;refresh();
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
    if(selected)selection();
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
      let stops=node.kind==='end' || node.kind==='exitloop';
      if(node.kind==='if' || node.kind==='elseif') {
        const alternatives=[];
        while(['elseif','else'].includes(nodes[i+1]?.kind)) {
          const next=nodes[++i];alternatives.push(next);if(next.kind==='else') break;
        }
        const split=block('fk-split');
        const yes=lane('true',node.children,'fk-true'),no=lane('false',alternatives,'fk-false');
        split.append(yes,no);
        const yesStops=yes.classList.contains('fk-stops'),noStops=no.classList.contains('fk-stops');
        stops=yesStops && noStops;
        if(yesStops!==noStops) (yesStops?no:yes).classList.add('fk-continues');
        split.classList.toggle('fk-stops',stops);
        unit.append(split);
      } else if(node.kind==='parallel' && node.children.length>1) {
        const split=block('fk-split fk-parallel-lanes');
        node.children.forEach((child,index)=>split.append(lane('Path '+(index+1),[child])));
        stops=Array.from(split.children).every(path=>path.classList.contains('fk-stops'));
        split.classList.toggle('fk-stops',stops);
        unit.append(split);
      } else if(node.kind==='subflow' && expanded(node.id)) {
        const level=expanded(node.id),body=block('fk-children fk-subflow-body');
        unit.classList.add('fk-preview-call');
        body.id=node.id+'-body';body.setAttribute('role','group');body.setAttribute('aria-label',node.label);
        body.append(block('fk-lane-label','#'+node.number+' · '+node.label),
          level.forest.length?sequence(level.forest):block('fk-empty',msg('subflowEmpty')));unit.append(body);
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
    const lane=current?.closest('.fk-lane')?.getAttribute('aria-label');
    const laneName=lane==='true'?msg('diagramYes'):lane==='false'?msg('diagramNo'):lane;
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
    for(const level of previews.values()) if(!level.parent) {
      const caller=history.get(level.id)?.node;
      if(caller?.call!==level.call || caller?.label!==level.label) closePreview(level,true);
      else if(level.number!==caller.number) {level.number=caller.number;renderPath();}
    }
    structure=[];
    function collect(nodes,parent=null,error=false) {
      for(const {id,instance,kind,label,children,studioType,number,spoke,loopFooter} of nodes) {
        structure.push({id,instance,kind,name:label,parent,error,studioType,number,spoke,loopFooter,mounted:!!targets.get(id)?.el?.isConnected});
        collect(children,id,error);
      }
    }
    collect(forest);collect(errors,null,true);
    const next=JSON.stringify([forest,errors,subflowRevision,detailRevision]);
    if(next!==signature) {
      signature=next;
      const graph=block('fk-graph');
      if(forest.length) graph.append(sequence(forest));
      if(errors.length) {
        const errorLabel=block('fk-lane-label fk-error-label','Error Handler');
        errorLabel.prepend(icons.render('error'));graph.append(errorLabel,sequence(errors));
      }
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
    resetSubflows();
    jump?.abort();jump=null;scan?.abort();
    history.clear();failedFolds.clear();stableIds.clear();icons.clear();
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
    const loading=block('fk-diagram-loading');loading.setAttribute('role','status');
    view.setAttribute('aria-busy','true');view.replaceChildren(loading);
    globalThis.flokyLoading.show(loading,msg('diagramLoading'));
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
    // Studio already selected this exact call. Only change the preview route,
    // without selecting Studio again or opening another copy of the Subflow.
    const level=expanded(keys.get(currentStep()));
    previewCaller=level?.id || null;
    if(level) {path=routeTo(level);renderPath();}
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
  return {refresh,input,selection,close,follow,stepAt,inputsFor,toggleSubflow,
    // Review uses the structural snapshot sent with this exact graph. It
    // doesn't need to rescan mounted output menus on each redraw.
    get reviewStructure(){return failedFolds.size ? null : structure?.filter(n=>!n.loopFooter && n.kind!=='stage');},
    get structure(){
      if(!this.ready || failedFolds.size) return null;
      // The Data panel only mounts expanded outputs. Return observed labels
      // as suggestions, never infer that an unmounted output doesn't exist.
      const rows=structure.map(s=>({...s,outputs:[]}));
      const sources=new Map(rows.map(s=>[s.kind==='trigger'?'Trigger':String(s.number),s]));
      for(const el of activeEditor?.querySelectorAll('[role="button"][aria-label*=" of type "][aria-label*=" in Action "]') || []) {
        const match=/^(.+?) of type (.+?) in Action (Trigger|\d+)➛(.+)$/.exec(el.getAttribute('aria-label'));
        if(!match || !el.getClientRects().length) continue;
        const source=sources.get(match[3]);
        if(source && source.outputs.length<100 && !source.outputs.some(o=>o.name===match[4]))
          source.outputs.push({name:match[4].slice(0,200),type:match[2].slice(0,60)});
      }
      return rows;
    },
    get ready(){return !view.hidden && !openingFrame && !scan && !jump && activeUrl===location.href;},
    get openingCard(){return !detailWasVisible && detailTarget?.el;},
    get reviewId(){
      const id=jump?.step || selected?.id;
      return history.get(id)?.node.loopOwner || id;
    },
    get selectedCard(){
      const card=targets.get(selected?.id)?.el;
      return this.ready && selected?.isConnected && card?.isConnected && card===currentStep() ? card : null;
    },
    get dependencies(){return [...previews.values()].flatMap(level=>level.dependencies || []);},
    get subflowChange(){return {revision:subflowRevision,anchor,open:!!expanded(anchor),animate:animatePreview,caller:previewCaller};},
    openStep(id){
      // A paired Do Until exposes its editable condition on the closing row.
      // Only use a footer matched to this exact loop during the Studio scan.
      const node=history.get(id)?.node;
      const condition=node?.kind==='loop' && node.children.find(n=>n.loopFooter && n.canOpen);
      return pick(condition?.id || id,true,true);
    },
    get graph(){return space.firstElementChild;},
    get selectedId(){return selected?.id;},get revision(){return followRevision;}};
};
