// Scripted REST GET /security/{flow}. Assemble with build.cjs before installation.
(function process(request, response) {
    var JSON = global.JSON;
    var scope = 'x_floky', policyKey = scope + '.security.policy';
    var userRole = scope + '.security_user', reviewRole = scope + '.security_reviewer';
    var sysId = /^[0-9a-f]{32}$/, componentId = /^[\w-]{1,128}$/;
    var status = 503, body = '{}';

    /* INSERT inputs.js */
    /* INSERT analyzer.js */

    function check(ok, code) {
        if (!ok) {
            status = code;
            throw Error('unavailable');
        }
    }

    /* INSERT identity.js */
    /* INSERT version.js */
    /* INSERT reader.js */

    try {
        var flow = String(request.pathParams.flow);
        check(sysId.test(flow), 400);
        var actor = identity(), before = version(flow);
        var raw = String(gs.getProperty(policyKey, ''));
        check(raw.length > 0 && raw.length <= 64000, 503);
        var policy = JSON.parse(raw);
        var bindings = !!request.getHeader && String(request.getHeader('X-Floky-Bindings')) === '1';
        var projected = analyzeFlokySecurity(hierarchy(flow, policy.actions), policy, actor.role, bindings);
        check(projected && projected.flow === flow && projected.role === actor.role &&
            (actor.role === 'reviewer' || projected.rules.length === 0), 503);
        var candidate = JSON.stringify({result: projected});
        check(candidate.length <= 524288, 422);
        check(String(gs.getProperty(policyKey, '')) === raw && version(flow) === before, 409);
        var current = identity();
        check(current.id === actor.id && current.role === actor.role, 403);
        status = 200;
        body = candidate;
    } catch (ignored) {
        // Do not echo input values, table names, policy fragments or platform errors.
    }
    response.setStatus(status);
    response.setContentType('application/json');
    response.setHeader('Cache-Control', 'no-store');
    if (status === 200) response.setHeader('X-Floky-Projection', '1');
    response.getStreamWriter().writeString(body);
})(request, response);
