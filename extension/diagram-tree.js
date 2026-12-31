// Shared Diagram renderer. Both the Studio reader and the enterprise projection
// supply a tree. Rendering needs no access to the editor or the session.
globalThis.flokyDiagramTree=({icons,kindNames,expanded=()=>null})=>{
  const msg=key=>chrome.i18n.getMessage(key);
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
  return {block,sequence};
};
