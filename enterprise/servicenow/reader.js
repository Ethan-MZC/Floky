function dynamic(value) {
    if (value == null) return false;
    if (typeof value !== 'string') return typeof value === 'object';
    return value.length > 65536 ||
        /javascript\s*:|fd_script\s*:|\bfd_data\.|\bfunction\s*\(|["']?scriptActive["']?\s*:\s*["']?true|\$\{/i.test(value);
}

function readTrigger(inputs) {
    var result = {table: null, opaque: !inputs}, count = 0;
    for (var i = 0; inputs && i < inputs.length; i++) {
        var item = inputs[i], parameter = item.parameter || {}, key = item.name || parameter.name;
        var uncertain = !key || (parameter.name && key !== parameter.name) ||
            /script/i.test(parameter.type || '') || /script/i.test(item.type || '') ||
            item.transform || item.variable || (item.children && item.children.length) ||
            (item.scriptActive != null && item.scriptActive !== false && item.scriptActive !== 'false') ||
            !Object.prototype.hasOwnProperty.call(item, 'value') || dynamic(item.value) ||
            (typeof item.value === 'string' && /\{\{|\}\}/.test(item.value));
        if (uncertain) result.opaque = true;
        if (key !== 'table' && key !== 'table_name') continue;
        if (++count === 1 && !uncertain && typeof item.value === 'string' &&
            /^[a-z][a-z0-9_]{0,79}$/.test(item.value)) result.table = item.value;
        else result.table = null;
    }
    return result;
}

// Some V2 actions have only a published snapshot reference. Never infer
// identity from names, or override an explicit snapshot policy mapping.
function resolveSnapshots(steps, actions) {
    var pending = {};
    steps.forEach(function (step) {
        var key = step.snapshot;
        if (step.type !== 'action' || step.definition || !key) return;
        if (Object.prototype.hasOwnProperty.call(actions, key)) {
            step.definition = key;
            return;
        }
        if (!pending[key]) pending[key] = [];
        pending[key].push(step);
    });
    var ids = Object.keys(pending);
    for (var i = 0; i < ids.length; i += 50) {
        var batch = ids.slice(i, i + 50), parents = {};
        try {
            var row = new GlideRecordSecure('sys_hub_action_type_snapshot');
            if (!row.isValid() || !row.isValidField('sys_id') || !row.isValidField('parent_action')) return;
            row.addQuery('sys_id', 'IN', batch.join(','));
            row.setLimit(batch.length + 1);
            row.query();
            while (row.next()) {
                if (row.canRead() !== true) continue;
                var id = optionalField(row, 'sys_id');
                if (batch.indexOf(id) < 0) continue;
                var parent = optionalField(row, 'parent_action');
                parents[id] = !Object.prototype.hasOwnProperty.call(parents, id) && sysId.test(parent) ? parent : '';
            }
        } catch (ignored) {
            continue;
        }
        batch.forEach(function (key) {
            if (!parents[key]) return;
            pending[key].forEach(function (step) { step.definition = parents[key]; });
        });
    }
}

// A transform token is local to its owning definition. Only inspect direct
// stored input values, never display labels, scripts or a serialized step.
function pillIds(steps, budget) {
    var ids = [], seen = {};
    var token = /\{\{fd_transform:([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\}\}/g;
    steps.forEach(function (step) {
        if (!budget.pills || !step.inputs) return;
        var values = step.inputs;
        if (step.logic) {
            values = values.concat(step.logic.variables || [], step.logic.outputsToAssign || []);
            if (!step.opaque && step.logic.condition) values = values.concat([{value: step.logic.condition}]);
        }
        values.forEach(function (item) {
            if (!item || typeof item.value !== 'string' || item.transform || item.variable ||
                item.children && item.children.length || dynamic(item.value) ||
                /script/i.test(item.type || '') || /script/i.test(item.parameter && item.parameter.type || '') ||
                item.scriptActive != null && item.scriptActive !== false && item.scriptActive !== 'false') return;
            var m;
            token.lastIndex = 0;
            while (budget.pills && (m = token.exec(item.value))) {
                if (seen[m[1]]) continue;
                seen[m[1]] = true;
                ids.push(m[1]);
                budget.pills--;
            }
        });
    });
    return ids;
}

function readPills(flow, ids) {
    var result = {};
    var direct = /^\{\{(?:Created or Updated_1|[\w-]{1,128})\.([\w-]{1,80}(?:\.[\w-]{1,80}){0,12})\}\}$/;
    for (var i = 0; i < ids.length; i += 32) {
        var batch = ids.slice(i, i + 32), found = {}, count = 0;
        try {
            var row = new GlideRecordSecure('sys_hub_pill_compound');
            if (!row.isValid() || !row.isValidField('attached_to') || !row.isValidField('ui_id')) break;
            row.addQuery('attached_to', flow);
            row.addQuery('ui_id', 'IN', batch.join(','));
            row.setLimit(2 * batch.length + 1);
            row.query();
            while (row.next()) {
                if (++count > 2 * batch.length || row.canRead() !== true ||
                    optionalField(row, 'attached_to') !== flow) throw Error('unavailable');
                var id = optionalField(row, 'ui_id');
                if (batch.indexOf(id) < 0) throw Error('unavailable');
                var repeated = Object.prototype.hasOwnProperty.call(found, id);
                found[id] = null;
                if (repeated || optionalField(row, 'transform_compositions') !== '[]' ||
                    optionalField(row, 'extra_info') !== '' || optionalField(row, 'source_ui_id') !== '' ||
                    optionalField(row, 'transform_definition_id') !== '') continue;
                var text = optionalField(row, 'prescription');
                var pill = text && text.length <= 373 && direct.exec(text);
                if (!pill || pill[1].length > 240) continue;
                var record = row.isValidField('sys_id') ? optionalField(row, 'sys_id') : '';
                var mod = row.isValidField('sys_mod_count') ? optionalField(row, 'sys_mod_count') : '';
                if (record !== null && mod !== null) found[id] = {text: text, record: record, mod: mod};
            }
            batch.forEach(function (key) { if (found[key]) result[key] = found[key]; });
        } catch (ignored) {
            // A failed batch does not remove evidence for other inputs.
        }
    }
    return result;
}

// An output declaration can support a control dependency. It says nothing
// about the Action's implementation, value, classification or side effects.
function outputTargets(steps, actions, budget) {
    var targets = {}, own = Object.prototype.hasOwnProperty;
    steps.forEach(function (step) {
        var key = step.snapshot;
        if (step.type !== 'action' || !key || !step.definition || key === step.definition ||
                own.call(actions, key) || own.call(actions, step.definition) || own.call(budget.inventory, key)) return;
        if (own.call(budget.outputs, key)) {
            if (budget.outputs[key] !== step.definition) return;
        } else if (!budget.applicationOutputs || budget.applicationOutputs.indexOf(key) >= 0) return;
        if (!targets[key]) {
            if (!budget.models) return;
            budget.models--;
            targets[key] = [];
        }
        targets[key].push(step);
    });
    return targets;
}

// Only consider snapshots already referenced by authorized steps. Explicit
// pins are independent of the app selector, and never fall back on mismatch.
function outputOwners(targets, budget) {
    var accepted = {}, ids = [], apps, prior = status;
    Object.keys(targets).forEach(function (key) {
        if (budget.outputs[key]) accepted[key] = {parent: budget.outputs[key], stamp: 'fixed'};
        else ids.push(key);
    });
    if (!ids.length) return accepted;
    try { apps = selectedApps(); }
    catch (invalid) { status = prior; return accepted; }
    if (!apps.length) return accepted;
    for (var i = 0; i < ids.length; i += 16) {
        var batch = ids.slice(i, i + 16), found = {}, count = 0;
        try {
            var row = new GlideRecordSecure('sys_hub_action_type_snapshot');
            if (!row.isValid() || !row.isValidField('sys_id')) break;
            row.addQuery('sys_id', 'IN', batch.join(','));
            row.setLimit(batch.length + 1);
            row.query();
            while (row.next()) {
                if (++count > batch.length || row.canRead() !== true) throw Error('unavailable');
                var id = optionalField(row, 'sys_id');
                if (batch.indexOf(id) < 0 || Object.prototype.hasOwnProperty.call(found, id)) throw Error('unavailable');
                var parent = optionalField(row, 'parent_action'), app = optionalField(row, 'sys_scope');
                var mod = optionalField(row, 'sys_mod_count');
                found[id] = null;
                if (apps.indexOf(app) < 0 || !sysId.test(parent) || !/^\d{1,16}$/.test(mod)) continue;
                if (targets[id].some(function (step) { return step.definition === parent; }))
                    found[id] = {parent: parent, stamp: [app, parent, mod].join(':')};
            }
            batch.forEach(function (key) { if (found[key]) accepted[key] = found[key]; });
        } catch (ignored) {}
    }
    return accepted;
}

function readDeclarations(ids) {
    var result = {};
    for (var i = 0; i < ids.length; i += 16) {
        var batch = ids.slice(i, i + 16), byModel = {}, seen = {}, count = 0;
        var limit = 32 * batch.length;
        try {
            var row = new GlideRecordSecure('sys_hub_action_output');
            if (!row.isValid() || !row.isValidField('model')) break;
            row.addQuery('model', 'IN', batch.join(','));
            row.setLimit(limit + 1);
            row.query();
            while (row.next()) {
                if (++count > limit || row.canRead() !== true) throw Error('unavailable');
                var model = optionalField(row, 'model'), id = optionalField(row, 'sys_id');
                if (batch.indexOf(model) < 0 || !sysId.test(id) || seen[id]) throw Error('unavailable');
                seen[id] = true;
                var mod = optionalField(row, 'sys_mod_count'), active = optionalField(row, 'active');
                var name = optionalField(row, 'element'), type = optionalField(row, 'internal_type');
                if (!/^\d{1,16}$/.test(mod) || ['0','1','true','false'].indexOf(active) < 0 ||
                        !name || !/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/.test(name) ||
                        !type || type.length > 80) throw Error('unavailable');
                if (!byModel[model]) byModel[model] = [];
                byModel[model].push([id, mod, active, name, type]);
            }
            batch.forEach(function (key) {
                var rows = byModel[key], names = {}, ports = {};
                if (!rows || rows.length > 32) return;
                rows.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
                for (var j = 0; j < rows.length; j++) {
                    var r = rows[j], port = '$' + r[3];
                    if (r[2] !== '1' && r[2] !== 'true') continue;
                    if (names[port]) return;
                    names[port] = true;
                    if (['boolean','string','integer','choice'].indexOf(r[4]) >= 0) ports[port] = r[4];
                }
                if (Object.keys(ports).length) result[key] = {ports: ports, stamp: JSON.stringify(rows)};
            });
        } catch (ignored) {
            // Losing access cannot make an Action or any consumer look safe.
        }
    }
    return result;
}

function readFlow(flow, actions, budget, child) {
    var trigger = {table: null}, steps = [], stamps = {};
    var classes = {
        sys_hub_action_instance_v2: 'action',
        sys_hub_flow_logic_instance_v2: 'logic',
        sys_hub_sub_flow_instance_v2: 'subflow'
    };
    var expected = {}, seen = {}, tables = {};
    var triggers = each('sys_hub_trigger_instance_v2', flow, child ? 0 : 1, function (row) {
        trigger = readTrigger(readFlokyInputs(field(row, 'trigger_inputs'), budget));
    });
    check(triggers === (child ? 0 : 1), 403);
    var count = each('sys_hub_flow_component', flow, budget.steps, function (row) {
        var type = field(row, 'sys_class_name'), id = field(row, 'sys_id'), ui = field(row, 'ui_id');
        check(Object.prototype.hasOwnProperty.call(classes, type) && sysId.test(id) &&
            componentId.test(ui) && ['trigger','Created_1','Updated_1','inputs','subflow_inputs','subflow'].indexOf(ui) < 0 &&
            !seen[':' + ui] && !expected[id], 422);
        seen[':' + ui] = true;
        expected[id] = {type: type, ui: ui};
        tables[type] = true;
    });
    // An empty secure result cannot distinguish an empty flow from hidden rows.
    check(count > 0, 403);
    function marker(row, type) {
        var mod = optionalField(row, 'sys_mod_count');
        if (!mod || !/^\d+$/.test(mod)) return null;
        return JSON.stringify([type, field(row, 'ui_id'), field(row, 'order'), field(row, 'parent_ui_id'),
            mod, type === 'subflow' ? optionalField(row, 'subflow') : '']);
    }
    Object.keys(tables).forEach(function (table) {
        var type = classes[table];
        each(table, flow, count, function (row) {
            var id = field(row, 'sys_id'), ui = field(row, 'ui_id'), entry = expected[id];
            check(entry && entry.type === table && entry.ui === ui, 409);
            delete expected[id];
            var order = field(row, 'order'), parent = field(row, 'parent_ui_id');
            check(/^[1-9]\d{0,5}$/.test(order) && (!parent || componentId.test(parent)), 422);
            var snapshot = type === 'action' ? field(row, 'action_type') : '';
            var definition = type === 'action' ? field(row, 'action_type_parent') :
                type === 'logic' ? field(row, 'logic_definition') : '';
            check((!snapshot || sysId.test(snapshot)) && (!definition || sysId.test(definition)), 422);
            // A missing V2 column can be backed by a nested input. Never use
            // this fallback to bypass an existing column's field ACL.
            var logic = type === 'logic' ? {missing: row.isValidField('condition') === false} : null;
            var condition = logic && !logic.missing ? optionalField(row, 'condition') : '';
            if (logic) logic.condition = condition;
            var call = type === 'subflow', target = call ? optionalField(row, 'subflow') : '';
            if (child || call) {
                stamps[id] = marker(row, type);
                if (child) check(stamps[id], 403);
                if (!stamps[id] || !sysId.test(target)) target = '';
            }
            var extra = type === 'action' && budget.inventory[snapshot] ? {} : null;
            var inputs = readFlokyInputs(call ? optionalField(row, 'subflow_inputs') :
                field(row, 'values'), budget, logic || extra);
            steps.push({id: ui, order: Number(order), parent: parent, type: type,
                definition: definition, snapshot: snapshot, opaque: condition === null || dynamic(condition) ||
                    !!(extra && (extra.unsupported || extra.variables || extra.outputsToAssign)),
                target: target, logic: logic, inputs: inputs});
        });
    });
    check(steps.length === count, 403);
    steps.sort(function (a, b) { return a.order - b.order; });
    var prior = {};
    for (var i = 0; i < steps.length; i++) {
        check(!i || steps[i - 1].order !== steps[i].order, 422);
        check(!steps[i].parent || prior[':' + steps[i].parent], 422);
        prior[':' + steps[i].id] = true;
    }
    resolveSnapshots(steps, actions);
    // A snapshot is eligible only after its normal Flow and step ACLs pass.
    // One invocation may use the same snapshot many times. Reuse its symbolic
    // summary, never the argument bindings or source code of another invocation.
    steps.forEach(function (step) {
        if (step.type !== 'action' || !step.snapshot) return;
        var key = step.snapshot, pin = budget.inventory[key], own = Object.prototype.hasOwnProperty;
        if (!pin || pin.parent !== step.definition || (pin.roots && pin.roots.indexOf(budget.root) < 0) ||
                own.call(actions, key) || own.call(actions, step.definition)) return;
        if (!own.call(budget.custom, key)) {
            var definition = readFlokyAction(key, step.definition, pin);
            budget.custom[key] = definition ? (analyzeFlokyAction(definition, budget.resolveInclude) || {opaque: true}) : null;
        }
        if (budget.custom[key]) step.custom = budget.custom[key];
    });
    budget.steps -= count;
    var data = {flow: flow, trigger: trigger, steps: steps};
    var ids = pillIds(steps, budget), before = readPills(flow, ids);
    var targets = outputTargets(steps, actions, budget), owners = outputOwners(targets, budget);
    var models = Object.keys(owners);
    var declarations = readDeclarations(models);
    return {data: data, verify: function () {
        var matched = 0;
        Object.keys(tables).forEach(function (table) {
            var type = classes[table];
            if (!child && type !== 'subflow') return;
            each(table, flow, count, function (row) {
                var id = field(row, 'sys_id');
                check(Object.prototype.hasOwnProperty.call(stamps, id) && stamps[id] === marker(row, type), 409);
                delete stamps[id];
                matched++;
            });
        });
        check(!Object.keys(stamps).length && (!child || matched === count), 409);
        if (models.length) {
            var currentOwners = outputOwners(targets, budget);
            var stable = models.filter(function (key) {
                return currentOwners[key] && owners[key].stamp === currentOwners[key].stamp;
            });
            var confirmed = readDeclarations(stable);
            stable.forEach(function (key) {
                var a = declarations[key], b = confirmed[key];
                if (!a || !b || a.stamp !== b.stamp) return;
                targets[key].forEach(function (step) {
                    if (step.definition === owners[key].parent) step.declared = a.ports;
                });
            });
        }
        if (ids.length) {
            var after = readPills(flow, Object.keys(before));
            data.pills = [];
            ids.forEach(function (id) {
                var a = before[id], b = after[id];
                if (a && b && a.record === b.record && a.mod === b.mod && a.text === b.text)
                    data.pills.push({id: id, prescription: a.text});
            });
        }
    }};
}

function hierarchy(flow, actions, allowChild, rootIsSubflow, resolveInclude) {
    // An explicit publication filter can only narrow the reader's ACL checks.
    var restricted = arguments.length > 2;
    function allowed(id) {
        return !restricted || (typeof allowChild === 'function' && allowChild(id) === true);
    }
    var budget = {left: 1048576, steps: 499, calls: 12, pills: 128, root: flow,
        outputs: /* OUTPUT_INVENTORY */ {}, applicationOutputs: /* APPLICATION_OUTPUTS */ null, models: 64,
        inventory: /* ACTION_INVENTORY */ {}, custom: {}, resolveInclude:resolveInclude}, checks = [];
    // A missing trigger alone cannot prove this is a Subflow. Check the
    // readable header and revision, then apply the same component checks
    // as for a nested call. Never substitute a published snapshot here.
    var standalone = rootIsSubflow === true;
    var revision = standalone && version(flow, 'parent');
    var root = readFlow(flow, actions, budget, standalone);
    if (standalone) root.data.rootIsSubflow = true;
    function visit(data, path) {
        if (path.length > 3) return;
        data.steps.forEach(function (step) {
            var id = step.target;
            if (!id || path.indexOf(id) >= 0 || !budget.calls || !budget.steps) return;
            var prior = status;
            try {
                if (!allowed(id)) return;
                budget.calls--;
                var stamp = version(id, 'child'), child = readFlow(id, actions, budget, true);
                visit(child.data, path.concat(id));
                step.child = child.data;
                checks.push(function () {
                    try {
                        check(allowed(id), 403);
                        child.verify();
                        check(version(id, 'child') === stamp, 409);
                    } catch (ignored) {
                        delete step.child;
                        status = prior;
                    }
                });
            } catch (ignored) {
                // An inaccessible, unsupported or truncated call stays unknown.
                status = prior;
            }
        });
    }
    visit(root.data, [flow]);
    checks.forEach(function (verify) { verify(); });
    root.verify();
    if (standalone) check(version(flow, 'parent') === revision, 409);
    return root.data;
}
