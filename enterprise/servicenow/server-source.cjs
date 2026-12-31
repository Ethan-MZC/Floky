'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Pin the same SDK IDs as Verify, without installing the SDK on the instance
// or shipping the definition catalog to the security panel.
function coreModels() {
  const source = fs.readFileSync(path.join(__dirname,'../../extension/review-schema.js'),'utf8');
  const {version,logic,effects,actions} = JSON.parse(
    source.split('globalThis.flokyReviewSchema=')[1].trim().replace(/;$/, ''));
  if(version !== '4.15.0') throw Error('Review the Security Check ports for this SDK version');
  const models = {};
  function add(id,model) {
    if(!/^[0-9a-f]{32}$/.test(id) || Object.hasOwn(models,id)) throw Error('Invalid core definition');
    models[id] = model;
  }
  const controls = {IF:'if',ELSEIF:'elseif',ELSE:'else',ENDFLOW:'end',FOR_EACH:'loop',
    DO_IN_PARALLEL:'parallel',SET_FLOW_VARIABLES:'set_variables',ASSIGN_SUBFLOW_OUTPUTS:'assign_outputs'};
  for(const [name,kind] of Object.entries(controls)) add(logic[name],{kind});
  // The v1 diagram uses an unknown control inside a loop for Exit Loop.
  add(logic.EXITLOOP,{kind:'unknown',exitLoop:true});
  add(logic.TRY_CATCH,{kind:'unknown',tryBlock:true});
  // SDK 4.15.0 core/createTask.now.ts. A Task can wait for completion,
  // so don't advertise it as an ordinary Create Record in Verify's effects.
  const task = '2b3a6335531003003bf1d9109ec58759';
  if(actions[task]?.Table?.type!=='tablename' || actions[task]?.Record?.type!=='documentid')
    throw Error('Review the Create Task ports for this SDK version');
  add(task,{kind:'write',values:['field_values'],table:'task_table',create:true,task:true});
  for(const [id,effect] of Object.entries(effects)) {
    if(effect==='lookup') {
      const lookup = {kind:'lookup',table:'table',conditions:['conditions']};
      if(actions[id]?.Record?.type==='documentid') {
        lookup.output='Record';
        if(actions[id]?.status?.type==='choice') lookup.controls={$status:'choice'};
      }
      else if(!actions[id]?.Records) throw Error('Unrecognized SDK lookup');
      else if(actions[id]?.Count?.type==='integer') lookup.controls={$Count:'integer'};
      add(id,lookup);
    }
    if(effect==='mail') add(id,{kind:'email',targets:['ah_to','ah_cc','ah_bcc'],values:['ah_subject','ah_body']});
    if(effect==='approval' && actions[id]?.approval_state?.type==='choice')
      add(id,{kind:'action',controls:{$approval_state:'choice'}});
    if(effect==='log') add(id,{kind:'log',values:['log_message'],sdkLog:true});
    if(effect==='create') add(id,{kind:'write',values:['values'],table:'table_name',create:true});
    if(effect==='update') add(id,{kind:'write',values:['values'],table:'table_name',update:true});
  }
  return models;
}

// Only immutable IDs go into the deployment inventory. The customer instance
// must supply and authorize the actual steps, scripts and bindings at read time.
function inventory(raw, references) {
  const result={}, used=new Set();
  const id=x=>typeof x==='string' && /^[a-f0-9]{32}$/.test(x);
  function check(ok) { if(!ok) throw Error('Invalid custom action inventory'); }
  check(raw && typeof raw==='object' && !Array.isArray(raw) && Object.keys(raw).length<=16);
  for(const [snapshot,a] of Object.entries(raw)) {
    check(id(snapshot) && a && Object.keys(a).length===2 && Object.hasOwn(a,'parent') &&
      Object.hasOwn(a,'steps') && id(a.parent) && a.parent!==snapshot && Array.isArray(a.steps) &&
      a.steps.length>0 && a.steps.length<=16 && !used.has(snapshot));
    used.add(snapshot);
    for(const step of a.steps) {
      check(id(step) && step!==a.parent && !used.has(step));
      used.add(step);
    }
    const roots=references ? Object.keys(references).filter(root=>id(root) &&
      Array.isArray(references[root]) && references[root].includes(snapshot)) : null;
    check((!roots || roots.length) && used.size<=64);
    result[snapshot]={parent:a.parent,steps:a.steps,roots};
  }
  return result;
}
// A declaration pin permits reading the scalar output schema only. It cannot
// override a known SDK action or authorize an Action Designer implementation.
function outputInventory(raw, approved) {
  const result={}, id=x=>typeof x==='string' && /^[a-f0-9]{32}$/.test(x);
  if(!raw || typeof raw!=='object' || Array.isArray(raw) || Object.keys(raw).length>64)
    throw Error('Invalid output inventory');
  if(!Object.keys(raw).length) return result;
  const core=coreModels();
  for(const [snapshot,parent] of Object.entries(raw)) {
    if(!id(snapshot) || !id(parent) || Object.hasOwn(raw,parent) ||
      Object.hasOwn(approved,snapshot) || Object.hasOwn(core,snapshot))
      throw Error('Invalid output inventory');
    result[snapshot]=parent;
  }
  return result;
}
module.exports = function read(file, customActions={}, references, outputDefinitions={}, applicationOutputs=false) {
  const source=fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
  if(file==='reader.js') {
    const approved=inventory(customActions,references);
    const helper=Object.keys(approved).length ? read('action-reader.js')+'\n' : '';
    const outputs=outputInventory(outputDefinitions,approved);
    const exclude=applicationOutputs ? Object.keys(coreModels()) : null;
    return helper+source.replace('/* ACTION_INVENTORY */ {}',()=>JSON.stringify(approved))
      .replace('/* APPLICATION_OUTPUTS */ null',()=>JSON.stringify(exclude))
      .replace('/* OUTPUT_INVENTORY */ {}',()=>JSON.stringify(outputs));
  }
  if(file!=='analyzer.js') return source;
  const slot = '/* CORE_MODELS */ {}';
  if (!source.includes(slot)) throw Error('Missing SDK model slot');
  const analysis=['literal-dlp','script-parser','script-reads','script-analysis','action-analysis','flow-graph','field-discovery']
    .map(name=>read('../analysis/'+name+'.js')).join('\n');
  return analysis + '\n' + source.replace(slot,()=>JSON.stringify(coreModels()));
};

// Local policy authoring only, for a previously authorized saved definition.
// Reuse the actual graph walk, including port and branch visibility checks.
// The opt-in application publisher uses the same collector. The REST
// resource only checks and projects the published metadata.
module.exports.discoverFieldDetails = function discoverFieldDetails(flow, policy, resolveInclude) {
  const source = module.exports('analyzer.js');
  const api = require('node:vm').runInNewContext(source + '\n({analyzeFlokySecurity,collectFlokyFields})', {},
    {contextCodeGeneration:{strings:false,wasm:false}});
  const collector = api.collectFlokyFields(flow.flow,policy);
  api.analyzeFlokySecurity(flow,policy,'user',false,collector.add,resolveInclude);
  return structuredClone(collector.finish());
};
module.exports.discoverFlowFields = function discoverFlowFields(flow, policy, resolveInclude) {
  return module.exports.discoverFieldDetails(flow,policy,resolveInclude).fields.map(f=>f.path);
};
