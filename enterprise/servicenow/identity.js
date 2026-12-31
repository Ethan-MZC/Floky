function identity() {
    check(gs.isLoggedIn() === true, 403);
    var id = String(gs.getUserID()), user = gs.getUser();
    check(sysId.test(id) && user, 403);
    // hasRole alone may include implicit admin privileges. Require actual
    // membership as well. Reviewer grants must also be directly assigned.
    function includes(list, role) {
        return String(list).split(',').indexOf(role) !== -1;
    }
    var roles = user.getRoles();
    check(includes(roles, userRole) && user.hasRole(userRole) === true, 403);
    var reviewer = includes(roles, reviewRole) && includes(user.getUserRoles(), reviewRole) &&
        user.hasRole(reviewRole) === true;
    if (reviewer && typeof gs.hasRoleExactly === 'function') {
        reviewer = gs.hasRoleExactly(reviewRole) === true;
    }
    return {id: id, role: reviewer ? 'reviewer' : 'user'};
}

function mayClassify(actor) {
    if (actor.role !== 'reviewer' || !manifest.fieldDiscovery || !request.getHeader ||
        String(request.getHeader('X-Floky-Fields')) !== '1') return false;
    var user = gs.getUser();
    return String(user.getRoles()).split(',').indexOf('admin') >= 0 && user.hasRole('admin') === true;
}
