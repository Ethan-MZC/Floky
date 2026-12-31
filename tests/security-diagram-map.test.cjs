'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
require('../extension/security-diagram-map.js');
const map = globalThis.flokySecurityDiagramMap;

// Use the actual shared renderer, with a small read guard on all business text.
function element(tag) {
  const attrs = new Map();
  const el = {
    tagName:tag.toUpperCase(), children:[], isConnected:true, className:'',
    classList:{contains(name){return el.className.split(' ').includes(name);},add(){},toggle(){}},
    get lastElementChild(){return this.children.at(-1);},
    append(...els){this.children.push(...els);}, prepend(...els){this.children.unshift(...els);},
    setAttribute(k,v){attrs.set(k,v);}, getAttribute(k){return attrs.get(k);},
    set textContent(value){this.value=value;},
    get textContent(){
      assert.equal(this.className,'fk-step-number');
      return this.value;
    }
  };
  return el;
}
const env = vm.createContext({document:{createElement:element},chrome:{i18n:{getMessage:k=>k}}});
vm.runInContext(fs.readFileSync(require.resolve('../extension/diagram-tree.js'),'utf8'),env);
const step = (id,kind,number,children=[],remote=false) => ({
  id:'fk-step-'+(90-id), kind, number, children, remote, canOpen:remote, label:'fixture', notes:[]
});
const projection = rows => rows.map(([kind,parent=null],id)=>({kind,parent,id}));
function render(forest, previews={}) {
  const {block,sequence} = env.flokyDiagramTree({icons:{render:()=>element('svg')},kindNames:{},
    expanded:id=>previews[id] && {forest:previews[id]}});
  const graph = block('fk-graph'), diagram = element('div'), byId = new Map();
  graph.append(sequence(forest),block('fk-wires'));
  diagram.querySelectorAll = sel => sel === '.fk-graph' ? [graph] : [];
  function collect(el) {
    if (el.id) byId.set(el.id,el);
    el.children.forEach(collect);
  }
  collect(graph);
  return {graph,diagram,button:id=>byId.get('fk-step-'+(90-id))};
}
const steps = projection([['trigger'],['email'],['subflow'],['lookup',2],['subflow',2],['write',4],['log']]);
function fixture() {
  const trigger=step(0,'trigger'), mail=step(1,'action',1), call=step(2,'subflow',2);
  const lookup=step(3,'action',1,[],true), next=step(4,'subflow',2,[],true), write=step(5,'action',1,[],true);
  return {forest:[trigger,step(7,'stage'),mail,call,step(6,'action',3)],call,lookup,next,write,
    previews:{[call.id]:[lookup,next],[next.id]:[write]}};
}

test('collapsed calls keep nested findings on their caller without shifting later Studio numbers',()=>{
  const {diagram,button}=render(fixture().forest);
  const result=map(steps,diagram);
  assert.equal(result.size,7);
  for(const id of [0,1,2,6]) assert.deepEqual(result.get(id),{node:button(id),folded:false});
  for(const id of [3,4,5]) assert.deepEqual(result.get(id),{node:button(2),folded:true});
});

test('a triggerless editor cannot silently shift the synthetic input step to the first action',()=>{
  const {forest,previews}=fixture();
  const {diagram}=render(forest.slice(1),previews);
  assert.equal(map(steps,diagram).size,0);
  const standalone=map(steps,diagram,true);
  assert.equal(standalone.size,steps.length-1);
  assert.equal(standalone.has(0),false);
  assert.equal(standalone.get(1).node.id,forest[2].id);
  assert.equal(map(steps,render(forest).diagram,true).size,0);
});

test('an unknown V2 control only matches an Exit Loop in the same loop and branch',()=>{
  const exit=step(4,'exitloop',4);
  const forest=[step(0,'trigger'),step(1,'action',1),
    step(2,'loop',2,[step(3,'if',3,[exit])]),step(5,'subflow',5)];
  const rows=projection([['trigger'],['lookup'],['loop'],['if',2],['unknown',3],['subflow']]);
  const {diagram,button}=render(forest);
  assert.equal(map(rows,diagram).get(5).node,button(5));
  assert.equal(map(rows,diagram).get(4).node,button(4));
  assert.equal(map(rows.with(4,{...rows[4],parent:2}),diagram).size,0);
  exit.kind='action';
  assert.equal(map(rows,render(forest).diagram).size,0);
  assert.equal(map(projection([['trigger'],['unknown']]),
    render([step(0,'trigger'),step(1,'exitloop',1)]).diagram).size,0);
});

test('expanded previews bind local numbers and fold passive cards to the nearest verified button',()=>{
  const {forest,previews,write}=fixture();
  const {diagram,button}=render(forest,previews);
  const result=map(steps,diagram);
  for(const id of [3,4,5]) assert.deepEqual(result.get(id),{node:button(id),folded:false});
  write.canOpen=false;
  const passive=render(forest,previews);
  assert.deepEqual(map(steps,passive.diagram).get(5),{node:passive.button(4),folded:true});
});

test('a stale preview cannot partially mark the wrong child or invalidate matching main cards',()=>{
  const {forest,previews,next}=fixture();
  next.number=3;
  const {diagram,button}=render(forest,previews);
  const result=map(steps,diagram);
  for(const id of [3,4,5]) assert.deepEqual(result.get(id),{node:button(2),folded:true});
  assert.equal(result.get(6).node,button(6));
});

test('matches conditional siblings, nested loop bodies and parallel lanes only under the right parent',()=>{
  const forest=[step(0,'trigger'),step(1,'if',1,[step(2,'loop',2,[step(3,'action',3)])]),
    step(4,'elseif',4,[step(5,'logic',5)]),step(6,'else',6,[step(7,'end',7)]),
    step(8,'parallel',8,[step(9,'action',9),step(10,'action',10)])];
  const rows=projection([['trigger'],['if'],['loop',1],['http',2],['elseif'],['assign_outputs',4],
    ['else'],['end',6],['parallel'],['write',8],['custom',8]]);
  const {diagram,button}=render(forest);
  const result=map(rows,diagram);
  for(const {id} of rows) assert.deepEqual(result.get(id),{node:button(id),folded:false});
  rows[3].parent=1;
  assert.equal(map(rows,diagram).size,0);
});

test('rejects detached, missing, extra, reordered, mismatched or malformed projections and DOM',()=>{
  const {forest}=fixture();
  const {diagram,button}=render(forest);
  for(const bad of [null,[],steps.slice(0,-1),[...steps,{id:7,parent:null,kind:'log'}],
      steps.with(1,{id:1,parent:null,kind:'loop'}),steps.with(2,{id:2,parent:null,kind:'unknown'}),
      steps.with(3,{id:3,parent:4,kind:'lookup'}),steps.with(2,steps[1])]) {
    assert.equal(map(bad,diagram).size,0);
  }
  button(6).isConnected=false;
  assert.equal(map(steps,diagram).size,0);
  diagram.isConnected=false;
  assert.equal(map(steps,diagram).size,0);
  forest.at(-1).number=2;
  assert.equal(map(steps,render(forest).graph).size,0);
});
