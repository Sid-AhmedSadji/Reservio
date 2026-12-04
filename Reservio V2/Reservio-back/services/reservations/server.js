process.env.SERVICE_NAME = 'reservations';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
