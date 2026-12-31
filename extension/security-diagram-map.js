// The caller verifies the active document and revision. Match only structural
// metadata rendered by diagram-tree.js. Never inspect card labels or properties.
globalThis.flokySecurityDiagramMap = (steps, diagram, subflow = false) => {
  const result = new Map();
  if (!diagram?.isConnected || !Array.isArray(steps) || !steps.length || steps.length > 500) return result;
  const has = (node, kind) => node?.classList.contains('fk-' + kind);
  const children = (node, kind) => Array.from(node?.children || []).filter(el => has(el, kind));
  const one = (node, kind) => {
    const matches = children(node, kind);
    return matches.length === 1 ? matches[0] : null;
  };
  const graphs = has(diagram, 'graph') ? [diagram] : diagram.querySelectorAll('.fk-graph');
  if (graphs.length !== 1) return result;
  const root = one(graphs[0], 'sequence');
  if (!root) return result;

  // Projection ids include inlined calls. Studio numbers restart at each call
  // and continue across branches, so build a separate list per definition.
  const scopes = new Map([[null, []]]), owners = [];
  const kinds = new Map([
    ...['trigger','if','elseif','else','loop','parallel','end','subflow'].map(k => [k,k]),
    ...['email','lookup','write','http','log','action','custom','transform','script'].map(k => [k,'action']),
    ['set_variables','logic'], ['assign_outputs','logic']
  ]);
  for (const [id, step] of steps.entries()) {
    if (step?.id !== id || (step.kind === 'trigger') !== (id === 0)) return result;
    const parent = step.parent;
    if (parent !== null && !(Number.isInteger(parent) && parent > 0 && parent < id)) return result;
    const owner = parent === null ? null : steps[parent].kind === 'subflow' ? parent : owners[parent];
    owners.push(owner);
    scopes.get(owner).push(step);
    if (step.kind === 'subflow') scopes.set(id, []);
  }

  // The saved V2 reader represents an unsupported control as "unknown".
  // An Exit Loop marker can occupy its own ordinal inside a verified loop,
  // without assigning any effect or inferring a decision from its label.
  function compatible(step,node) {
    if (kinds.has(step.kind)) return has(node,kinds.get(step.kind));
    if (step.kind !== 'unknown' || !has(node,'exitloop')) return false;
    for (let p=step.parent; p!==null && steps[p].kind!=='subflow'; p=steps[p].parent) {
      if (steps[p].kind==='loop') return true;
    }
    return false;
  }
  function match(scope, sequence) {
    const expected = scopes.get(scope), cards = new Map();
    // Only the verified sub-flow-designer route has a synthetic ordinal 0.
    // Never skip a missing Trigger on the normal Flow route.
    let index = scope === null && subflow === true ? 1 : 0;
    function walk(stack, parent) {
      if (!stack) return false;
      for (const unit of children(stack, 'unit')) {
        const node = one(one(unit, 'card-box'), 'node');
        if (!node?.isConnected) return false;
        if (has(node, 'stage')) continue;
        const step = expected[index++];
        if (!step || step.parent !== parent || !compatible(step,node) ||
            has(node, 'substep') !== (scope !== null)) return false;
        const number = one(node, 'step-number');
        if (step.id === 0 ? number : number?.textContent !== String(index - (scope === null ? 1 : 0))) return false;
        if (node.tagName !== 'BUTTON' && (scope === null || node.tagName !== 'DIV' || step.kind === 'subflow')) return false;
        const body = one(unit, 'children'), split = one(unit, 'split');
        cards.set(step.id, {node, body});
        if (step.kind === 'subflow') continue;
        if (step.kind === 'if' || step.kind === 'elseif') {
          // Else/Else If are siblings in the projection, drawn in the false lane.
          if (!walk(one(one(split, 'true'), 'sequence'), step.id) ||
              !walk(one(one(split, 'false'), 'sequence'), parent)) return false;
        } else if (split) {
          if (step.kind !== 'parallel' || !has(split, 'parallel-lanes')) return false;
          for (const lane of children(split, 'lane')) if (!walk(one(lane, 'sequence'), step.id)) return false;
        } else if (body && !walk(one(body, 'sequence'), step.id)) return false;
      }
      return true;
    }
    return walk(sequence, scope) && index === expected.length ? cards : null;
  }

  // Commit each definition only after validating its entire tree. An unavailable
  // preview or passive substep can still point to the verified calling button.
  const cards = match(null, root);
  if (!cards) return result;
  for (const step of steps) {
    if (subflow === true && step.id === 0) continue;
    const card = cards.get(step.id);
    if (card?.node.tagName !== 'BUTTON') {
      result.set(step.id, {node: result.get(owners[step.id]).node, folded: true});
      continue;
    }
    const {node, body} = card;
    result.set(step.id, {node, folded: false});
    if (step.kind === 'subflow' && has(body, 'subflow-body') && node.getAttribute('aria-expanded') === 'true' &&
        body.id === node.id + '-body' && node.getAttribute('aria-controls') === body.id) {
      const preview = match(step.id, one(body, 'sequence'));
      if (preview) for (const [id, child] of preview) cards.set(id, child);
    }
  }
  return result;
};
