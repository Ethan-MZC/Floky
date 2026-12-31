// Compose an ordered, snapshot-local set of Script and Log steps. No network,
// business data or tenant policy. Discard CIDs, code and literals after analysis.
function analyzeFlokyAction(definition, resolveInclude) {
  'use strict';
  var ports = {}, prior = {}, outputs = {}, logs = [], chars = 0;
  var reads = {fields: [], partial: false};
  var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
  function check(ok) { if (!ok) throw Error('incomplete'); }
  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function keys(obj) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj));
    var names = Object.keys(obj);
    check(names.length <= 32);
    return names;
  }
  function name(key) {
    check(typeof key === 'string' && /^[a-zA-Z_][a-zA-Z0-9_-]{0,79}$/.test(key) &&
      !own(Object.prototype, key) && key !== 'prototype');
    return '$' + key;
  }
  function resolve(raw) {
    check(typeof raw === 'string' && raw.length <= 256);
    var ref = /^\{\{(action|step\[([a-f0-9-]{36})\])\.([\w-]{1,80})\}\}$/.exec(raw);
    check(ref);
    var slots = ref[2] ? prior[ref[2]] : ports, key = name(ref[3]);
    check(slots && own(slots, key));
    return slots[key];
  }
  function log(deps) {
    check(logs.length < 32);
    logs.push(deps);
  }
  // Only the bounded read analysis can introduce @field dependencies. A
  // query predicate is useful to the policy editor but is not a log payload.
  function scriptReads(row, bindings, bind) {
    if (typeof analyzeFlokyReads !== 'function') return null;
    var scan = analyzeFlokyReads(row.script, 'step', resolveInclude);
    if (!scan || !scan.fields.length) return null;
    var readable = {}, mapped = {};
    check(scan.fields.length + reads.fields.length <= 256);
    scan.fields.forEach(function (field) {
      check(typeof field.path === 'string' && /^[a-z][a-z0-9_]{0,79}(?:\.[a-z][a-z0-9_]{0,79}){1,12}$/.test(field.path));
      if (field.use === 'read') readable[field.path] = true;
      // Custom Script writes are discovery evidence. The public custom
      // action card can currently represent only verified logs and gaps.
      if (field.use === 'write') reads.partial = true;
      reads.fields.push(field);
    });
    if (scan.partial) reads.partial = true;
    (scan.inputUses || []).forEach(function (ref) { check(own(bindings, name(ref))); });
    function dependencies(paths, refs) {
      var result = bind(refs || []);
      paths.forEach(function (path) {
        check(own(readable, path));
        var marker = '@' + path;
        if (result.indexOf(marker) < 0) result.push(marker);
      });
      // A successful database read is a possible path. Neither a conditional
      // output nor an unverified operation can prove a safe transmission.
      if (result.indexOf(':conditional') < 0) result.push(':conditional');
      if (scan.partial) result.push(':partial');
      return result;
    }
    keys(scan.outputs).forEach(function (output) {
      var refs = scan.inputOutputs && own(scan.inputOutputs, output) ? scan.inputOutputs[output] : [];
      mapped[name(output)] = dependencies(scan.outputs[output], refs);
    });
    if (scan.logs.length || (scan.inputLogs && scan.inputLogs.length))
      log(dependencies(scan.logs, scan.inputLogs));
    return mapped;
  }
  function step(row) {
    check(row && typeof row.cid === 'string' && uuid.test(row.cid) && !own(prior, row.cid));
    check(keys(row).length === (row.kind === 'script' ? 5 : 3));
    var bindings = {}, results = {};
    function bind(refs) {
      var result = [];
      refs.forEach(function (ref) {
        if ([':contact',':credential',':personal',':financial',':wallet_address',':rpc_endpoint',':conditional'].indexOf(ref) >= 0) {
          if (result.indexOf(ref) < 0) result.push(ref);
          return;
        }
        var key = name(ref);
        check(own(bindings, key));
        bindings[key].forEach(function (input) {
          if (result.indexOf(input) < 0) result.push(input);
        });
      });
      return result;
    }
    if (row.kind === 'script') {
      check(typeof row.script === 'string' && (chars += row.script.length) <= 32768);
      keys(row.inputs).forEach(function (input) { bindings[name(input)] = resolve(row.inputs[input]); });
      var summary = analyzeFlokyScript(row.script, 'step', row.inputs);
      var scanned = (!summary || summary.opaque) && scriptReads(row, bindings, bind);
      if (!scanned && summary && summary.opaque && summary.http) throw restHint;
      if (!scanned && summary && summary.opaque && summary.scoped) throw scopedHint;
      var declared = scanned || (summary && summary.outputs);
      check(declared && Array.isArray(row.outputs) && row.outputs.length <= 32 &&
        row.outputs.length === Object.keys(declared).length);
      row.outputs.forEach(function (output) {
        var key = name(output);
        check(!own(results, key) && own(declared, key));
        results[key] = scanned ? declared[key] : bind(declared[key]);
      });
      if (!scanned) summary.logs.forEach(function (refs) { log(bind(refs)); });
    } else {
      check(row.kind === 'log' && typeof row.message === 'string' && row.message.length > 0 && row.message.length <= 16384);
      log(/\{\{|\}\}/.test(row.message) ? resolve(row.message) : flokyLiteralDependencies(row.message));
    }
    // Publish only after the entire step has been verified. No self references.
    prior[row.cid] = results;
  }
  var restHint = {opaque:true, http:true}, scopedHint = {opaque:true, scoped:true};
  try {
    check(definition && keys(definition).length === 3 && Array.isArray(definition.inputs) && definition.inputs.length <= 32 &&
      Array.isArray(definition.steps) && definition.steps.length && definition.steps.length <= 16);
    definition.inputs.forEach(function (input) {
      var key = name(input);
      check(!own(ports, key));
      ports[key] = [key];
    });
    definition.steps.forEach(step);
    keys(definition.outputs).forEach(function (key) { outputs[name(key)] = resolve(definition.outputs[key]); });
    check(logs.length || Object.keys(outputs).length || reads.fields.length);
    var result = {inputs: Object.keys(ports), outputs: outputs, logs: logs};
    if (reads.fields.length) result.reads = reads;
    return result;
  } catch (error) { return error === restHint || error === scopedHint ? error : null; }
}
