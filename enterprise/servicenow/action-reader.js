// SDK 4.15.0 frozen Action rows. The result contains private source and must
// remain inside the server analyzer. Never execute, log or project this object.
function readFlokyAction(snapshot, parent, approved) {
    var id = /^[0-9a-f]{32}$/;
    var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    var header = 'sys_hub_action_type_snapshot', instance = 'sys_hub_step_instance';
    var actionInput = 'sys_hub_action_input', actionOutput = 'sys_hub_action_output';
    var extInput = 'sys_hub_step_ext_input', extOutput = 'sys_hub_step_ext_output';
    var scriptType = '106afb6647032200b4fad7527c9a71e7', logType = 'a03fea9bc712220061f553c6f09763b1';
    var scriptVar = '71aa7f6647032200b4fad7527c9a719b', runtimeVar = '74315b04b3201300176b051a16a8dc2b';
    var messageVar = '4fc2fadbc712220061f553c6f0976388', levelVar = 'ab123adbc712220061f553c6f0976387';
    var portFields = ['model', 'model_id', 'model_table', 'name', 'active', 'element',
        'internal_type', 'default_value', 'attributes'];
    function requireRow(ok) { if (!ok) throw Error('unavailable'); }
    function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
    function identifier(value) { return typeof value === 'string' && id.test(value); }
    function name(value) {
        return /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(value) &&
            !has(Object.prototype, value) && value !== 'prototype' && value !== 'toJSON';
    }
    function put(obj, key, value) {
        requireRow(!has(obj, key));
        obj[key] = value;
    }

    function capture(pins) {
        var remaining = 262144;
        function rows(table, owner, owners, fields, limit) {
            var gr = new GlideRecordSecure(table), out = [], seen = {};
            requireRow(gr.isValid() && gr.isValidField(owner));
            if (owners.length === 1) gr.addQuery(owner, owners[0]);
            else gr.addQuery(owner, 'IN', owners.join(','));
            gr.setLimit(limit + 1);
            gr.query();
            var keys = ['sys_id', 'sys_mod_count', owner].concat(fields);
            while (gr.next()) {
                requireRow(out.length < limit && gr.canRead() === true);
                var row = {};
                for (var i = 0; i < keys.length; i++) {
                    var key = keys[i];
                    if (has(row, key)) continue;
                    var value = optionalField(gr, key);
                    requireRow(value !== null && value.length <= (key === 'value' ? 16384 : 1024));
                    remaining -= value.length;
                    requireRow(remaining >= 0);
                    if (key === owner) requireRow(owners.indexOf(value) >= 0);
                    row[key] = value;
                }
                requireRow(identifier(row.sys_id) && /^\d+$/.test(row.sys_mod_count));
                put(seen, row.sys_id, true);
                out.push(row);
            }
            // Query order can vary. Compare stable snapshots, including every
            // field used for identity, ownership, control mode or port values.
            return out.sort(function (a, b) { return a.sys_id === b.sys_id ? 0 : a.sys_id < b.sys_id ? -1 : 1; });
        }
        var head = rows(header, 'sys_id', [snapshot], ['parent_action'], 1);
        requireRow(head.length === 1 && head[0].parent_action === parent);
        // Query the full frozen inventory, not just the pinned IDs. An extra
        // step matters even when all expected steps are present.
        var steps = rows(instance, 'action', [snapshot],
            ['order', 'active', 'cid', 'step_type', 'error_handling_type'], pins.length);
        requireRow(steps.length === pins.length);
        steps.sort(function (a, b) { return Number(a.order) - Number(b.order); });
        var cids = {};
        steps.forEach(function (s, i) {
            requireRow(s.sys_id === pins[i] && s.order === String(i + 1) && s.active === '1' &&
                uuid.test(s.cid) && s.error_handling_type === '1' &&
                (s.step_type === scriptType || s.step_type === logType));
            put(cids, s.cid, true);
        });
        // Any inline override changes the meaning of the stored value. Its
        // presence alone is enough to reject the action without reading code.
        rows('sys_hub_input_scripts', 'instance', pins, [], 0);
        var owners = [snapshot].concat(pins);
        return {
            head: head, steps: steps,
            inputs: rows(actionInput, 'model', [snapshot], portFields, 32),
            outputs: rows(actionOutput, 'model', [snapshot], portFields, 34),
            extInputs: rows(extInput, 'model_id', pins, portFields, 128),
            extOutputs: rows(extOutput, 'model_id', pins, portFields, 128),
            values: rows('sys_variable_value', 'document_key', owners, ['document', 'variable', 'value'], 96),
            mappings: rows('sys_element_mapping', 'id', owners, ['table', 'field', 'value'], 176)
        };
    }

    function normalize(data) {
        var slots = {}, declarations = {}, outputNames = {}, prior = {};
        var result = {inputs: [], steps: [], outputs: {}};
        data.steps.forEach(function (s) {
            slots[s.sys_id] = {inputs: {}, outputs: {}, values: {}, type: s.step_type};
        });
        var actionPorts = {inputs: {}, outputs: {}};
        function plainString(row) {
            // SDK complex objects also use string storage. Accept only scalar
            // metadata, without interpreting customer attributes as code.
            requireRow(row.internal_type === 'string' && row.default_value === '');
            if (!row.attributes) return;
            var allowed = {
                element_mapping_provider: 'com.glide.flow_design.action.data.FlowDesignVariableMapper',
                pwd2droppable: 'true', uiType: 'string', uiTypeLabel: 'String',
                uiUniqueId: row.model_id + '-' + row.element
            };
            row.attributes.split(',').forEach(function (part) {
                var pair = part.split('=');
                requireRow(pair.length === 2 && has(allowed, pair[0]) && allowed[pair[0]] === pair[1]);
                delete allowed[pair[0]];
            });
        }
        function declare(table, row, input) {
            var isAction = table === actionInput || table === actionOutput;
            var owner = row.model_id, key = row.element;
            requireRow(row.model === owner && row.model_table === (isAction ? header : instance) &&
                row.name === 'var__m_' + table + '_' + owner && row.active === '1');
            var slot = isAction ? actionPorts : slots[owner];
            requireRow(isAction || slot.type === scriptType);
            put(declarations, row.sys_id, true);
            // The SDK adds these two status declarations alongside normal
            // outputs. They are never valid data ports or mapping targets.
            if (table === actionOutput && (key === '__action_status__' || key === '__dont_treat_as_error__')) return;
            requireRow(name(key));
            plainString(row);
            put(input ? slot.inputs : slot.outputs, key, row.sys_id);
            if (table === actionOutput) outputNames[row.sys_id] = key;
        }
        data.inputs.forEach(function (r) { declare(actionInput, r, true); });
        data.outputs.forEach(function (r) { declare(actionOutput, r, false); });
        data.extInputs.forEach(function (r) { declare(extInput, r, true); });
        data.extOutputs.forEach(function (r) { declare(extOutput, r, false); });
        result.inputs = Object.keys(actionPorts.inputs).sort();
        var assigned = {}, chars = 0;
        data.values.forEach(function (r) {
            if (r.document_key === snapshot) {
                requireRow(r.document === header && has(outputNames, r.variable));
                put(assigned, outputNames[r.variable], r.value);
                return;
            }
            var slot = slots[r.document_key];
            requireRow(r.document === instance && identifier(r.variable));
            // Literal variable values cannot stand in for dynamic step pills.
            if (slot.type === scriptType && r.variable === scriptVar) {
                chars += r.value.length;
                requireRow(r.value.trim() && chars <= 32768);
            } else if (slot.type === scriptType && r.variable === runtimeVar) requireRow(r.value === 'instance');
            else if (slot.type === logType && r.variable === messageVar) {
                requireRow(r.value.trim() && r.value.length <= 256 && !/[{}]|javascript\s*:|fd_script\s*:/i.test(r.value));
            } else requireRow(slot.type === logType && r.variable === levelVar && /^(info|warn|error)$/.test(r.value));
            put(slot.values, r.variable, r.value);
        });
        data.mappings.forEach(function (r) {
            requireRow(name(r.field));
            if (r.id === snapshot) {
                requireRow(r.table === 'var__m_' + actionOutput + '_' + snapshot && has(actionPorts.outputs, r.field));
                put(assigned, r.field, r.value);
                return;
            }
            var slot = slots[r.id];
            if (slot.type === scriptType) {
                requireRow(r.table === 'var__m_' + extInput + '_' + r.id && has(slot.inputs, r.field));
            } else {
                requireRow(r.table === 'var__m_sys_flow_step_definition_input_' + logType && r.field === 'log_message');
            }
            put(slot.values, '$' + r.field, r.value);
        });
        function pill(text) {
            requireRow(typeof text === 'string' && text.length <= 160);
            // All approved ports here are declared strings. An SDK type
            // suffix cannot override the declaration or add a transformation.
            text = text.replace(/\|string\}\}$/, '}}');
            var input = /^\{\{action\.([\w-]+)\}\}$/.exec(text);
            if (input) requireRow(has(actionPorts.inputs, input[1]));
            else {
                var step = /^\{\{step\[([a-f0-9-]{36})\]\.([\w-]+)\}\}$/.exec(text);
                requireRow(step && has(prior, step[1]) && has(prior[step[1]], step[2]));
            }
            return text;
        }
        data.steps.forEach(function (s) {
            var slot = slots[s.sys_id];
            if (slot.type === scriptType) {
                var inputs = {};
                requireRow(has(slot.values, scriptVar) && Object.keys(slot.inputs).length <= 32 &&
                    Object.keys(slot.outputs).length <= 32);
                Object.keys(slot.inputs).sort().forEach(function (key) { inputs[key] = pill(slot.values['$' + key]); });
                result.steps.push({cid: s.cid, kind: 'script', inputs: inputs,
                    script: slot.values[scriptVar], outputs: Object.keys(slot.outputs).sort()});
            } else {
                var literal = has(slot.values, messageVar);
                requireRow(literal !== has(slot.values, '$log_message'));
                result.steps.push({cid: s.cid, kind: 'log',
                    message: literal ? slot.values[messageVar] : pill(slot.values.$log_message)});
            }
            prior[s.cid] = slot.outputs;
        });
        requireRow(Object.keys(actionPorts.outputs).length <= 32);
        Object.keys(actionPorts.outputs).sort().forEach(function (key) { result.outputs[key] = pill(assigned[key]); });
        return result;
    }

    try {
        requireRow(identifier(snapshot) && identifier(parent) && snapshot !== parent && approved &&
            has(approved, 'parent') && approved.parent === parent && has(approved, 'steps') &&
            Array.isArray(approved.steps) && approved.steps.length && approved.steps.length <= 16);
        var pins = [], seen = {};
        for (var i = 0; i < approved.steps.length; i++) {
            var step = approved.steps[i];
            requireRow(identifier(step) && step !== snapshot && step !== parent);
            put(seen, step, true);
            pins.push(step);
        }
        var first = capture(pins), result = normalize(first);
        if (JSON.stringify(first) !== JSON.stringify(capture(pins))) return null;
        return result;
    } catch (ignored) {
        return null;
    }
}
