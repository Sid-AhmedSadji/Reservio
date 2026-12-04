process.env.SERVICE_NAME = 'payments';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
