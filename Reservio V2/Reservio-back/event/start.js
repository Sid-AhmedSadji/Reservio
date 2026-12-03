process.env.SERVICE_NAME ||= 'gateway';
require('./telemetry');
const allowed = ['gateway', 'identity', 'partners', 'catalogue', 'reservations', 'payments', 'notifications'];
if (!allowed.includes(process.env.SERVICE_NAME)) throw new Error('SERVICE_NAME invalide.');
require(`./services/${process.env.SERVICE_NAME}`).main().catch(error => { console.error(error); process.exit(1); });
