process.env.SERVICE_NAME = 'catalogue';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
