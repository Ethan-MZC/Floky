// Run once as admin in Global with the target application selected.
// Set scope and app from the manifest and banks from seed-policy-pages.js.
// Review the dry run before switching apply to true.
(function preparePolicyPages() {
    var apply = false;
    var scope = 'x_floky', app = '';
    var banks = [];
    var root = scope + '.security.policy', registry = root + '.v2.banks';
    var id = /^[0-9a-f]{32}$/, pending = [];
    function check(ok, reason) { if (!ok) throw Error('Floky policy storage: ' + reason); }
    function read(name) {
        var row = new GlideRecordSecure('sys_properties');
        row.addQuery('name',name);
        row.setLimit(2);
        row.query();
        check(row.next() && !row.hasNext() && row.canRead() && row.canWrite(),
            'missing, ambiguous or restricted property');
        return row;
    }
    function value(row,key) { return String(row.getValue(key) || ''); }
    check(/^x_[a-z0-9_]{1,38}$/.test(scope) && id.test(app) &&
        String(gs.getCurrentApplicationId())===app && gs.hasRole('admin'),'select target application');
    var target = new GlideRecordSecure('sys_scope');
    check(target.get(app) && value(target,'scope')===scope,'application scope');
    var head = read(root);
    check(head && value(head,'value')===String(gs.getProperty(root,'')),'policy required');
    var config = {sys_scope:app,sys_package:value(head,'sys_package'),type:'string',
        read_roles:'admin',write_roles:'admin',is_private:'1',ignore_cache:'1'};
    function verify(row) {
        check(id.test(config.sys_package) && Object.keys(config).every(function (key) {
            return value(row,key)===config[key];
        }),'expected private, admin-only property with Ignore cache');
    }
    verify(head);
    var before = value(head,'value'), active = JSON.parse(before), directory = read(registry);
    var existing = value(directory,'value')!=='[]';
    if (existing) {
        verify(directory);
        var stored = JSON.parse(value(directory,'value'));
        check(!banks.length || JSON.stringify(stored)===JSON.stringify(banks),'different banks installed');
        banks = stored;
    }
    check(Array.isArray(banks) && banks.length===2 && banks[0]!==banks[1] &&
        banks.every(function (key) { return typeof key==='string' && id.test(key); }),'bank IDs');
    var flags = ['read_roles','write_roles','is_private','ignore_cache'];
    function placeholder(row) {
        check(value(row,'value')==='[]' && value(row,'sys_scope')===app &&
            value(row,'sys_package')===config.sys_package && value(row,'type')==='string' &&
            !value(row,'read_roles') && !value(row,'write_roles') &&
            flags.every(function (key) { return row.getElement(key).canWrite(); }),
            'expected new empty page');
    }
    function plan(name,initial) {
        var row = read(name);
        if (existing || value(row,'read_roles') || value(row,'write_roles')) {
            verify(row);
            check(value(row,'value') && value(row,'value').length<=3602 &&
                (name!==registry || existing),'invalid property');
        } else {
            check(!active.batch || name.indexOf(root+'.v2.'+active.batch+'.')!==0,'active page');
            placeholder(row);
            pending.push({name:name,initial:initial,mod:value(row,'sys_mod_count')});
        }
    }
    banks.forEach(function (batch) {
        for (var i=0;i<18;i++) plan(root+'.v2.'+batch+'.'+i,'[]');
    });
    plan(registry,JSON.stringify(banks));
    gs.print('Floky policy storage banks=' + JSON.stringify(banks) +
        ' protect=' + pending.length + ' apply=' + apply);
    if (!apply) return;
    pending.forEach(function (item) {
        check(String(gs.getProperty(root,''))===before && value(read(registry),'value')==='[]',
            'installation changed');
        var row = read(item.name);
        placeholder(row);
        check(value(row,'sys_mod_count')===item.mod,'concurrent change');
        flags.forEach(function (key) { row.setValue(key,config[key]); });
        if (item.name===registry) row.setValue('value',item.initial);
        check(row.update(),'update failed');
        var saved = read(item.name);
        check(saved && value(saved,'value')===item.initial,'readback');
        verify(saved);
    });
    check(String(gs.getProperty(root,''))===before,'policy changed');
    gs.print('Floky policy storage verified');
})();
