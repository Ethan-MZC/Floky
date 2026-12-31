// ES5 counterpart of extension/security-model.js. Validate the entire projection before
// serialization, including after reducing a reviewer result to the user's public fields.
function validFlokyProjection(p, flow) {
  var categories = ['contact', 'identifier', 'personal', 'internal', 'credential', 'financial', 'free_text',
    'wallet_address', 'rpc_endpoint'];
  var channels = ['http', 'email', 'log', 'write'];
  var destinations = ['internal', 'partner', 'external'];
  var kinds = channels.concat(['lookup', 'script', 'transform', 'custom', 'if', 'elseif', 'else', 'loop',
    'parallel', 'end', 'set_variables', 'assign_outputs', 'subflow', 'action', 'unknown']);
  var reasons = ['policy', 'credential', 'opaque', 'unclassified', 'dynamic', 'unsupported', 'partial', 'unapproved'];
  var viaKinds = ['transform', 'custom', 'subflow', 'set_variables', 'assign_outputs', 'loop'];
  var findingFields = ['source', 'via', 'sink', 'category', 'channel', 'destination', 'status', 'reason', 'masked'];
  var boundFields = findingFields.concat('bindings');
  var owner = [];

  function inside(id, parent) {
    var at = p.steps[id].parent;
    while (at !== null && at !== parent) at = p.steps[at].parent;
    return at === parent;
  }

  function integer(value) {
    return typeof value === 'number' && value % 1 === 0;
  }
  // Read only own JSON data properties. Never call accessors, instance methods or toJSON.
  function data(obj, key) {
    var d = Object.getOwnPropertyDescriptor(obj, key);
    return d && d.enumerable && Object.prototype.hasOwnProperty.call(d, 'value');
  }
  function exact(obj, fields) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || 'toJSON' in obj ||
        Object.getOwnPropertyNames(obj).length !== fields.length) return false;
    var proto = Object.getPrototypeOf(obj);
    if (proto !== null && (Object.getPrototypeOf(proto) !== null || Object.keys(proto).length)) return false;
    for (var i = 0; i < fields.length; i++) if (!data(obj, fields[i])) return false;
    return true;
  }
  function list(items, limit) {
    if (!Array.isArray(items) || items.length > limit || 'toJSON' in items ||
        Object.getOwnPropertyNames(items).length !== items.length + 1) return false;
    for (var i = 0; i < items.length; i++) if (!data(items, String(i))) return false;
    return true;
  }
  // A closed vocabulary of [contact field, mail input]. A canonical order
  // prevents duplicate links and keeps the result independent of scan order.
  function mailBindings(items) {
    if (!list(items, 8) || !items.length) return false;
    var last = 0;
    for (var i = 0; i < items.length; i++) {
      var pair = items[i];
      if (!list(pair, 2) || pair.length !== 2 ||
          !integer(pair[0]) || pair[0] < 1 || pair[0] > 10 ||
          !integer(pair[1]) || pair[1] < 1 || pair[1] > 5) return false;
      var order = (pair[0] - 1) * 5 + pair[1];
      if (order <= last) return false;
      last = order;
    }
    return true;
  }
  function path(row, gap) {
    return typeof row.masked === 'boolean' &&
      (categories.indexOf(row.category) >= 0 || (gap && row.category === 'unknown')) &&
      (channels.indexOf(row.channel) >= 0 || (gap && row.channel === 'unknown')) &&
      (destinations.indexOf(row.destination) >= 0 || (gap && row.destination === 'unknown'));
  }
  function matchesAllow(f) {
    for (var i = 0; i < p.rules.length; i++) {
      var r = p.rules[i];
      if (r.decision === 'allow' && r.category === f.category && r.channel === f.channel &&
          r.destination === f.destination && r.masked === f.masked) return true;
    }
    return false;
  }
  function finding(f) {
    var bound = f && typeof f === 'object' && 'bindings' in f;
    if (!exact(f, bound ? boundFields : findingFields) ||
        !integer(f.sink) || f.sink < 0 || f.sink >= p.steps.length ||
        !(f.source === null || (integer(f.source) && f.source >= 0 && f.source < f.sink)) ||
        !list(f.via, 16)) return false;
    var sink = p.steps[f.sink].kind, customLog = sink === 'custom';
    if (bound && (sink !== 'email' || f.channel !== 'email' || f.category !== 'contact' ||
        f.status !== 'deny' || (f.reason !== 'policy' && f.reason !== 'unapproved') || f.masked !== false ||
        destinations.indexOf(f.destination) < 0 || f.source === null ||
        ['trigger', 'lookup'].indexOf(p.steps[f.source].kind) < 0 || !mailBindings(f.bindings))) return false;
    // An inspection gap has no destination. Only an internal Log step can
    // terminate a data path on the Custom Action's own card.
    if (customLog && f.channel === 'unknown') {
      return f.status === 'unknown' && f.source === null && !f.via.length && f.masked === false &&
        f.category === 'unknown' && f.destination === 'unknown' &&
        ['opaque', 'partial', 'unsupported', 'reference', 'rest', 'scoped'].indexOf(f.reason) >= 0;
    }
    if (customLog && (f.channel !== 'log' || f.destination !== 'internal')) return false;
    var previous = f.source === null ? 0 : f.source;
    var call = p.steps[previous].kind === 'subflow' ? previous : owner[previous];
    if (f.reason === 'dlp' && p.steps[previous].kind === 'assign_outputs') {
      if (call === null) return false;
      call = owner[call];
    }
    var assigned = false, connected = true, customPath = customLog, loop = null;
    for (var i = 0; i < f.via.length; i++) {
      var id = f.via[i];
      if (!integer(id) || id <= previous || id >= f.sink) return false;
      var kind = p.steps[id].kind;
      if (bound && kind !== 'subflow') return false;
      if (loop !== null && !inside(id, loop)) return false;
      if (kind === 'loop') {
        if (i !== 0 || f.source === null || p.steps[f.source].kind !== 'lookup' ||
            !inside(id, p.steps[f.source].parent) || !inside(f.sink, id)) return false;
        loop = id;
      }
      if (kind === 'custom') customPath = true;
      if (owner[id] !== call) connected = false;
      if (kind === 'set_variables' || kind === 'assign_outputs') assigned = true;
      if (kind === 'subflow') call = id;
      if (kind === 'assign_outputs') {
        if (call === null) return false;
        call = owner[call];
      }
      if ((customLog || f.status === 'allow' || f.channel === 'lookup') && viaKinds.indexOf(kind) < 0) return false;
      previous = id;
    }
    // Only a return from the same invocation can move a variable to the caller.
    if (assigned && f.source === null) return false;
    if ((bound || assigned || loop !== null || (customPath && f.source !== null)) && (!connected || call !== owner[f.sink])) return false;
    if (f.reason === 'dlp') {
      if (typeof f.masked !== 'boolean' ||
          ['credential','contact','personal','financial','wallet_address','rpc_endpoint'].indexOf(f.category) < 0 ||
          ['review','deny'].indexOf(f.status) < 0 || (f.category === 'credential' && f.status !== 'deny')) return false;
      if (f.source === null ? f.via.length > 0 :
          (!connected || call !== owner[f.sink] || viaKinds.indexOf(p.steps[f.source].kind) < 0 ||
           p.steps[f.source].kind === 'loop')) return false;
      if (f.via.some(function (id) { return viaKinds.indexOf(p.steps[id].kind) < 0; })) return false;
      if (f.channel === 'lookup') return sink === 'lookup' && f.destination === 'internal' &&
        (f.category === 'credential' || f.status === 'review');
      return (customLog || sink === f.channel) && channels.indexOf(f.channel) >= 0 &&
        (destinations.indexOf(f.destination) >= 0 || f.destination === 'unknown');
    }
    // A query condition is an internal input. Keep lookup outside the policy channel list.
    if (f.channel === 'lookup') {
      return f.source !== null && ['trigger', 'lookup'].indexOf(p.steps[f.source].kind) >= 0 &&
        p.steps[f.sink].kind === 'lookup' && f.destination === 'internal' &&
        categories.indexOf(f.category) >= 0 && typeof f.masked === 'boolean' &&
        (f.category === 'credential' ? f.status === 'deny' && f.reason === 'credential' :
          f.status === 'review' && f.reason === 'input');
    }
    if (['allow', 'deny', 'unknown', 'review'].indexOf(f.status) < 0 || !path(f, f.status !== 'allow')) return false;
    // These gaps explain a missing source. None is a classified data path.
    if (f.reason === 'literal' || f.reason === 'reference' || f.reason === 'unmapped' || f.reason === 'conditional') {
      if (f.status !== 'unknown' || f.source !== null || f.via.length || f.category !== 'unknown') return false;
      if (f.reason === 'conditional') return (sink === 'assign_outputs' || sink === 'set_variables') &&
        f.channel === 'unknown' && f.destination === 'unknown';
      if (f.reason === 'unmapped') return sink === 'action' && f.channel === 'unknown' && f.destination === 'unknown';
      if (f.channel === 'unknown') return f.reason === 'reference';
      return customLog || f.channel === sink;
    }
    if (reasons.indexOf(f.reason) < 0) return false;
    if (f.status !== 'allow') return true;
    return f.reason === 'policy' && f.category !== 'credential' && f.source !== null &&
      ['trigger', 'lookup'].indexOf(p.steps[f.source].kind) >= 0 &&
      (customLog || sink === f.channel) && (p.role === 'user' || matchesAllow(f));
  }

  try {
    if (!exact(p, ['version', 'flow', 'role', 'revision', 'steps', 'findings', 'rules']) ||
        p.version !== 1 || typeof flow !== 'string' || !/^[a-f0-9]{32}$/.test(flow) || p.flow !== flow ||
        (p.role !== 'user' && p.role !== 'reviewer') ||
        !integer(p.revision) || p.revision < 0 || p.revision > 2147483647 ||
        !list(p.steps, 500) || !p.steps.length || !list(p.findings, 1000) ||
        !list(p.rules, p.role === 'user' ? 0 : 256)) return false;
    var i, s, r;
    for (i = 0; i < p.steps.length; i++) {
      s = p.steps[i];
      if (!exact(s, ['id', 'parent', 'kind']) || s.id !== i ||
          !(s.parent === null || (integer(s.parent) && s.parent > 0 && s.parent < i)) ||
          (i === 0 ? s.kind !== 'trigger' : kinds.indexOf(s.kind) < 0)) return false;
      owner[i] = s.parent === null ? null : p.steps[s.parent].kind === 'subflow' ? s.parent : owner[s.parent];
    }
    for (i = 0; i < p.rules.length; i++) {
      r = p.rules[i];
      if (!exact(r, ['category', 'channel', 'destination', 'masked', 'decision']) || !path(r, false) ||
          !(r.decision === 'deny' || (r.decision === 'allow' && r.category !== 'credential'))) return false;
    }
    for (i = 0; i < p.findings.length; i++) if (!finding(p.findings[i])) return false;
    return true;
  } catch (ignored) {
    return false;
  }
}
// Separate, opt-in metadata for policy editors. Only parsed cache data is
// inspected here. Recheck the labels and common-field locks against live policy.
function validFlokyDiscovery(d, count, policy, flow) {
    function shape(v,keys) {
        return v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).sort().join(',')===keys;
    }
    if (!shape(d,'fields,partial') || typeof d.partial!=='boolean' ||
        !Array.isArray(d.fields) || d.fields.length>128) return false;
    var path=/^[a-z][a-z0-9_]{0,79}(?:\.[a-z][a-z0-9_]{0,79}){1,12}$/;
    var method=/^[A-Za-z_][A-Za-z0-9_]{0,79}\.[A-Za-z_][A-Za-z0-9_]{0,79}$/;
    var last='', total=0, local=policy.flowFields && policy.flowFields[flow] || {};
    return d.fields.every(function (f) {
        if (!shape(f,'category,locked,origins,path') || typeof f.path!=='string' ||
            f.path.length>255 || !path.test(f.path) || f.path<=last || !Array.isArray(f.origins) ||
            !f.origins.length || f.origins.length>16 || (total+=f.origins.length)>512 ||
            f.locked!==!!policy.fields[f.path] ||
            f.category!==(local[f.path] || policy.fields[f.path] || 'unknown')) return false;
        last=f.path;
        return f.origins.every(function (o) {
            return shape(o,'kind,method,step,use') && typeof o.step==='number' && o.step%1===0 &&
                o.step>=0 && o.step<count && ['pill','script','include'].indexOf(o.kind)>=0 &&
                ['read','query','write'].indexOf(o.use)>=0 &&
                (o.kind==='include'?typeof o.method==='string' && method.test(o.method):o.method==='');
        });
    });
}
