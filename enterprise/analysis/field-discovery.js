// Metadata only. The ordinary findings projection is independent of this list.
function collectFlokyFields(flow, policy) {
  'use strict';
  var rows = {}, count = 0, total = 0, partial = false;
  var overrides = (policy.flowFields && policy.flowFields[flow]) || {};
  function add(path, origin) {
    if (!path || !origin) { partial = true; return; }
    if (!rows[path]) {
      if (count >= 128 || path.length > 255 || total >= 512) { partial = true; return; }
      count++;
      rows[path] = {path:path,category:overrides[path] || policy.fields[path] || 'unknown',
        locked:!!policy.fields[path], origins:[]};
    }
    var list = rows[path].origins;
    if (list.some(function (o) {return o.step === origin.step && o.kind === origin.kind &&
        o.method === origin.method && o.use === origin.use;})) return;
    if (list.length >= 16 || total >= 512) { partial = true; return; }
    total++;
    list.push(origin);
  }
  add.partial = function () { partial = true; };
  return {add:add, finish:function () {
    return {fields:Object.keys(rows).sort().map(function (key) { return rows[key]; }), partial:partial};
  }};
}
