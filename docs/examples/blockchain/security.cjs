'use strict';

const vm = require('node:vm');
const fs = require('node:fs');
const {gzipSync} = require('node:zlib');
const server = require('../../../enterprise/servicenow/server-source.cjs');
const {flows} = require('./flows.cjs');
const defaults = require('./settings.json');
const context = vm.createContext({}, {codeGeneration:{strings:false, wasm:false}});
const load = file => fs.readFileSync(require.resolve('../../../extension/'+file+'.js'),'utf8');
const sdk = vm.runInContext(load('review-schema')+'\nflokyReviewSchema',context);
const wire = vm.runInContext(load('security-model')+'\nflokySecurityModel',context);
const analyze = vm.runInContext(server('analyzer.js')+'\nanalyzeFlokySecurity',context);
const decode = vm.runInContext(server('inputs.js')+'\nreadFlokyInputs',context);

// SDK action snapshots and one version-pinned local HTTP model. Nothing here
// creates an instance definition or permits the demo to invoke an action.
const httpParent = 'b'.repeat(32), httpSnapshot = 'c'.repeat(32);
const snapshots = {http:httpSnapshot};
for (const [id,effect] of Object.entries(sdk.effects)) {
  if (effect==='lookup' && sdk.actions[id]?.Record) snapshots.lookup=id;
  if (effect==='log') snapshots.log=id;
  if (effect==='mail') snapshots.email=id;
  if (effect==='create') snapshots.write=id;
}
const basePolicy = {
  revision:1, fields:{}, hosts:{'partner.invalid':'partner'},
  actions:{[httpParent]:{kind:'http',snapshot:httpSnapshot,targets:['url'],values:['body']}},
  rules:[
    {category:'identifier',channel:'log',destination:'internal',masked:false,decision:'allow'},
    {category:'identifier',channel:'email',destination:'partner',masked:false,decision:'allow'},
    ...['wallet_address','rpc_endpoint'].flatMap(category =>
      [['http','external'],['email','partner'],['log','internal'],['write','internal']]
        .map(([channel,destination])=>({category,channel,destination,masked:false,decision:'deny'})))
  ]
};

function savedFlow(flow) {
  const budget = {left:1048576};
  const steps = flow.steps.map(({id,kind,parent='',inputs},index) => {
    const logic = kind==='if' ? {missing:true, condition:''} : null;
    const items = Object.entries(inputs).map(([name,value]) => name==='values'
      ? {name,value,parameter:{type:'template_value'}} : {name,value});
    const raw = gzipSync(JSON.stringify({inputs:items})).toString('base64');
    const definition = logic ? sdk.logic.IF : kind==='http' ? httpParent :
      (0xd000+Object.keys(snapshots).indexOf(kind)).toString(16).padStart(32,'0');
    return {id,order:index+1,parent,type:logic?'logic':'action',logic,definition,
      snapshot:logic?'':snapshots[kind],inputs:decode(raw,budget,logic)};
  });
  return structuredClone({flow:flow.id,trigger:{table:flow.table},steps});
}

const designs = flows.map(flow => {
  const saved = savedFlow(flow);
  return {flow,saved,fields:server.discoverFlowFields(saved,basePolicy)};
});

// Shared by the local CLI and the offline editor. Missing keys deliberately
// stay unclassified. The server engine validates all categories and rules.
function policyFor(designs, basePolicy, settings, revision) {
  const object = value => value && typeof value==='object' && !Array.isArray(value);
  if (!object(settings) || Object.keys(settings).length!==designs.length)
    throw Error('세 Flow의 설정을 모두 지정하세요.');
  const flowFields = {};
  for (const {flow,fields} of designs) {
    const labels = settings[flow.key];
    if (!Object.hasOwn(settings,flow.key) || !object(labels) ||
        Object.keys(labels).some(path => !fields.includes(path)))
      throw Error('해당 Flow에서 확인한 테이블과 필드만 지정할 수 있습니다.');
    flowFields[flow.id] = labels;
  }
  return {...basePolicy,revision,flowFields};
}

function counts({steps,findings}) {
  const unique = filter => new Set(findings.filter(filter).map(row=>row.sink)).size;
  const deny = unique(row=>row.status==='deny');
  return {total:steps.length, deny, percent:Math.round(deny*1000/steps.length)/10,
    suspicious:unique(row=>row.status==='review' && row.channel!=='lookup'),
    lookup:unique(row=>row.status==='review' && row.channel==='lookup'),
    unknown:unique(row=>row.status==='unknown'), allow:unique(row=>row.status==='allow')};
}

function project(saved,policy,role) {
  const result = structuredClone(analyze(saved,policy,role,true));
  if (!wire.valid(result,saved.flow)) throw Error('Invalid Security Check response');
  return result;
}
module.exports = {basePolicy,defaults,designs,policyFor,counts,project,savedFlow};
