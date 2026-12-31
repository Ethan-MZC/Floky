function field(row, key) {
    check(row.isValidField(key), 422);
    var element = row.getElement(key);
    // ServiceNow can coerce a readable GlideElement with an empty value to false.
    check(element !== null && element !== undefined && element.canRead() === true, 403);
    var value = row.getValue(key);
    return value == null ? '' : String(value);
}

// Optional evidence must not weaken a required read or disclose a hidden
// field. Distinguish an unreadable field (null) from a readable empty value.
function optionalField(row, key) {
    try {
        if (!row.isValidField(key)) return null;
        var element = row.getElement(key);
        if (element === null || element === undefined || element.canRead() !== true) return null;
        var value = row.getValue(key);
        return value == null ? '' : String(value);
    } catch (ignored) {
        return null;
    }
}

// Every table name and query field is fixed by the reader. Neither the
// policy nor a trigger's configured table can select a table to read.
function each(table, flow, limit, visit) {
    var row = new GlideRecordSecure(table);
    var by = table === 'sys_hub_flow' || table === 'sys_hub_flow_snapshot' ? 'sys_id' : 'flow';
    check(row.isValid() && row.isValidField(by), 422);
    row.addQuery(by, flow);
    row.setLimit(limit + 1);
    row.query();
    var count = 0;
    while (row.next()) {
        check(++count <= limit, 422);
        check(row.canRead() === true && field(row, by) === flow, 403);
        visit(row);
    }
    return count;
}

function version(flow, kind) {
    var stamp;
    function read(row) {
        if (kind) check(field(row, 'type') === 'subflow', 422);
        var counter = field(row, 'sys_mod_count');
        check(/^\d+$/.test(counter), 403);
        return counter;
    }
    var found = each('sys_hub_flow', flow, 1, function (row) { stamp = read(row); });
    // A published call can refer to a snapshot. Check its parent ACL too,
    // but never substitute the parent's current actions for the saved ones.
    if (!found && kind === 'child') {
        found = each('sys_hub_flow_snapshot', flow, 1, function (row) {
            var parent = field(row, 'parent_flow');
            check(sysId.test(parent) && parent !== flow, 422);
            stamp = read(row) + ':' + parent + ':' + version(parent, 'parent');
        });
    }
    check(found === 1, 403);
    return stamp;
}
