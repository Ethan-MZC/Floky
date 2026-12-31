// Embedded in the customer's Scripted REST resource. ES5, no instance or network access.
function analyzeFlokySecurity(flow, policy, role, includeBindings, onField, resolveInclude) {
  'use strict';
  var sysId = /^[a-f0-9]{32}$/, port = /^[a-zA-Z_][a-zA-Z0-9_-]{0,79}$/;
  var table = /^[a-z][a-z0-9_]{0,79}$/;
  var field = /^[a-z][a-z0-9_]{0,79}(?:\.[a-z][a-z0-9_]{0,79}){1,12}$/;
  var optional = {wallet_address:false, rpc_endpoint:false};
  var categories = ['contact', 'identifier', 'personal', 'internal', 'credential', 'financial', 'free_text']
    .concat(Object.keys(optional));
  var channels = ['http', 'email', 'log', 'write'];
  var core = /* CORE_MODELS */ {};
  var branches = ['if', 'elseif', 'else', 'loop', 'parallel', 'end', 'set_variables', 'assign_outputs'];
  var decisions = {}, rules = [], findings = [], seen = {}, flowFields = {};
  var overflow = {}, current = 0, steps, cursor;

  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function matches(pattern, value) { return typeof value === 'string' && pattern.test(value); }
  function has(list, value) { return list.indexOf(value) >= 0; }
  function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function requireValid(ok) { if (!ok) throw new Error('Invalid security configuration or snapshot'); }
  function shape(obj, allowed) {
    requireValid(object(obj));
    Object.keys(obj).forEach(function (key) { requireValid(has(allowed, key)); });
  }
  function host(value) {
    return typeof value === 'string' && value.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value);
  }
  function ruleKey(category, channel, destination, masked) {
    return [category, channel, destination, masked].join('|');
  }
  function validateAction(key) {
    var a = policy.actions[key], keys = ['kind', 'snapshot'], names = [];
    requireValid(matches(sysId, key) && object(a) && (has(channels, a.kind) ||
      has(branches, a.kind) || has(['lookup', 'transform', 'script'], a.kind)));
    if (own(a, 'snapshot')) requireValid(matches(sysId, a.snapshot));
    function ports(name) {
      keys.push(name);
      var list = a[name];
      requireValid(Array.isArray(list) && list.length > 0 && list.length <= 64);
      list.forEach(function (value) {
        requireValid(matches(port, value) && !has(names, value));
        names.push(value);
      });
    }
    if (has(channels, a.kind) || a.kind === 'transform') ports('values');
    if (a.kind === 'email' || a.kind === 'http') ports('targets');
    if (a.kind === 'lookup') {
      keys.push('table', 'output');
      requireValid(matches(port, a.table));
      names.push(a.table);
      if (own(a, 'conditions')) ports('conditions');
      // A list lookup may have verified filter ports but no single record output.
      requireValid(own(a, 'output') ? matches(port, a.output) : own(a, 'conditions'));
    } else if (a.kind === 'transform') {
      keys.push('output', 'masked');
      requireValid(matches(port, a.output));
      requireValid(!own(a, 'masked') || typeof a.masked === 'boolean');
      if (a.masked) requireValid(!!a.snapshot && a.values.length === 1);
    }
    shape(a, keys);
  }
  function validateFields(labels, root) {
    requireValid(object(labels));
    Object.keys(labels).forEach(function (key) {
      var category = labels[key];
      requireValid(field.test(key) && has(categories, category));
      // Only credential is unconditionally denied on every channel. Other
      // categories may have different allow rules, so none can replace one.
      if (root && own(policy.fields, key))
        requireValid(category === policy.fields[key] || category === 'credential');
      // A field classification on a different root must not opt us in.
      if ((!root || root === flow.flow) && own(optional, category)) optional[category] = true;
    });
  }
  function validatePolicy() {
    shape(policy, ['revision', 'fields', 'flowFields', 'actions', 'hosts', 'rules']);
    requireValid(typeof policy.revision === 'number' && policy.revision >= 0 &&
      policy.revision <= 2147483647 && policy.revision % 1 === 0 &&
      object(policy.actions) && object(policy.hosts) &&
      Array.isArray(policy.rules) && policy.rules.length <= 256);
    validateFields(policy.fields, null);
    if (own(policy, 'flowFields')) {
      requireValid(object(policy.flowFields));
      Object.keys(policy.flowFields).forEach(function (root) {
        requireValid(sysId.test(root));
        validateFields(policy.flowFields[root], root);
      });
      // The caller's root stays fixed while walking nested Subflows.
      if (own(policy.flowFields, flow.flow)) flowFields = policy.flowFields[flow.flow];
    }
    Object.keys(policy.hosts).forEach(function (key) {
      requireValid(host(key) && has(['internal', 'partner', 'external'], policy.hosts[key]));
    });
    Object.keys(policy.actions).forEach(validateAction);
    policy.rules.forEach(function (r) {
      shape(r, ['category', 'channel', 'destination', 'masked', 'decision']);
      requireValid(has(categories, r.category) && has(channels, r.channel) &&
        has(['internal', 'partner', 'external'], r.destination) &&
        typeof r.masked === 'boolean' && has(['allow', 'deny'], r.decision) &&
        !(r.category === 'credential' && r.decision === 'allow'));
      var key = ruleKey(r.category, r.channel, r.destination, r.masked);
      requireValid(!own(decisions, key));
      decisions[key] = r.decision;
      if (own(optional, r.category)) optional[r.category] = true;
      // Project individual enum fields. Neither role receives the policy object.
      if (role === 'reviewer') rules.push({category: r.category, channel: r.channel,
        destination: r.destination, masked: r.masked, decision: r.decision});
    });
  }
  function model(step) {
    // Customer pins win, including a mismatch. The SDK describes an exact action
    // version, not every version of a similarly named parent action.
    if (!matches(sysId, step.definition)) return null;
    var key = step.type === 'logic' ? step.definition : step.snapshot;
    var a = own(policy.actions, step.definition) ? policy.actions[step.definition] :
      matches(sysId, key) && (own(policy.actions, key) ? policy.actions[key] : core[key]);
    if (!a && step.type === 'action' && matches(sysId, key) && step.custom) return {kind: 'custom'};
    if (!a && step.type === 'action' && matches(sysId, key) && step.declared)
      return {kind: 'action', controls: step.declared};
    if (!a) return null;
    if (a.snapshot && step.snapshot !== a.snapshot) return null;
    // A filter-only policy can omit Record. Complete only the identical
    // SDK lookup contract. Never alter the policy or override another port.
    var sdk = matches(sysId, key) && core[key];
    // A policy may pin the exact snapshot directly when Studio didn't save
    // a parent. Keep SDK validation of the table, record, template and level
    // when the pinned payload is identical. Never add ports to another map.
    if (step.type === 'action' && sdk && sdk !== a && a.kind === sdk.kind &&
        (sdk.sdkLog || sdk.create || sdk.update) && a.values.length === 1 &&
        a.values[0] === sdk.values[0]) return sdk;
    if (step.type === 'action' && sdk && sdk !== a && sdk.kind === 'lookup' &&
        a.kind === 'lookup' && a.table === sdk.table && a.conditions &&
        a.conditions.length === 1 && a.conditions[0] === sdk.conditions[0] &&
        (!own(a, 'output') || a.output === sdk.output)) return sdk;
    return step.type === (a.exitLoop || a.tryBlock || has(branches, a.kind) ? 'logic' : 'action') ? a : null;
  }
  function mark(source, category, reason) {
    return {source: source, category: category || 'unknown', reason: reason || '', via: [], masked: false};
  }
  function constant(category) {
    // Custom action summaries are constructed before policy resolution.
    // Never emit a new literal category to clients on an older policy.
    if (!has(['credential','contact','personal','financial'], category) &&
        !(own(optional, category) && optional[category])) return mark(null, null, 'opaque');
    var m = mark(null, category);
    m.literal = true;
    return m;
  }
  function literals(pieces, usage) {
    var result = [], found = {};
    pieces.forEach(function (part, index) {
      if (usage === 'endpoint' && !index) {
        // The URL authority is a destination, not an email payload. Embedded
        // username/password syntax is a separate credential indicator.
        if (/^https?:\/\/[^\s/?#@]+:[^\s/?#@]+@/i.test(part)) {
          result.push(constant('credential'));
          found.credential = true;
        }
        part = part.replace(/^https?:\/\/[^/?#]*/i, '');
      }
      // The graph has already recorded malformed delimiters as unsupported.
      if (part.indexOf('{{') >= 0) part = part.slice(0, part.indexOf('{{'));
      if (!part) return;
      var classes = classifyFlokyLiteral(part, optional);
      if (classes === null) {
        if (!found.partial) result.push(mark(null, null, 'partial'));
        found.partial = true;
        return;
      }
      classes.forEach(function (key) {
        if (!found[key]) result.push(constant(key));
        found[key] = true;
      });
    });
    return result;
  }
  // Stable public vocabulary, independent of customer policy order. Only
  // classify an exact, already policy-labelled path (never a suffix match).
  // The table, raw pill, scripts, payload and recipients stay in the instance.
  var contacts = ['caller_id.email', 'assigned_to.email', 'requested_for.email', 'email',
    'caller_id.phone', 'caller_id.mobile_phone', 'phone', 'mobile_phone', 'opened_by.email', 'manager.email'];
  var mailPorts = ['body', 'subject', 'to', 'cc', 'bcc'];
  function addBinding(entry, m, slot) {
    var f = entry.finding;
    if (entry.ambiguous || f.channel !== 'email' || f.status !== 'deny' || f.category !== 'contact' ||
        f.masked || !has(['policy', 'unapproved'], f.reason) || f.destination === 'unknown' ||
        f.source === null || !has(['trigger', 'lookup'], steps[f.source].kind) ||
        !f.via.every(function (id) { return steps[id].kind === 'subflow'; })) return;
    var code = m.path && contacts.indexOf(m.path.slice(m.path.indexOf('.') + 1)) + 1;
    var pairs = f.bindings || [], i = 0;
    if (code && slot && !m.conditional) {
      while (i < pairs.length && (pairs[i][0] < code || (pairs[i][0] === code && pairs[i][1] < slot))) i++;
      if (i < pairs.length && pairs[i][0] === code && pairs[i][1] === slot) return;
      if (pairs.length < 8) {
        pairs.splice(i, 0, [code, slot]);
        f.bindings = pairs;
        return;
      }
    }
    // A merged finding must never look as though its partial list is complete.
    entry.ambiguous = true;
    delete f.bindings;
  }
  function emit(m, channel, destination, slot) {
    var key = ruleKey(m.category, channel, destination, m.masked);
    var status = 'unknown', reason = m.reason;
    if (m.literal) {
      // Pattern matches are evidence for review, never an automatic allow.
      // Credentials retain the mandatory deny even with an unknown endpoint.
      reason = 'dlp';
      status = m.category === 'credential' ? 'deny' :
        channel === 'lookup' || destination === 'unknown' || decisions[key] === 'allow' ? 'review' : 'deny';
    }
    else if (m.category === 'credential') { status = 'deny'; reason = 'credential'; }
    else if (!reason && channel === 'lookup') { status = 'review'; reason = 'input'; }
    else if (!reason && destination === 'unknown') reason = 'dynamic';
    else if (!reason && own(decisions, key)) { status = decisions[key]; reason = 'policy'; }
    else if (!reason) { status = m.category === 'free_text' ? 'review' : 'deny'; reason = 'unapproved'; }
    if (m.conditional && status === 'allow') { status = 'unknown'; reason = 'opaque'; }
    var identity = [current, m.source, m.via.join(','), key, reason].join(':');
    if (!own(seen, identity)) {
      if (findings.length >= 1000) throw overflow;
      var finding = {source: m.source, via: m.via, sink: current, category: m.category, channel: channel,
        destination: destination, status: status, reason: reason, masked: m.masked};
      seen[identity] = {finding: finding};
      findings.push(finding);
    }
    if (includeBindings === true) addBinding(seen[identity], m, slot);
  }
  function gap(reason, channel) { emit(mark(null, null, reason), channel || 'unknown', 'unknown'); }

  function classified(id, path, via) {
    if (typeof onField === 'function' && field.test(path))
      onField(path,{step:current,kind:'pill',use:'read',method:''});
    var labels = own(flowFields, path) ? flowFields : policy.fields;
    var m = own(labels, path) ? mark(id, labels[path]) : mark(id, null, 'unclassified');
    // A whole record or a reference can be passed into a child, which reads
    // only selected fields. Keep the path on the server until that read.
    m.path = path;
    m.via = via;
    return m;
  }
  function partialFields() {
    if (typeof onField === 'function' && onField.partial) onField.partial();
  }
  function scriptFields(reads) {
    if (!reads) return;
    if (reads.partial) partialFields();
    if (typeof onField !== 'function') return;
    reads.fields.forEach(function (f) {
      if (field.test(f.path)) onField(f.path,{step:current,kind:f.include?'include':'script',
        use:f.use,method:f.include || ''});
    });
  }
  function scriptField(path) {
    var labels = own(flowFields,path) ? flowFields : policy.fields;
    // A script-local read has no trigger/lookup ordinal. Keep evidence for
    // denials without granting an allow on an unverified branch.
    var fact = own(labels,path) ? mark(null,labels[path]) : mark(null,null,'unclassified');
    fact.conditional = true;
    return fact;
  }
  function readFacts(input) {
    var facts = input.reads.returns.map(scriptField);
    (input.reads.inputReturns || []).forEach(function (tag) {
      if (tag.charAt(0) === ':') facts.push(constant(tag.slice(1)));
    });
    if (input.reads.partial || !facts.length) facts.push(mark(null,null,'opaque'));
    if (input.protectedValue) facts.push(mark(null,'credential'));
    return facts;
  }
  function classifyHost(value) {
    var domain = value.toLowerCase();
    if (!host(domain)) return 'unknown';
    return own(policy.hosts, domain) ? policy.hosts[domain] : 'external';
  }
  function targets(kind, value, destinations) {
    function add(d) { if (!has(destinations, d)) destinations.push(d); }
    if (typeof value !== 'string') { add('unknown'); return; }
    if (kind === 'http') {
      var url = /^https:\/\/([a-z0-9.-]+)(?:[/?#][^\s\\]*)?$/i.exec(value);
      add(url ? classifyHost(url[1]) : 'unknown');
    } else {
      value.split(/[,;]/).forEach(function (address) {
        var match = /^[a-z0-9.!#$%&'*+\/=?^_|~-]+@([a-z0-9.-]+)$/i.exec(address.trim());
        add(match ? classifyHost(match[1]) : 'unknown');
      });
    }
  }

  // Inspect only the stored input value. Labels, parameter schemas and inactive
  // scripts can contain pill-like text which must not become a data-flow edge.
  function read(item, allowInline) {
    if (!object(item)) return {reason: 'partial'};
    var p = object(item.parameter) ? item.parameter : {};
    var name = item.name || p.name, v = item.value;
    if (!matches(port, name) || (p.name && name !== p.name)) return {reason: 'partial'};
    var inline = allowInline && (item.scriptActive === true || item.scriptActive === 'true');
    if (inline) {
      // Never reuse the dormant value behind an active script.
      // Studio stores V2 inline code either directly or keyed by input port.
      // Require both active flags for the nested form and never select a sibling.
      var code = item.script;
      if (object(code)) {
        var entry = own(code,name) && code[name];
        code = object(entry) && (entry.scriptActive === true || entry.scriptActive === 'true') &&
          own(entry,'script') ? entry.script : null;
      }
      var summary = typeof code === 'string' && analyzeFlokyScript(code, 'inline');
      var reads = !summary && typeof code === 'string' && analyzeFlokyReads(code, 'inline', resolveInclude);
      if (reads) {
        scriptFields(reads);
        if (reads.logs.length || (reads.inputLogs && reads.inputLogs.length)) {
          // Inline side effects are not the outer action's payload.
          reads.partial = true;
          partialFields();
        }
        v = null;
      } else if (!summary) { partialFields(); return {name: name, reason: 'opaque'}; }
      else v = summary.fixed ? null : '{{' + summary.selector + '}}';
    }
    if ((!inline && item.scriptActive != null && item.scriptActive !== false && item.scriptActive !== 'false') ||
        /script/i.test(p.type || '') || /script/i.test(item.type || '') ||
        (typeof v === 'string' && /javascript\s*:|fd_script\s*:|fd_data\.|\bfunction\s*\(|["']?scriptActive["']?\s*:\s*["']?true|\$\{/i.test(v))) {
      return {name: name, reason: 'opaque'};
    }
    if ((!inline && !own(item, 'value')) || item.transform || item.variable || (item.children && item.children.length) ||
        (v !== null && !has(['string', 'number', 'boolean'], typeof v)) ||
        (typeof v === 'string' && v.length > 65536)) return {name: name, reason: 'unsupported'};
    var protectedType = /^(?:password2?|encrypted|securestring|credential)$/i;
    return {name: name, value: v, reads: reads, fixed: inline && summary && summary.fixed, protectedValue: item.sensitive === true || p.sensitive === true ||
      item.sensitive === 'true' || p.sensitive === 'true' ||
      matches(protectedType, item.type) || matches(protectedType, p.type)};
  }
  function bindInputs(step) {
    if (!cursor.hasChild) { gap(step.target || step.child ? 'partial' : 'unsupported'); return; }
    if (step.child.trigger.opaque === true) gap('opaque');
    if (!Array.isArray(step.inputs) || step.inputs.length > 256) { gap('partial'); return; }
    step.inputs.forEach(function (item) {
      var input = read(item, true), marks = [], direct = false;
      if (!input.name) { gap(input.reason || 'partial'); return; }
      if (input.reason) gap(input.reason);
      else if (input.reads) marks = readFacts(input);
      else if (input.fixed || (input.value != null && input.value !== '')) {
        if (input.protectedValue) marks.push(mark(current, 'credential'));
        else if (input.fixed) marks = input.fixed.map(constant);
        else {
          direct = cursor.scan(input.value, marks, 'argument') && marks.length === 1;
          if (!marks.length) marks.push(mark(null, null, 'unclassified'));
          marks.forEach(function (m) { if (m.reason && !m.path) gap(m.reason); });
        }
      }
      var type = !input.reason && !input.fixed && !input.protectedValue && item.parameter && item.parameter.type;
      if (type && direct && cursor.control(input.value) !== type) type = null;
      if (type && !direct && !(type === 'string' && matches(/^[\w .-]{1,128}$/, input.value))) type = null;
      if (!cursor.bind(input.name, marks, direct, type)) gap('partial');
    });
  }
  // A guard is evidence about control flow only. Never evaluate it or treat
  // its operands as a transfer. Resolve pills in the current call and branch.
  function guard(value) {
    if (typeof value !== 'string' || !value || value.length > 4096) return false;
    var terms = value.replace(/\^EQ$/, '').split(/\^OR|\^NQ|\^/);
    if (terms.length > 16) return false;
    function operand(raw) {
      if (raw.charAt(0) !== '{') return true;
      if (cursor.control(raw)) return true;
      var refs = [];
      return cursor.scan(raw, refs, 'condition') && refs.length === 1 && refs[0].source !== null &&
        (!refs[0].reason || !!refs[0].path);
    }
    return terms.every(function (term) {
      var match = /^(\{\{[^{}]{1,373}\}\}|[a-z][a-z0-9_.]{0,159})(?:ISEMPTY|ISNOTEMPTY|(?:!=|>=|<=|=|>|<|LIKE|STARTSWITH|ENDSWITH)(\{\{[^{}]{1,373}\}\}|[\w .-]{1,128}))$/.exec(term);
      return !!match && operand(match[1]) && (!match[2] || operand(match[2]));
    });
  }
  function inspectLogic(step, kind) {
    var data = step.logic, inputs = {}, assignments = {}, types = {};
    if (step.opaque || data.condition === null) { gap('opaque'); return; }
    if (data.unsupported || (data.variables && kind !== 'set_variables') ||
        (data.outputsToAssign && kind !== 'assign_outputs')) { gap('unsupported'); return; }
    function collect(items, values) {
      return items.every(function (item) {
        var input = read(item), key = '$' + input.name;
        if (input.reason || input.protectedValue || own(values, key)) {
          gap(input.reason || 'unsupported');
          return false;
        }
        values[key] = input.value;
        if (values === assignments && object(item.parameter) &&
            (!item.type || item.type === item.parameter.type)) types[key] = item.parameter.type;
        return true;
      });
    }
    if (!collect(step.inputs, inputs)) return;
    var keys = Object.keys(inputs);
    if (kind === 'if' || kind === 'elseif') {
      if (keys.some(function (key) { return key !== '$condition' && key !== '$condition_name'; })) gap('unsupported');
      var condition = data.condition || inputs.$condition;
      if ((data.condition && own(inputs, '$condition') && inputs.$condition !== data.condition) ||
          !guard(condition)) gap('opaque');
      return;
    }
    if (data.condition) { gap('opaque'); return; }
    if (kind === 'loop') {
      if (keys.length !== 1 || !cursor.collection(inputs.$items)) gap('unsupported');
      return;
    }
    if (kind === 'set_variables' || kind === 'assign_outputs') {
      // V2 may mirror variables in inputs. Inspect both copies. A literal
      // assignment proves neither the value nor the safety of a later read.
      var variables = kind === 'set_variables';
      var rows = variables ? data.variables : data.outputsToAssign;
      // The graph knows whether this occurrence belongs to a Subflow, even
      // when a standalone return has no parent card.
      if (!rows || !rows.length || (!variables && keys.length)) {
        gap('unsupported'); return;
      }
      if (!collect(rows, assignments)) return;
      var names = Object.keys(assignments);
      if (keys.length && (names.length !== keys.length || keys.some(function (key) {
        return !own(assignments, key) || inputs[key] !== assignments[key];
      }))) { gap('unsupported'); return; }
      var issue = cursor.assign(assignments, types);
      if (issue) gap(issue);
      return;
    }
    // Else, End Flow and parallel containers have no guard or input ports.
    if (keys.length) gap('unsupported');
  }

  function updateRecord(inputs, model) {
    var name = inputs['$' + model.table], record = inputs.$record;
    if (!matches(table, name)) return false;
    if (model.create) return !own(inputs, '$record');
    if (typeof record !== 'string') return false;
    return sysId.test(record) || cursor.recordRef(record, name);
  }
  function updateTemplate(value, marks) {
    if (typeof value !== 'string' || value.length > 8192) return false;
    var fields = {}, parts = value.replace(/\^EQ$/, '').split('^');
    if (parts.length > 64 || !parts.every(function (part) {
      var pair = /^([a-z][a-z0-9_]{0,79})=([^=][\s\S]*)$/.exec(part);
      if (!pair || own(fields, pair[1])) return false;
      var text = pair[2].replace(/\{\{[^{}]{1,393}\}\}/g, '');
      if (/[{}\x00]/.test(text) || (!text && !/^\{\{[^{}]{1,393}\}\}$/.test(pair[2]))) return false;
      fields[pair[1]] = true;
      return true;
    })) return false;
    // Inspect each assignment separately, keeping the key for credential
    // detection. A pill in one field cannot account for another field's text.
    parts.forEach(function (part) {
      var rhs = part.slice(part.indexOf('=') + 1), before = marks.length;
      cursor.scan(part, marks, 'payload');
      if (marks.length === before || (rhs.indexOf('{{') >= 0 && !/^\{\{[^{}]{1,393}\}\}$/.test(rhs))) {
        marks.push(mark(null, null, 'literal'));
      }
    });
    return true;
  }
  function inspectCustom(step) {
    var summary = step.custom, bindings = {};
    scriptFields(summary.reads);
    if (summary.opaque || step.opaque) partialFields();
    else if (summary.reads && summary.reads.partial) gap('partial');
    if (!step.opaque && summary.opaque && summary.http) { gap('rest'); return; }
    if (!step.opaque && summary.opaque && summary.scoped) { gap('scoped'); return; }
    if (summary.opaque || step.opaque) { gap('opaque'); return; }
    if (step.inputs.length !== summary.inputs.length) { gap('partial'); return; }
    for (var i = 0; i < step.inputs.length; i++) {
      var input = read(step.inputs[i], true), key = '$' + input.name;
      if (input.reason || !has(summary.inputs, key) || own(bindings, key)) {
        gap(input.reason || 'partial'); return;
      }
      var facts = [];
      if (input.reads) facts = readFacts(input);
      else if (input.protectedValue) facts.push(mark(null, 'credential'));
      else if (input.fixed) facts = input.fixed.map(constant);
      else if (input.value != null && input.value !== '') {
        cursor.scan(input.value, facts, 'argument');
        if (!facts.length) facts.push(mark(null, null, 'unclassified'));
      }
      if (!facts.length) { gap('partial'); return; }
      for (var j = 0; j < facts.length; j++) {
        if (facts[j].reason === 'reference' || facts[j].reason === 'unsupported') {
          gap(facts[j].reason); return;
        }
      }
      bindings[key] = facts;
    }
    cursor.action(summary, bindings, function (facts) {
      if (!facts.length) facts.push(mark(null, null, 'literal'));
      facts.forEach(function (fact) { emit(fact, 'log', 'internal'); });
    });
  }
  function inspect(id, step, a, context) {
    current = id;
    cursor = context;
    var kind = steps[current].kind;
    // A condition can run code independently of the action's explicit inputs.
    // Report that gap once without treating its guard as a transferred value.
    if (step.opaque === true) gap('opaque');
    if (kind === 'subflow') { bindInputs(step); return; }
    // An SDK output or frozen declaration does not describe side effects.
    if (a && a.kind === 'action') { gap('unmapped'); return; }
    if (!a) {
      if (step.logic && step.logic.missing) gap('opaque');
      // A conflicting customer pin is distinct from absent action semantics.
      var unmapped = step.type === 'action' && !own(policy.actions, step.definition) &&
        !own(policy.actions, step.snapshot) && !own(core, step.snapshot);
      gap(unmapped ? 'unmapped' : 'unsupported'); return;
    }
    if (kind === 'script') { gap('opaque'); return; }
    var sink = has(channels, kind), channel = sink ? kind : 'unknown', sdkWrite = a.update || a.create;
    if (!Array.isArray(step.inputs) || step.inputs.length > 256) { gap('partial', channel); return; }
    if (a.tryBlock) {
      if (!object(step.logic)) gap('unsupported');
      else inspectLogic(step, kind);
      return;
    }
    if (a.exitLoop) {
      // Exit applies to the nearest loop in this invocation. A caller's
      // loop cannot be its target. Keep the existing wire kind and do not
      // mark the whole Flow as ended or certify the loop's collection.
      var parent = steps[current].parent;
      while (parent !== null && !has(['loop', 'subflow'], steps[parent].kind)) parent = steps[parent].parent;
      if (parent === null || steps[parent].kind !== 'loop' || !object(step.logic)) gap('unsupported');
      else inspectLogic(step, kind);
      return;
    }
    if (kind === 'custom') { inspectCustom(step); return; }
    if (step.logic && has(branches, kind)) { inspectLogic(step, kind); return; }
    var names = {}, marks = [], slots = [], destinations = [], lookupTable, incomplete = false;
    function missing(reason, target) {
      incomplete = true;
      if (target && !has(destinations, 'unknown')) destinations.push('unknown');
      if (sink) marks.push(mark(null, null, reason));
      else gap(reason);
    }
    step.inputs.forEach(function (item) {
      var input = read(item, !sdkWrite && (sink || kind === 'transform')), name = input.name, value = input.value;
      var target = a.targets && has(a.targets, name);
      // Studio omits the value key for an unused field selector (e.g. sort_column).
      if (input.reason === 'unsupported' && kind === 'lookup' && a.conditions &&
          name === 'sort_column' && name !== a.table && !has(a.conditions, name) && item.parameter &&
          item.parameter.type === 'field_name' && !own(item, 'value') &&
          !item.variable && !item.transform && !(item.children && item.children.length)) return;
      if (input.reason) { missing(input.reason, target); return; }
      if (own(names, '$' + name)) { missing(sdkWrite ? 'unsupported' : 'partial', target); return; }
      names['$' + name] = value;
      if (a.sdkLog && name !== 'log_message') {
        // The level is an enum, not a second message or a data source.
        if (name !== 'log_level' || input.protectedValue || !has(['info', 'warn', 'error'], value)) missing('unsupported');
        return;
      }
      if (input.reads) {
        if (target || !a.values || !has(a.values, name)) missing('opaque', target);
        else marks = marks.concat(readFacts(input));
        return;
      }
      if (sdkWrite && name !== a.values[0]) {
        // Only Create Task has a 'wait' control. A dynamic control cannot
        // serve as evidence for a safe write, even beside a known template.
        var wait = a.task && name === 'wait' && has([true, false, 'true', 'false', '1', '0', 1, 0], value);
        if (input.protectedValue || (name !== a.table && !(a.update && name === 'record') && !wait)) missing('unsupported');
        return;
      }
      if (input.fixed) {
        if (target || !a.values || !has(a.values, name)) missing('opaque', target);
        else if (input.protectedValue) marks.push(mark(null,'credential'));
        else input.fixed.forEach(function (label) { marks.push(constant(label)); });
        return;
      }
      if (value == null || value === '') return;
      if (kind === 'lookup') {
        if (name === a.table && !input.protectedValue && matches(table, value)) lookupTable = value;
        if (a.conditions && has(a.conditions, name)) {
          if (input.protectedValue || typeof value !== 'string') missing('unsupported');
          else cursor.scan(value, marks, 'filter');
        }
        return;
      }
      if (has(branches, kind)) return;
      if (!target && !has(a.values, name)) {
        if (input.protectedValue || typeof value === 'string' && /\{\{|\}\}/.test(value)) missing('unsupported');
        return;
      }
      if (input.protectedValue) {
        marks.push(mark(null, 'credential'));
        if (target && !has(destinations, 'unknown')) destinations.push('unknown');
        return;
      }
      if (target) targets(kind, value, destinations);
      if (sdkWrite) {
        if ((!item.parameter || !own(item.parameter, 'type') || item.parameter.type === 'template_value') &&
            updateTemplate(value, marks)) return;
        // Even an unsupported template can contain a detectable credential.
        missing('unsupported');
      }
      var priorMarks = marks.length;
      cursor.scan(value, marks, target ? (kind === 'http' ? 'endpoint' : 'target') : sink ? 'payload' : 'transform');
      // Reused subflow facts are deliberately immutable. Associate the input
      // with this occurrence only, including pills resolved from rich text.
      if (includeBindings === true && kind === 'email') {
        var slot = mailPorts.indexOf(name.replace(/^ah_/, '')) + 1;
        if (slot && (slot > 2) === !!target) {
          for (var k = priorMarks; k < marks.length; k++) slots[k] = slot;
        }
      }
      // A known field in another input does not classify a literal payload.
      // No pattern match is still unverified, even with an approved sibling.
      if (!target && marks.length === priorMarks) marks.push(mark(null, null, sink ? 'literal' : 'unclassified'));
    });
    if (kind === 'lookup') {
      if (incomplete) return;
      if (!lookupTable) { gap('dynamic'); return; }
      // Selection evidence is independent from the fields read off the result.
      // Never propagate filter classifications to a record or a list output.
      marks.forEach(function (m) {
        // A recovered field with no policy classification is still unknown.
        // Keep the source ordinal for review without certifying a lookup input.
        if (m.literal) emit(m, 'lookup', 'internal');
        else if (m.reason === 'unclassified' && m.source !== null && m.path) emit(m, 'unknown', 'unknown');
        else if (m.reason) gap(m.reason);
        else if (m.source === null || !has(['trigger', 'lookup'], steps[m.source].kind)) gap('unsupported');
        else emit(m, 'lookup', 'internal');
      });
      if (a.output) cursor.record(lookupTable, a.output);
      else {
        var sdk = core[step.snapshot];
        if (sdk && sdk.kind === 'lookup' && !sdk.output && a.table === sdk.table) cursor.list(lookupTable);
      }
      return;
    }
    if (has(branches, kind)) return;
    if (kind === 'transform') {
      if (incomplete || !marks.length) { if (!incomplete) gap('unclassified'); return; }
      cursor.compute(a.output, marks, function (m) {
        if (!m.reason && a.masked === true) m.masked = true;
      });
      return;
    }
    if (sdkWrite && (!updateRecord(names, a) || !names['$' + a.values[0]])) missing('unsupported');
    if (!a.targets) destinations.push(sdkWrite && incomplete ? 'unknown' : 'internal');
    if (!destinations.length) destinations.push('unknown');
    if (!marks.length) marks.push(mark(null, null, 'unclassified'));
    var uncertainWrite = sdkWrite && marks.some(function (m) { return m.reason || m.literal; });
    destinations.forEach(function (destination) {
      marks.forEach(function (m, i) {
        // Mixed evidence must retain denials and literal detections. Do not
        // authorize the write or change facts shared with downstream steps.
        if (uncertainWrite && !m.reason && !m.literal &&
            decisions[ruleKey(m.category, channel, destination, m.masked)] === 'allow') {
          m = {source: m.source, via: m.via, category: m.category, masked: m.masked, reason: 'partial'};
        }
        emit(m, channel, destination, incomplete ? 0 : slots[i]);
      });
    });
  }

  requireValid(has(['user', 'reviewer'], role) && object(flow) && matches(sysId, flow.flow) &&
    object(flow.trigger) && (!own(flow.trigger, 'opaque') || typeof flow.trigger.opaque === 'boolean'));
  validatePolicy();
  var graph = buildFlokyGraph(flow, model, {
    field: classified, scriptField: scriptField,
    constant: constant, literals: literals,
    missing: function (reason) { return mark(null, null, reason); },
    atomic: function (m) { return m.category === 'credential'; },
    overflow: overflow
  });
  requireValid(graph);
  steps = graph.steps;
  try {
    if (flow.trigger.opaque === true) gap('opaque');
    if (!(own(flow, 'rootIsSubflow') && flow.rootIsSubflow === true) && !matches(table, flow.trigger.table)) gap('partial');
    graph.walk(inspect);
  } catch (error) {
    if (error !== overflow) throw error;
    if (findings.length === 1000) findings.pop();
    gap('partial');
  }
  return {version: 1, flow: flow.flow, role: role, revision: policy.revision,
    steps: steps, findings: findings, rules: rules};
}
