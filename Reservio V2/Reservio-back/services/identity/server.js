const { createService, startService } = require('../../shared/runtime');
const { send } = require('../../shared/rpc');
const { ObjectId } = require('mongodb');
const db = require('./Modules/db');
const { requireUser } = require('./Modules/Auth/authMiddleware');
const { initializePartners } = require('./Modules/Partenaire/partenaireModel');
const app = createService('identity');
app.use('/API/V1/auth', require('./Modules/Auth/authRoutes'));
app.use('/API/V1/partenaire', require('./Modules/Partenaire/partenaireRoutes'));
app.get('/internal/session', requireUser, (req, res) => {
    const { _id, nom, email, role, actif } = req.utilisateur;
    send(res, { utilisateur: { _id, nom, email, role, actif } });
});
app.get('/internal/accounts/:id', async (req, res) => {
    const filter = { _id: new ObjectId(req.params.id) };
    if (req.query.role) filter.role = String(req.query.role);
    if (req.query.active === 'true') filter.actif = true;
    send(res, await db.getDb().collection('partenaires').findOne(filter, { projection: { _id: 1, nom: 1, email: 1, role: 1, actif: 1 } }));
});
startService('identity', app, initializePartners).catch(error => { console.error(error.message); process.exitCode = 1; });
