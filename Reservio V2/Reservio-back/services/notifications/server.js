process.env.SERVICE_NAME = 'notifications';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
