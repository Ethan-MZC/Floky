// Only closed tags can be produced here. Literal text never leaves the
// customer's analyzer, including when no detector is configured.
function flokyLiteralDependencies(text) {
  if (typeof text !== 'string' || typeof classifyFlokyLiteral !== 'function') return [];
  var types = classifyFlokyLiteral(text);
  var categories = ['contact','personal','financial','credential','wallet_address','rpc_endpoint'];
  if (!Array.isArray(types) || types.length > categories.length) throw Error('Unverified literal');
  return types.map(function (type) {
    if (categories.indexOf(type) < 0) throw Error('Unverified category');
    return ':' + type;
  });
}

// Recognize a syntactic request on the same explicitly constructed receiver.
// This is a review hint, never proof of a request, body, response or endpoint.
function flokyCallHint(body) {
  var receivers = {}, hint = null;
  for (var i = 0; i < body.length; i++) {
    var row = body[i], target = null, expr = row.expression;
    if (row.type === 'VariableDeclaration') {
      var decl = row.declarations[0];
      target = decl.id.name;
      expr = decl.init;
    } else if (row.type === 'ExpressionStatement' && expr.type === 'AssignmentExpression') {
      if (expr.left.type === 'Identifier') target = expr.left.name;
      expr = expr.right;
    } else if (row.type !== 'ExpressionStatement') {
      // No reaching receiver across an unverified branch or return.
      receivers = {};
      continue;
    }
    if (expr.type === 'CallExpression' &&
        expr.callee.type === 'MemberExpression' && expr.callee.object.type === 'Identifier') {
      var kind = receivers['$' + expr.callee.object.name];
      if (kind === 'rest' && !expr.arguments.length &&
          ['execute','executeAsync'].indexOf(expr.callee.property.name) >= 0) return {opaque:true,http:true};
      if (kind === 'scoped') hint = {opaque:true,scoped:true};
    }
    if (target) {
      receivers['$' + target] = null;
      if (row.type === 'VariableDeclaration' && expr.type === 'NewExpression') {
        if (expr.callee.object.name !== 'sn_ws') receivers['$' + target] = 'scoped';
        else if (expr.arguments.length === 0 || expr.arguments.length === 2) receivers['$' + target] = 'rest';
      }
    }
  }
  return hint;
}

