// Only data crosses the native boundary. The SDK compiles a fixed template in a
// disposable project. Merge its children into the original unclaimed Global Flow.
import {randomUUID} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {xml2js,js2xml} from 'xml-js';
import {parse,field,value,unpack,literal,digest,check,logSnapshot} from './log.mjs';
import {compileDraft} from './project.mjs';

const trigger='sys_hub_trigger_instance_v2',action='sys_hub_action_instance_v2',logic='sys_hub_flow_logic_instance_v2';
const isStep=r=>[trigger,action,logic].includes(r.name);
export const lookupSnapshot='9d09f99587003300663ca1bb36cb0ba3',mailSnapshot='c1806bf4a70323008299b39f087901cb';
export function intent(input){
  const plain=s=>literal(s) && s.trim()===s;
  if(input?.kind==='incident_created' && Object.keys(input).length===1)return {kind:input.kind};
  if(input?.kind==='notify_existing' && Object.keys(input).length===2 && plain(input.subject))
    return {kind:input.kind,subject:input.subject};
  if(input?.kind==='build_incident' && Object.keys(input).length===3 && plain(input.message) &&
      Number.isInteger(input.priority) && input.priority>=1 && input.priority<=5)
    return {kind:input.kind,priority:input.priority,message:input.message};
  throw Error('invalidDraft');
}
function labelsOf(flow){
  // A newly created Studio draft can store the JSON literal null. A draft
  // cleared in Studio can still carry labels that must survive the merge.
  const raw=value(flow,'label_cache').trim();
  let labels;
  try {labels=JSON.parse(raw || '[]') ?? [];}
  catch {throw Error('unsupported');}
  check(Array.isArray(labels) && labels.every(label=>typeof label?.name==='string'));
  return labels;
}
export function empty(xml,target){
  const base=parse(xml,target);
  check(!base.rows.some(isStep),'notEmpty');
  check(value(base.flow,'type')==='flow','ineligible');
  return {...base,labels:labelsOf(base.flow)};
}
function template(flow,d){
  const ids=[];
  function key(withUI=true){
    const id=randomUUID().replaceAll('-','');
    ids.push(id);
    return "$id: Now.ID['"+id+"']"+(withUI?", uuid: '"+randomUUID()+"'":'');
  }
  const first=key(false);
  const notify=d.kind==='notify_existing';
  const steps=notify?`
    const found = wfa.action(action.core.lookUpRecord, { ${key()} }, {
      table: 'incident',
      conditions: \`caller_id=\${wfa.dataPill(p.trigger.current.caller_id,'reference')}^active=true^number!=\${wfa.dataPill(p.trigger.current.number,'string')}\`,
      sort_column: 'sys_created_on', sort_type: 'sort_desc',
      if_multiple_records_are_found_action: 'use_first_record', dont_fail_flow_on_error: true
    })
    wfa.flowLogic.if({ ${key()},
      condition: \`\${wfa.dataPill(found.Record,'reference')}ISNOTEMPTY^\${wfa.dataPill(found.Record.assigned_to.email,'string')}ISNOTEMPTY\`
    }, () => {
      wfa.action(action.core.sendEmail, { ${key()} }, {
        ah_to: \`\${wfa.dataPill(found.Record.assigned_to.email,'string')}\`, ah_subject: 'FlokyPlaceholder'
      })
    })`:d.kind==='build_incident'?`
    wfa.flowLogic.if({ ${key()},
      condition: \`\${wfa.dataPill(p.trigger.current.priority,'integer')}=${d.priority}\`
    }, () => {
      wfa.action(action.core.log, { ${key()} }, { log_level: 'info', log_message: 'FlokyPlaceholder' })
    })`:'';
  return {ids,source:`import { Flow, wfa, ${steps?'action, ':''}trigger } from '@servicenow/sdk/automation'
Flow(
  { $id: Now.ID['${flow}'], name: 'Floky', internalName: 'floky_draft_template', runAs: 'user' },
  wfa.trigger(trigger.record.created, { ${first} }, {
    table: 'incident', condition: '${notify?'caller_idISNOTEMPTY':''}', run_flow_in: 'background'
  }),
  ${steps?'p':'()'} => { ${steps} }
)`};
}
function inputs(row){
  const data=unpack(value(row,row.name===trigger?'trigger_inputs':'values'));
  const list=Array.isArray(data)?data:data.inputs;
  check(list.every(x=>!x.scriptActive) && new Set(list.map(x=>x.name)).size===list.length,'package');
  return Object.fromEntries(list.map(x=>[x.name,x.value]));
}
function validate(steps,d){
  const [t,...actions]=steps;
  const notify=d.kind==='notify_existing',ti=inputs(t);
  check(t.name===trigger && value(t,'trigger_definition')==='798916a0c31322002841b63b12d3ae7c' &&
    value(t,'trigger_type')==='record_create' && ti.table==='incident' && ti.run_flow_in==='background' &&
    (notify?ti.condition==='caller_idISNOTEMPTY':['','^EQ'].includes(ti.condition)),'package');
  if(!actions.length)return;
  check(actions.every((r,i)=>value(r,'order')===String(i+1) && (i===actions.length-1 || !parentId(r))),'package');
  const gate=actions.at(-2),last=actions.at(-1);
  check(gate.name===logic && value(gate,'logic_definition')==='af4e1945c3e232002841b63b12d3ae3e' &&
    last.name===action && value(last,'parent_ui_id') && value(last,'parent_ui_id')===value(gate,'ui_id'),'package');
  const out=inputs(last),guard=inputs(gate).condition;
  if(notify){
    const lookup=actions[0],p=inputs(lookup),ref='{{'+value(lookup,'ui_id')+'.Record',email=ref+'.assigned_to.email}}';
    check(lookup.name===action && value(lookup,'action_type')===lookupSnapshot && p.table==='incident' &&
      p.conditions==='caller_id={{Created_1.current.caller_id}}^active=true^number!={{Created_1.current.number}}' &&
      p.sort_column==='sys_created_on' && p.sort_type==='sort_desc' && p.__snc_dont_fail_on_error===true &&
      p.if_multiple_records_are_found_action==='use_first_record' && guard===ref+'}}ISNOTEMPTY^'+email+'ISNOTEMPTY' &&
      value(last,'action_type')===mailSnapshot && out.ah_to===email && out.ah_subject===d.subject &&
      !out.ah_cc && !out.ah_bcc,'package');
  }else check(guard==='{{Created_1.current.priority}}='+d.priority && value(last,'action_type')===logSnapshot &&
    out.log_level==='info' && out.log_message===d.message,'package');
}
const parentId=r=>r.elements.some(f=>f.name==='parent_ui_id')?value(r,'parent_ui_id'):'';
function signature(rows,ids){
  // The server supplies defaults and audit columns for new rows. Compare all
  // operational fields and decoded inputs, and preserve every original record.
  const records=rows.map(r=>{
    const key=value(r,'sys_id');
    if(ids.includes(key)){
      const fields=r.name===trigger?['trigger_definition','trigger_type','name']:
        ['ui_id','parent_ui_id','order',r.name===logic?'logic_definition':'action_type'];
      return [key,r.name,...['flow','sys_scope',...fields].map(k=>k==='parent_ui_id'?parentId(r):value(r,k)),
        unpack(value(r,r.name===trigger?'trigger_inputs':'values'))];
    }
    const cells=r.elements.filter(f=>r.name!=='sys_hub_flow' || !['sys_mod_count','sys_updated_on','sys_updated_by'].includes(f.name))
      .map(f=>[f.name,f.attributes||{},f.elements||[]]);
    return [key,r.name,cells];
  });
  return digest(JSON.stringify(records.sort((a,b)=>a[0].localeCompare(b[0]))));
}
export function draftHash(xml,target,ids){return signature(parse(xml,target).rows,ids);}
export async function changeDraft(xml,target,input){
  const d=intent(input),{rows,flow,labels}=empty(xml,target);
  const {ids,source}=template(target.flow,d);
  const [root]=xml2js(await compileDraft(target.flow,source)).elements;
  check(root.name==='record_update' && root.attributes.table==='sys_hub_flow','package');
  const generated=root.elements.filter(r=>r.attributes?.action!=='delete_multiple');
  const parent=generated.find(r=>r.name==='sys_hub_flow');
  check(generated.length===ids.length+1 && value(parent,'sys_id')===target.flow,'package');
  const steps=ids.map(id=>generated.find(r=>value(r,'sys_id')===id));
  check(steps.every(r=>r && isStep(r) && r.attributes.action==='INSERT_OR_UPDATE' &&
    value(r,'flow')===target.flow && value(r,'sys_scope')==='global' &&
    !rows.some(old=>value(old,'sys_id')===value(r,'sys_id'))),'package');
  if(d.kind!=='incident_created'){
    const cell=field(steps.at(-1),'values'),list=unpack(cell.elements[0].text);
    const item=list.find(x=>x.name===(d.kind==='notify_existing'?'ah_subject':'log_message'));
    check(item?.value==='FlokyPlaceholder','package');
    item.displayValue=item.value=d.subject??d.message;
    cell.elements=[{type:'text',text:gzipSync(JSON.stringify(list)).toString('base64')}];
    const generatedLabels=labelsOf(parent);
    check(generatedLabels.length>0,'package');
    for(const next of generatedLabels){
      const old=labels.find(x=>x.name===next.name);
      if(old)old.usedInstances={...old.usedInstances,...next.usedInstances};
      else labels.push(next);
    }
    field(flow,'label_cache').elements=[{type:'text',text:JSON.stringify(labels)}];
  }
  validate(steps,d);
  const payload=js2xml({elements:[{type:'element',name:'record_update',
    attributes:{sys_domain:'global',table:'sys_hub_flow'},elements:[flow,...steps]}]});
  check(parse(payload,target).rows.length===steps.length+1 && !payload.includes('action="delete_multiple"'),'package');
  return {payload,ids,expected:signature([...rows,...steps],ids),after:d};
}
