// Scripted REST GET /security/{flow}. No component reads or scheduling on this path.
(function getFlokyResult(request, response) {
    var JSON = global.JSON, scope = 'x_floky', manifest = /* MANIFEST */ null;
    var userRole = scope + '.security_user', reviewRole = scope + '.security_reviewer';
    var sysId = /^[a-f0-9]{32}$/, body = '{}', status = 503;
    /* INSERT publication.js */
    /* INSERT identity.js */
    /* INSERT version.js */
    /* INSERT applications.js */
    /* INSERT projection.js */

    try {
        var flow = String(request.pathParams.flow);
        check(sysId.test(flow), 400);
        var actor = identity(), stamps;
        if (manifest.applications) appRoot(flow, selectedApps());
        else stamps = versionVector(flow);
        var cache = sn_scoped_cache.ScopedCacheManager, key = resultKey(flow);
        check(key, 409);
        var raw = cache.get(manifest.catalog, key);
        check(raw != null && String(raw).length > 0, 409);
        raw = String(raw);
        check(raw.length <= 524288, 503);
        var record = JSON.parse(raw), result = record.result;
        if (manifest.applications) stamps = appVector(flow, record.links, false);
        check(fresh(record.at) && stamps === record.stamps, 409);
        check(validFlokyProjection(result, flow) && result.role === 'reviewer', 503);
        // Every policy change must advance its revision, including mapping changes.
        var policy = policyText(), live = JSON.parse(policy);
        check(matchesPolicy(result, live), 409);
        if (actor.role === 'user') {
            result.role = 'user';
            result.rules = [];
        }
        check(validFlokyProjection(result, flow) && result.role === actor.role, 503);
        // Preserve the exact v1 shape for older readers. This header only
        // selects a display format after role and projection validation.
        if (!request.getHeader || String(request.getHeader('X-Floky-Bindings')) !== '1') {
            result.findings.forEach(function (f) { delete f.bindings; });
        }
        var designer = mayClassify(actor);
        if (designer) {
            check(validFlokyDiscovery(record.discovery,result.steps.length,live,flow),503);
            result.discovery = record.discovery;
            if (manifest.fieldWrites && !record.retry && live.revision < 2147483647) {
                check(typeof record.editToken === 'string' && sysId.test(record.editToken),503);
                result.editToken = record.editToken;
            }
        }
        var candidate = JSON.stringify({result: result});
        check(candidate.length <= 524288, 422);
        check((manifest.applications ? appVector(flow, record.links, false) : versionVector(flow)) === stamps && policyText() === policy &&
            String(cache.get(manifest.catalog, key)) === raw && fresh(record.at) &&
            resultKey(flow) === key, 409);
        var finalActor = identity();
        check(finalActor.id === actor.id && finalActor.role === actor.role &&
            (!designer || mayClassify(finalActor)), 403);
        status = 200;
        body = candidate;
    } catch (ignored) {}
    response.setStatus(status);
    response.setContentType('application/json');
    response.setHeader('Cache-Control', 'no-store');
    if (status === 200) response.setHeader('X-Floky-Projection', '1');
    response.getStreamWriter().writeString(body);
})(request, response);
