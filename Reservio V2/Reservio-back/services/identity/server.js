process.env.SERVICE_NAME = 'identity';
require('./index').main().catch(error => { console.error(error); process.exit(1); });
