'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Keep the deployed resource and the local fixture runner on the same source.
function build(scope = 'x_floky', customActions = {}) {
  if (!/^x_[a-z0-9_]{1,38}$/.test(scope)) throw Error('Invalid ServiceNow application scope');
  const read = require('./server-source.cjs');
  let script = read('resource.js').replace("'x_floky'", "'" + scope + "'");
  for (const file of ['inputs.js', 'analyzer.js', 'identity.js', 'version.js', 'reader.js']) {
    const slot = '    /* INSERT ' + file + ' */';
    if (!script.includes(slot)) throw Error('Missing source slot for ' + file);
    script = script.replace(slot, () => read(file,customActions).trimEnd().replace(file === 'reader.js' ? /^(?=.)/gm : /^/gm, '    '));
  }
  return script;
}
module.exports = build;
if (require.main === module) {
  const [, , output, scope, inventory] = process.argv;
  if (!output) throw Error('Usage: node enterprise/servicenow/build.cjs OUTPUT.js [x_your_scope] [actions.json]');
  const customActions=inventory ? JSON.parse(fs.readFileSync(inventory,'utf8').replace(/^\uFEFF/,'')) : {};
  fs.writeFileSync(output, build(scope,customActions), {encoding: 'utf8', flag: 'wx'});
}
