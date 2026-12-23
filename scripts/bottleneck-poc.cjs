'use strict';

// Offline replay of a single Service Catalog run. No session, HTTP or extension hooks.
const CREATE_CATALOG_TASK = 'af51fd0e73141300612c273ffff6a785';
const present = value => typeof value === 'string' && value.trim().length > 0;

function one(rows, field, id) {
  if (!present(id)) return;
  const hits = rows.filter(row => row[field] === id);
  if (hits.length === 1) return hits[0];
}

function utc(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return NaN;
  const iso = value.replace(' ', 'T') + '.000Z';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString() === iso ? ms : NaN;
}

function taskEvidence(task, audit) {
  const start = utc(task.sys_created_on), end = utc(task.closed_at);
  const closed = task.active === 'false' && task.state === '3' && end >= start;
  const states = audit.filter(a => a.tablename === 'sc_task' &&
    a.documentkey === task.sys_id && a.fieldname === 'state');
  const confirmed = closed && states.length === 1 && states[0].oldvalue === '1' &&
    states[0].newvalue === '3' && states[0].sys_created_on === task.closed_at;
  return {closedLifetimeMs: closed ? end - start : null, singleCloseConfirmed: confirmed};
}

function executedAction(sample, card) {
  const {flow, context, execution, masterActions = []} = sample;
  if (!present(context.snapshot) || context.snapshot !== flow.latest_snapshot ||
      !present(flow.master_snapshot) || !one(execution.cards, 'key', card.key)) return;
  const action = one(masterActions, 'sys_id', card.key);
  if (action?.flow === flow.master_snapshot && action.action_type === CREATE_CATALOG_TASK)
    return action;
}

// A structural match is useful for navigation. It does not prove equal inputs or Wait.
function locateCard(sample, action) {
  const {flow, masterActions = [], savedActions = [], editorCards = []} = sample;
  if (!action || !one(masterActions, 'ui_id', action.ui_id)) return;
  const saved = one(savedActions, 'ui_id', action.ui_id);
  if (!saved || !one(savedActions, 'sys_id', saved.sys_id) || saved.flow !== flow.sys_id ||
      saved.action_type !== action.action_type || action.parent_ui_id !== '' ||
      saved.parent_ui_id !== '' || !present(action.order) || action.order !== saved.order) return;
  if (editorCards.filter(id => id === action.ui_id + '_actionUiUId').length !== 1) return;
  return action.ui_id;
}

// An open RITM can outlive its Flow. NOT_READY alone is not a waiting badge.
function caseStatus(context, ritm) {
  if (context.state === 'WAITING') return 'FLOW_WAITING';
  if (context.state === 'COMPLETE' && ritm.active === 'true') return 'OPEN_AFTER_FLOW';
  if (context.state === 'COMPLETE' && ritm.active === 'false') return 'BOTH_ENDED';
  return 'UNCLASSIFIED';
}

function replay(sample) {
  const {flow = {}, context = {}, ritm = {}, tasks = [], audit = [], execution} = sample;
  const reject = reason => ({caseLink: 'unverified', reason, steps: [], tasks: []});
  if (context.is_test_run !== 'false' || context.calling_source !== 'SERVICE_CATALOG')
    return reject('NOT_CONFIRMED_CATALOG_RUN');
  if (![flow.sys_id, context.sys_id, ritm.sys_id].every(present) ||
      context.flow !== flow.sys_id || context.source_table !== 'sc_req_item' ||
      context.source_record !== ritm.sys_id || ritm.flow_context !== context.sys_id)
    return reject('CASE_MISMATCH');
  if (tasks.some(t => t.request_item !== ritm.sys_id || !one(tasks, 'sys_id', t.sys_id)))
    return reject('INVALID_TASK_BATCH');

  const cards = execution?.contextId === context.sys_id ? execution.cards ?? [] : [];
  const steps = cards.map(card => {
    const action = executedAction(sample, card);
    const editorUiId = locateCard(sample, action) ?? null;
    // Only a separately verified, normalized Action output could supply this reference.
    // It was absent in the Basic UI. Never fall back to task order, title or time.
    const ref = card.taskOutput;
    const task = ref?.table === 'sc_task' && one(tasks, 'sys_id', ref.sys_id);
    const unique = task && cards.filter(c => c.taskOutput?.sys_id === task.sys_id).length === 1;
    const recordLink = !ref ? 'none' : action && unique ? 'direct' : 'conflict';
    const waitingObserved = context.state === 'WAITING' && card.state === 'NOT_READY' &&
      card.statusLabel === 'Waiting';
    return {editorUiId, state: card.state, waitingObserved, studioRunMs: card.studioRunMs ?? null,
      elapsedMs: null, recordLink, taskId: recordLink === 'direct' ? task.sys_id : null};
  });
  return {
    caseLink: 'crossChecked', caseStatus: caseStatus(context, ritm),
    contextState: context.state, ritmActive: ritm.active,
    tasks: tasks.map(t => taskEvidence(t, audit)), steps
  };
}

module.exports = {replay};
if (require.main === module) {
  const sample = require('../tests/bottleneck-pdi.json');
  console.log(JSON.stringify(replay(sample), null, 2));
}
