process.env.SERVICE_NAME = 'topic-init';
require('../../shared/bus').initializeTopics().catch(error => { console.error(error); process.exit(1); });
