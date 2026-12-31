// Installed application IDs are an upper bound. The customer administrator
// can narrow that set without deploying scripts or changing reader roles.
function selectedApps() {
    var allowed = manifest.applications, selected;
    var raw = String(gs.getProperty(scope + '.security.applications',
        manifest.requireSelection ? '[]' : JSON.stringify(allowed)));
    check(raw.length <= 2048, 403);
    try { selected = JSON.parse(raw); } catch (invalid) { check(false, 403); }
    check(Array.isArray(selected) && selected.length <= allowed.length, 403);
    selected.forEach(function (id, i) {
        check(typeof id === 'string' && allowed.indexOf(id) >= 0 && selected.indexOf(id) === i, 403);
    });
    return selected.sort();
}

// One revision per owner, not per root-to-child path. Changing a Subflow
// invalidates all callers, including when only a component changed.
function ownerRevision(id) {
    var value = String(cache.get(manifest.catalog, cacheKey(id)));
    check(sysId.test(value), 409);
    return value;
}
function appHeader(id, apps, snapshot) {
    var meta;
    check(sysId.test(id) && apps.length, 403);
    each(snapshot ? 'sys_hub_flow_snapshot' : 'sys_hub_flow', id, 1, function (row) {
        var app = field(row, 'sys_scope'), type = field(row, 'type'), mod = field(row, 'sys_mod_count');
        check(apps.indexOf(app) >= 0 && (type === 'flow' || type === 'subflow') && /^\d+$/.test(mod), 403);
        meta = {app: app, type: type, mod: mod, active: !snapshot && type === 'subflow' && field(row, 'active') === '1',
            parent: snapshot ? field(row, 'parent_flow') : ''};
    });
    return meta;
}
function appRoot(flow, apps) {
    var root = appHeader(flow, apps, false);
    check(root, 403);
    return root;
}
function appStart(flow, root, apps) {
    return [apps.join(','), ownerRevision('all'), flow, root.app, root.type, root.mod, ownerRevision(flow)].join(':');
}
// A snapshot is stamped with its readable, active parent's revision. As
// in fixed-ID mode, only the publisher opens the immutable snapshot itself.
function appChild(link, apps, publishing) {
    check(Array.isArray(link) && link.length === 2 && typeof link[0] === 'string' &&
        sysId.test(link[0]) && typeof link[1] === 'string' && (!link[1] || sysId.test(link[1])), 409);
    var id = link[0], parent = link[1], meta = appRoot(parent || id, apps);
    check(meta.type === 'subflow' && (!parent || (parent !== id && meta.active)), 403);
    if (parent && publishing) {
        var snap = appHeader(id, apps, true);
        check(snap && snap.type === 'subflow' && snap.parent === parent && snap.app === meta.app, 403);
    }
    return [id, parent, meta.app, meta.mod, ownerRevision(id), parent && ownerRevision(parent)].join(':');
}
function appVector(flow, links, publishing) {
    check(Array.isArray(links) && links.length <= 12, 409);
    var apps = selectedApps(), start = appStart(flow, appRoot(flow, apps), apps);
    return [start].concat(links.map(function (link) {
        return appChild(link, apps, publishing);
    })).join('|');
}
