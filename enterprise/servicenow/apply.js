// Scripted REST POST /security/{flow}/fields. Only enabled on an opted-in
// application build. The browser supplies no property names, rules or source.
(function applyFlokyFields(request, response) {
    var JSON = global.JSON, scope = 'x_floky', manifest = /* MANIFEST */ null;
    var userRole = scope + '.security_user', reviewRole = scope + '.security_reviewer';
    var sysId = /^[a-f0-9]{32}$/, status = 503, body = '{}';
    var cache = sn_scoped_cache.ScopedCacheManager;
    /* INSERT publication.js */
    /* INSERT identity.js */
    /* INSERT version.js */
    /* INSERT applications.js */
    /* INSERT projection.js */

    function object(value) { return !!value && typeof value==='object' && !Array.isArray(value); }
    function bankList() {
        var ids=JSON.parse(String(gs.getProperty(policyRoot+'.v2.banks','null')));
        check(Array.isArray(ids) && ids.length===2 && ids[0]!==ids[1] &&
            ids.every(function (id) { return typeof id==='string' && sysId.test(id); }),503);
        return ids;
    }
    function readSlot(name) { return String(gs.getProperty(name,'') || ''); }
    function unchanged() {
        var current = identity();
        check(current.id===actor.id && mayClassify(current),403);
        check(readHead()===priorHead && policyText()===prior && resultKey(flow)===key &&
            String(cache.get(manifest.catalog,key))===raw && fresh(record.at) &&
            appVector(flow,record.links,false)===record.stamps,409);
    }
    try {
        // Authentication and CSRF are enforced by ServiceNow. Reject a
        // missing same-session header even when a different auth mode exists.
        var actor=identity(), flow=String(request.pathParams.flow);
        check(manifest.fieldWrites && mayClassify(actor) &&
            /^[!-~]{1,512}$/.test(String(request.getHeader('X-UserToken') || '')),403);
        check(sysId.test(flow) && /^application\/json(?:\s*;|$)/i.test(String(request.getHeader('Content-Type'))),400);
        var input=request.body && request.body.data;
        check(object(input) && Object.keys(input).sort().join(',')==='changes,editToken,revision' &&
            typeof input.revision==='number' && input.revision%1===0 && input.revision>=0 &&
            input.revision<2147483647 && typeof input.editToken==='string' &&
            sysId.test(input.editToken) && object(input.changes),400);
        var paths=Object.keys(input.changes);
        check(paths.length>0 && paths.length<=128,422);
        appRoot(flow,selectedApps());
        var key=resultKey(flow);
        check(key,409);
        var raw=String(cache.get(manifest.catalog,key) || '');
        check(raw && raw.length<=524288,409);
        var record=JSON.parse(raw), result=record.result;
        check(validFlokyProjection(result,flow) && result.role==='reviewer',503);
        check(!record.retry && fresh(record.at) && record.editToken===input.editToken &&
            input.revision===result.revision && appVector(flow,record.links,false)===record.stamps,409);
        var priorHead=readHead(), prior=policyText(), live=JSON.parse(prior);
        check(matchesPolicy(result,live),409);
        check(validFlokyDiscovery(record.discovery,result.steps.length,live,flow),503);
        var available={}, allowed=['contact','identifier','personal','internal','credential','financial',
            'free_text','wallet_address','rpc_endpoint'];
        record.discovery.fields.forEach(function (f) { available[f.path]=f; });
        var roots=live.flowFields || (live.flowFields={}), labels=roots[flow] || (roots[flow]={});
        paths.forEach(function (path) {
            var value=input.changes[path];
            check(own(available,path) && typeof value==='string' && allowed.indexOf(value)>=0 &&
                value!==available[path].category && (!available[path].locked || value==='credential'),422);
            labels[path]=value;
        });
        live.revision+=1;
        var text=JSON.stringify(live);
        check(text.length<=64000,422);
        unchanged();
        // Only write provisioned private properties. Creating a property here
        // can clear the very cache that proves the editor is still current.
        var banks=bankList(), active=JSON.parse(priorHead).batch;
        var batch=banks[active===banks[0]?1:0], pages=[];
        var head=JSON.stringify({format:'floky-pages-2',batch:batch,length:text.length,
            revision:live.revision,check:policyCheck(text)});
        for (var i=0; i<Math.ceil(text.length/pageSize); i++) {
            var name=pageName(batch,i), prev=readSlot(name);
            check(prev && prev.length<=pageSize+2,503);
            pages.push({name:name,prev:prev,next:'['+text.slice(i*pageSize,(i+1)*pageSize)+']'});
        }
        function sameTarget() {
            check(readHead()===priorHead && bankList().join(',')===banks.join(','),409);
        }
        pages.forEach(function (page) {
            sameTarget();
            check(readSlot(page.name)===page.prev,409);
            if (page.prev!==page.next) gs.setProperty(page.name,page.next);
            check(readSlot(page.name)===page.next,503);
        });
        unchanged();
        pages.forEach(function (page) { check(readSlot(page.name)===page.next,409); });
        sameTarget();
        gs.setProperty(policyRoot,head);
        check(readHead()===head && policyText()===text,503);
        // The property rule normally dispatches automatically. Recover if
        // setProperty did not deliver the event. Never retry the mutation.
        try {
            var marker=cache.get(manifest.catalog,cacheKey('all'));
            if (!marker || record.stamps.split(':')[1]===String(marker))
                FlokySecurityChange(policyRoot,'');
        } catch (deferred) { gs.warn('Floky policy refresh pending'); }
        body=JSON.stringify({result:{revision:live.revision}});
        status=200;
    } catch (ignored) {}
    response.setStatus(status);
    response.setContentType('application/json');
    response.setHeader('Cache-Control','no-store');
    if (status===200) response.setHeader('X-Floky-Applied','1');
    response.getStreamWriter().writeString(body);
})(request, response);
