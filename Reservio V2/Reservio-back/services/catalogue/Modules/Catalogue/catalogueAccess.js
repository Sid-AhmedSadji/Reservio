function canManageCatalogue(user, catalogue) {
    return user?.role === 'admin' || (user?.role === 'partenaire' && !!catalogue.partenaireId && String(catalogue.partenaireId) === String(user._id));
}
function managementFilter(user) {
    return user.role === 'admin' ? {} : { partenaireId: user._id };
}
module.exports = { canManageCatalogue, managementFilter };
