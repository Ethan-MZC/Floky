'use strict';
const fs = require('node:fs');
const path = require('node:path');
const validate = ok => { if (!ok) throw Error('Invalid Floky publication manifest'); };

function build(config) {
  const {scope, catalog, generation, maxAge, roots, publishedParents = {}, publisher} = config;
  validate(typeof scope === 'string' && /^x_[a-z0-9_]{1,38}$/.test(scope));
  validate(typeof catalog === 'string' && /^[a-z][a-z0-9_]{1,39}$/.test(catalog));
  validate(Number.isSafeInteger(generation) && generation > 0);
  const id = x => typeof x === 'string' && /^[0-9a-f]{32}$/.test(x);
  const {eventJob, eventScope, references, customActions={}} = config;
  const events = eventJob !== undefined;
  validate(events ? id(eventJob) && id(eventScope) && maxAge === undefined :
    references === undefined && eventScope === undefined && Number.isInteger(maxAge) &&
    maxAge >= 30 && maxAge <= 900);
  if (config.applications !== undefined) return applicationBuild(config,id);
  validate(config.fieldDiscovery === undefined && config.fieldWrites === undefined && config.scriptIncludes === undefined &&
    config.definitions === undefined && config.requireSelection === undefined &&
    config.scopeFields === undefined && config.outputDefinitions === undefined && config.applicationOutputs === undefined);
  validate(roots && typeof roots === 'object' && !Array.isArray(roots));
  validate(Object.keys(roots).length > 0 && Object.keys(roots).length <= 32);
  for (const [root, children] of Object.entries(roots)) {
    validate(id(root) && Array.isArray(children) && children.length <= 12 &&
      children.every(id) && !children.includes(root) && new Set(children).size === children.length);
  }
  validate(publishedParents && typeof publishedParents === 'object' && !Array.isArray(publishedParents));
  const dependencies = Object.values(roots).flat();
  for (const [snapshot,parent] of Object.entries(publishedParents))
    validate(id(snapshot) && id(parent) && dependencies.includes(snapshot) && parent !== snapshot &&
      !Object.hasOwn(roots,parent) && !Object.hasOwn(publishedParents,parent));
  const data = JSON.stringify({catalog, generation, maxAge, roots, publishedParents, events});
  validate(id(publisher) && !data.includes(publisher) && !scope.includes(publisher));
  const read = require('./server-source.cjs');
  const assemble = file => read(file).replace("'x_floky'", "'"+scope+"'")
    .replace('/* MANIFEST */ null', () => data)
    .replace(/^    \/\* INSERT ([a-z]+\.js) \*\/$/gm, (_,source) =>
      ['applications.js','discovery.js'].includes(source) ? '' : read(source,customActions,references).trimEnd().replace(/^(?=.)/gm,'    '));
  const publish = assemble('publish.js').replace('/* PUBLISHER */ null', JSON.stringify(publisher));
  const scripts = {publish, results:assemble('results.js')};
  if (!events) return scripts;

  // Resolve the reverse index at deployment. A change cannot expand read access.
  validate(new Set([eventJob,eventScope,publisher]).size === 3 &&
    !data.includes(eventJob) && !data.includes(eventScope));
  validate(references && typeof references === 'object' && !Array.isArray(references) &&
    Object.keys(references).length === Object.keys(roots).length);
  const index = Object.create(null), owners = new Set(), definitions = new Set();
  function link(source, root) {
    const targets = index[source] ||= [];
    if (!targets.includes(root)) targets.push(root);
  }
  for (const [root, children] of Object.entries(roots)) {
    const refs = references[root];
    validate(Array.isArray(refs) && refs.length <= 256 && new Set(refs).size === refs.length &&
      refs.every(ref => id(ref) && ref !== publisher && ref !== eventJob && ref !== eventScope));
    for (const owner of [root,...children,...children.map(x => publishedParents[x]).filter(Boolean)]) {
      owners.add(owner);
      link(owner,root);
    }
    for (const ref of refs) {
      definitions.add(ref);
      link(ref,root);
      if (Object.hasOwn(customActions,ref)) {
        const action=customActions[ref];
        validate([action.parent,...action.steps].every(x=>![eventJob,eventScope,publisher].includes(x)));
        for(const step of action.steps) link(step,root);
      }
    }
    link(scope+'.security.policy', root);
  }
  validate(definitions.size <= 512);
  const routes = {catalog,generation,index,roots:Object.keys(roots),eventScope,eventJob,publisher};
  scripts.dispatch = read('dispatch.js')
    .replace('/* ROUTES */ null', () => JSON.stringify(routes));
  scripts.rules = JSON.stringify(rulesFor(scope,[...owners],[...definitions],customActions),null,2);
  return scripts;
}

