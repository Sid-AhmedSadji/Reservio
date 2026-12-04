process.env.SERVICE_NAME = 'partners';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
