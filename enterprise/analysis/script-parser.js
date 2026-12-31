// A deliberately small Script step grammar. The AST (including literal
// values) stays inside the analyzer. An invalid suffix invalidates the whole tree.
function parseFlokyScript(source, mode) {
  'use strict';
  if (typeof source !== 'string' || source.length > 16384) return null;
  var tokens = [], breaks = [], at = 0, count = 0, declared = {};
  // Record discovery accepts a few extra forms. The existing selector and
  // literal analyzers continue to use the smaller default grammar.
  var reads = mode === 'reads' || mode === 'include';
  var line = /[\r\n\u2028\u2029]/;
  var reserved = /^(break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|import|in|instanceof|new|null|return|super|switch|this|throw|true|try|typeof|var|void|while|with|yield|let|static|implements|interface|package|private|protected|public|await|async)$/;
  var unsafe = /^(eval|Function|arguments|constructor|prototype|__proto__|globalThis|window|require|setTimeout|setInterval|call|apply|bind)$/;
  function check(ok) { if (!ok) throw new Error('Unsupported script'); }
  function literal(value) { return {type: 'Literal', value: value}; }

  function tokenize() {
    var lex = /\s+|\/\/[^\r\n\u2028\u2029]*|\/\*|[A-Za-z_$][\w$]*|(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[!=]==?|[<>]=|\+\+|&&|\|\||[(){}\[\].,:;=+!<>'"]/g;
    var escapes = {'\\': '\\', '"': '"', "'": "'", '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v'};
    var pos = 0, newline = false, match, word, ch, value, hex;
    while (pos < source.length) {
      lex.lastIndex = pos;
      match = lex.exec(source);
      check(match && match.index === pos);
      word = match[0];
      pos += word.length;
      if (word === '/*') {
        pos = source.indexOf('*/', pos) + 2;
        check(pos > 1);
        word = source.slice(match.index, pos);
      }
      if (/^[\s/]/.test(word)) {
        newline = newline || line.test(word);
        continue;
      }
      check(tokens.length < 2048);
      if (word === '"' || word === "'") {
        value = '';
        while ((ch = source.charAt(pos++)) !== word) {
          check(ch && !line.test(ch));
          if (ch === '\\') {
            ch = source.charAt(pos++);
            if (ch === 'x' || ch === 'u') {
              hex = source.substr(pos, ch === 'x' ? 2 : 4);
              check(ch === 'x' ? /^[0-9a-f]{2}$/i.test(hex) : /^[0-9a-f]{4}$/i.test(hex));
              pos += hex.length;
              ch = String.fromCharCode(parseInt(hex, 16));
            } else {
              check(Object.prototype.hasOwnProperty.call(escapes, ch));
              ch = escapes[ch];
            }
          }
          value += ch;
        }
        word = literal(value);
      } else if (/^\d/.test(word)) {
        check(isFinite(Number(word)));
        word = literal(Number(word));
      }
      tokens.push(word);
      breaks.push(newline);
      newline = false;
    }
  }
  function take(word) {
    if (tokens[at] !== word) return false;
    at++;
    return true;
  }
  function expect(word) { check(take(word)); }
  function identifier(property) {
    var name = tokens[at++];
    if (reads && property && name === 'toString') return {type:'Identifier', name:name};
    check(typeof name === 'string' && /^[A-Za-z_$]/.test(name) && (property || !reserved.test(name)) &&
      !unsafe.test(name) && !Object.prototype.hasOwnProperty.call(Object.prototype, name));
    return {type: 'Identifier', name: name};
  }
  function primary(depth) {
    check(depth <= 24);
    var node, args;
    if (take('(')) {
      node = expression(depth + 1);
      expect(')');
      return node;
    }
    if (typeof tokens[at] === 'object') return tokens[at++];
    if (take('true')) return literal(true);
    if (take('false')) return literal(false);
    if (take('null')) return literal(null);
    var constructing = take('new');
    node = mode === 'include' && take('this') ? {type:'ThisExpression'} : identifier(false);
    do {
      while (tokens[at] === '.' || (reads && !constructing && tokens[at] === '[')) {
        check(!breaks[at]);
        if (take('.')) {
          node = {type:'MemberExpression',object:node,property:identifier(true),computed:false};
        } else {
          expect('[');
          node = {type:'MemberExpression',object:node,property:expression(depth + 1),computed:true};
          expect(']');
        }
      }
      if (constructing) {
        // The default analyzer only recognizes scoped opaque hints.
        check(tokens[at] === '(' && (reads || (node.type === 'MemberExpression' &&
          node.object.type === 'Identifier' && ((node.object.name === 'sn_ws' &&
          node.property.name === 'RESTMessageV2') || /^(?:global|x_[a-z0-9_]{1,78})$/.test(node.object.name)))));
      }
      if (!take('(')) return node;
      check(!breaks[at - 1]);
      args = [];
      if (!take(')')) {
        do {
          check(args.length < 16);
          args.push(expression(depth + 1));
        } while (take(','));
        expect(')');
      }
      node = {type:constructing ? 'NewExpression' : 'CallExpression',callee:node,arguments:args};
      constructing = false;
    } while (reads && (tokens[at] === '.' || tokens[at] === '['));
    return node;
  }
  function expression(depth) {
    var left = primary(depth);
    while (take('+')) {
      check(!breaks[at - 1]);
      left = {type: 'BinaryExpression', operator: '+', left: left, right: primary(depth)};
    }
    return left;
  }
  // Comparisons are allowed only as flow control. This avoids accidentally
  // deriving a returned field from a predicate instead of its actual value.
  function predicate(depth) {
    check(depth <= 24);
    var left, op;
    if (take('!')) {
      left = {type:'UnaryExpression', operator:'!', prefix:true, argument: primary(depth + 1)};
    } else if (take('(')) {
      left = guard(depth + 1);
      expect(')');
    } else left = expression(depth);
    op = tokens[at];
    if (['===','!==','==','!=','<=','>=','<','>'].indexOf(op) < 0) return left;
    at++;
    return {type:'BinaryExpression', operator:op, left:left, right:expression(depth)};
  }
  function conjunction(depth) {
    var left = predicate(depth);
    while (take('&&')) left = {type:'LogicalExpression', operator:'&&', left:left, right:predicate(depth)};
    return left;
  }
  function guard(depth) {
    var left = conjunction(depth);
    while (take('||')) left = {type:'LogicalExpression', operator:'||', left:left, right:conjunction(depth)};
    return left;
  }
  function declarationName() {
    var id = identifier(false);
    if (reads) check(!/^(GlideRecord|GlideRecordSecure|Class)$/.test(id.name));
    // No shadowing or redeclaration, even in nested blocks.
    check(!declared['$' + id.name] && !/^(inputs|outputs|gs|execute|fd_data|sn_ws|global|x_[a-z0-9_]{1,78})$/.test(id.name));
    declared['$' + id.name] = true;
    return id;
  }
  function countedLoop(depth) {
    expect('(');
    var kind = tokens[at];
    check(take('var') || take('let'));
    var id = declarationName();
    expect('=');
    var start = tokens[at++];
    check(start && start.type === 'Literal' && start.value === 0);
    expect(';');
    var left = identifier(false);
    check(left.name === id.name);
    expect('<');
    var limit = tokens[at++];
    check(limit && limit.type === 'Literal' && typeof limit.value === 'number' &&
      limit.value % 1 === 0 && limit.value >= 1 && limit.value <= 8);
    expect(';');
    var arg = identifier(false);
    check(arg.name === id.name && !breaks[at]);
    expect('++'); expect(')');
    return {type:'ForStatement', init:{type:'VariableDeclaration', kind:kind,
      declarations:[{type:'VariableDeclarator',id:id,init:start}]},
      test:{type:'BinaryExpression',operator:'<',left:left,right:limit},
      update:{type:'UpdateExpression',operator:'++',prefix:false,argument:arg},body:block(depth)};
  }
  function block(depth) {
    expect('{');
    var rows = body(depth + 1);
    expect('}');
    return {type: 'BlockStatement', body: rows};
  }
  function branch(depth) {
    if (!reads || tokens[at] === '{') return block(depth);
    check(depth < 24 && tokens[at] !== 'let' && tokens[at] !== 'const');
    return {type:'BlockStatement', body:[statement(depth + 1)]};
  }
  function statement(depth) {
    check(++count <= 128);
    var first = tokens[at], id, test, node, left;
    if (take('for')) return countedLoop(depth);
    if (take('if')) {
      expect('(');
      test = guard(depth);
      expect(')');
      var consequent = branch(depth);
      return {type: 'IfStatement', test: test, consequent: consequent, alternate: take('else') ? branch(depth) : null};
    }
    if (reads && take('while')) {
      expect('(');
      test = guard(depth);
      expect(')');
      return {type:'WhileStatement',test:test,body:branch(depth)};
    }
    if (take('var') || take('let') || take('const')) {
      check(!breaks[at]);
      id = declarationName();
      expect('=');
      node = {type: 'VariableDeclaration', kind: first,
        declarations: [{type: 'VariableDeclarator', id: id, init: expression(depth)}]};
    } else if (take('return')) {
      check(!breaks[at]);
      node = {type: 'ReturnStatement', argument: expression(depth)};
    } else {
      left = primary(depth);
      if (take('=')) {
        check(!breaks[at - 1] && first !== '(' && (left.type === 'Identifier' || left.type === 'MemberExpression'));
        left = {type: 'AssignmentExpression', operator: '=', left: left, right: expression(depth)};
      } else check(left.type === 'CallExpression');
      node = {type: 'ExpressionStatement', expression: left};
    }
    check(take(';') || at === tokens.length || tokens[at] === '}');
    return node;
  }
  function body(depth) {
    check(depth <= 24);
    var rows = [];
    while (at < tokens.length && tokens[at] !== '}') rows.push(statement(depth));
    return rows;
  }
  function parameters() {
    expect('('); expect('inputs'); expect(','); expect('outputs'); expect(')');
  }
  // A ServiceNow Script Include must be a single Class.create prototype.
  // Reject duplicate methods, inherited behavior and executable suffixes.
  function includeClass() {
    expect('var');
    var name = declarationName().name, methods = {}, key, args, label, total = 0;
    expect('='); expect('Class'); expect('.'); expect('create'); expect('('); expect(')'); expect(';');
    expect(name); expect('.'); expect('prototype'); expect('='); expect('{');
    do {
      check(++total <= 32);
      key = identifier(false).name;
      expect(':');
      if (key === 'type') {
        check(!label && tokens[at] && tokens[at].type === 'Literal' && tokens[at].value === name);
        label = true;
        at++;
      } else {
        check(!methods['$' + key]);
        expect('function'); expect('(');
        args = [];
        declared = {};
        if (!take(')')) {
          do {
            check(args.length < 16);
            args.push(declarationName().name);
          } while (take(','));
          expect(')');
        }
        methods['$' + key] = {args:args, body:block(0).body};
      }
    } while (take(',') && tokens[at] !== '}');
    expect('}'); take(';');
    return {type:'ScriptInclude',name:name,methods:methods};
  }
  // Left-associative addition and member chains grow without parser recursion.
  function bounded(node, depth) {
    if (!node || typeof node !== 'object') return;
    check(depth <= 24);
    Object.keys(node).forEach(function (key) {
      var item = node[key];
      if (Array.isArray(item)) item.forEach(function (child) { bounded(child, depth + 1); });
      else bounded(item, depth + 1);
    });
  }
  try {
    tokenize();
    var rows, outside;
    if (mode === 'include') {
      var definition = includeClass();
      check(at === tokens.length);
      bounded(definition, 0);
      return definition;
    }
    if (tokens[0] === '(' && tokens[1] === 'function') {
      expect('('); expect('function'); expect('execute'); parameters();
      rows = block(0).body;
      outside = take(')');
      parameters();
      if (!outside) expect(')');
      take(';');
    } else rows = body(0);
    check(at === tokens.length);
    var program = {type: 'Program', body: rows};
    bounded(program, 0);
    return program;
  } catch (ignored) { return null; }
}
