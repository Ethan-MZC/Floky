'use strict';

// Replacement scripts for the publisher's existing Global read ACLs only.
// Keep the executable source independent of submitted Flow or component data.
module.exports = function applicationACLs(config) {
  const {scope, publisher, applications, requireSelection = false} = config;
  const id = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
  if (typeof scope !== 'string' || !/^x_[a-z0-9_]{1,38}$/.test(scope) || !id(publisher) ||
      typeof requireSelection !== 'boolean' || !Array.isArray(applications) ||
      !applications.length || applications.length > 16 || new Set(applications).size !== applications.length ||
      ![...applications].every(value => id(value) && ![publisher,config.eventScope,config.eventJob].includes(value)))
    throw Error('Invalid Floky application ACL configuration');

  const allowed = JSON.stringify([...applications]);
  const fallback = requireSelection ? '[]' : allowed;
  // These scripts run inside ACL evaluation. A secure query here would
  // re-enter these ACLs. Only resolve membership using exact header IDs.
  const lookup = `
    function header(table, key) {
        if (!valid(key)) return null;
        var row = new GlideRecord(table);
        if (!row.get('sys_id', key) || row.getValue('sys_id') !== key) return null;
        return row;
    }
    function snapshot(row) {
        if (!selected(row)) return false;
        var key = row.getValue('parent_flow');
        if (key === row.getValue('sys_id')) return false;
        var parent = header('sys_hub_flow', key);
        return !!parent && selected(parent) &&
            parent.getValue('sys_scope') === row.getValue('sys_scope') &&
            parent.getValue('type') === row.getValue('type');
    }`;
  const resolve = lookup + `
    function owner(key) {
        var flow = header('sys_hub_flow', key);
        if (flow) return selected(flow);
        var version = header('sys_hub_flow_snapshot', key);
        return !!version && snapshot(version);
    }`;
  function script(predicate, helpers = '') {
    return `answer = (function () {
    var apps = ${allowed}, active;
    function valid(key) {
        return typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
    }
    function selected(row) {
        var type = row.getValue('type');
        return (type === 'flow' || type === 'subflow') &&
            valid(row.getValue('sys_id')) && active.indexOf(row.getValue('sys_scope')) >= 0;
    }${helpers}
    try {
        if (gs.getUserID() !== '${publisher}' || gs.getSession().isInteractive() !== false) return false;
        var raw = String(gs.getProperty('${scope}.security.applications', '${fallback}'));
        if (!raw || raw.length > 2048) return false;
        active = JSON.parse(raw);
        if (!Array.isArray(active) || !active.length || active.length > apps.length) return false;
        for (var i = 0; i < active.length; i++) {
            if (apps.indexOf(active[i]) < 0 || active.indexOf(active[i]) !== i) return false;
        }
        return ${predicate};
    } catch (ignored) {
        return false;
    }
})();`;
  }
  const flow = script('selected(current)');
  const base = script("owner(current.getValue('sys_id'))", resolve);
  const step = script("owner(current.getValue('flow'))", resolve);
  const scripts = {
    sys_hub_flow: flow,
    'sys_hub_flow.*': flow,
    sys_hub_flow_base: base,
    'sys_hub_flow_block.*': base,
    'sys_hub_flow_snapshot.*': script('snapshot(current)', lookup),
    sys_hub_flow_component: step,
    'sys_hub_flow_component.*': step,
    sys_hub_trigger_instance_v2: step,
    'sys_hub_sub_flow_instance_v2.*': step,
    'sys_hub_flow_logic_instance_v2.*': step,
    sys_hub_pill_compound: script("owner(current.getValue('attached_to'))", resolve)
  };
  // Only install a field-specific grant after checking existing field ACLs
  // and inheritance on that instance. A wildcard is not always effective.
  if (config.scopeFields === true) {
    scripts['sys_hub_flow.sys_scope'] = flow;
    scripts['sys_hub_flow_snapshot.sys_scope'] = scripts['sys_hub_flow_snapshot.*'];
  }
  return scripts;
};
