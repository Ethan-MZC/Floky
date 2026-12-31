'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Only load the trusted parser module. Script snippets below stay strings.
const code = fs.readFileSync(require.resolve('../enterprise/analysis/script-parser.js'),'utf8');
const context = {inputs:{value:1},outputs:{},calls:0};
context.gs = {info(){context.calls++;}};
const parse = vm.runInNewContext(code+'\nparseFlokyScript',context,
  {contextCodeGeneration:{strings:false,wasm:false}});
const tree = text => structuredClone(parse(text));
const id = name => ({type:'Identifier',name});
const lit = value => ({type:'Literal',value});
const member = (object,name) => ({type:'MemberExpression',object,property:id(name),computed:false});
const expr = expression => ({type:'ExpressionStatement',expression});
const plus = (left,right) => ({type:'BinaryExpression',operator:'+',left,right});
const assign = (left,right) => expr({type:'AssignmentExpression',operator:'=',left,right});
const call = (callee,...args) => ({type:'CallExpression',callee,arguments:args});
const block = (...body) => ({type:'BlockStatement',body});
const program = (...body) => ({type:'Program',body});
const reject = samples => samples.forEach(source=>assert.equal(parse(source),null,source));

test('both exact execute wrappers strip to the plain ESTree body, with no script side effects',()=>{
  const text = 'var n = inputs.value; gs.info(n); outputs.x = n';
  const expected = program(
    {type:'VariableDeclaration',kind:'var',declarations:[
      {type:'VariableDeclarator',id:id('n'),init:member(id('inputs'),'value')}]},
    expr(call(member(id('gs'),'info'),id('n'))),assign(member(id('outputs'),'x'),id('n')));
  for (const snippet of [text,
    '(function execute(inputs, outputs) {\n'+text+'\n})(inputs, outputs);',
    '/*start*/ (function execute ( inputs , outputs ) { '+text+'; }(inputs, outputs)) // end'
  ]) assert.deepEqual(tree(snippet),expected);
  assert.equal(context.calls,0);
  assert.deepEqual(context.outputs,{});
});

test('declarations, grouped concatenation, dotted paths, nested calls and typed literals',()=>{
  const script = tree('let a = inputs.record.caller.email; const b = "sum=" + (1 + 2) + a;\n'+
    'a = format(b, true, false, null, 0, 1.25e+2); return gs.warn(a, label())');
  const [a,b,set,ret] = script.body;
  assert.equal(a.kind,'let');
  assert.deepEqual(a.declarations[0].init,member(member(member(id('inputs'),'record'),'caller'),'email'));
  assert.equal(b.kind,'const');
  assert.deepEqual(b.declarations[0].init,plus(plus(lit('sum='),plus(lit(1),lit(2))),id('a')));
  assert.deepEqual(set,assign(id('a'),call(id('format'),id('b'),lit(true),lit(false),lit(null),lit(0),lit(125))));
  assert.deepEqual(ret,{type:'ReturnStatement',argument:call(member(id('gs'),'warn'),id('a'),call(id('label')))});
});

test('braced conditionals preserve branch boundaries, empty alternatives and returned values',()=>{
  const script = 'if (inputs.ok) { if (ready()) { return inputs.value } } else { gs.error("missing"); }';
  const nested = {type:'IfStatement',test:call(id('ready')),alternate:null,
    consequent:block({type:'ReturnStatement',argument:member(id('inputs'),'value')})};
  assert.deepEqual(tree(script),program({type:'IfStatement',test:member(id('inputs'),'ok'),
    consequent:block(nested),alternate:block(expr(call(member(id('gs'),'error'),lit('missing'))))}));
});

test('comments and quoted text cannot introduce calls, wrappers or control flow',()=>{
  assert.deepEqual(tree('// gs.info(inputs.a);\n/* gs.warn(x); */'),program());
  const text = '// (function execute(inputs, outputs) {\n'+
    'outputs.note = "gs.info(inputs.a); /* not code */ \\"text\\""; /* } */\n'+
    "outputs.label = 'it\\'s \\\\ok \\x21\\n\\uD55C'; // gs.error(inputs.b)";
  assert.deepEqual(tree(text),program(
    assign(member(id('outputs'),'note'),lit('gs.info(inputs.a); /* not code */ "text"')),
    assign(member(id('outputs'),'label'),lit("it's \\ok !\n한"))));
  assert.deepEqual(tree('gs.info("}", "(", "true", "return", "eval")'),
    program(expr(call(member(id('gs'),'info'),...['}','(','true','return','eval'].map(lit)))));
});

