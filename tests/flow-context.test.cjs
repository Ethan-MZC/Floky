const test=require('node:test');
const assert=require('node:assert/strict');
require('../extension/flow-context.js');

function sample(size=5) {
  const steps=Array.from({length:size},(_,i)=>({
    ref:'fk-step-'+(i+1),order:i+1,number:String(i+1),title:'Send notification',kind:'Action',
    parent:i===4?'fk-step-4':null,branch:i===4?'false':'true',
    annotation:'Internal note '+(i+1),notes:['Priority = P1']
  }));
  Object.assign(steps[3],{title:'Else',kind:'Flow Logic',branch:'false'});
  return {session:'example',revision:3,name:'Example',steps,selected:steps[4].ref,notice:''};
}

test('Only the selected path crosses the projection boundary',t=>{
  const bytes=value=>Buffer.byteLength(JSON.stringify(value));
  const context=sample(200),path=globalThis.flokyFlowSelection(context);
  assert.deepEqual(path.ancestors.map(step=>step.ref),['fk-step-4']);
  assert.equal(path.step.ref,'fk-step-5');
  assert.equal(path.step.branch,'false');
  assert.doesNotMatch(JSON.stringify(path),/Internal note|Priority/);
  assert.deepEqual(path,globalThis.flokyFlowSelection(sample(5)));
  assert.equal(globalThis.flokyFlowSelection(context,{annotation:true}).step.annotation,'Internal note 5');
  assert.equal(globalThis.flokyFlowSelection({...context,selected:null}).step,null);
  t.diagnostic('UTF-8 JSON bytes, 200 synthetic steps. Full '+bytes(context)+', selected path '+bytes(path));
});

test('MCP exposes an explicit allowlist for both scopes',()=>{
  const context=sample();
  context.url='https://internal.invalid/';
  context.steps[4].sys_id='private';
  const selected=globalThis.flokyMcpView(context,'selection');
  const outline=globalThis.flokyMcpView(context,'outline');
  assert.deepEqual(selected,globalThis.flokyFlowSelection(context));
  assert.deepEqual(outline.steps.map(s=>s.order),[1,2,3,4,5]);
  assert.equal(outline.steps[4].parent,outline.ancestors[0].ref);
  assert.doesNotMatch(JSON.stringify(outline),/private|internal\.invalid|annotation|notes|Priority/);
});

test('Confirmed text and a corrected transcript yield the same note, including literal step numbers',()=>{
  const parse=globalThis.flokyAnnotationText;
  for(const input of ['주석: P1 #3 확인','Annotation: P1 #3 확인','/note P1 #3 확인',
      '선택한 단계에 “P1 #3 확인”이라고 주석 달아 줘','Annotate the selected step with "P1 #3 확인".']) {
    assert.equal(parse(input),'P1 #3 확인');
  }
  for(const text of ['#3 주석은?','주석을 알려줘','Show annotation: P1','3번 단계에 주석 달아 줘','/notebook'])
    assert.equal(parse(text),null);
});

test('Exact names beat keywords and embedded numbers. Ambiguous names reveal no annotations.',()=>{
  const context=sample(),ask=text=>globalThis.flokyFlowAnswer(text,context,key=>key);
  context.steps[0].title='Step 5 summary';
  assert.match(ask('Step 5 summary'),/Internal note 1/);
  assert.match(ask('5번'),/#4 · Else.*false\nInternal note 5/);
  assert.match(ask('send notification'),/^chatAmbiguous/);
  assert.doesNotMatch(ask('Send notification'),/Internal note|Priority/);
  assert.equal(ask('#99'),'chatMissingStep');
  context.selected=null;
  assert.equal(ask('선택한 단계'),'chatNoSelection');
});
