// Run as the dedicated publisher in the customer's application scope. No HTTP entry point.
(function publishFloky() {
    var JSON = global.JSON, scope = 'x_floky', manifest = /* MANIFEST */ null;
    var publisher = /* PUBLISHER */ null;
    var includes = /* SCRIPT_INCLUDES */ [];
    var cache = sn_scoped_cache.ScopedCacheManager;
    var sysId = /^[a-f0-9]{32}$/, componentId = /^[\w-]{1,128}$/, status;
    /* INSERT publication.js */
    /* INSERT version.js */
    /* INSERT applications.js */
    /* INSERT discovery.js */
    /* INSERT inputs.js */
    /* INSERT reader.js */
    /* INSERT analyzer.js */
    /* INSERT projection.js */

    function requirePublisher() {
        check(gs.getUserID() === publisher && gs.getSession().isInteractive() === false, 403);
        var roles = gs.getUser().getRoles();
        check(Array.isArray(roles) || typeof roles === 'string', 403);
        var list = typeof roles === 'string' ? roles.split(',') : roles;
        for (var i = 0; i < list.length; i++) {
            var role = list[i];
            check(typeof role === 'string' && /^[\w.-]+$/.test(role.trim()) &&
                !/^(admin|security_admin|flow_admin)$/i.test(role.trim()), 403);
        }
    }

    // Consume the queue marker *before* reading any token. Later changes can
    // now request another run. A queued run can also repair missed header or
    // policy changes without traversing an unaffected Flow's components.
    var delivered = false;
    if (manifest.events) {
        try {
            requirePublisher();
            var queue = 'v3.' + manifest.generation + '.queued';
            if (cache.get(manifest.catalog, queue) != null) {
                delivered = true;
                cache.flushScopedCache(manifest.catalog, queue);
            }
        } catch (unavailable) {}
    }
    function reusable(flow, raw) {
        if (!raw || raw.length > 524288) return false;
        var record;
        try { record = JSON.parse(raw); } catch (ignored) { return false; }
        if (!record || !fresh(record.at) || typeof record.stamps !== 'string' ||
            !validFlokyProjection(record.result, flow) || record.result.role !== 'reviewer') return false;
        if (manifest.applications) {
            try {
                return !record.retry && record.stamps === appVector(flow, record.links, true) &&
                    matchesPolicy(record.result, JSON.parse(policyText()));
            } catch (changed) { return false; }
        }
        return !delivered || (record.stamps === versionVector(flow, true) &&
            matchesPolicy(record.result, JSON.parse(policyText())));
    }
    // Server-side installation diagnostics only. A blank reference may be
    // missing in the definition or hidden by ACLs. Never infer which, and
    // never send identifiers or these counts through the reader endpoint.
    function coverage(data) {
        var totals = {missingAction: 0, missingLogic: 0, declared: 0};
        function count(doc) {
            doc.steps.forEach(function (step) {
                if (step.type === 'action' && (!step.snapshot || !step.definition)) totals.missingAction++;
                if (step.type === 'logic' && !step.definition) totals.missingLogic++;
                if (step.declared) totals.declared++;
                if (step.child) count(step.child);
            });
        }
        count(data);
        return totals;
    }
    var roots;
    try { roots = manifest.applications ? discover() : Object.keys(manifest.roots); }
    catch (denied) { gs.warn('Floky discovery unavailable'); return; }
    roots.forEach(function (flow) {
        var key, previous;
        status = 503;
        try {
            requirePublisher();
            if (manifest.applications) seedOwner(flow);
            key = resultKey(flow);
            if (manifest.events) {
                if (!key) return;
                previous = String(cache.get(manifest.catalog, key));
                if (reusable(flow, previous)) return;
            }
            var at = nowMillis(), before = manifest.applications ? '' : versionVector(flow, true);
            var raw = policyText(), policy = JSON.parse(raw);
            var resolveInclude;
            if (includes.length) {
                var allowed = selectedApps(), owner = appRoot(flow, allowed).app;
                resolveInclude = function (api) {
                    for (var i=0; i<includes.length; i++) {
                        var pin=includes[i];
                        if (pin.app===owner && api===pin.api)
                            return {name:api.split('.').pop(), script:pin.script};
                    }
                    return null;
                };
            }
            var scan = manifest.applications && appHierarchy(flow, policy.actions, resolveInclude);
            if (scan) before = scan.stamps;
            var data = scan ? scan.data : hierarchy(flow, policy.actions, function (id) {
                return manifest.roots[flow].indexOf(id) >= 0;
            });
            var collector = manifest.fieldDiscovery && collectFlokyFields(flow,policy);
            var result = analyzeFlokySecurity(data, policy, 'reviewer', true, collector && collector.add, resolveInclude);
            check(validFlokyProjection(result, flow) && result.role === 'reviewer', 503);
            var record = {at: at, stamps: before, result: result};
            if (collector) record.discovery = collector.finish();
            if (manifest.fieldWrites) {
                record.editToken = String(gs.generateGUID());
                check(sysId.test(record.editToken),503);
            }
            if (scan) {
                record.links = scan.links;
                record.coverage = coverage(data);
            }
            if (scan && scan.retry) record.retry = true;
            var snapshot = JSON.stringify(record);
            check(snapshot.length <= 524288, 422);
            // Retry a transient write once without repeating analysis. Recheck
            // identity, stamps, policy and ownership before every attempt.
            for (var attempt = 0; attempt < (manifest.events ? 2 : 1); attempt++) {
                check(fresh(at) && policyText() === raw &&
                    (scan ? appVector(flow, scan.links, true) : versionVector(flow, true)) === before &&
                    resultKey(flow) === key, 409);
                requirePublisher();
                if (manifest.events && String(cache.get(manifest.catalog, key)) !== previous) return;
                try {
                    cache.put(manifest.catalog, key, snapshot);
                    var stored = String(cache.get(manifest.catalog, key));
                    if (manifest.events && resultKey(flow) !== key) {
                        if (stored === snapshot) cache.flushScopedCache(manifest.catalog, key);
                        return;
                    }
                    if (stored === snapshot) return;
                } catch (ignored) {}
            }
            check(false, 503);
        } catch (ignored) {
            // Never log a response, identifier, exception, script, or policy fragment.
            // An older worker must never remove a concurrent publication.
            if (!manifest.events) {
                try { cache.flushScopedCache(manifest.catalog, cacheKey(flow)); } catch (unavailable) {}
            }
            gs.warn('Floky publication unavailable (' + status + ')');
        }
    });
})();
