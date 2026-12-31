// Loaded in the isolated editor world and again at the side-panel boundary.
// Only the optional reviewer field inventory carries identifier paths. Neither
// projection accepts arbitrary labels, scripts, runtime values or diagnostics.
globalThis.flokySecurityModel = (() => {
  const literalCategories = ['credential','contact','personal','financial','wallet_address','rpc_endpoint'];
  const categories = [...literalCategories,'identifier','internal','free_text'];
  const destinations = ['internal','partner','external'];
  const channels = ['http','email','log','write'];
  const kinds = [...channels,'lookup','script','transform','custom','if','elseif','else','loop','parallel','end',
    'set_variables','assign_outputs','subflow','action','unknown'];
  const reasons = ['policy','credential','opaque','unclassified','dynamic','unsupported','partial','unapproved'];
  const viaKinds = ['transform','custom','subflow','set_variables','assign_outputs','loop'];
  const findingFields = ['source','via','sink','category','channel','destination','status','reason','masked'];
  const boundFields = [...findingFields,'bindings'];
  const resultKeys = ['version','flow','role','revision','steps','findings','rules'];
  const withDiscovery = [...resultKeys,'discovery'];
  const editableKeys = [...withDiscovery,'editToken'];
  function data(obj,key) {
    const d = Object.getOwnPropertyDescriptor(obj,key);
    return d?.enumerable && Object.hasOwn(d,'value');
  }
  function exact(obj, fields) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) || 'toJSON' in obj ||
        Reflect.ownKeys(obj).length !== fields.length) return false;
    const proto = Object.getPrototypeOf(obj);
    return (!proto || (!Object.getPrototypeOf(proto) && !Object.keys(proto).length)) &&
      fields.every(key => data(obj,key));
  }
  function list(items,limit) {
    if (!Array.isArray(items) || items.length > limit || 'toJSON' in items ||
        Reflect.ownKeys(items).length !== items.length + 1) return false;
    for (let i = 0; i < items.length; i++) if (!data(items,i)) return false;
    return true;
  }
  // Mirror the server's finite [contact field, mail input] vocabulary. Neither
  // user-provided labels nor duplicate/unsorted pairs can cross the boundary.
  function mailBindings(items) {
    if (!list(items,8) || !items.length) return false;
    let last = 0;
    for (let i = 0; i < items.length; i++) {
      const pair = items[i];
      if (!list(pair,2) || pair.length !== 2 ||
          !Number.isInteger(pair[0]) || pair[0] < 1 || pair[0] > 10 ||
          !Number.isInteger(pair[1]) || pair[1] < 1 || pair[1] > 5) return false;
      const order = (pair[0]-1)*5+pair[1];
      if (order <= last) return false;
      last = order;
    }
    return true;
  }
  function path(row, gap) {
    return typeof row.masked === 'boolean' &&
      [categories,channels,destinations].every((options,i) => {
        const value = row[['category','channel','destination'][i]];
        return options.includes(value) || (gap && value === 'unknown');
      });
  }
  function validDiscovery(item,stepCount) {
    if (!exact(item,['partial','fields']) || typeof item.partial !== 'boolean' || !list(item.fields,128)) return false;
    const fieldPath = /^[a-z][a-z0-9_]{0,79}(?:\.[a-z][a-z0-9_]{0,79}){1,12}$/;
    const method = /^[A-Za-z_][A-Za-z0-9_]{0,79}\.[A-Za-z_][A-Za-z0-9_]{0,79}$/;
    let last = '', total = 0;
    for (const field of item.fields) {
      if (!exact(field,['path','category','locked','origins']) ||
          typeof field.path !== 'string' || field.path.length > 255 || !fieldPath.test(field.path) ||
          field.path <= last || typeof field.locked !== 'boolean' ||
          (field.category !== 'unknown' && !categories.includes(field.category)) ||
          !list(field.origins,16) || !field.origins.length) return false;
      last = field.path;
      total += field.origins.length;
      if (total > 512) return false;
      for (const origin of field.origins) {
        if (!exact(origin,['step','kind','use','method']) ||
            !Number.isInteger(origin.step) || origin.step < 0 || origin.step >= stepCount ||
            !['pill','script','include'].includes(origin.kind) ||
            !['read','query','write'].includes(origin.use) ||
            (origin.kind === 'include' ? typeof origin.method !== 'string' || !method.test(origin.method)
              : origin.method !== '')) return false;
      }
    }
    return true;
  }
  function valid(p,flow) {
    const discovered = p && typeof p === 'object' && 'discovery' in p;
    const editable = discovered && 'editToken' in p;
    if (!exact(p,editable ? editableKeys : discovered ? withDiscovery : resultKeys) ||
        (editable && (typeof p.editToken !== 'string' || !/^[a-f0-9]{32}$/.test(p.editToken))) ||
        p.version !== 1 || typeof flow !== 'string' || !/^[a-f0-9]{32}$/.test(flow) || p.flow !== flow ||
        !['user','reviewer'].includes(p.role) ||
        !Number.isInteger(p.revision) || p.revision < 0 || p.revision > 2147483647 ||
        !list(p.steps,500) || !p.steps.length || !list(p.findings,1000) ||
        !list(p.rules,p.role === 'user' ? 0 : 256) ||
        (discovered && (p.role !== 'reviewer' || !validDiscovery(p.discovery,p.steps.length)))) return false;
    const owner = [];
    function inside(id, parent) {
      let at = p.steps[id].parent;
      while (at !== null && at !== parent) at = p.steps[at].parent;
      return at === parent;
    }
    for (const [i,s] of p.steps.entries()) {
      if (!exact(s,['id','parent','kind']) || s.id !== i ||
          !(s.parent === null || (Number.isInteger(s.parent) && s.parent > 0 && s.parent < i)) ||
          (i ? !kinds.includes(s.kind) : s.kind !== 'trigger')) return false;
      owner[i] = s.parent === null ? null : p.steps[s.parent].kind === 'subflow' ? s.parent : owner[s.parent];
    }
    if (!p.rules.every(r => exact(r,['category','channel','destination','masked','decision']) &&
        path(r,false) && (r.decision === 'deny' || (r.decision === 'allow' && r.category !== 'credential')))) return false;
    return p.findings.every(f => {
      const bound = f && typeof f === 'object' && 'bindings' in f;
      if (!exact(f,bound ? boundFields : findingFields) ||
          !Number.isInteger(f.sink) || f.sink < 0 || f.sink >= p.steps.length ||
          !(f.source === null || (Number.isInteger(f.source) && f.source >= 0 && f.source < f.sink)) ||
          !list(f.via,16)) return false;
      const sink = p.steps[f.sink].kind, customLog = sink === 'custom';
      if (bound && (sink !== 'email' || f.channel !== 'email' || f.category !== 'contact' ||
          f.status !== 'deny' || !['policy','unapproved'].includes(f.reason) || f.masked !== false ||
          !destinations.includes(f.destination) || f.source === null ||
          !['trigger','lookup'].includes(p.steps[f.source].kind) || !mailBindings(f.bindings))) return false;
      // Only an internal Log step or an inspection gap can end on this card.
      if (customLog && f.channel === 'unknown') {
        return f.status === 'unknown' && f.source === null && !f.via.length && f.masked === false &&
          f.category === 'unknown' && f.destination === 'unknown' &&
          ['opaque','partial','unsupported','reference','rest','scoped'].includes(f.reason);
      }
      if (customLog && (f.channel !== 'log' || f.destination !== 'internal')) return false;
      let previous = f.source ?? 0;
      let call = p.steps[previous].kind === 'subflow' ? previous : owner[previous];
      if (f.reason === 'dlp' && p.steps[previous].kind === 'assign_outputs') {
        if (call === null) return false;
        call = owner[call];
      }
      let assigned = false, connected = true, customPath = customLog, loop = null;
      for (const id of f.via) {
        if (!Number.isInteger(id) || id <= previous || id >= f.sink) return false;
        const kind = p.steps[id].kind;
        if (bound && kind !== 'subflow') return false;
        if (loop !== null && !inside(id, loop)) return false;
        if (kind === 'loop') {
          if (id !== f.via[0] || f.source === null || p.steps[f.source].kind !== 'lookup' ||
              !inside(id,p.steps[f.source].parent) || !inside(f.sink,id)) return false;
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
        if ((customLog || f.status === 'allow' || f.channel === 'lookup') && !viaKinds.includes(kind)) return false;
        previous = id;
      }
      if (assigned && f.source === null) return false;
      if ((bound || assigned || loop !== null || (customPath && f.source !== null)) && (!connected || call !== owner[f.sink])) return false;
      if (f.reason === 'dlp') {
        if (typeof f.masked !== 'boolean' || !literalCategories.includes(f.category) ||
            !['review','deny'].includes(f.status) || (f.category === 'credential' && f.status !== 'deny')) return false;
        if (f.source === null ? f.via.length > 0 :
            (!connected || call !== owner[f.sink] || !viaKinds.includes(p.steps[f.source].kind) ||
             p.steps[f.source].kind === 'loop')) return false;
        if (f.via.some(id=>!viaKinds.includes(p.steps[id].kind))) return false;
        if (f.channel === 'lookup') return sink === 'lookup' && f.destination === 'internal' &&
          (f.category === 'credential' || f.status === 'review');
        return (customLog || sink === f.channel) && channels.includes(f.channel) &&
          (destinations.includes(f.destination) || f.destination === 'unknown');
      }
      // Lookup conditions are internal input evidence, never a policy channel or an outbound transfer.
      if (f.channel === 'lookup') {
        return f.source !== null && ['trigger','lookup'].includes(p.steps[f.source].kind) &&
          p.steps[f.sink].kind === 'lookup' && f.destination === 'internal' &&
          categories.includes(f.category) && typeof f.masked === 'boolean' &&
          (f.category === 'credential' ? f.status === 'deny' && f.reason === 'credential'
            : f.status === 'review' && f.reason === 'input');
      }
      if (!['allow','deny','unknown','review'].includes(f.status) || !path(f,f.status !== 'allow')) return false;
      // These gaps explain a missing source. None is a classified data path.
      if (['literal','reference','unmapped','conditional'].includes(f.reason)) {
        if (f.status !== 'unknown' || f.source !== null || f.via.length || f.category !== 'unknown') return false;
        if (f.reason === 'conditional') return ['assign_outputs','set_variables'].includes(sink) &&
          f.channel === 'unknown' && f.destination === 'unknown';
        if (f.reason === 'unmapped') return sink === 'action' && f.channel === 'unknown' && f.destination === 'unknown';
        if (f.channel === 'unknown') return f.reason === 'reference';
        return customLog || f.channel === sink;
      }
      if (!reasons.includes(f.reason)) return false;
      if (f.status !== 'allow') return true;
      return f.reason === 'policy' && f.category !== 'credential' && f.source !== null &&
        ['trigger','lookup'].includes(p.steps[f.source].kind) &&
        (customLog || sink === f.channel) && (p.role !== 'reviewer' || p.rules.some(r =>
          r.decision === 'allow' && r.category === f.category && r.channel === f.channel &&
          r.destination === f.destination && r.masked === f.masked));
    });
  }
  // Freeze the reviewed change set before the first async editor check.
  // Only a current, explicitly editable projection can supply field names.
  function fieldPatch(model,flow,changes) {
    if (!valid(model,flow) || !Object.hasOwn(model,'editToken') || model.revision >= 2147483647 ||
        !changes || typeof changes !== 'object') return null;
    const paths = Object.keys(changes);
    if (!paths.length || paths.length > 128 || !exact(changes,paths)) return null;
    const fields = new Map(model.discovery.fields.map(field=>[field.path,field]));
    const labels = Object.create(null);
    for (const path of paths) {
      const field = fields.get(path), value = changes[path];
      if (!field || !categories.includes(value) || value === field.category ||
          (field.locked && value !== 'credential')) return null;
      labels[path] = value;
    }
    return {revision:model.revision,editToken:model.editToken,changes:labels};
  }
  function applied(body,revision) {
    return exact(body,['result']) && exact(body.result,['revision']) &&
      body.result.revision === revision+1;
  }
  return {valid, fieldPatch, applied, parse(body,flow) {
    return exact(body,['result']) && valid(body.result,flow) ? body.result : null;
  }};
})();
