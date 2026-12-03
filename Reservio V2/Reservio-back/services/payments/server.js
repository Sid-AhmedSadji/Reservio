const { createService, startService } = require('../../shared/runtime');
const { resourceAccess } = require('../../shared/resourceAccess');
const { initializePayments, startPaymentWorker } = require('./Modules/Paiement/paiementControlers');
const app = createService('payments');
app.use('/API/V1/paiement', resourceAccess('paiement'), require('./Modules/Paiement/paiementRoutes'));
startService('payments', app, initializePayments, startPaymentWorker).catch(error => { console.error(error.message); process.exitCode = 1; });
