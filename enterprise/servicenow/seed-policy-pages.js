// Run in the installed application's scope, as admin. The dry run prints
// IDs for the two banks. Set banks to that same pair to create or resume.
// No policy content is stored until the separate Global preparation succeeds.
(function seedPolicyPages() {
    var apply = false;
    var scope = 'x_floky';
    var banks = [];
    var root = scope+'.security.policy', registry = root+'.v2.banks', missing = [];
    function check(ok) { if (!ok) throw Error('Floky policy storage precondition failed'); }
    function read(key) { return String(gs.getProperty(key,'') || ''); }
    check(/^x_[a-z0-9_]{1,38}$/.test(scope) && gs.hasRole('admin'));
    var before = read(root), active = global.JSON.parse(before);
    check(active && typeof active.revision==='number' && (!read(registry) || read(registry)==='[]'));
    if (!apply && !banks.length) banks = [String(gs.generateGUID()),String(gs.generateGUID())];
    check(Array.isArray(banks) && banks.length===2 && banks[0]!==banks[1]);
    banks.forEach(function (batch) {
        check(typeof batch==='string' && /^[a-f0-9]{32}$/.test(batch) && batch!==active.batch);
        for (var i=0;i<18;i++) {
            var name=root+'.v2.'+batch+'.'+i, value=read(name);
            if (!value) missing.push(name);
            else check(value==='[]');
        }
    });
    if (!read(registry)) missing.push(registry);
    gs.info('Floky policy banks=' + global.JSON.stringify(banks) +
        ' create=' + missing.length + ' apply=' + apply);
    if (!apply) return;
    missing.forEach(function (key) {
        check(!read(key) && read(root)===before && (!read(registry) || read(registry)==='[]'));
        gs.setProperty(key,'[]','Floky security policy storage');
        check(read(key)==='[]');
    });
    gs.info('Floky empty policy pages verified');
})();