// Abstract interpretation. Never invoke a function found in the syntax tree.
// Values carry selectors and category tags. A bounded local string fragment
// also allows DLP to match adjacent literal parts across aliases.
function analyzeFlokyScript(source, mode, ports) {
  'use strict';
  var ast = parseFlokyScript(source), inline = mode === 'inline';
  var constants = {}, logs = [], work = 512, textBudget = 65536;
  function requireKnown(ok) { if (!ok) throw Error('unresolved'); }
  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function member(node) {
    var path = [];
    while (node.type === 'MemberExpression' && !node.computed) {
      path.unshift(node.property.name);
      node = node.object;
    }
    requireKnown(node.type === 'Identifier');
    return [node.name].concat(path);
  }
  function union(a, b) {
    var result = a.slice();
    b.forEach(function (ref) { if (result.indexOf(ref) < 0) result.push(ref); });
    // 32 input ports, six literal categories and one conditional tag.
    requireKnown(result.length <= 39 && result.filter(function (key) { return key.charAt(0) !== ':'; }).length <= 32);
    return result;
  }
  function literal(text) {
    if (typeof text !== 'string') return {refs:[]};
    textBudget -= text.length;
    requireKnown(text.length <= 16384 && textBudget >= 0);
    return {refs:inline ? [] : flokyLiteralDependencies(text), text:text};
  }
  function expression(node, env) {
    if (node.type === 'Literal') return literal(node.value);
    if (node.type === 'Identifier') {
      requireKnown(own(env.locals, '$' + node.name));
      return env.locals['$' + node.name];
    }
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      var a = expression(node.left, env), b = expression(node.right, env);
      if (inline) requireKnown(own(a,'text') && own(b,'text'));
      var refs = union(a.refs, b.refs);
      if (own(a,'text') && own(b,'text')) {
        var joined = literal(a.text + b.text);
        joined.refs = union(refs, joined.refs);
        return joined;
      }
      return {refs:refs};
    }
    if (!inline && node.type === 'CallExpression') {
      // These operations on a declared string retain all input dependencies.
      // No method is actually called. In particular none is a sanitizer.
      requireKnown(node.callee.type === 'MemberExpression' && !node.arguments.length &&
        ['trim','toLowerCase','toUpperCase'].indexOf(node.callee.property.name) >= 0);
      var receiver = expression(node.callee.object, env);
      requireKnown(receiver.refs.length && !own(receiver, 'text'));
      return {refs:receiver.refs};
    }
    var path = member(node);
    if (inline) {
      requireKnown(path.length >= 3 && path.length <= 15 && path[0] === 'fd_data' &&
        ['trigger', 'subflow_inputs', 'flow_var'].indexOf(path[1]) >= 0 &&
        path.slice(2).every(function (key) { return /^[a-zA-Z_]\w{0,79}$/.test(key); }));
      return {refs:[path.slice(1).join('.')]};
    }
    requireKnown(path.length === 2 && path[0] === 'inputs' && (!ports || own(ports, path[1])));
    return {refs:[path[1]]};
  }
  function guard(node, env) {
    if (node.type === 'UnaryExpression') guard(node.argument, env);
    else if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
      guard(node.left, env);
      guard(node.right, env);
    } else expression(node, env);
  }
  function copy(map) {
    var result = {};
    Object.keys(map).forEach(function (key) { result[key] = map[key]; });
    return result;
  }
  function fork(env) { return {locals:copy(env.locals),outputs:copy(env.outputs)}; }
  function merge(a, b) {
    // Do not turn a conditional-only write into a definite output.
    requireKnown(a && b);
    if (a === b || (a.text === b.text && a.refs.length === b.refs.length &&
        a.refs.every(function (key, i) { return key === b.refs[i]; }))) return a;
    return {refs:union(union(a.refs, b.refs), [':conditional'])};
  }
  function branch(row, env) {
    guard(row.test, env);
    var yes = fork(env), no = fork(env);
    walk(row.consequent.body, yes, true);
    if (row.alternate) walk(row.alternate.body, no, true);
    if (inline && (yes.returned || no.returned)) {
      // An early or differing return cannot be reduced to a single selector.
      requireKnown(yes.returned && yes.returned === no.returned);
      env.returned = yes.returned;
      return;
    }
    Object.keys(env.locals).forEach(function (key) { env.locals[key] = merge(yes.locals[key], no.locals[key]); });
    requireKnown(Object.keys(yes.outputs).length === Object.keys(no.outputs).length);
    Object.keys(yes.outputs).forEach(function (key) { env.outputs[key] = merge(yes.outputs[key], no.outputs[key]); });
  }
  function repeat(row, env, conditional) {
    requireKnown(!inline);
    // Only the parser's canonical constant counter, never a script condition
    // or update expression. Reassigning the counter invalidates the step.
    var key = '$' + row.test.left.name;
    constants[key] = true;
    for (var i = 0; i < row.test.right.value; i++) {
      var iteration = fork(env);
      iteration.locals[key] = {refs:[]};
      walk(row.body.body, iteration, conditional);
      Object.keys(env.locals).forEach(function (name) { env.locals[name] = iteration.locals[name]; });
      env.outputs = iteration.outputs;
    }
  }
  function walk(rows, env, conditional) {
    rows.forEach(function (row, index) {
      requireKnown(--work >= 0 && !env.returned);
      var decl, key, expr, path, value;
      if (row.type === 'IfStatement') branch(row, env);
      else if (row.type === 'ForStatement') repeat(row, env, conditional);
      else if (row.type === 'VariableDeclaration') {
        decl = row.declarations[0];
        key = '$' + decl.id.name;
        env.locals[key] = expression(decl.init, env);
        constants[key] = row.kind === 'const';
      } else if (row.type === 'ReturnStatement') {
        requireKnown(inline && index === rows.length - 1);
        value = expression(row.argument, env);
        if (own(value, 'text')) {
          var labels = flokyLiteralDependencies(value.text);
          requireKnown(labels.length > 0);
          env.returned = labels.join('');
        } else {
          requireKnown(value.refs.length === 1 && value.refs[0].charAt(0) !== ':');
          env.returned = value.refs[0];
        }
      } else if (row.type === 'ExpressionStatement') {
        expr = row.expression;
        if (expr.type === 'AssignmentExpression') {
          path = member(expr.left);
          if (path.length === 1) {
            key = '$' + path[0];
            requireKnown(own(env.locals, key) && !constants[key]);
            env.locals[key] = expression(expr.right, env);
          } else {
            key = '$' + path[1];
            requireKnown(!inline && path.length === 2 && path[0] === 'outputs' && !own(env.outputs, key));
            env.outputs[key] = expression(expr.right, env);
          }
        } else {
          requireKnown(!inline && expr.type === 'CallExpression' && expr.arguments.length === 1 && logs.length < 32);
          path = member(expr.callee);
          requireKnown(path.length === 2 && path[0] === 'gs' &&
            ['log', 'info', 'warn', 'error', 'debug'].indexOf(path[1]) >= 0);
          value = expression(expr.arguments[0], env);
          logs.push(conditional ? union(value.refs, [':conditional']) : value.refs);
        }
      } else requireKnown(false);
    });
  }
  try {
    requireKnown(ast && ast.body.length && (inline || mode === 'step'));
    var hint = !inline && flokyCallHint(ast.body);
    if (hint) return hint;
    var env = {locals:{},outputs:{}}, outputs = {};
    walk(ast.body, env, false);
    if (inline && env.returned && env.returned.charAt(0) === ':') {
      return {fixed:env.returned.slice(1).split(':')};
    }
    if (inline) return env.returned ? {selector:env.returned} : null;
    Object.keys(env.outputs).forEach(function (key) { outputs[key] = env.outputs[key].refs; });
    return logs.length || Object.keys(outputs).length ? {outputs:outputs, logs:logs} : null;
  } catch (ignored) { return null; }
}
