const { createService, startService } = require('../../shared/runtime');
const { send } = require('../../shared/rpc');
const { resourceAccess } = require('../../shared/resourceAccess');
const { ObjectId } = require('mongodb');
const db = require('./Modules/db');
const cache = require('./Modules/Catalogue/catalogueCache');
const app = createService('catalogue');
app.use('/API/V1/catalogue', resourceAccess('catalogue'), require('./Modules/Catalogue/catalogueRoutes'));
app.use('/API/V1/recherche', resourceAccess('recherche'), require('./Modules/Recherche/rechercheRoutes'));
app.get('/internal/offers/:id', async (req, res) => {
    const filter = { _id: new ObjectId(req.params.id) };
    if (req.query.includeArchived !== 'true') filter.archive = { $ne: true };
    send(res, await db.getDb().collection('catalogues').findOne(filter));
});
startService('catalogue', app, undefined, undefined, () => cache.close()).catch(error => { console.error(error.message); process.exitCode = 1; });
