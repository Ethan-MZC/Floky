// Symbolic record provenance only. The resolver supplies already-approved
// Script Include definitions. No source, literal or query value leaves here.
function analyzeFlokyReads(source, mode, resolveInclude) {
  'use strict';
  if (mode !== 'inline' && mode !== 'step') return null;
  var tree = parseFlokyScript(source, 'reads');
  if (!tree) return null;
  var result = {fields:[], returns:[], logs:[], outputs:{}, partial:false};
  var active = false, fields = {}, definitions = {}, stack = [], visits = 0, calls = 0, bytes = source.length;
  var key = /^[a-z][a-z0-9_]{0,79}$/, identifier = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;
  var unknown = {unknown:true}, inspected = 0;
  function fail() { result.partial = true; return unknown; }
  function check(ok) { if (!ok) throw Error('Read limit'); }
  function safe(s) {
    return typeof s === 'string' && identifier.test(s) && s !== 'prototype' &&
      !Object.prototype.hasOwnProperty.call(Object.prototype, s);
  }
  function union(a, b) {
    var list = (a || []).slice();
    (b || []).forEach(function (v) {
      if (list.indexOf(v) < 0) list.push(v);
      check(list.length <= 128);
    });
    return list;
  }
  function combine(a, b, concat) {
    // A branch that chooses between a name and '' must not authorize that
    // name. Only an actual constant expression may construct a table key.
    if (concat) {
      if (typeof a.literal === 'string' && typeof b.literal === 'string')
        return literal(a.literal + b.literal);
    } else if (a === b || (a.literal !== undefined && a.literal === b.literal)) return a;
    if (a.table || b.table || a.api || b.api) return fail();
    if (!concat && ((a.literal && !a.refs.length) || (b.literal && !b.refs.length))) fail();
    return {paths:union(a.paths,b.paths), refs:union(a.refs,b.refs), unknown:a.unknown || b.unknown};
  }
  function recordField(row, field, use, ctx) {
    var parts = typeof field === 'string' && field.split('.');
    if (!parts || parts.length > 12 || !parts.every(function (s) { return key.test(s) && safe(s); })) return fail();
    var path = row.table + '.' + field, id = path + '/' + use + '/' + ctx.label;
    if (!fields[id]) {
      check(result.fields.length < 128);
      fields[id] = true;
      result.fields.push({path:path, use:use, include:ctx.label});
    }
    return {paths:[path]};
  }
  function literal(value) {
    var v = {literal:value, refs:[]};
    if (typeof value === 'string') {
      inspected += value.length;
      check(inspected <= 65536);
    }
    if (typeof value === 'string' && value && typeof flokyLiteralDependencies === 'function')
      v.refs = flokyLiteralDependencies(value);
    return v;
  }
  function emit(where, v, port) {
    if (v.unknown || v.api || v.table || (!(v.paths || []).length && !(v.refs || []).length)) fail();
    var output = where === 'outputs';
    if (output) result.outputs[port] = union(result.outputs[port],v.paths);
    else result[where] = union(result[where],v.paths);
    if (!v.refs || !v.refs.length) return;
    if (output) {
      result.inputOutputs = result.inputOutputs || {};
      result.inputOutputs[port] = union(result.inputOutputs[port], v.refs);
    } else {
      var name = where === 'logs' ? 'inputLogs' : 'inputReturns';
      result[name] = union(result[name], v.refs);
    }
  }
  function load(api) {
    if (definitions['$' + api] !== undefined) return definitions['$' + api];
    check(Object.keys(definitions).length < 8);
    definitions['$' + api] = null;
    if (typeof resolveInclude !== 'function') return null;
    var def;
    try { def = resolveInclude(api); } catch (ignored) { return null; }
    if (!def || def.name !== api.split('.').pop() || typeof def.script !== 'string') return null;
    bytes += def.script.length;
    check(bytes <= 65536);
    var cls = parseFlokyScript(def.script, 'include');
    if (!cls || cls.name !== def.name) return null;
    definitions['$' + api] = cls;
    return cls;
  }
  function invoke(receiver, method, args) {
    var cls = receiver.cls, fn = cls.methods['$' + method], frame = receiver.api + '.' + method;
    if (!safe(method) || !fn || stack.indexOf(frame) >= 0 || stack.length >= 5 || ++calls > 32) return fail();
    var ctx = {instance:receiver, label:cls.name + '.' + method}, env = {};
    if (args.length !== fn.args.length) fail();
    fn.args.forEach(function (name, i) { env['$' + name] = args[i] || unknown; });
    stack.push(frame);
    var complete = walk(fn.body, env, ctx);
    stack.pop();
    if (!complete && ctx.value) fail();
    return ctx.value || unknown;
  }
  function construct(node, args, env) {
    var name, ctor = node.callee;
    if (ctor.type === 'Identifier') name = ctor.name;
    else if (ctor.type === 'MemberExpression' && ctor.object.type === 'Identifier' && !ctor.computed &&
        /^(?:global|x_[a-z0-9_]{1,78})$/.test(ctor.object.name)) name = ctor.object.name + '.' + ctor.property.name;
    if (!name) return fail();
    active = true;
    if (env['$' + name]) return fail();
    if (name === 'GlideRecord' || name === 'GlideRecordSecure') {
      var table = args.length === 1 && args[0].literal;
      return safe(table) && key.test(table) ? {table:table} : fail();
    }
    if (!safe(name.split('.').pop())) return fail();
    var cls = load(name);
    if (!cls) return fail();
    var instance = {api:name, cls:cls};
    if (cls.methods.$initialize) invoke(instance, 'initialize', args);
    else if (args.length) fail();
    return instance;
  }
  function query(row, method, args, ctx) {
    var prop = args.length && args[0].literal, n = args.length;
    if (method === 'getUniqueValue' && !n) return recordField(row,'sys_id','read',ctx);
    if (/^(getValue|getDisplayValue|getElement)$/.test(method) && n === 1)
      return recordField(row, prop, 'read', ctx);
    if (method === 'setValue' && n === 2) {
      recordField(row,prop,'write',ctx);
      // A write target is not a verified read or an approved data transfer.
      return fail();
    }
    if (method === 'get' && (n === 1 || n === 2)) {
      recordField(row,n === 1 ? 'sys_id' : prop,'query',ctx);
    } else if ((/^(addQuery|addOrCondition)$/.test(method) && (n === 2 || n === 3)) ||
        (/^(addNullQuery|addNotNullQuery|orderBy|orderByDesc)$/.test(method) && n === 1)) {
      recordField(row,prop,'query',ctx);
      if (method === 'addQuery' || method === 'addOrCondition') return {condition:row};
    } else if (method === 'addActiveQuery' && !n) recordField(row,'active','query',ctx);
    else if (method === 'addEncodedQuery' && n === 1 && typeof prop === 'string' && prop.length <= 2048) {
      prop.split('^').forEach(function (clause) {
        if (clause === 'EQ') return;
        var pair = /^(?:OR|NQ)?([a-z][a-z0-9_.]{0,159})(?:=|!=|>=?|<=?|IN|LIKE|ISNOTEMPTY|ISEMPTY)/.exec(clause);
        if (pair && !/javascript\s*:/i.test(clause)) recordField(row,pair[1],'query',ctx);
        else fail();
      });
    } else if (!((!n && /^(query|next|hasNext|isValidRecord)$/.test(method)) ||
        (method === 'setLimit' && n === 1 && typeof prop === 'number'))) return fail();
    return unknown; // Predicate only. Never propagate query keys as result data.
  }
  function member(node, env, ctx, use) {
    var parts = [], name;
    while (node.type === 'MemberExpression') {
      name = node.computed ? value(node.property,env,ctx).literal : node.property.name;
      if (!safe(name)) {
        value(node.object,env,ctx);
        return fail();
      }
      parts.unshift(name);
      node = node.object;
    }
    if (!ctx.instance && node.type === 'Identifier') {
      if (node.name === 'fd_data' && mode === 'inline') return unknown;
      if (node.name === 'inputs' && mode === 'step' && parts.length === 1 && use === 'read') {
        result.inputUses = union(result.inputUses,[parts[0]]);
        return {refs:parts};
      }
    }
    var owner = value(node,env,ctx);
    return owner.table ? recordField(owner,parts.join('.'),use,ctx) : fail();
  }
  function call(node, env, ctx) {
    var callee = node.callee, args = node.arguments.map(function (a) { return value(a,env,ctx); });
    if (node.type === 'NewExpression') return construct(node,args,env);
    if (callee.type === 'Identifier' && callee.name === 'String' && !env.$String && args.length === 1) return args[0];
    if (callee.type !== 'MemberExpression') return fail();
    if (callee.computed) {
      value(callee.object,env,ctx);
      value(callee.property,env,ctx);
      return fail();
    }
    var method = callee.property.name, object = callee.object;
    if (object.type === 'Identifier' && object.name === 'gs' &&
        /^(info|warn|error|debug|log)$/.test(method) && args.length) {
      args.forEach(function (arg) { emit('logs',arg); });
      if (args.length !== 1) fail();
      return unknown;
    }
    var receiver = value(object,env,ctx);
    if (receiver.table) return query(receiver,method,args,ctx);
    if (receiver.condition && method === 'addOrCondition') return query(receiver.condition,method,args,ctx);
    if (receiver.api) return invoke(receiver,method,args);
    if (!args.length && /^(toString|trim|toLowerCase|toUpperCase|getDisplayValue|getValue)$/.test(method) &&
        (receiver.paths || receiver.refs)) return receiver;
    return fail();
  }
  function value(node, env, ctx) {
    if (node.type === 'Literal') return literal(node.value);
    if (node.type === 'Identifier') return env['$' + node.name] || fail();
    if (node.type === 'ThisExpression') return ctx.instance || fail();
    if (node.type === 'MemberExpression') return member(node,env,ctx,'read');
    if (node.type === 'CallExpression' || node.type === 'NewExpression') return call(node,env,ctx);
    if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
      var a = value(node.left,env,ctx), b = value(node.right,env,ctx);
      if (node.operator === '+') return combine(a,b,true);
      return unknown;
    }
    if (node.type === 'UnaryExpression') { value(node.argument,env,ctx); return unknown; }
    return fail();
  }
  function assignment(node, env, ctx, conditional) {
    var left = node.left, v = value(node.right,env,ctx);
    if (left.type === 'Identifier') {
      if (env['$' + left.name] && !env['!' + left.name]) env['$' + left.name] = v;
      else fail();
    } else if (!ctx.instance && mode === 'step' && !left.computed &&
        left.object.type === 'Identifier' && left.object.name === 'outputs' && safe(left.property.name)) {
      if (conditional || result.outputs[left.property.name]) fail();
      emit('outputs',v,left.property.name);
    } else {
      member(left,env,ctx,'write');
      fail();
    }
  }
  function copy(env) {
    var dup = {};
    Object.keys(env).forEach(function (k) { dup[k] = env[k]; });
    return dup;
  }
  // A branch can return early. Only continuing branches affect later locals.
  // Loops contribute possible fields from one pass, never execution evidence.
  function walk(rows, env, ctx, conditional) {
    for (var i = 0; i < rows.length; i++) {
      check(++visits <= 512);
      var row = rows[i], expr = row.expression;
      if (row.type === 'VariableDeclaration') {
        var decl = row.declarations[0];
        env['$' + decl.id.name] = value(decl.init,env,ctx);
        if (row.kind === 'const') env['!' + decl.id.name] = true;
      } else if (row.type === 'ExpressionStatement') {
        if (expr.type === 'AssignmentExpression') assignment(expr,env,ctx,conditional);
        else value(expr,env,ctx);
      } else if (row.type === 'ReturnStatement') {
        var returned = value(row.argument,env,ctx);
        ctx.value = ctx.value ? combine(ctx.value,returned) : returned;
        return true;
      } else if (row.type === 'IfStatement' || row.type === 'WhileStatement' || row.type === 'ForStatement') {
        var loop = row.type !== 'IfStatement', a = copy(env), b = copy(env);
        if (loop) fail();
        if (row.init) a['$' + row.init.declarations[0].id.name] = unknown;
        value(row.test,a,ctx);
        var yes = walk((loop ? row.body : row.consequent).body,a,ctx,true);
        var no = row.alternate && walk(row.alternate.body,b,ctx,true);
        if (yes && no) return true;
        Object.keys(env).forEach(function (k) {
          if (k.charAt(0) === '$') env[k] = yes ? b[k] : no ? a[k] : combine(a[k],b[k]);
        });
      } else fail();
    }
    return false;
  }
  try {
    var root = {label:''};
    var complete = walk(tree.body,{},root);
    if (mode === 'inline') {
      if (!complete) fail();
      if (root.value) emit('returns',root.value);
    } else if (root.value) fail();
  } catch (ignored) { fail(); }
  return active ? result : null;
}
