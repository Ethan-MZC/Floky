const test = require('node:test');
const assert = require('node:assert/strict');
const {replay} = require('../scripts/bottleneck-poc.cjs');
const sample = () => structuredClone(require('./bottleneck-pdi.json'));

test('PDI Basic replay keeps Task lifetime, Studio runtime and Step elapsed separate', () => {
  const result = replay(sample());
  assert.equal(result.caseLink, 'crossChecked');
  assert.equal(result.caseStatus, 'OPEN_AFTER_FLOW');
  assert.equal(result.contextState, 'COMPLETE');
  assert.equal(result.ritmActive, 'true');
  assert.deepEqual(result.tasks.map(t => t.closedLifetimeMs), [464000, 438000]);
  assert.ok(result.tasks.every(t => t.singleCloseConfirmed));
  assert.deepEqual(result.steps.map(s => s.editorUiId), ['U1', 'U2']);
  assert.deepEqual(result.steps.map(s => s.studioRunMs), [181, 139]);
  assert.ok(result.steps.every(s => s.elapsedMs === null && s.recordLink === 'none' && s.taskId === null));
});

test('the two same-second Tasks cannot be assigned by order, title or timestamps', () => {
  const data = sample();
  data.tasks.reverse();
  data.savedActions.reverse();
  data.masterActions.reverse();
  data.execution.cards.reverse();
  data.tasks[0].short_description = data.execution.cards[0].title = 'same title';
  const {steps} = replay(data);
  assert.deepEqual(steps.map(s => s.editorUiId), ['U2', 'U1']);
  assert.deepEqual(steps.map(s => s.taskId), [null, null]);
});

test('test runs, missing evidence and contradictory references cannot join a case', () => {
  for (const mutate of [
    d => { d.context.is_test_run = 'true'; }, d => { delete d.context.is_test_run; },
    d => { d.context.calling_source = 'TEST'; }, d => { d.context.flow = 'other'; },
    d => { d.context.source_table = 'task'; }, d => { d.context.source_record = 'other'; },
    d => { d.ritm.flow_context = 'other'; }, d => { delete d.context; },
    d => { d.tasks[0].request_item = 'other'; }, d => { d.tasks.push(d.tasks[1]); }
  ]) {
    const data = sample();
    mutate(data);
    const result = replay(data);
    assert.equal(result.caseLink, 'unverified');
    assert.deepEqual(result.tasks, []);
    assert.deepEqual(result.steps, []);
  }
});

test('an unavailable or mismatched report leaves only the cross-checked business records', () => {
  for (const execution of [undefined, {...sample().execution, contextId: 'other'}]) {
    const result = replay({...sample(), execution});
    assert.equal(result.tasks.length, 2);
    assert.deepEqual(result.steps, []);
  }
});

test('stale version, duplicate identifiers, changed type or parent prevent card placement', () => {
  for (const mutate of [
    d => { d.context.snapshot = 'old'; }, d => { d.flow.master_snapshot = d.context.snapshot; },
    d => { d.masterActions[0].sys_id = 'different'; }, d => { d.masterActions.push(d.masterActions[0]); },
    d => { d.savedActions[1].ui_id = 'U1'; }, d => { d.savedActions[0].action_type = 'other'; },
    d => { d.savedActions[0].parent_ui_id = 'branch'; }, d => { delete d.masterActions[0].parent_ui_id; },
    d => { d.editorCards.push(d.editorCards[0]); }, d => { d.execution.cards.push(d.execution.cards[0]); }
  ]) {
    const data = sample();
    mutate(data);
    assert.equal(replay(data).steps[0].editorUiId, null);
  }
});

test('a waiting Step and a still open Task have no completed duration', () => {
  const data = sample();
  data.context.state = 'WAITING';
  Object.assign(data.execution.cards[1], {state: 'NOT_READY', statusLabel: 'Waiting', studioRunMs: 88});
  Object.assign(data.tasks[0], {active: 'true', state: '1', closed_at: ''});
  data.audit.pop();
  const result = replay(data);
  assert.equal(result.caseStatus, 'FLOW_WAITING');
  assert.deepEqual(result.steps.filter(s => s.waitingObserved).map(s => s.editorUiId), ['U2']);
  delete data.execution.cards[1].statusLabel;
  assert.equal(replay(data).steps[1].waitingObserved, false);
  assert.equal(result.steps[1].elapsedMs, null);
  assert.equal(result.tasks[0].closedLifetimeMs, null);
  assert.equal(result.tasks[0].singleCloseConfirmed, false);
  assert.equal(result.tasks[1].singleCloseConfirmed, true);
});

test('invalid or negative UTC intervals and missing audit evidence stay distinct', () => {
  const data = sample();
  data.audit = [];
  for (const timestamp of ['', '2000-01-01 00:00:01', '2000-02-31 00:07:47', 'invalid']) {
    data.tasks[0].closed_at = timestamp;
    const {tasks} = replay(data);
    assert.equal(tasks[0].closedLifetimeMs, null);
    assert.equal(tasks[1].closedLifetimeMs, 438000);
    assert.equal(tasks[1].singleCloseConfirmed, false);
  }
});

test('synthetic explicit Task output requires a unique ID in the right table and case', () => {
  const data = sample();
  const [first, second] = data.execution.cards;
  data.editorCards = []; // Historical evidence is independent of the current editor.
  first.taskOutput = {table: 'sc_task', sys_id: 'T1'};
  assert.equal(replay(data).steps[0].taskId, 'T1');
  second.taskOutput = first.taskOutput;
  assert.ok(replay(data).steps.every(s => s.recordLink === 'conflict' && !s.taskId));
  delete second.taskOutput;
  first.taskOutput = {table: 'task', sys_id: 'T1'};
  assert.equal(replay(data).steps[0].recordLink, 'conflict');
  first.taskOutput = {table: 'sc_task', sys_id: 'unrelated'};
  assert.equal(replay(data).steps[0].recordLink, 'conflict');
});