function applicationBuild(config,id) {
  const {scope,catalog,generation,eventScope,eventJob,publisher,applications,definitions=[],
    customActions={},outputDefinitions={},applicationOutputs=false,requireSelection=false}=config;
  const reserved=[eventScope,eventJob,publisher];
  validate(reserved.every(id) && new Set(reserved).size===3 && typeof requireSelection==='boolean' &&
    (config.scopeFields===undefined || typeof config.scopeFields==='boolean') &&
    !reserved.some(key=>scope.includes(key)||catalog.includes(key)) &&
    config.roots===undefined && config.references===undefined && config.publishedParents===undefined);
  for(const [list,min,max] of [[applications,1,16],[definitions,0,128]]) {
    validate(Array.isArray(list) && list.length>=min && list.length<=max &&
      new Set(list).size===list.length && [...list].every(value=>id(value)&&!reserved.includes(value)));
  }
  validate(typeof applicationOutputs==='boolean' && !definitions.some(value=>applications.includes(value)));
  const read=require('./server-source.cjs');
  // Custom Action internals still require an explicit, versioned inventory.
  const reader=read('reader.js',customActions,undefined,outputDefinitions,applicationOutputs);
  for(const [snapshot,parent] of Object.entries(outputDefinitions))
    validate(definitions.includes(snapshot) && definitions.includes(parent));
  for(const [snapshot,action] of Object.entries(customActions))
    validate(definitions.includes(snapshot) && [action.parent,...action.steps].every(x=>!reserved.includes(x)));
  const manifest={catalog,generation,events:true,applications,requireSelection};
  if (config.fieldDiscovery !== undefined) {
    validate(typeof config.fieldDiscovery === 'boolean');
    manifest.fieldDiscovery=config.fieldDiscovery;
  }
  if (config.fieldWrites !== undefined) {
    validate(typeof config.fieldWrites==='boolean' && (!config.fieldWrites || manifest.fieldDiscovery===true));
    if (config.fieldWrites) manifest.fieldWrites=true;
  }
  // Only the publisher receives the reviewed server-side Include inventory.
  // Do not use an untrusted expression to select code or a table for a query.
  const includes=config.scriptIncludes===undefined?[]:config.scriptIncludes;
  validate(Array.isArray(includes) && includes.length<=16);
  const seen=new Set();
  let bytes=0;
  for(const pin of includes) {
    validate(pin && typeof pin==='object' && Object.keys(pin).sort().join(',')==='api,app,id,script,version' &&
      applications.includes(pin.app) && id(pin.id) && !reserved.includes(pin.id) &&
      !seen.has(pin.id) && !seen.has(pin.api) && typeof pin.api==='string' &&
      /^(?:x_[a-z0-9_]{1,38}|global)\.[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(pin.api) &&
      Number.isSafeInteger(pin.version) && pin.version>=0 && typeof pin.script==='string' &&
      pin.script.trim() && pin.script.length<=16384 && (bytes+=pin.script.length)<=65536);
    seen.add(pin.id); seen.add(pin.api);
  }
  const assemble=file=>read(file).replace("'x_floky'", "'"+scope+"'")
    .replace('/* MANIFEST */ null',()=>JSON.stringify(manifest))
    .replace(/^    \/\* INSERT ([a-z]+\.js) \*\/$/gm,(_,name)=>
      (name==='reader.js'?reader:read(name)).trimEnd().replace(/^(?=.)/gm,'    '));
  const routes={catalog,generation,eventScope,eventJob,publisher,applications,
    shared:[scope+'.security.policy',scope+'.security.applications',...definitions,
      ...Object.values(customActions).flatMap(a=>a.steps)]};
  return {
    publish:assemble('publish.js').replace('/* PUBLISHER */ null',JSON.stringify(publisher))
      .replace('/* SCRIPT_INCLUDES */ []',()=>JSON.stringify(includes).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')),
    results:assemble('results.js'),
    ...(manifest.fieldWrites ? {apply:assemble('apply.js')} : {}),
    dispatch:read('dispatch.js').replace('/* ROUTES */ null',()=>JSON.stringify(routes)),
    rules:JSON.stringify(rulesFor(scope,[],definitions,customActions,applications,outputDefinitions,
      applicationOutputs,requireSelection),null,2)
  };
}

function rulesFor(scope, owners, definitions, customActions, applications, outputDefinitions={},
  applicationOutputs=false, requireSelection=false) {
  const rules = [];
  function watch(table, field, keys) {
    if(applicationOutputs && ['sys_hub_action_type_snapshot','sys_hub_action_output'].includes(table)) {
      // Shared pins keep their exact routes. A dynamically selected Action
      // invalidates the application generation without exporting any port.
      const script=`(function (current, previous) {
    var keys = ${JSON.stringify(keys)}, apps = ${JSON.stringify(applications)};
    var property = '${scope}.security.applications';
    function pick(row) {
        if (!row) return '';
        var id = String(row.getValue('${field}'));
        if (!/^[0-9a-f]{32}$/.test(id)) return '';
        if (keys.indexOf(id) >= 0) return id;
        try {
            var raw = String(gs.getProperty(property, '${requireSelection?'[]':JSON.stringify(applications)}'));
            if (raw.length > 2048) return '';
            var selected = JSON.parse(raw);
            if (!Array.isArray(selected) || !selected.length || selected.length > apps.length) return '';
            for (var i = 0; i < selected.length; i++) {
                if (apps.indexOf(selected[i]) < 0 || selected.indexOf(selected[i]) !== i) return '';
            }
            ${field==='model' ? `var owner = new GlideRecord('sys_hub_action_type_snapshot');
            if (!owner.get('sys_id', id) || String(owner.getValue('sys_id')) !== id) return '';` : 'var owner = row;'}
            return selected.indexOf(String(owner.getValue('sys_scope'))) >= 0 ? property : '';
        } catch (ignored) { return ''; }
    }
    try {
        var next = pick(current), prior = pick(previous);
        if (next || prior) ${scope}.FlokySecurityChange(next, prior);
    } catch (ignored) { gs.warn('Floky change dispatch unavailable'); }
})(current, previous);`;
      validate(script.length <= 8000);
      rules.push({table,condition:'true',script});
      return;
    }
    if (!keys.length) return;
    // "previous" also covers moves and policy renames. Only pass approved keys.
    const filter = '(function(a){return a.indexOf(String(current.'+field+'))>=0||'+
      '(previous&&a.indexOf(String(previous.'+field+'))>=0)})('+JSON.stringify(keys)+')';
    // The condition column is only 254 characters on some releases. The script
    // always checks exact membership, including when this prefilter won't fit.
    const condition = filter.length <= 254 ? filter : 'true';
    const script = `(function (current, previous) {
    var keys = ${JSON.stringify(keys)};
    function pick(row) {
        var value = row ? String(row.getValue('${field}')) : '';
        return keys.indexOf(value) >= 0 ? value : '';
    }
    try {
        var next = pick(current), prior = pick(previous);
        if (next || prior) ${scope}.FlokySecurityChange(next, prior);
    } catch (ignored) {
        gs.warn('Floky change dispatch unavailable');
    }
})(current, previous);`;
    validate(script.length <= 8000);
    rules.push({table,condition,script});
  }
  for(const [table,field] of [['sys_hub_flow','sys_id'],['sys_hub_flow_snapshot','sys_id'],
    ['sys_hub_flow_component','flow'],['sys_hub_trigger_instance_v2','flow'],['sys_hub_pill_compound','attached_to']]) {
    if(!applications) { watch(table,field,owners); continue; }
    // The trigger/step may be stored in Global. Only the owning header
    // determines application membership. No inputs or user-supplied queries.
    const script=`(function (current, previous) {
    var apps = ${JSON.stringify(applications)}, field = '${field}';
    function pick(row) {
        if (!row) return '';
        var id = String(row.getValue(field));
        if (!/^[0-9a-f]{32}$/.test(id)) return '';
        var app = String(row.getValue('sys_scope'));
        if (field !== 'sys_id') {
            var owner = new GlideRecord('sys_hub_flow_base');
            if (!owner.get(id)) return '';
            app = String(owner.getValue('sys_scope'));
        }
        return apps.indexOf(app) >= 0 ? id : '';
    }
    try {
        var next = pick(current), prior = pick(previous);
        if (next || prior) ${scope}.FlokySecurityChange(next, prior);
    } catch (ignored) { gs.warn('Floky change dispatch unavailable'); }
})(current, previous);`;
    rules.push({table,condition:'true',script});
  }
  for (const table of ['sys_hub_action_type_definition','sys_hub_action_type_snapshot',
    'sys_hub_flow_logic_definition','sys_transform_definition']) watch(table,'sys_id',definitions);
  const snapshots=Object.keys(customActions), steps=Object.values(customActions).flatMap(a=>a.steps);
  watch('sys_hub_step_instance','action',snapshots);
  watch('sys_hub_action_input','model',snapshots);
  watch('sys_hub_action_output','model',[...snapshots,...Object.keys(outputDefinitions)]);
  for(const table of ['sys_hub_step_ext_input','sys_hub_step_ext_output']) watch(table,'model_id',steps);
  watch('sys_hub_input_scripts','instance',steps);
  watch('sys_element_mapping','id',[...snapshots,...steps]);
  watch('sys_variable_value','document_key',[...snapshots,...steps]);
  watch('sys_properties','name',applications?[scope+'.security.policy',scope+'.security.applications']:[scope+'.security.policy']);
  return rules;
}
module.exports = build;
if (require.main === module) {
  const [, , config, output] = process.argv;
  if (!config || !output) throw Error('Usage: node build-separated.cjs manifest.json output-directory');
  const settings = JSON.parse(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,''));
  const pair = build(settings);
  if (settings.applications) pair.acls = JSON.stringify(require('./application-acl.cjs')(settings),null,2);
  fs.mkdirSync(output,{recursive:true});
  for (const [name,script] of Object.entries(pair))
    fs.writeFileSync(path.join(output,name+(['rules','acls'].includes(name)?'.json':'.js')),script,{encoding:'utf8',flag:'wx'});
}
