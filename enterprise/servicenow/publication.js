// Both entry points are built with the same administrator-approved manifest.
// Keys and dependencies never come from a query string, script or input pill.
function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
function check(ok, code) {
    if (!ok) {
        status = code;
        throw Error('unavailable');
    }
}
function nowMillis() { return Number(new GlideDateTime().getNumericValue()); }
function fresh(at) {
    var age = nowMillis() - at;
    return typeof at === 'number' && at % 1 === 0 && age >= 0 &&
        (manifest.events || age < manifest.maxAge * 1000);
}
function cacheKey(id) { return (manifest.events ? 'v3.' : 'v2.') + manifest.generation + '.' + id; }
function resultKey(id) {
    var base = cacheKey(id);
    if (!manifest.events) return base;
    var change = String(cache.get(manifest.catalog, base));
    return sysId.test(change) ? base + '.' + change : '';
}
// Only this app's fixed property is a commit point. A legacy JSON document
// stays readable until the first successful Apply. No part names from clients.
var policyRoot = scope + '.security.policy', pageSize = 3600;
function pageName(batch, index) { return policyRoot + '.v2.' + batch + '.' + index; }
function readHead() {
    var head = String(gs.getProperty(policyRoot, ''));
    check(head && head.length <= 64000, 503);
    return head;
}
// Detect accidental page corruption in addition to checking length and order.
// Access control is enforced separately by the app and the REST resource.
function policyCheck(text) {
    var n = 0;
    for (var i=0; i<text.length; i++) n=(n*31+text.charCodeAt(i))%2147483647;
    return n;
}
function policyText() {
    var head=readHead(), meta=JSON.parse(head);
    if (!meta || !own(meta,'format')) return head;
    check(meta.format==='floky-pages-2' && Object.keys(meta).sort().join(',')==='batch,check,format,length,revision' &&
        typeof meta.batch==='string' && sysId.test(meta.batch) && typeof meta.length==='number' &&
        meta.length>0 && meta.length<=64000 && meta.length%1===0,503);
    var text='';
    for (var i=0; i<Math.ceil(meta.length/pageSize); i++) {
        var page=String(gs.getProperty(pageName(meta.batch,i),''));
        check(page.length===Math.min(pageSize,meta.length-i*pageSize)+2 &&
            page.charAt(0)==='[' && page.charAt(page.length-1)===']',503);
        text+=page.slice(1,-1);
    }
    check(policyCheck(text)===meta.check && JSON.parse(text).revision===meta.revision,503);
    check(readHead()===head,409);
    return text;
}
// Both consumers enforce the same revision and ordered policy rules. Mapping
// and classification changes must also advance the company's policy revision.
function matchesPolicy(result, live) {
    if (!live || result.revision !== live.revision || !Array.isArray(live.rules) ||
        live.rules.length !== result.rules.length) return false;
    return result.rules.every(function (rule, i) {
        var other = live.rules[i];
        return other && rule.category === other.category && rule.channel === other.channel &&
            rule.destination === other.destination && rule.masked === other.masked &&
            rule.decision === other.decision;
    });
}
// Includes every explicitly approved dependency, even when temporarily unused.
// Enforce header ACLs again as the requesting user, including snapshot parents.
function versionVector(id, publishing) {
    check(own(manifest.roots, id), 403);
    var stamps = [version(id)];
    manifest.roots[id].forEach(function (child) {
        // Explicit publication of a fixed snapshot under its readable, active
        // parent. Never substitute the parent's latest body or auto-discover a
        // different snapshot. The publisher alone reads the approved snapshot.
        if (own(manifest.publishedParents, child)) {
            var parent = manifest.publishedParents[child], mod;
            check(each('sys_hub_flow', parent, 1, function (row) {
                check(field(row, 'type') === 'subflow' && field(row, 'active') === '1', 403);
                mod = field(row, 'sys_mod_count');
                check(/^\d+$/.test(mod), 403);
            }) === 1, 403);
            if (publishing) {
                var source = version(child, 'child').split(':');
                check(source.length === 3 && source[1] === parent && source[2] === mod, 409);
            }
            stamps.push('published:' + child + ':' + parent + ':' + mod);
            return;
        }
        // A different approved child may have the very same revision number.
        stamps.push(child + ':' + version(child, 'child'));
    });
    return stamps.join('|');
}
