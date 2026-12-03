const service = process.env.SERVICE_NAME || 'gateway';
if (!['gateway', 'identity', 'catalogue', 'reservations', 'payments', 'notifications'].includes(service)) throw new Error('SERVICE_NAME invalide.');
require(`./services/${service}/server`);