test('guard-only operators retain precedence and constant counter loops have a fixed grammar',()=>{
  const script=tree('if (inputs.x !== "skip" || !inputs.ready && inputs.count >= 3) {'+
    'for (let i=0; i<8; i++) { gs.info(inputs.x); } }');
  const condition=script.body[0].test;
  assert.equal(condition.type,'LogicalExpression');
  assert.equal(condition.operator,'||');
  assert.equal(condition.left.operator,'!==');
  assert.equal(condition.right.operator,'&&');
  assert.equal(condition.right.left.operator,'!');
  assert.equal(condition.right.right.operator,'>=');
  const loop=script.body[0].consequent.body[0];
  assert.equal(loop.type,'ForStatement');
  assert.equal(loop.test.right.value,8);
  assert.deepEqual(loop.update,{type:'UpdateExpression',operator:'++',prefix:false,argument:id('i')});
  reject(['a=inputs.a !== "b";','if(inputs.x == inputs.y == inputs.z){}',
    'for(let i=0;i<0;i++){}','for(var i=1;i<4;i++){}','for(let i=0;i<9;i++){}',
    'for(let i=0;i<1.1;i++){}','for(var i=0;i<inputs.size;i++){}','for(let i=0;i<8;j++){}',
    'for(var i=0;j<8;i++){}','for(var i=0;i<8;i\n++){}','for(var i=0;i<8;i++) gs.info(i);',
    'var i=1;for(var i=0;i<2;i++){}','for(let gs=0;gs<8;gs++){}','var sn_ws=inputs.c;',
    'var r=new sn_ws.Other();','var r=new ns.RESTMessageV2();','var r=new sn_ws.RESTMessageV2;']);
});

test('reject a wrong wrapper, malformed suffix or missing separator without returning a prefix',()=>{
  reject([
    '(function execute(outputs,inputs){gs.info(x);})(inputs,outputs);',
    '(function execute(inputs,outputs){})(outputs,inputs);',
    '(function execute(inputs,outputs){})(inputs,outputs); other();',
    '(function execute(inputs,outputs){return x;})', '(function foo(inputs,outputs){}(inputs,outputs))',
    'function execute(inputs, outputs) {}', 'gs.info(x);\n}', 'gs.info(x);\n/*',
    'a = b\nc = d;', 'var a = x var b = y;', 'return\ninputs.x;', 'return /*\n*/ x;',
    'return // comment\r\nx;', 'return\u2028x;', 'return /*\u2029*/x;',
    'gs.info\n(x);', 'x\n.y();', 'x\n= 2;', 'a = x\n+ b;', 'let\nx = 0;',
    'a = b; if (x) { c = d;', 'if (x) a();', 'if (x) {} else', 'return;', 'a = ;'
  ]);
});

test('reject invalid tokens, escapes, bindings and operators outside the grammar',()=>{
  reject([
    'var x;', 'let x = 1; const x = 2;', 'var inputs = other;', 'const if = x;',
    'var x=1, y=2;', 'a = b = c;', '++x;', 'a += b;', '1 = x;', 'f() = x;',
    'f(a,,b);', 'f(a,);', 'a === b;', 'a = b ? c : d;', 'a = x || y;',
    'a = 01;', 'a = 1e999;', 'a = 0x01;', 'a = 12a;', 'a = /abc/;','a = "open;',
    'a = "x\nx";', "a = 'bad\\u123';", 'a = "\\xGG";', 'a = "\\8";',
    'a = "\\\r\nb";', 'a = 1; @invalid;', 'a = "ok"; /*closed*/ */'
  ]);
  for(const value of [undefined,null,1,{},[],{toString(){throw Error('unexpected coercion');}}])
    assert.equal(parse(value),null);
});

test('unsafe names, computed access and dynamic constructs fail closed',()=>{
  reject([
    'gs["info"](inputs.x);','outputs[key] = inputs.value;', 'outputs.x = inputs?.a;',
    'var x = inputs.constructor;', 'x.__proto__.a = y;', 'x.prototype = inputs.value;',
    'eval("x");', 'gs.eval(inputs.x);', 'var fn = Function;', 'var fn = eval;',
    'fn.call(x);', 'fn.apply(x);', 'fn.bind(x);', 'new Thing(x);', 'x = this.value;',
    'gs.info(inputs.x); fn()();', 'x = (inputs.a)();', 'x = inputs.f().email;',
    'a = \u0060template\u0060;', 'a = () => x;', 'for (;;) {}', 'while (true) {}',
    'a = {k:1};', 'x = [1, 2];', 'a = function () {};'
  ]);
});

test('bounded source, tokens, statements, arguments and both recursive and iterative depth',()=>{
  const script = 'f();'.padEnd(16384,' ');
  assert.ok(parse(script));
  assert.equal(parse(script+' '),null);
  const tokens = 'f(0,0,0,0,0,0,0);'.repeat(120)+'g(0);h()';
  assert.equal(parse(tokens).body.length,122);
  assert.equal(parse(tokens+';'),null);
  assert.equal(parse('f();'.repeat(128)).body.length,128);
  assert.equal(parse('f();'.repeat(129)),null);
  const args = Array(16).fill('x').join(',');
  assert.ok(parse('f('+args+');'));
  reject(['f('+args+',x);','return '+'('.repeat(25)+'x'+')'.repeat(25),
    'return '+'f('.repeat(30)+'x'+')'.repeat(30),'if(x){'.repeat(32)+'}'.repeat(32),
    'x = a'+'.b'.repeat(256)+';', 'x = a'+'+b'.repeat(256)+';']);
  assert.deepEqual(tree('gs.info();'),program(expr(call(member(id('gs'),'info')))));
});
