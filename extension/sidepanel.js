const host=document.querySelector('main');
const ui=host.attachShadow({mode:'open'});
const style=document.createElement('style');
style.textContent=globalThis.flokyPanelStyle+`
  :host{display:flex;flex-direction:column;position:static;height:100dvh}
  #panel-content{flex:1;min-height:0;overflow:auto}
  section{width:100%;max-height:none;min-height:100%;border:0;border-radius:0;box-shadow:none}
  header{position:sticky;top:0;z-index:1;cursor:default;touch-action:auto}
  p{padding:12px}
  #resume-hint{margin:0;padding:5px 12px;font:12px/1.45 var(--fk-ui-font);background:var(--muted);border-top:1px solid var(--line)}
`;
ui.append(style);
globalThis.flokyVerificationWorker='verification-worker.js';
for(const href of ['diagram.css','sidebar-workspace.css','flow-map.css','bottleneck.css']) {
  const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=href;ui.append(sheet);
}
const content=document.createElement('div');
content.id='panel-content';
const toolbar=document.createElement('header');
const resumeHint=document.createElement('div');
resumeHint.id='resume-hint';resumeHint.hidden=true;
const shortcuts=globalThis.flowKeysShortcuts;
let studioKey=shortcuts.defaults.studio,resumeReview=false;
ui.append(toolbar,content,resumeHint);
document.documentElement.lang=chrome.i18n.getMessage('languageTag');
const params=new URLSearchParams(location.search);
const tabId=Number(params.get('tab')),bindingKey='floky.editor.'+tabId;
const allowedTags=new Set('section header strong button svg path circle span output small div details summary label input kbd dl dt dd b'.split(' '));
const svgTags=new Set(['svg','path','circle']);
const viewportLayers=new Set(['fk-wires','fk-overview','fk-map-space','fk-explorer-tools','fk-explorer-body']);
let port,revision=0,stopped=false,retry,lastSelected,lastStep,lastReveal,panelGraph;
let flowUrl='',armedStep=null,boundDocument=null,connection=0,restoreDiagram=false;
let diagramFieldKey='',fieldOrigin=null;
const fieldHint=document.createElement('div');
fieldHint.id='fk-field-handoff';fieldHint.hidden=true;fieldHint.setAttribute('role','status');
ui.append(fieldHint);
let hintTimer;
window.addEventListener('blur',()=>{fieldHint.hidden=true;});
let subflowRevision=0,clickTimer;
function requestDiagram() {
  const control=ui.getElementById('diagram')?.flokyControl;
  if(control) port?.postMessage({type:'click',control,flowUrl});
}
let build=null;
const core=globalThis.flokyCore,studio=globalThis.flokyStudioCore,executor=core.executor();
async function metadata(request) {
  const doc=boundDocument,url=flowUrl;
  core.check(doc && url,'stale');
  const [response]=await chrome.scripting.executeScript({target:{tabId,documentIds:[doc]},
    world:'MAIN',func:readActionCatalog,args:[request]});
  core.check(boundDocument===doc && flowUrl===url,'stale');
  return response?.result;
}
const catalog=core.catalogClient(metadata),registry=core.registry(metadata),recovery=core.recovery();
let engineEpoch=0,identity;
globalThis.flokyResetCatalog=()=>{engineEpoch++;identity=null;catalog.reset();registry.reset();recovery.reset();};
async function access() {
  const epoch=engineEpoch,context=await metadata({context:true});
  core.check(epoch===engineEpoch && context?.key,'stale');
  if(identity && identity!==context.key) {globalThis.flokyResetCatalog();throw Error('stale');}
  identity=context.key;
  return {...context,permission:context.permission && !globalThis.flokyNativeOnly?.(),adapter:true};
}
globalThis.flokySuggestActions=async(session,text)=>{await access();return catalog.suggest(session,text);};
async function definition(doc,url,expected,part='core') {
  const flow=url.match(/(?:#\/flow-designer\/|sysId%3D|[?&]sysId=|\/builder\/flow\/)([a-f0-9]{32})\b/i)?.[1];
  if(!flow || !doc || boundDocument!==doc || flowUrl!==url) throw Error('incomplete');
  const [response]=await chrome.scripting.executeScript({target:{tabId,documentIds:[doc]},
    world:'MAIN',func:readSubflow,args:[flow,part,expected || null]});
  if(boundDocument!==doc || flowUrl!==url) throw Error('stale');
  return response?.result;
}
globalThis.flokyEmptyDraft=context=>/^https:\/\/dev\d+\.service-now\.com\//.test(flowUrl) &&
  !context.notice && context.steps.length===0;
globalThis.flokyCoreRequest=async (message,context,structure,direct=false)=>{
  const emptyDraft=direct && globalThis.flokyEmptyDraft(context);
  const {type,step_ref,query='',goal}=message;
  const epoch=engineEpoch,doc=boundDocument,url=flowUrl;
  const permission=await access();
  if(type==='actions' && message.scope==='instance') return catalog.search(context.session,query,message.offset);
  if(type==='actions' && message.scope==='intent') {
    const discovery=await catalog.suggest(context.session,query);
    return {actions:discovery.candidates.map(({ref,name,kind,spoke})=>({ref,name,kind,spoke})),discovery};
  }
  if(type==='schema' && message.action_ref) {
    const {fields,outputs,complete}=await catalog.resolve(context.session,message.action_ref);
    return {fields,outputs,complete};
  }
  if(type==='capabilities') {
    let scripts;
    if(message.engine===2) {
      const draft=step_ref?studio.join(context,structure,await definition(doc,url)):null;
      const row=draft?.steps.find(s=>s.id===step_ref),slot=row?.flowValues?.[message.field];
      if(step_ref) core.check(slot,'invalid_field');
      const target=slot?.scriptable && slot.returnType==='string' && message.field==='subject' && slot.empty && row.editable;
      scripts=core.scriptSupport({...permission,context:'inline',scriptable:!!target,adapter:false});
      if(target && recovery.tracksTrigger()) {
        const state=await definition(doc,url,null,'trigger');
        if(state?.flow===draft.flow) draft.steps[0].digest=state.trigger?.digest;
        const source=draft.steps.find(s=>s.id===draft.steps.find(t=>t.id===row.parent)?.condition?.source);
        scripts.write=!!(scripts.generate && recovery.last(draft,context.session)===row.id && source?.scriptName==='look_up_record');
      }
    }
    return {version:message.engine===2?2:1,simulate:core.operations,...scripts?{scripts}:{},
    ...message.engine===2 && message.action_ref?{support:core.capabilities(await catalog.resolve(context.session,message.action_ref),message.placement)}:{},
    execute:['insert_branch','move','insert','wrap_steps'],
    limits:[...emptyDraft?['This empty Global draft supports one combined review. For a complete new incident email request use engine 2 notify_existing directly including the trigger. Never propose a separate trigger first. Only incident_created alone, notify_existing with Global Send Email, or build_incident for priority Log are available.']:[],
      'Inactive draft with complete saved V2 definitions and mounted cards',
      'Incident Created priority 1-5, reference empty/not_empty and verified choice outcomes. Append branches and End Flow. Move actions to the end of a branch.',
      'Primitive inputs, exact string or reference pills, dictionary-checked Incident AND conditions. Exact picker and saved value required. English Studio only. No loop or bulk writer.',
      '16 operations, 16 commands, 4 distinct actions across alternatives. Do not automatically split.',
      'Optional comparisons include priority, outcome, continuation and custom. Only one explicitly chosen route can be approved.',
      'Engine 2 supports incident_created, notify_existing, notification_subject, urgent_last and separate review of saved structural undo/redo within this document.',
      'For notify_existing by email use Global Look Up Record and Global Send Email. Supply only inputs [{field:"ah_subject",value:"the confirmed subject"}]. The engine binds ah_to and its nonempty guard to the matched assignee email. Global Send Notification has no direct recipient. Do not guess a subject. The Studio lookup continues on errors, not just no match.',
      'Existing inline scripts are analyzed locally. Only notification_subject can generate code for a verified empty subject. No API calls or script execution. Other existing input edits are simulation only.']};
  }
  const combined=emptyDraft && goal?.kind==='notify_existing';
  if(emptyDraft && ['validate','changes'].includes(type))
    core.check(combined || goal?.kind==='incident_created','unsupported_plan');
  const saved=await definition(doc,url);
  if(goal && (['incident_created','notify_existing'].includes(goal.kind) || recovery.tracksTrigger())) {
    const state=await definition(doc,url,null,'trigger');
    core.check(state?.flow && state.flow===saved?.flow && !!state.trigger===(goal.kind!=='incident_created' && !combined),'incomplete');
    saved.trigger=state.trigger;
  }
  let before=core.rebuild(studio.join(context,structure,saved));
  if(combined){
    core.check(!before.steps.length,'incomplete');
    before=core.model({...before,steps:[{id:'created',kind:'trigger',name:'Incident Created'}]});
  }
  if(type==='pills' && message.path) core.enrich(before,await registry.dictionary(context.session,[message.path]));
  if(type==='actions') return {actions:core.catalog(before,query)};
  if(type==='pills' && message.action_ref) {
    const definition=await catalog.resolve(context.session,message.action_ref);
    core.check(definition.complete,'incomplete');
    return {pills:core.forInput(before,definition.fields,message)};
  }
  const step=before.steps.find(s=>s.id===step_ref);
  if(['step','schema','pills'].includes(type)) {
    core.check(step,'missing_target');
    if(type==='step') return {ref:step.id,kind:step.kind,parent:step.parent,children:step.children,
      complete:step.complete,sources:[...new Set(step.pills.map(p=>p.source))]};
    if(type==='schema') return {fields:core.schema(step),outputs:core.schema({schema:step.outputs})};
    return {pills:core.pills(before,step_ref,query)};
  }
  const [probe]=await chrome.scripting.executeScript({target:{tabId,documentIds:[boundDocument]},
    func:globalThis.flokyStudioBuild,args:[{operation:'inspect_core'},flowUrl,context.name]});
  core.check(probe?.result==='ready','readonly');
  const session=context.session;
  const validateReview=plan=>type==='validate'?{valid:true,executable:true,
    changed:core.diff(plan.before,plan.after).map(d=>d.id),steps:plan.after.steps.length}:plan;
  if(goal?.kind==='incident_created') {
    core.check(!before.steps.length,'trigger_required');
    const after=core.model({...before,steps:[{id:'created',kind:'trigger',name:'Incident Created'}]});
    return validateReview({operation:'core',session,before,after,initialize:true,epoch,
      ...emptyDraft?{draft:{kind:'incident_created'}}:{},
      preview:[[],core.previewRows(after,new Set(['created']))]});
  }
  if(['undo','redo'].includes(goal?.kind)) return validateReview(recovery.propose(before,session,goal.kind));
  if(goal?.kind==='notification_subject') {
    const id=recovery.last(before,session);
    const paths=goal.fallback?['number','short_description']:['number'];
    core.enrich(before,await registry.dictionary(session,paths));
    return validateReview(core.subjectPlan(before,session,id,goal,permission));
  }
  const refs=goal?core.goalRefs(goal):[...new Set(core.batches(message).flat().map(op=>op.action_ref).filter(Boolean))];
  core.check(refs.length<=4,'limit');
  if(refs.length) before.catalog=Object.fromEntries(await Promise.all(refs.map(async ref=>
    [ref,await catalog.resolve(context.session,ref)])));
  if(goal) message={revision:message.revision,operations:core.design(before,goal,recovery.last(before,session))};
  const {operations}=message;
  const paths=core.pathsFor(core.batches(message));
  if(goal?.kind==='notify_existing') paths.push('sys_created_on');
  if(paths.length) core.enrich(before,await registry.dictionary(session,paths));
  if(goal?.kind==='notify_existing') core.check(before.dictionary.sys_created_on.type==='datetime','sort_required');
  core.check(epoch===engineEpoch && doc===boundDocument && url===flowUrl,'stale');
  if(message.comparison) {
    const comparison=core.comparePlans(before,message,studio.compile);
    if(type==='validate') return core.routeSummary(comparison);
    return {operation:'core',session:context.session,before,...comparison};
  }
  const result=core.simulate(before,message);
  if(combined){
    const mail=before.catalog[goal.notify];
    core.check(mail.spoke==='Global' && mail.name==='Send Email' && result.after.steps.length===4,'unsupported_plan');
    const subject=goal.inputs[0].value;
    core.check(subject===subject.trim() && subject.length<=500,'invalid_field');
    if(type==='validate')return {valid:true,executable:true,changed:result.after.steps.map(s=>s.id),steps:4};
    return {operation:'core',session,draft:{kind:'notify_existing',subject}};
  }
  let compiled,blocked;
  try {compiled=studio.compile(before,operations);}
  catch(error) {if(type!=='validate') throw error;blocked=error.message;}
  if(type==='validate') return {valid:true,executable:!!compiled,changed:result.diff.map(d=>d.id),steps:result.after.steps.length,
    ...goal && blocked?{blocked}:{}};
  const changed=new Set(result.diff.map(d=>d.id));
  return {operation:'core',session:context.session,before,operations,
    ...goal?.kind==='notify_existing'?{notifyRef:operations.at(-1).ref,
      continueOnError:operations[0].inputs.some(i=>i.field==='__snc_dont_fail_on_error' && i.value===true)}:{},
    preview:[core.previewRows(before,changed),core.previewRows(result.after,changed)]};
};
async function runCore(job) {
  const {plan,doc,request,name}=job;
  const deadline=Date.now()+150000;
  const epoch=engineEpoch;
  const current=()=>job===build && port===job.port && boundDocument===doc && flowUrl===job.flowUrl &&
    Date.now()<deadline && epoch===engineEpoch && recovery.valid(plan);
  const trigger=()=>definition(doc,job.flowUrl,null,'trigger');
  const read=async expected=>{
    core.check(current(),'stale');
    const saved=await definition(doc,job.flowUrl,expected);
    if(plan.before.steps[0]?.digest) saved.trigger=(await trigger())?.trigger;
    core.check(current(),'stale');
    return saved;
  };
  let failedStage;
  const apply=async action=>{
    core.check(current(),'stale');
    const [response]=await chrome.scripting.executeScript({target:{tabId,documentIds:[doc]},
      func:globalThis.flokyStudioBuild,args:[{...action,deadline},job.flowUrl,name,true]});
    const output=response?.result;
    failedStage=output?.stage;
    return output?.result || output;
  };
  const commands=plan.initialize?[{id:'created'}]:plan.recovery || plan.subject?plan.commands:studio.compile(plan.before,plan.operations).commands;
  const adapter=plan.initialize?{
    matches:async()=>{const state=await trigger(),saved=await read();
      return state?.flow===plan.before.flow && state.trigger===null && saved?.flow===plan.before.flow && !saved.steps.length;},
    apply:()=>apply({operation:'core',kind:'trigger'}),
    read:trigger,verify:(_,state)=>state?.flow===plan.before.flow && !!state.trigger?.digest
  }:studio.writer(plan.before,read,apply);
  const matches=adapter.matches;
  adapter.matches=async c=>{
    try {
      const permission=await access();
      if(plan.subject && !core.verifySubject(plan,permission)) return false;
      if(plan.authorization && (!core.verifySubject(plan.authorization,permission) ||
        plan.recovery==='redo' && !core.same(plan.commands,plan.authorization.commands))) return false;
      for(const [ref,entry] of Object.entries(plan.before.catalog || {}))
        if(!core.same(entry,await catalog.resolve(plan.session,ref))) return false;
      const dict=plan.before.dictionary;
      if(dict && !core.same(dict,await registry.dictionary(plan.session,Object.keys(dict),true))) return false;
      return current() && await matches(c);
    } catch {return false;}
  };
  await executor.execute(request,commands,adapter,true);
  const {state,completed,journal,requiresInspection}=executor.recover(request);
  if(current()) {
    if(state==='COMPLETED' && !plan.initialize) recovery.record(plan,commands,adapter.identities());
    else recovery.reset();
  }
  const records=journal.map(({ref,states})=>({ref,state:states.at(-1)}));
  finishBuild(request,({COMPLETED:'completed',CONFLICT:'conflict',PARTIAL:'partial',FAILED:'unavailable'})[state] || 'unknown',
    {state,completed,records,requiresInspection});
  if(failedStage && state!=='COMPLETED') buildStatus.textContent+=' · '+failedStage;
}
const buildStatus=document.createElement('div');
buildStatus.setAttribute('role','status');buildStatus.className='plan-status';buildStatus.hidden=true;
content.before(buildStatus);
function buildMessage(key) {
  const message=chrome.i18n.getMessage(key);
  buildStatus.hidden=false;
  if(key==='planWorking')globalThis.flokyLoading.show(buildStatus,message);
  else buildStatus.textContent=message;
}
function dispatchEdit(draft) {
  if(draft.plan?.draft || build || ui.querySelector('.fk-sdk[open]')) throw Error('Busy');
  if(!draft.plan) {port.postMessage({...draft,type:'apply-edit',flowUrl});return;}
  const {request,selectionVersion,name}=draft;
  const plan=draft.operation==='core' ? draft.plan : globalThis.flokyFlowPlan(draft.plan);
  if(!plan || !boundDocument || !port) throw Error('No editor');
  build={plan,request,name,flowUrl,doc:boundDocument,port,started:false};
  build.timer=setTimeout(()=>finishBuild(request,'stale'),4000);
  port.postMessage({type:'validate-build',request,selectionVersion,name,flowUrl});
}
function finishBuild(request,result,execution) {
  if(build?.request!==request) return;
  clearTimeout(build.timer);build=null;
  workspace.finish(request,result,execution);
  buildMessage(({completed:'coreSaved',conflict:'chatExpired',created:'planCreated',partial:'planPartial',unavailable:'planUnavailable',stale:'chatExpired'})[result] || 'planUnknown');
}
async function runBuild({request,approved}) {
  if(build?.request!==request || build.started) return;
  if(!approved || port!==build.port || flowUrl!==build.flowUrl || boundDocument!==build.doc)
    return finishBuild(request,'stale');
  build.started=true;clearTimeout(build.timer);
  build.timer=setTimeout(()=>finishBuild(request,'unknown'),160000);
  const {plan,doc,name}=build;
  buildMessage('planWorking');
  try {
    if(plan.operation==='core') return await runCore(build);
    const target=['create_incident','create_draft'].includes(plan.operation) ? {tabId,frameIds:[0]} : {tabId,documentIds:[doc]};
    const [response]=await chrome.scripting.executeScript({target,func:globalThis.flokyStudioBuild,args:[plan,flowUrl,name,true]});
    const output=response?.result;
    if(build?.request!==request) return;
    finishBuild(request,output?.result || output || 'unknown');
    if(output?.stage) buildStatus.textContent+=' · '+output.stage;
  } catch {finishBuild(request,'unknown');}
}
buildStatus.onclick=()=>{if(!build) buildStatus.hidden=true;};
let sdkTitle='',refreshPending=null;
const adminPanel=globalThis.flokyAdminPanel(ui,()=>({tabId,doc:boundDocument,url:flowUrl,name:sdkTitle,busy:!!build || !port}),refreshSaved);
async function refreshSaved(from,user){
  const matches=()=>!stopped && port && !build && from.tabId===tabId && from.doc===boundDocument &&
    from.url===flowUrl && from.name===sdkTitle;
  if(!matches() || refreshPending)return;
  const target={tabId,documentIds:[from.doc]};
  const ticket={...from,user};
  const skipped=()=>{
    if(refreshPending!==ticket)return;
    clearTimeout(ticket.timer);refreshPending=null;
    if(matches())buildMessage('refreshSkipped');
  };
  try {
    const session=await globalThis.flokyStudioSession(target);
    if(!matches())return;
    if(session?.user!==user)return buildMessage('refreshSkipped');
    refreshPending=ticket;
    ticket.timer=setTimeout(skipped,8000);
    const [reply]=await chrome.scripting.executeScript({target,func:globalThis.flokyStudioBuild,
      args:[{operation:'refresh_saved'},from.url,from.name]});
    if(reply?.result && reply.result!=='refreshing')skipped();
  }catch{
    // Navigation may destroy the injected script before its reply arrives.
    // Only a fresh editor connection can acknowledge the reload. Never retry it.
    if(!refreshPending && matches())buildMessage('refreshSkipped');
  }
}
const workspace=globalThis.flokySidebarWorkspace(ui,content,requestDiagram,
  dispatchEdit,
  request=>port?.postMessage({type:'read-flow',request,flowUrl}),adminPanel);
const bottleneck=globalThis.flokyBottleneckPanel(ui,content,tabId,workspace.updateReviewButton);
// Only the configured integrated build loads the security workspace.
const securityWorkspace=globalThis.flokyIntegratedSecurity?.(ui,tabId,()=>viewport.trace(),toggleSubflow);
const explorer=globalThis.flokyDiagramExplorer(ui,{
  toggleCall:toggleSubflow,
  trace:()=>viewport.trace(),
  readSaved:()=>definition(boundDocument,flowUrl,{url:flowUrl,schema:globalThis.flokyReviewSchema,nested:true},'review'),
  async readConditions(targets,signal,context,fields){
    const doc=boundDocument,url=flowUrl;
    if(signal?.aborted || !doc || !url || !port || build)return [];
    const [response]=await chrome.scripting.executeScript({target:{tabId,documentIds:[doc]},
      world:'ISOLATED',func:globalThis.flokyFlowMap.readStudioConditions,args:[url,targets,context]});
    if(signal?.aborted || boundDocument!==doc || flowUrl!==url)throw Error('stale');
    const facts=response?.result || [];
    const checks=await globalThis.flokyFlowMap.checkSchema(fields,facts,dictionary=>{
      if(signal.aborted || boundDocument!==doc || flowUrl!==url || build)throw Error('stale');
      return metadata({dictionary});
    });
    if(signal.aborted || boundDocument!==doc || flowUrl!==url)throw Error('stale');
    return {facts,checks};
  },
  codex:workspace.codex,interpretGoal:workspace.interpretGoal,
  openConnections:workspace.openConnections,
  updateReviewButton:workspace.updateReviewButton,
  readIncidents:async({account,trigger,paths},number,{priority,audience})=>{
    const doc=boundDocument,url=flowUrl;
    const guards=[...paths.fields];
    const schema=await globalThis.flokyReviewPaths.checkFields(audience,metadata,guards);
    if(schema==='mismatch') throw Error('goalSchemaMismatch');
    const result=await definition(doc,url,{url,account,trigger:trigger.digest,number,priority,audience,guards},'reviewIncidents');
    return {...result,schema};
  },
  readExecution:(account,id)=>definition(boundDocument,flowUrl,{url:flowUrl,account,id:id || null},
    id?'reviewRun':'reviewRuns'),
  navigate(card,{open=false,keepList=false,locateOnly=false,source=null}={}) {
    if(!card.isConnected) return;
    if(!keepList) {
      viewport.prepareJump(card);
      centerStep(card,true,source);
      if(!locateOnly) {
        armedStep=card.id;
        if(!card.matches('button')) card.tabIndex=-1;
        card.focus({preventScroll:true});
      }
    }
    if(!locateOnly && !card.classList.contains('fk-substep'))
      port?.postMessage({type:open?'open-step':'click',control:card.id,flowUrl});
  }
});
function updateHint() {
  resumeHint.textContent=ui.activeElement?.matches('button.fk-subflow') ? ui.activeElement.title :
    ui.activeElement?.matches('button.fk-substep') ? ui.getElementById(ui.activeElement.id+'-open')?.title :
    armedStep && ui.activeElement?.id===armedStep && ui.getElementById(armedStep+'-open')
    ? chrome.i18n.getMessage('diagramEnterHint') : chrome.i18n.getMessage('resumeStudio',shortcuts.display(studioKey));
  resumeHint.hidden=!port || content.hidden || !ui.getElementById('layout') || !document.hasFocus() ||
    !!ui.activeElement?.matches('input[role=combobox]');
}
window.addEventListener('focus',updateHint);
window.addEventListener('blur',()=>{resumeHint.hidden=true;});
ui.addEventListener('focusin',updateHint);
ui.addEventListener('focusout',()=>queueMicrotask(updateHint));

// Reconcile the small panel tree in place so typing, focus and scrolling survive updates.
// Studio labels and values are always text. Only inert UI attributes cross the boundary.
function render(parent,old,view,acknowledged) {
  if(typeof view==='string') {
    if(old?.nodeType===Node.TEXT_NODE) {if(old.data!==view) old.data=view;return;}
    const node=document.createTextNode(view);
    if(old) old.replaceWith(node);else parent.append(node);
    return;
  }
  const tag=allowedTags.has(view.tag)?view.tag:(view.tag==='use'?'path':'span');
  const viewportLayer=viewportLayers.has(view.attrs.class);
  let node=old;
  // Adding or removing an error handler can put a former label at the overlay's index.
  if(node?.localName!==tag || viewportLayer && node.className!==view.attrs.class) {
    node=svgTags.has(tag)?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
    if(old) old.replaceWith(node);else parent.append(node);
  }
  const attrs=view.attrs;
  if(tag==='svg' && attrs.class==='fk-pill') attrs.viewBox='0 0 24 24';
  if(view.tag==='use') attrs.d='m10 14 4-4m-6 3-2 2a3 3 0 0 0 4 4l3-3m-2-8 3-3a3 3 0 0 1 4 4l-2 2';
  for(const name of node.getAttributeNames()) if(!Object.hasOwn(attrs,name)) node.removeAttribute(name);
  for(const [name,value] of Object.entries(attrs)) {
    if(/^(id|class|role|lang|hidden|open|disabled|placeholder|title|type|for|scope|viewBox|d|cx|cy|r|stroke-width|stroke-linejoin|transform|aria-[\w-]+|data-card|data-card-action|data-command)$/.test(name) ||
        (name==='fill' || name==='stroke') && ['none','currentColor'].includes(value)) {
      if(node.getAttribute(name)!==value) node.setAttribute(name,value);
    }
  }
  node.flokyControl=view.control;
  // Only the diagram's bounded PNG raster may cross from Studio. In
  // particular, never forward a page-provided src, href or style.
  if(tag==='span' && node.classList.contains('fk-icon-native') && typeof view.icon==='string' &&
      view.icon.length<56000 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(view.icon))
    node.style.backgroundImage='url("'+view.icon+'")';
  // The graph and measured SVG layers are updated separately.
  if(viewportLayer) return;
  if(tag==='input') {
    if(acknowledged===revision && node.value!==view.value) node.value=view.value;
    node.checked=view.checked;
  }
  view.children.forEach((child,index)=>render(node,node.childNodes[index],child,acknowledged));
  while(node.childNodes.length>view.children.length) node.lastChild.remove();
}
async function connect() {
  const turn=++connection;
  clearTimeout(retry);
  if(!tabId || stopped) return;
  const doc=(await chrome.storage.session.get(bindingKey))[bindingKey];
  if(turn!==connection || stopped) return;
  if(doc && port && boundDocument===doc) return;
  const previous=port;port=null;previous?.disconnect();
  waiting();
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  if(turn!==connection || stopped)return;
  const supported=/^https:\/\/[^/]+\.service-now\.com\//i.test(tab?.url||'');
  if(!doc||!supported) {
    workspace.empty(supported);
    if(supported)recover();
    return;
  }
  revision=0;
  const channel=chrome.tabs.connect(tabId,{documentId:doc,name:'floky-panel'});
  port=channel;boundDocument=doc;
  let first=true;
  channel.onMessage.addListener(message=>{
    if(port!==channel) return;
    if(message.buildCheck) {void runBuild(message);return;}
    if(message.editResult) {
      workspace.finish(message.request,message.editResult);return;
    }
    if(message.opening) {
      function ready() {
        if(port!==channel || stopped) return;
        const finder=message.finder && ui.querySelector('#finder:not([hidden]) input[role=combobox]');
        if(finder && !content.hidden && !ui.activeElement) {
          finder.focus({preventScroll:true});
          if(message.selection) finder.setSelectionRange(...message.selection);
        }
        channel.postMessage({type:'ready'});
        if(message.resume==='review' || message.resume==='diagram'){
          resumeReview=message.resume==='review';
          requestDiagram();
        }
      }
      // Chrome can connect a newly created panel before it becomes visible.
      if(document.hidden) document.addEventListener('visibilitychange',ready,{once:true});
      else ready();
      return;
    }
    flowUrl=message.flowUrl;
    sdkTitle=message.title;
    adminPanel.invalidate();
    const scheme=message.palette?.scheme || message.scheme;
    const design=message.palette?.design;
    const themeChanged=host.dataset.diagramScheme!==scheme || host.dataset.design!==design;
    host.dataset.scheme=message.scheme;
    host.dataset.loading=message.loadingStyle || 'ribbon';
    host.dataset.diagramScheme=scheme;
    if(themeChanged) globalThis.flokyDesigns.apply(host,design,scheme);
    for(const name of ['surface','ink','focus']) {
      const color=message.palette?.[name];
      if(/^#[a-f\d]{6}$/i.test(color)) host.style.setProperty('--diagram-'+name,color);
      else host.style.removeProperty('--diagram-'+name);
    }
    const focusedCard=armedStep && ui.activeElement?.id===armedStep;
    diagramFieldKey=message.fieldKey;
    studioKey=message.studioKey || shortcuts.defaults.studio;
    ui.getElementById('layout').dataset.studioKey=shortcuts.display(studioKey);
    const header=message.section.children.find(child=>child.tag==='header');
    if(header) {
      message.section.children=message.section.children.filter(child=>child!==header);
      workspace.toolbar(header);
    }
    render(content,content.firstChild,message.section,message.acknowledged);
    workspace.bind(flowUrl,message.title);
    bottleneck.bind(boundDocument,flowUrl,message.title);
    securityWorkspace?.bind(boundDocument,flowUrl);
    const showDiagram=!!ui.querySelector('#fk-diagram:not([hidden])');
    if(first && restoreDiagram && !showDiagram) requestDiagram();
    else restoreDiagram=showDiagram;
    first=false;
    const space=ui.querySelector('.fk-map-space');
    if(space) {
      if(message.graph) {
        render(space,space.firstElementChild,message.graph,message.acknowledged);
        panelGraph=space.firstElementChild;
      } else if(panelGraph && panelGraph.parentNode!==space) space.replaceChildren(panelGraph);
      for(const card of message.cards) {
        const old=ui.getElementById(card.attrs.id);
        if(old) render(old.parentElement,old,card,message.acknowledged);
      }
    } else panelGraph=null;
    if(focusedCard && ui.activeElement?.id!==armedStep) ui.getElementById(armedStep)?.focus({preventScroll:true});
    updateHint();
    const current=message.selected && ui.getElementById(message.selected);
    if(lastStep && lastStep!==message.selected) ui.getElementById(lastStep)?.removeAttribute('aria-current');
    if(current && !current.hasAttribute('aria-current')) current.setAttribute('aria-current','step');
    const pane=ui.querySelector('.fk-diagram-scroll');
    explorer.update(flowUrl,panelGraph,current?.id,!!message.graph || message.cards.length>0,message.dependencies,message.reviewStructure);
    if(resumeReview && message.graph){
      resumeReview=false;
      void explorer.resumeReview(message.reviewId);
    }
    viewport.update(pane,!!message.graph || message.cards.length>0 || themeChanged);
    if(message.graph || lastStep!==current?.id || message.cards.length) viewport.highlight(current);
    if(pane) pane.tabIndex=0;
    const finder=ui.querySelector('#finder:not([hidden]) #fk-query');
    // A Verify click and Enter can precede the first snapshot of the new
    // Studio card. Keep the request while that exact number is focused.
    const fieldAnchor=fieldOrigin?.anchor;
    const fieldStep=fieldAnchor ? message.reviewId : current?.id;
    const waitingForStep=fieldAnchor && !fieldOrigin.open && ui.activeElement===fieldAnchor;
    if(fieldOrigin && (!showDiagram || fieldOrigin.flow!==flowUrl || content.hidden ||
       fieldAnchor && !fieldAnchor.matches('[aria-current=step]') || !waitingForStep && fieldOrigin.id!==fieldStep))fieldOrigin=null;
    const returnTarget=fieldOrigin?.anchor||current;
    if(fieldOrigin && fieldOrigin.id===fieldStep && finder && !fieldOrigin.open && ui.activeElement===returnTarget) {
      fieldOrigin.open=true;
      finder.focus({preventScroll:true});finder.select();
    } else if(fieldOrigin?.open && !finder) {
      if(fieldOrigin.escape && !ui.activeElement) returnTarget.focus({preventScroll:true});
      if(fieldOrigin.chosen && document.hasFocus()) {
        fieldHint.textContent=chrome.i18n.getMessage('fieldHandoff',shortcuts.display(studioKey));
        fieldHint.hidden=false;
        clearTimeout(hintTimer);hintTimer=setTimeout(()=>{fieldHint.hidden=true;},5000);
      }
      fieldOrigin=null;
    }
    const change=message.subflow;
    const anchor=message.graph && change?.revision!==subflowRevision && change?.anchor && ui.getElementById(change.anchor);
    if(message.graph) subflowRevision=change?.revision || 0;
    const followPreview=current && lastReveal!==message.reveal && current.id===change?.caller &&
      current.matches('button.fk-subflow[aria-expanded=true]');
    if(!explorer.mapVisible) {
      stopGlide();
      if(current && lastReveal!==undefined && lastReveal!==message.reveal)explorer.followStudio(message.reviewId);
    }
    else if(followPreview) revealSubflow(current,true,false,true);
    else if(anchor) revealSubflow(anchor,change.open,change.animate);
    // Studio follows a preview selection without pulling the panel back to
    // the call card in the middle of its glide to the right-hand branch.
    else if(current && current.id!==change?.caller && (lastStep!==current.id || lastReveal!==message.reveal)) centerStep(current,!lastStep);
    else if(pane && !current && !lastStep && pane!==lastPane) {
      const first=pane.querySelector('.fk-node');
      if(first) centerStep(first,true);
    }
    lastPane=pane;
    lastStep=current?.id;lastReveal=message.reveal;
    workspace.refresh(message.selectionVersion,!!message.graph || message.cards.length>0 || !showDiagram);
    bottleneck.sync(message.reviewStructure,showDiagram);
    securityWorkspace?.sync();
    if(message.readRequest) {
      const pane=ui.getElementById('fk-diagram');
      if(pane) pane.flokyStructure=message.structure;
      workspace.readResult(message.readRequest,message.readReady);
    }
    const selected=ui.querySelector('[role=option][aria-selected=true]');
    if(selected && selected!==lastSelected) {
      const list=selected.parentElement, row=selected.getBoundingClientRect(), box=list.getBoundingClientRect();
      if(row.top<box.top) list.scrollTop+=row.top-box.top;
      else if(row.bottom>box.bottom) list.scrollTop+=row.bottom-box.bottom;
    }
    lastSelected=selected;
  });
  channel.onDisconnect.addListener(()=>{
    void chrome.runtime.lastError;
    if(port!==channel) return;
    port=null;waiting();recover();
  });
}
function recover() {
  if(stopped) return;
  chrome.runtime.sendMessage({type:'floky-reconnect',tabId}).catch(()=>{});
  clearTimeout(retry);retry=setTimeout(connect,1000);
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='session' && changes[bindingKey]) connect();
});
function waiting() {
  clearTimeout(clickTimer);stopGlide();subflowRevision=0;
  viewport.update(null);
  explorer.update('',null);
  if(refreshPending){clearTimeout(refreshPending.timer);refreshPending=null;}
  if(build)finishBuild(build.request,'unknown');
  lastStep=null;lastReveal=undefined;panelGraph=null;armedStep=null;fieldOrigin=null;resumeReview=false;flowUrl='';boundDocument=null;
  adminPanel.invalidate();
  workspace.bind('', '');
  bottleneck.bind(null,'','');
  securityWorkspace?.bind(null,'');
  resumeHint.hidden=true;
  workspace.toolbar();
  if(!content.querySelector('.fk-empty-state'))workspace.empty(true);
}
let lastPane,pan,glideFrame=0;
const viewport=globalThis.flokyDiagramViewport(host,ui);
function stopGlide() {
  cancelAnimationFrame(glideFrame);glideFrame=0;
}
// Move both axes on one timeline even for calls many screens apart. A new
// destination starts at the current position, and manual input always wins.
function glideTo(pane,left,top,motion) {
  stopGlide();
  const x=pane.scrollLeft,y=pane.scrollTop;
  const dx=Math.max(0,Math.min(x+left,pane.scrollWidth-pane.clientWidth))-x;
  const dy=Math.max(0,Math.min(y+top,pane.scrollHeight-pane.clientHeight))-y;
  const screens=Math.hypot(dx/pane.clientWidth,dy/pane.clientHeight);
  if(!motion || screens<.015) {
    pane.scrollTo({left:x+dx,top:y+dy,behavior:'instant'});return;
  }
  const duration=Math.min(680,240+145*Math.sqrt(screens));
  let start;
  function tick(now) {
    glideFrame=0;
    if(!pane.isConnected || !pane.clientWidth) return;
    start??=now;
    const t=Math.min(1,(now-start)/duration),progress=t*t*(3-2*t);
    pane.scrollTo({left:x+dx*progress,top:y+dy*progress,behavior:'instant'});
    if(t<1) glideFrame=requestAnimationFrame(tick);
  }
  glideFrame=requestAnimationFrame(tick);
}
for(const type of ['pointerdown','wheel','keydown','touchstart'])
  ui.addEventListener(type,stopGlide,{capture:true,passive:true});
function revealSubflow(card,open,animate,revisit=false) {
  const pane=card.closest('.fk-diagram-scroll');
  if(!pane.clientWidth) return;
  const motion=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body=open && ui.getElementById(card.id+'-body');
  if(body && !revisit) viewport.fitPreview(card,body);
  const area=pane.getBoundingClientRect(),rect=card.getBoundingClientRect();
  if(!revisit) {armedStep=card.id;card.focus({preventScroll:true});}
  let left=rect.left-area.left+(rect.width-pane.clientWidth)/2;
  let top=rect.top-area.top-(open?24:(pane.clientHeight-rect.height)/2);
  if(body) {
    const branch=body.getBoundingClientRect();
    if(branch.top-rect.top>pane.clientHeight/3) top=branch.top-area.top-24;
    // Keep the caller alongside the first child when both fit. On a narrow
    // panel pan to the branch, with the caller still available via the path.
    const first=body.querySelector('.fk-node,.fk-empty').getBoundingClientRect();
    const right=branch.right-rect.left+48<=pane.clientWidth ? branch.right : first.right;
    left=right-rect.left+48<=pane.clientWidth ? (rect.left+right-pane.clientWidth)/2-area.left :
      first.left-area.left+(first.width-pane.clientWidth)/2;
    const path=ui.querySelector('.fk-path');
    path.scrollTop=path.scrollHeight;
    const tab=ui.querySelector('.fk-preview-tab [aria-controls="'+body.id+'"]');
    tab?.scrollIntoView({block:'nearest',inline:'nearest',behavior:motion?'smooth':'instant'});
  }
  if(body && motion && animate) {
    // Keep measured card geometry fixed while the preview opens to the right.
    body.animate([{clipPath:'inset(0 100% 0 0)',opacity:0},{clipPath:'inset(0)',opacity:1}],
      {duration:500,easing:'cubic-bezier(.22,.7,.3,1)'});
    for(const [index,child] of [...body.querySelectorAll('.fk-card-box')].slice(0,10).entries())
      child.animate([{opacity:0,clipPath:'inset(0 80% 0 0)'},{opacity:1,clipPath:'inset(0)'}],
        {delay:70+index*32,duration:240,easing:'ease-out',fill:'backwards'});
  }
  glideTo(pane,left,top,motion);
}
function centerStep(card,instant=false,source=null) {
  stopGlide();
  const pane=card.closest('.fk-diagram-scroll');
  if(!pane?.clientWidth) return;
  const box=pane.getBoundingClientRect(),node=card.getBoundingClientRect();
  let x=node.left+node.width/2,y=node.top+node.height/2;
  if(source && pane.contains(source)) {
    // Keep both ends visible when they fit. Otherwise follow the consumer.
    const other=source.getBoundingClientRect();
    const left=Math.min(node.left,other.left)-30,right=Math.max(node.right,other.right);
    const top=Math.min(node.top,other.top)-12,bottom=Math.max(node.bottom,other.bottom);
    if(right-left+12<=pane.clientWidth) x=(left+right)/2;
    if(bottom-top+12<=pane.clientHeight) y=(top+bottom)/2;
  }
  pane.scrollBy({top:y-box.top-pane.clientHeight/2,
    left:x-box.left-pane.clientWidth/2,
    behavior:instant || matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
ui.addEventListener('pointerdown',event=>{
  const pane=event.target.closest('.fk-diagram-scroll');
  if(!pane || pan || event.button!==0 || event.pointerType!=='mouse' ||
      event.target.closest('button,.fk-properties') || event.target===pane) return;
  pan={id:event.pointerId,pane,x:event.clientX,y:event.clientY,left:pane.scrollLeft,top:pane.scrollTop};
  pane.setPointerCapture(event.pointerId);
  pane.focus({preventScroll:true});event.preventDefault();
});
ui.addEventListener('pointermove',event=>{
  if(pan?.id===event.pointerId) pan.pane.scrollTo(pan.left+pan.x-event.clientX,pan.top+pan.y-event.clientY);
});
ui.addEventListener('lostpointercapture',event=>{if(pan?.id===event.pointerId) pan=null;});
function toggleSubflow(card) {
  clearTimeout(clickTimer);
  port?.postMessage({type:'toggle-subflow',control:card.id,flowUrl});
}
ui.addEventListener('dblclick',event=>{
  const card=event.target.closest('button.fk-subflow');
  if(card && !event.button) {event.preventDefault();toggleSubflow(card);}
});
ui.addEventListener('click',event=>{
  clearTimeout(clickTimer);
  if(event.target.closest('#fk-locate')) {
    const current=ui.querySelector('.fk-node[aria-current=step]');
    if(current) centerStep(current);
    return;
  }
  const control=event.composedPath().find(node=>node.flokyControl);
  if(control && !control.matches('input[role=combobox]')) {
    armedStep=control.matches('.fk-node') ? control.id : null;
    updateHint();
    if(control.matches('.fk-preview-tab [aria-controls]')) {
      const body=ui.getElementById(control.getAttribute('aria-controls'));
      const card=body?.previousElementSibling?.querySelector('button.fk-subflow');
      if(card) revealSubflow(card,true,false,true);
    }
    if(control.matches('button.fk-subflow')) {
      if(control.classList.contains('fk-substep') && !event.detail) {toggleSubflow(control);return;}
      // A Studio selection recenters the map and can move the second click
      // off the card. Let a double-click finish before forwarding a single.
      if(event.detail) {
        const id=control.id,url=flowUrl;
        if(event.detail===1) clickTimer=setTimeout(()=>{
          if(armedStep===id && flowUrl===url && ui.getElementById(id)?.matches('button.fk-subflow'))
            port?.postMessage({type:'click',control:id,flowUrl});
        },320);
        return;
      }
    }
    if(control.matches('summary')) event.preventDefault();
    const finder=control.id==='layout' && ui.querySelector('#finder:not([hidden]) input[role=combobox]');
    const selection=finder ? [finder.selectionStart,finder.selectionEnd,finder.selectionDirection] : null;
    port?.postMessage({type:'click',control:control.flokyControl,selection,flowUrl});
  }
});
ui.addEventListener('input',event=>{
  if(event.target.matches('input[role=combobox]')) port?.postMessage({type:'input',control:event.target.flokyControl,value:event.target.value,revision:++revision});
});
// Chrome gives the sidebar its own keyboard focus. Keep editing available
// when the pane opens on its background, or a Verify number has been picked.
function canvasKey(event){
  if(!port||!flowUrl||content.hidden||event.defaultPrevented||event.isComposing||event.keyCode===229||
     event.altKey||ui.querySelector('.mcp-box:not([hidden]),.chat-review:not([hidden]),.fk-sdk[open]'))return;
  const target=event.composedPath()[0];
  const background=target===document.body||target===document.documentElement||target===host||target===content;
  const toolbar=target.closest?.('header,.fk-field-tools');
  const number=target.closest?.('.fm-num[data-studio-step][aria-current=step]');
  const studio=shortcuts.capture('studio',event)===studioKey;
  if(event.shiftKey && !studio || ui.querySelector('#finder:not([hidden])'))return;
  const plain=!event.metaKey&&!event.ctrlKey;
  const numbered=globalThis.flowKeysShortcuts.isStepMove(event);
  const onCanvas=background||toolbar||target.matches?.('.fk-diagram-scroll,.fk-node:not(.fk-substep)');
  if(studio && (onCanvas||number) && !target.closest?.('.fk-subflow')){
    event.preventDefault();
    if(!event.repeat){
      if(number)port.postMessage({type:'find-fields',control:number.dataset.studioStep,flowUrl,studio:true});
      else port.postMessage({type:'studio',flowUrl,review:!!ui.querySelector('.fk-review:not([hidden])')});
    }
    return;
  }
  const arrow=event.key==='ArrowUp'||event.key==='ArrowDown';
  if(onCanvas && (numbered||plain&&arrow) || background&&plain&&event.key==='Enter'){
    event.preventDefault();
    if(event.key==='Enter'){
      if(event.repeat)return;
      workspace.expectFinder();
    }
    port.postMessage({type:'canvas-key',flowUrl,key:event.key,numbered});
    return;
  }
  if(!plain||!number&&!background&&!toolbar)return;
  const key=globalThis.flowKeysShortcuts.eventKey(event);
  const tool=Array.from(ui.querySelectorAll('.fk-field-tools:not([hidden]) button:enabled'))
    .find(b=>b.getAttribute('aria-keyshortcuts')===key);
  if(number && (event.key==='Enter'||key===diagramFieldKey||tool?.dataset.tool==='field')){
    event.preventDefault();
    if(!event.repeat){
      const id=number.dataset.studioStep;
      fieldOrigin={flow:flowUrl,id,anchor:number};
      port.postMessage({type:'find-fields',control:id,flowUrl});
    }
  }else if(tool && (!number||number.dataset.studioStep===lastStep)){
    event.preventDefault();
    if(!event.repeat)tool.click();
  }
}
ui.addEventListener('keydown',canvasKey,true);
window.addEventListener('keydown',event=>{
  if(!event.composedPath().includes(ui))canvasKey(event);
});
ui.addEventListener('keydown',event=>{
  const card=event.target.closest('.fk-node');
  if(card && !event.defaultPrevented && !event.isComposing && event.keyCode!==229 &&
      !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      diagramFieldKey && globalThis.flowKeysShortcuts.eventKey(event)===diagramFieldKey &&
      card.matches('button[aria-current=step]:not(.fk-substep)') && !content.hidden) {
    event.preventDefault();
    if(!event.repeat) {
      fieldOrigin={flow:flowUrl,id:card.id};
      port?.postMessage({type:'find-fields',control:card.id,flowUrl});
    }
    return;
  }
  if(card?.matches('button.fk-subflow') && event.key==='Enter' && !event.isComposing &&
      !event.altKey && !event.shiftKey && (event.ctrlKey || event.metaKey || card.classList.contains('fk-substep'))) {
    event.preventDefault();
    if(!event.repeat) toggleSubflow(card);
    return;
  }
  if(event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      card && !card.classList.contains('fk-substep') && armedStep===card.id && !content.hidden && ui.getElementById(card.id+'-open')) {
    event.preventDefault();clearTimeout(clickTimer);
    if(!event.repeat) port?.postMessage({type:'open-step',control:card.id,flowUrl});
    return;
  }
  if(event.defaultPrevented || event.isComposing || event.keyCode===229 || !event.target.matches('#fk-query') ||
      !['ArrowUp','ArrowDown','Escape','Enter'].includes(event.key))return;
  const explicit=shortcuts.capture('studio',event)===studioKey;
  if(!explicit && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey))return;
  event.preventDefault();
  if(event.key==='Enter' && event.repeat)return;
  if(fieldOrigin) {fieldOrigin.escape=event.key==='Escape';fieldOrigin.chosen=event.key==='Enter';}
  const review=!!fieldOrigin?.anchor;
  port?.postMessage({type:'key',control:event.target.flokyControl,key:event.key,flowUrl,review,
    studio:event.key==='Enter' && (explicit || review)});
});
window.addEventListener('pagehide',()=>{bottleneck.close();stopped=true;clearTimeout(retry);port?.disconnect();});
window.addEventListener('keydown',event=>{
  const diagram=ui.getElementById('diagram');
  if(diagram && !diagram.hidden && globalThis.flowKeysShortcuts.isDiagram(event)) {
    event.preventDefault();event.stopImmediatePropagation();
    if(!event.repeat) diagram.click();
    return;
  }
  if(!globalThis.flowKeysShortcuts.isActivation(event)) return;
  event.preventDefault();event.stopImmediatePropagation();
  if(!event.repeat) ui.getElementById('off')?.click();
},true);
waiting();connect();
