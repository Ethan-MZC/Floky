// Shared, synchronous ES5 pass over normalized saved Flow definitions.
// describe(step) supplies version-verified operations. A consumer supplies its
// own field metadata and decides which stored ports are inputs, never labels.
// Only numeric occurrence IDs and edge roles are retained in the public graph.
function buildFlokyGraph(flow, describe, hooks) {
  'use strict';
  var sysId = /^[a-f0-9]{32}$/, table = /^[a-z][a-z0-9_]{0,79}$/;
  var field = /^[a-z][a-z0-9_]{0,79}(?:\.[a-z][a-z0-9_]{0,79}){1,12}$/;
  var triggerSources = ['trigger', 'Created_1', 'Updated_1', 'Created or Updated_1'];
  var steps = [{id: 0, parent: null, kind: 'trigger'}], frames = [null], planned = 1, calls = 0;
  var edges = [], linked = {}, incoming = {}, records = {}, lists = {}, items = {}, computed = {};
  var current = 0, scope, frame, visited = false, assigned, remaining = 20000;
  hooks = hooks || {};
  function missing(reason) {
    return hooks.missing ? hooks.missing(reason) : {source: null, via: [], reason: reason};
  }
  function origin(id, path, via) {
    return hooks.field ? hooks.field(id, path, via) : {source: id, path: path, via: via};
  }
  function spend(count) {
    remaining -= count;
    if (remaining < 0) throw hooks.overflow || new Error('Flow graph budget exceeded');
  }
  function edge(from, to, kind) {
    var key = from + ':' + to + ':' + kind;
    if (own(linked, key)) return;
    linked[key] = true;
    edges.push({from: from, to: to, kind: kind});
    if (!incoming[to]) incoming[to] = [];
    incoming[to].push(from);
  }
  // Dependencies include guards and loop collections. They are not necessarily
  // the values sent to a sink. Only the separate source/via chain proves that.
  function upstream(id) {
    var stack = [id], seen = {}, result = [];
    while (stack.length) {
      var at = stack.pop();
      if (own(seen, at)) continue;
      seen[at] = true;
      if (at !== id) result.push(at);
      (incoming[at] || []).forEach(function (from) { stack.push(from); });
    }
    return result.sort(function (a, b) { return a - b; });
  }

  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function matches(pattern, value) { return typeof value === 'string' && pattern.test(value); }
  function has(list, value) { return list.indexOf(value) >= 0; }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function validRows(rows) {
    var ids = {}, previous = 0;
    if (!Array.isArray(rows) || rows.length >= 500) return false;
    for (var n = 0; n < rows.length; n++) {
      var step = rows[n];
      if (!object(step) || !matches(/^[\w-]{1,128}$/, step.id) ||
          has(triggerSources, step.id) || own(ids, '$' + step.id) ||
          typeof step.order !== 'number' || !(step.order > previous) || step.order % 1 !== 0 ||
          (own(step, 'opaque') && typeof step.opaque !== 'boolean') ||
          typeof step.parent !== 'string' || (step.parent && !own(ids, '$' + step.parent)) ||
          !has(['action', 'logic', 'subflow', 'unknown'], step.type)) return false;
      ids['$' + step.id] = true;
      previous = step.order;
    }
    return true;
  }
  // The reader checks ownership, access and absence of transforms. A copied
  // Flow can keep the same pill UUID, so never use a cross-document index.
  function indexPills(rows) {
    var indexed = {};
    if (!Array.isArray(rows) || rows.length > 128) return indexed;
    rows.forEach(function (row) {
      if (!object(row) || !matches(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/, row.id)) return;
      var duplicate = own(indexed, row.id);
      indexed[row.id] = null;
      if (duplicate || Object.keys(row).length !== 2 || !own(row, 'prescription') ||
          typeof row.prescription !== 'string' || row.prescription.length > 373) return;
      var ref = /^\{\{(Created or Updated_1|[\w-]{1,128})\.([\w-]{1,80}(?:\.[\w-]{1,80}){0,12})\}\}$/.exec(row.prescription);
      if (ref && ref[2].length <= 240) indexed[row.id] = {source: ref[1], output: ref[2]};
    });
    return indexed;
  }
  // Assign display IDs per occurrence, reserving room for all callers' siblings.
  // The same saved subflow can run twice with different input bindings.
  function expand(document, parent, chain) {
    // A standalone Subflow has no caller bindings. Keep its input slots empty
    // until an enclosing Flow actually supplies arguments in a separate run.
    var local = {subflow: parent !== null || standalone, indices: {}, bindings: {},
      variables: {}, returns: {}, variableTypes: {}, returnTypes: {}, argumentTypes: {},
      ended: false, pills: indexPills(document.pills)};
    planned += document.steps.length;
    document.steps.forEach(function (step) {
      var id = steps.length, a = describe(step), entry = {step: step, model: a, scope: local};
      steps.push({id: id, parent: step.parent ? local.indices['$' + step.parent] : parent,
        kind: a ? a.kind : step.type === 'action' || step.type === 'subflow' ? step.type : 'unknown'});
      frames.push(entry);
      if (steps[id].parent !== null) edge(steps[id].parent, id, step.parent ? 'control' : 'call');
      local.indices['$' + step.id] = id;
      if (step.type !== 'subflow') return;
      var child = step.child;
      if (!object(child) || !matches(sysId, child.flow) || (own(step, 'target') && step.target !== child.flow) ||
          has(chain, child.flow) || chain.length > 3 || calls >= 12 ||
          !object(child.trigger) || child.trigger.table !== null || !validRows(child.steps) ||
          !child.steps.length || planned + child.steps.length > 500) return;
      calls++;
      entry.child = expand(child, id, chain.concat([child.flow]));
    });
    return local;
  }

  // A conditional output must stay inside its branch. References to future steps,
  // sibling branches, and unknown action outputs never become positive evidence.
  function visible(source) {
    if (!source || source >= current) return false;
    // A loop's item exists only inside that loop, even if a sibling could
    // otherwise see the loop step. Nested calls must bind it as an argument.
    var boundary = items[source] ? source : steps[source].parent;
    var parent = steps[current].parent;
    while (parent !== null && parent !== boundary) parent = steps[parent].parent;
    return parent === boundary;
  }
  // SDK Flow pills can carry a type annotation. It is never a policy label,
  // a mask or an alternative source. Reject pipes with executable/unknown
  // modifiers, malformed segments and extra metadata rather than slicing.
  function reference(raw) {
    if (typeof raw !== 'string' || raw.length > 397) return null;
    var token = /^\{\{fd_transform:([a-f0-9-]{36})\}\}$/.exec(raw);
    if (token) return scope.pills[token[1]] || null;
    var m = /^\{\{(Created or Updated_1|[\w-]{1,128})\.([\w.-]{1,240})(?:\|(string|boolean|integer|decimal|choice|reference|documentid|records|glide_date|glide_date_time))?\}\}$/.exec(raw);
    if (!m || !/^[\w-]{1,80}(?:\.[\w-]{1,80}){0,12}$/.test(m[2])) return null;
    return {source: m[1], output: m[2], type: m[3]};
  }
  // Facts keep domain-specific metadata opaque. A direct binding can be
  // dot-walked later. A transformation or an interpolation cannot.
  function forward(fact, direct, transform) {
    if (fact.via.length >= 16) return missing('partial');
    var next = {};
    Object.keys(fact).forEach(function (key) {
      if (direct || key !== 'path') next[key] = fact[key];
    });
    next.via = fact.source === null ? [] : fact.via.concat([current]);
    // A literal or a Script Step field read starts at its first binding.
    // A direct log inside the same action has no preceding step.
    if ((fact.literal || fact.scriptRead) && fact.source === null) next.source = current;
    if (transform) transform(next);
    return next;
  }
  function resolveSlot(slots, output, result) {
    var name = output.split('.')[0], suffix = output.slice(name.length);
    var bound = slots['$' + name];
    if (!bound || !bound.length) { result.push(missing('reference')); return; }
    spend(bound.length);
    var first = bound[0];
    if (!suffix || (bound.length === 1 && hooks.atomic && hooks.atomic(first))) {
      bound.forEach(function (fact) { result.push(fact); });
    } else if (bound.length === 1 && !first.scalar && first.path && field.test(first.path + suffix)) {
      result.push(origin(first.source, first.path + suffix, first.via));
    } else {
      result.push(missing('unsupported'));
    }
  }
  function resolve(ref, result) {
    var source = ref.source, output = ref.output;
    var id = scope.indices['$' + source];
    var variable = source === 'flow_variable' || source === 'flow_var';
    var parameter = scope.subflow && has(['subflow', 'inputs', 'subflow_inputs'], source);
    if (variable || parameter) {
      if (id) { result.push(missing('reference')); return; }
      resolveSlot(variable ? scope.variables : scope.bindings, output, result);
      return;
    }
    if (has(triggerSources, source)) {
      if (scope.subflow) { result.push(missing('reference')); return; }
      id = 0;
    } else {
      if (!visible(id)) { result.push(missing('reference')); return; }
      if (frames[id].child) {
        resolveSlot(frames[id].child.returns, output, result);
        return;
      }
      if (computed[id]) {
        var facts = computed[id]['$' + output];
        if (!facts) { result.push(missing('dynamic')); return; }
        spend(facts.length);
        facts.forEach(function (fact) { result.push(fact); });
        return;
      }
    }
    var record = items[id] || records[id];
    if (!record) { result.push(missing('reference')); return; }
    if (!matches(table, record.table) ||
        (output !== record.port && output.indexOf(record.port + '.') !== 0)) {
      result.push(missing('dynamic')); return;
    }
    if (output === record.port && ref.type && !has(['reference','documentid'], ref.type)) {
      result.push(missing('unsupported')); return;
    }
    var path = record.table + output.slice(record.port.length);
    if (output !== record.port && !field.test(path)) { result.push(missing('unsupported')); return; }
    result.push(items[id] ? origin(record.source, path, [id]) : origin(id, path, []));
  }
  function scan(raw, result, usage) {
    if (typeof raw !== 'string') return false;
    var direct = false, used = {}, first = result.length;
    var rest = raw.replace(/\{\{[^{}]{1,393}\}\}/g, function (pill, offset) {
      spend(1);
      direct = pill === raw;
      var ref = reference(pill);
      if (!ref || ref.type === 'records' || raw.charAt(offset - 1) === '{' || raw.charAt(offset + pill.length) === '}') {
        result.push(missing('unsupported'));
      } else if (!own(used, pill)) {
        if (pill.indexOf('{{fd_transform:') === 0) used[pill] = true;
        resolve(ref, result);
        if (direct && ref.type && !has(['reference','documentid'], ref.type)) {
          // Preserve the field classification, but do not dot-walk a scalar
          // through a later binding. Do not mutate a shared computed fact.
          for (var n = first; n < result.length; n++) {
            var fact = result[n], copy = {};
            Object.keys(fact).forEach(function (k) { copy[k] = fact[k]; });
            copy.scalar = true;
            result[n] = copy;
          }
        }
      }
      return '';
    });
    if (/\{\{|\}\}/.test(rest)) result.push(missing('unsupported'));
    // Check only static pieces of stored values. Joining them could invent an
    // address across two unrelated placeholders. Never inspect guard labels
    // or count an email recipient as data included in the message.
    if (hooks.literals && usage !== 'condition' && usage !== 'target' && !direct) {
      var pieces = raw.split(/\{\{[^{}]{1,393}\}\}/g);
      if (pieces.length > 65) result.push(missing('partial'));
      else hooks.literals(pieces, usage).forEach(function (m) { result.push(m); });
    }
    for (var i = first; i < result.length; i++) {
      var fact = result[i];
      if (fact.source !== null) edge(fact.via.length ? fact.via[fact.via.length - 1] : fact.source,
        current, usage || 'value');
    }
    return direct;
  }
  function collection(raw) {
    var ref = reference(raw), id = producer(ref);
    if (!lists[id] || !visible(id) || ref.output !== 'Records' ||
        (ref.type && ref.type !== 'records') || steps[current].kind !== 'loop') return false;
    // Derive the item table from the producing lookup, never its filters.
    items[current] = {source: id, table: lists[id], port: 'item'};
    edge(id, current, 'items');
    return true;
  }
  function producer(ref) {
    if (!ref || has(['flow_var','flow_variable','inputs','subflow_inputs','subflow'], ref.source)) return null;
    return scope.indices['$' + ref.source];
  }
  function recordRef(raw, name) {
    var ref = reference(raw), id = producer(ref), r = items[id] || records[id];
    if (!r || !visible(id) || r.table !== name || r.port !== ref.output ||
        (ref.type && !has(['reference','documentid'], ref.type))) return false;
    edge(id, current, 'record');
    return true;
  }
  // A declaration says which scalar may be compared, never what value was
  // written or whether the producer is safe. Keep it out of resolve/scan.
  function control(raw) {
    var ref = reference(raw);
    if (!ref || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,79}$/.test(ref.output)) return null;
    var key = '$' + ref.output, id = scope.indices['$' + ref.source], type, port;
    if (has(['flow_variable','flow_var'], ref.source)) {
      if (id) return null;
      port = scope.variableTypes[key];
    } else if (scope.subflow && has(['subflow','inputs','subflow_inputs'], ref.source)) {
      if (id) return null;
      port = scope.argumentTypes[key];
    } else {
      if (!visible(id)) return null;
      var source = frames[id], model = source.model;
      if (source.child) port = source.child.returnTypes[key];
      else if (model && model.controls && own(model.controls, key)) {
        if (model.kind === 'lookup' && !(records[id] || lists[id])) return null;
        type = model.controls[key];
      }
    }
    if (port) type = port.type;
    if (!has(['integer','boolean','string','choice'], type) || (ref.type && ref.type !== type)) return null;
    spend(1);
    edge(port ? port.id : id, current, 'control');
    return type;
  }
  function bind(name, facts, direct, type) {
    var slots = frame.child.bindings, key = '$' + name, duplicate = own(slots, key);
    frame.child.argumentTypes[key] = !duplicate && type ? {id: current, type: type} : null;
    slots[key] = duplicate ? null : facts.map(function (f) {
      return f.source === current ? f : forward(f, direct);
    });
    return !duplicate;
  }
  // Reaching definitions for straight-line assignments. A write
  // behind a guard may or may not replace the prior value. Kill that binding
  // at the join. Never borrow it from another invocation or a sibling branch.
  function assign(values, types) {
    var returning = steps[current].kind === 'assign_outputs';
    var store = returning ? scope.returns : scope.variables;
    var ports = returning ? scope.returnTypes : scope.variableTypes;
    var keys = Object.keys(values), pending = {}, issue = null;
    var declarations = {};
    if (returning && !scope.subflow) return 'unsupported';
    keys.forEach(function (key) {
      var value = values[key], refs = [];
      pending[key] = null;
      var type = types && types[key];
      if (has(['boolean','integer','choice','string'], type)) {
        // Conditional scalar writes establish the port for a later test,
        // never a reaching value. Same-pack aliases have no execution order.
        var ref = reference(value);
        var selfRead = ref && !returning && has(['flow_var','flow_variable'], ref.source) &&
          own(values, '$' + ref.output.split('.')[0]);
        if (ref && !selfRead && control(value) === type) {
          declarations[key] = type;
          return;
        }
        if ((type === 'boolean' && /^(?:true|false|0|1)$/.test(String(value))) ||
            (type === 'integer' && /^-?\d{1,15}$/.test(String(value)))) {
          declarations[key] = type;
          return;
        }
        if ((type === 'string' || type === 'choice') && typeof value === 'string' &&
            /^[^{}^\r\n]{0,256}$/.test(value) && hooks.literals &&
            !hooks.literals([value], returning ? 'return' : 'variable').length) {
          declarations[key] = type;
          return;
        }
      }
      if (typeof value === 'boolean' || (typeof value === 'number' && isFinite(value))) return;
      var direct = scan(value, refs, returning ? 'return' : 'variable');
      if (!refs.length && matches(/^(?:true|false|-?\d{1,20}(?:\.\d{1,16})?)$/, value)) return;
      // Keep all dependencies of a bounded join, without conferring record
      // semantics on its result. Unknown pieces cannot authorize a transfer.
      var joined = typeof value === 'string' && refs.length >= 2 &&
        /^[\s,;:|._/#-]*$/.test(value.replace(/\{\{[^{}]{1,393}\}\}/g, ''));
      if (!refs.length || refs.length > 32 ||
          (!direct && !joined && !refs.some(function (f) { return f.literal; })) ||
          refs.some(function (f) { return (!f.literal && f.source === null) || (f.reason && !f.path); })) {
        issue = 'unsupported';
        return;
      }
      if (frame.step.parent || (returning && scope.ended)) {
        issue = issue || 'conditional';
        return;
      }
      // A simultaneous read/write of a variable in this same pack has no
      // proven order. A copied compound pill must obey the same restriction.
      if (!returning && keys.length > 1) {
        var aliases = /\{\{(?:flow_variable|flow_var)\.([\w-]+)/g, input, conflict = false;
        while ((input = aliases.exec(value))) if (own(values, '$' + input[1])) conflict = true;
        if (conflict || value.indexOf('{{fd_transform:') >= 0) {
          issue = 'unsupported';
          return;
        }
      }
      spend(refs.length);
      pending[key] = refs.map(function (fact) {
        var next = forward(fact, direct && refs.length === 1);
        if (next.source === null) issue = 'partial';
        return next;
      });
    });
    keys.forEach(function (key) {
      store[key] = issue ? null : pending[key];
      // Preserve independent typed siblings for control only. An invalid
      // or contradictory writer cannot be repaired by a later branch.
      var type = declarations[key], prior = ports[key];
      ports[key] = type && (!own(ports,key) || (prior && prior.type === type)) ?
        {type: type, id: current} : null;
    });
    assigned = true;
    return issue;
  }

  function compute(port, facts, transform) {
    spend(facts.length);
    if (!computed[current]) computed[current] = {};
    computed[current]['$' + port] = facts.map(function (f) { return forward(f, false, transform); });
  }
  // Resolve an Action's internal dependencies at the call site. Only verified
  // outputs can become later sources. Logging is a separate effect, not an output.
  function action(summary, bindings, log) {
    var reads = summary.reads && summary.reads.fields, readable = {};
    if (Array.isArray(reads) && reads.length <= 256) reads.forEach(function (row) {
      if (row && row.use === 'read' && matches(field, row.path)) readable[row.path] = true;
    });
    function facts(deps) {
      var result = [], conditional = has(deps, ':conditional');
      deps.forEach(function (input) {
        if (input === ':conditional') return;
        if (input === ':partial') { result.push(missing('partial')); return; }
        if (input.charAt(0) === '@') {
          spend(1);
          var path = input.slice(1);
          if (!hooks.scriptField || !own(readable, path)) { result.push(missing('opaque')); return; }
          var fact = hooks.scriptField(path);
          fact.scriptRead = true;
          fact.conditional = true;
          result.push(fact);
          return;
        }
        if (input.charAt(0) === ':') {
          result.push(hooks.constant ? hooks.constant(input.slice(1)) : missing('opaque'));
          return;
        }
        var bound = bindings[input];
        if (!bound || !bound.length) result.push(missing('reference'));
        else {
          spend(bound.length);
          bound.forEach(function (fact) { result.push(fact); });
        }
      });
      if (!conditional) return result;
      // Dependencies from a branch are possibilities. Do not mutate the
      // original input, which another output can pass through unconditionally.
      if (!result.length) return [missing('opaque')];
      return result.map(function (fact) {
        var copy = {};
        Object.keys(fact).forEach(function (key) { copy[key] = fact[key]; });
        copy.conditional = true;
        return copy;
      });
    }
    summary.logs.forEach(function (deps) { log(facts(deps)); });
    Object.keys(summary.outputs).forEach(function (key) {
      var values = facts(summary.outputs[key]);
      compute(key.slice(1), values.length ? values : [missing('unclassified')]);
    });
  }

  // A visitor supplies normalized semantics in step order. Each occurrence
  // owns a distinct environment, so the pass is linear in the bounded graph
  // plus the number of materialized paths. No script evaluation or I/O.
  function walk(visit) {
    if (visited) throw new Error('Flow graph already evaluated');
    visited = true;
    var cursor = {
      scan: scan, control: control, collection: collection, recordRef: recordRef, bind: bind, assign: assign,
      record: function (name, port) { records[current] = {table: name, port: port}; },
      list: function (name) { if (matches(table, name)) lists[current] = name; },
      compute: compute, action: action
    };
    for (current = 1; current < frames.length; current++) {
      frame = frames[current];
      scope = frame.scope;
      assigned = false;
      cursor.hasChild = !!frame.child;
      visit(current, frame.step, frame.model, cursor);
      var kind = steps[current].kind;
      if (kind === 'end') scope.ended = true;
      if (!assigned) {
        // An unreadable writer can replace an arbitrary earlier binding.
        if (kind === 'set_variables' || kind === 'unknown') {
          scope.variables = {};
          scope.variableTypes = {};
        }
        if (kind === 'assign_outputs' || kind === 'unknown') {
          scope.returns = {};
          scope.returnTypes = {};
        }
      }
    }
  }

  if (!object(flow) || !matches(sysId, flow.flow) || !object(flow.trigger) || !validRows(flow.steps)) {
    return null;
  }
  var standalone = own(flow, 'rootIsSubflow') && flow.rootIsSubflow === true;
  if (standalone && flow.trigger.table !== null) return null;
  // Ordinal 0 is reserved by v1, even when there is no trigger record.
  if (!standalone) records[0] = {table: flow.trigger.table, port: 'current'};
  expand(flow, null, [flow.flow]);
  return {steps: steps, edges: edges, upstream: upstream, walk: walk};
}
