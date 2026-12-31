// Server-only Script Include. The caller supplies owner IDs, never a job or a query.
function FlokySecurityChange(currentKey, previousKey) {
    var routes = /* ROUTES */ null;
    var cache = sn_scoped_cache.ScopedCacheManager, targets = {};
    var id = /^[0-9a-f]{32}$/;
    [currentKey, previousKey].forEach(function (source) {
        if (routes.applications) {
            if (typeof source !== 'string') return;
            if (routes.shared.indexOf(source) >= 0) targets.all = true;
            else if (id.test(source)) targets[source] = true;
            return;
        }
        if (typeof source !== 'string' || !Object.prototype.hasOwnProperty.call(routes.index, source)) return;
        routes.index[source].forEach(function (flow) { targets[flow] = true; });
    });
    if (!Object.keys(targets).length) return;
    // Invalidate destinations independently before enqueueing. Leave failures
    // pending for a later delivery. Never log an identifier or exception text.
    var pending = false;
    // On a genuine change only, also check the bounded set of approved pointers.
    // An evicted pointer has no trustworthy previous result. Request a fresh
    // publication without touching healthy peers or inspecting their definitions.
    (routes.applications ? Object.keys(targets) : routes.roots).forEach(function (flow) {
        var key = 'v3.' + routes.generation + '.' + flow;
        var changed = targets[flow] === true;
        try {
            var entry = cache.get(routes.catalog, key);
            var old = String(entry);
            if (!changed && id.test(old)) return;
            var token = String(gs.generateGUID());
            if (!id.test(token) || token === old) throw Error('change');
            if (!changed && String(cache.get(routes.catalog, key)) !== old) return;
            cache.put(routes.catalog, key, token);
            var stored = String(cache.get(routes.catalog, key));
            if (stored === old || !id.test(stored)) throw Error('write');
            if (stored !== token) return;
            pending = true;
            if (id.test(old)) {
                try { cache.flushScopedCache(routes.catalog, key + '.' + old); } catch (ignored) {}
            }
        } catch (ignored) {
            // Do not clear a different event's token during best-effort recovery.
            if (changed) {
                try {
                    var active = cache.get(routes.catalog, key);
                    if (old === undefined || String(active) === old) cache.flushScopedCache(routes.catalog, key);
                } catch (unavailable) {}
            }
            gs.warn('Floky change invalidation unavailable');
        }
    });
    if (!pending) return;
    // One on-demand job drains all approved roots. Always rotate dirty tokens
    // above, including during a burst. Suppress only the redundant wake-up.
    // The marker is an optimization, never authority to read a result.
    var queue = 'v3.' + routes.generation + '.queued', receipt;
    try {
        var waiting = String(cache.get(routes.catalog, queue));
        var age = Date.now() - Number(waiting.split(':')[0]);
        if (/^\d{13}:[a-f0-9]{32}$/.test(waiting) && age >= 0 && age < 15000) return;
    } catch (ignored) {}
    try {
        // This one application-owned configuration record is fixed at build time.
        // The publisher uses GlideRecordSecure for all source reads.
        var job = new GlideRecord('sysauto_script');
        if (!job.get(routes.eventJob) || job.getValue('active') !== '1' ||
            job.getValue('run_type') !== 'on_demand' || job.getValue('run_as') !== routes.publisher ||
            job.getValue('sys_scope') !== routes.eventScope ||
            job.getValue('script') !== 'FlokyQAPublishResults();') throw Error('job');
        // Set before executeNow: a very fast worker may already have drained
        // the marker by the time executeNow returns. Never restore it then.
        try {
            var nonce = String(gs.generateGUID());
            if (id.test(nonce)) {
                receipt = Date.now() + ':' + nonce;
                cache.put(routes.catalog, queue, receipt);
            }
        } catch (ignored) {}
        if (!gs.executeNow(job)) throw Error('schedule');
    } catch (ignored) {
        try {
            if (receipt && String(cache.get(routes.catalog, queue)) === receipt)
                cache.flushScopedCache(routes.catalog, queue);
        } catch (unavailable) {}
        gs.warn('Floky change dispatch unavailable');
    }
}
