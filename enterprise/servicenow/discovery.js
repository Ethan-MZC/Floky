// Only a non-interactive, unprivileged publisher may enumerate headers.
// The REST endpoint never creates tokens or schedules analysis.
function seedOwner(id) {
    var key = cacheKey(id);
    if (sysId.test(String(cache.get(manifest.catalog, key)))) return;
    var token = String(gs.generateGUID());
    check(sysId.test(token), 503);
    cache.put(manifest.catalog, key, token);
    ownerRevision(id);
}
function discover() {
    requirePublisher();
    var apps = selectedApps(), headers = {}, count = 0;
    if (!apps.length) return [];
    var row = new GlideRecordSecure('sys_hub_flow');
    check(row.isValid() && row.isValidField('sys_scope'), 422);
    row.addQuery('sys_scope', 'IN', apps.join(','));
    row.setLimit(513);
    row.query();
    while (row.next()) {
        check(++count <= 512 && row.canRead() === true, 422);
        var id = field(row, 'sys_id'), type = field(row, 'type');
        check(sysId.test(id) && apps.indexOf(field(row, 'sys_scope')) >= 0, 403);
        if (type === 'flow' || type === 'subflow') headers[id] = true;
    }
    requirePublisher();
    seedOwner('all');
    return Object.keys(headers);
}
function appHierarchy(flow, actions, resolveInclude) {
    var apps = selectedApps(), root = appRoot(flow, apps), links = [], stamps = {};
    var start = appStart(flow, root, apps), retry = false;
    function resolve(id) {
        if (own(stamps, id)) return true;
        if (links.length >= 12 || !sysId.test(id)) return false;
        var child = appHeader(id, apps, false), parent = '';
        if (!child) {
            child = appHeader(id, apps, true);
            if (!child || !sysId.test(child.parent)) return false;
            parent = child.parent;
            var header = appRoot(parent, apps);
            if (!header.active || header.app !== child.app || header.type !== 'subflow') return false;
        }
        if (child.type !== 'subflow') return false;
        seedOwner(id);
        if (parent) seedOwner(parent);
        var link = [id, parent];
        stamps[id] = appChild(link, apps, true);
        links.push(link);
        return true;
    }
    function allow(id) {
        var found = false;
        try { found = resolve(id); return found; }
        finally { if (!found) retry = true; }
    }
    var data = hierarchy(flow, actions, allow, root.type === 'subflow', resolveInclude);
    return {data: data, links: links, retry: retry, stamps: [start].concat(links.map(function (link) {
        return stamps[link[0]];
    })).join('|')};
}
