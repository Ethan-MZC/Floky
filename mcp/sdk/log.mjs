// Only the existing Flow and one Global Log can enter a configuration package.
import {xml2js,js2xml} from 'xml-js';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';

export const id=x=>typeof x==='string' && /^[0-9a-f]{32}$/.test(x);
export const digest=x=>createHash('sha256').update(x).digest('hex');
export function check(ok,key='unsupported') { if(!ok) throw Error(key); }
export const logSnapshot='5bc1bcc6531003003bf1d9109ec587d4';
const flowTable='sys_hub_flow', actionTable='sys_hub_action_instance_v2';
const rowsAllowed=new Set([flowTable,actionTable,'sys_hub_trigger_instance_v2','sys_hub_flow_logic_instance_v2',
  'sys_flow_cat_variable_model','sys_hub_flow_input','sys_documentation']);
function one(list){check(list.length===1);return list[0];}
const field=(row,key)=>one(row.elements.filter(e=>e.name===key));
const value=(row,key)=>field(row,key).elements?.[0]?.text ?? '';
function unpack(data) {
  return JSON.parse(gunzipSync(Buffer.from(data,'base64'),{maxOutputLength:4_000_000}));
}
function parse(xml,target) {
  check(typeof xml==='string' && xml.length<8_000_000 && !/<!DOCTYPE|<!ENTITY/i.test(xml));
  const root=one(xml2js(xml,{compact:false}).elements);
  check(root.name==='record_update' && root.attributes?.table===flowTable && root.attributes.sys_domain==='global');
  const rows=root.elements.filter(e=>e.attributes?.action!=='delete_multiple');
  const ids=new Set();
  for(const r of rows){
    check(rowsAllowed.has(r.name) && r.attributes.action==='INSERT_OR_UPDATE');
    const key=value(r,'sys_id');
    check(id(key) && !ids.has(key));ids.add(key);
    if([flowTable,actionTable].includes(r.name)) {
      check(value(r,'sys_scope')==='global' && r.elements.every(f=>f.type==='element' && !f.attributes?.action &&
        (!f.elements || f.elements.length===1 && ['text','cdata'].includes(f.elements[0].type))));
    }
    if(r.name===actionTable)check(value(r,'flow')===target.flow);
  }
  const flow=one(rows.filter(r=>r.name===flowTable));
  check(value(flow,'sys_id')===target.flow && value(flow,'name')===target.name &&
    value(flow,'sys_package')==='global' && value(flow,'active')==='false' && value(flow,'status')==='draft' &&
    value(flow,'run_as')==='user','ineligible');
  return {root,flow,rows};
}
function entry(row) {
  const inputs=unpack(value(row,'values'));
  check(Array.isArray(inputs) && inputs.length===2 && inputs.every(v=>v.scriptActive===false));
  const msg=one(inputs.filter(v=>v.name==='log_message'));
  check(msg.parameter?.type==='string' && typeof msg.value==='string' && msg.value===msg.displayValue);
  const match=msg.value.match(/^(.*?)(\s*\{\{Created_1\.current\.(?:number|short_description)\}\})?$/u);
  check(match && literal(match[1]));
  return {row,inputs,msg,view:{id:value(row,'sys_id'),order:value(row,'order'),text:match[1],suffix:match[2]||''}};
}
function literal(text) {
  return typeof text==='string' && text.length<=500 && !!text.trim() && !/[\x00-\x1f<>\u202a-\u202e\u2066-\u2069]|\{\{|\}\}|\$\{|javascript:|fd_script:/i.test(text);
}
const isLog=r=>r.name===actionTable && value(r,'action_type')===logSnapshot;
export function listLogs(xml,target) {
  const logs=parse(xml,target).rows.filter(isLog).map(r=>entry(r).view);
  check(logs.length && logs.length<=100,'noLog');
  return logs.sort((a,b)=>Number(a.order)-Number(b.order));
}
// Compare every stored record, including inputs and labels outside the write set.
// Gzip bytes can differ across machines. Audit fields may change on the two edited rows.
function signature(rows,edited){
  const records=rows.map(r=>{
    const key=value(r,'sys_id');
    const cells=r.elements.filter(f=>!edited.includes(key) || !['sys_mod_count','sys_updated_on','sys_updated_by'].includes(f.name))
      .map(f=>[f.name,f.attributes??{},f.name==='values' && r.name===actionTable && key===edited[1] ?
        unpack(value(r,'values')):f.elements??[]]);
    return [key,r.name,cells];
  });
  return digest(JSON.stringify(records.sort((a,b)=>a[0].localeCompare(b[0]))));
}
export function storedHash(xml,target,log) {
  return signature(parse(xml,target).rows,[target.flow,log]);
}
export function changeLog(xml,target,log,text) {
  const {flow,rows}=parse(xml,target);
  const {row,inputs,msg,view}=entry(one(rows.filter(r=>isLog(r) && value(r,'sys_id')===log)));
  check(literal(text) && text!==view.text && text.trim()===text && (text+view.suffix).length<=500,'invalidText');
  msg.value=msg.displayValue=text+view.suffix;
  field(row,'values').elements=[{type:'text',text:gzipSync(JSON.stringify(inputs)).toString('base64')}];
  const payload=js2xml({elements:[{type:'element',name:'record_update',
    attributes:{sys_domain:'global',table:flowTable},elements:[flow,row]}]});
  const checkRows=parse(payload,target).rows;
  check(checkRows.length===2 && signature(checkRows,[])===signature([flow,row],[]));
  return {payload,expected:signature(rows,[target.flow,log]),before:view,after:text};
}

export {parse,field,value,unpack,literal};
