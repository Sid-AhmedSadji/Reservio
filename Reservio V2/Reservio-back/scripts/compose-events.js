// JSON is valid YAML. Regenerate the reviewable Compose file with node scripts/compose-events.js.
const fs = require('node:fs'); const path = require('node:path');
process.chdir(path.join(__dirname, '..'));
const services = {}, volumes = {};
const variable = name => '${' + name + ':?Run node scripts/setup-events.js}';
const volume = name => { volumes[name] = {}; return name; };
const base = { restart: 'unless-stopped', networks: ['private'] };
const health = test => ({ test, interval: '10s', timeout: '5s', retries: 30, start_period: '30s' });
services.certificates = { image: 'alpine/openssl:latest', profiles: ['setup'], entrypoint: ['/bin/sh', '/setup/certificates.sh'], volumes: ['./docker/certificates.sh:/setup/certificates.sh:ro', './.certs:/certificates'] };
for (const name of ['reservations', 'payments', 'keycloak']) services['postgres-' + name] = { ...base, image: 'postgres:17-alpine', mem_limit: '192m',
    environment: { POSTGRES_USER: name, POSTGRES_DB: name, POSTGRES_PASSWORD: variable(name.toUpperCase() + '_DB_PASSWORD') },
    volumes: [`${volume('postgres-' + name)}:/var/lib/postgresql/data`], healthcheck: health(['CMD-SHELL', `pg_isready -U ${name} -d ${name}`]) };
for (const name of ['partners', 'notifications']) services['mongo-' + name] = { ...base, image: 'mongo:8', mem_limit: '256m', command: ['mongod', '--wiredTigerCacheSizeGB', '0.25'],
    environment: { MONGO_INITDB_ROOT_USERNAME: name, MONGO_INITDB_ROOT_PASSWORD: variable(name.toUpperCase() + '_DB_PASSWORD') }, volumes: [`${volume('mongo-' + name)}:/data/db`],
    healthcheck: health(['CMD', 'mongosh', '--quiet', '--eval', 'db.adminCommand({ping:1}).ok']) };
services.elasticsearch = { ...base, image: 'docker.elastic.co/elasticsearch/elasticsearch:8.19.0', mem_limit: '900m',
    environment: { 'discovery.type': 'single-node', 'xpack.security.enabled': 'false', ES_JAVA_OPTS: '-Xms384m -Xmx384m' }, volumes: [`${volume('elasticsearch')}:/usr/share/elasticsearch/data`],
    healthcheck: health(['CMD-SHELL', 'curl -fsS http://localhost:9200/_cluster/health >/dev/null']) };
services.redis = { ...base, image: 'redis:7-alpine', mem_limit: '64m', command: ['redis-server', '--maxmemory', '32mb', '--maxmemory-policy', 'allkeys-lru'], healthcheck: health(['CMD', 'redis-cli', 'ping']) };
for (const [index, name] of ['kafka', 'kafka2', 'kafka3'].entries()) services[name] = { ...base, image: 'apache/kafka:3.9.1', mem_limit: '512m',
    environment: { CLUSTER_ID: 'MkU3OEVBNTcwNTJENDM2Qk', KAFKA_NODE_ID: String(index + 1), KAFKA_PROCESS_ROLES: 'broker,controller',
        KAFKA_CONTROLLER_QUORUM_VOTERS: '1@kafka:9093,2@kafka2:9093,3@kafka3:9093', KAFKA_LISTENERS: 'BROKER://:9092,CONTROLLER://:9093',
        KAFKA_ADVERTISED_LISTENERS: `BROKER://${name}:9092`, KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: 'BROKER:SSL,CONTROLLER:PLAINTEXT', KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER', KAFKA_INTER_BROKER_LISTENER_NAME: 'BROKER',
        KAFKA_SSL_KEYSTORE_TYPE: 'PEM', KAFKA_SSL_TRUSTSTORE_TYPE: 'PEM', KAFKA_SSL_KEYSTORE_LOCATION: '/certs/kafka.pem', KAFKA_SSL_TRUSTSTORE_LOCATION: '/certs/ca.crt', KAFKA_SSL_CLIENT_AUTH: 'required', KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: '3',
        KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: '3', KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: '2', KAFKA_DEFAULT_REPLICATION_FACTOR: '3', KAFKA_MIN_INSYNC_REPLICAS: '2', KAFKA_AUTO_CREATE_TOPICS_ENABLE: 'false',
        KAFKA_LOG_DIRS: '/var/lib/kafka/data', KAFKA_HEAP_OPTS: '-Xms192m -Xmx256m' },
    volumes: [`${volume(name)}:/var/lib/kafka/data`, `./.certs/${name}:/certs:ro`], healthcheck: health(['CMD-SHELL', 'bash -c "echo > /dev/tcp/localhost/9092"']) };
services['temporal-storage'] = { image: 'busybox:1.37', networks: ['private'], user: '0', command: ['chown', '1000:1000', '/data'], volumes: [`${volume('temporal')}:/data`] };
services.temporal = { ...base, image: 'temporalio/temporal:latest', mem_limit: '384m', depends_on: { 'temporal-storage': { condition: 'service_completed_successfully' } }, command: ['server', 'start-dev', '--ip', '0.0.0.0', '--headless', '--db-filename', '/data/temporal.db'],
    volumes: [`${volume('temporal')}:/data`], healthcheck: health(['CMD', 'temporal', 'operator', 'cluster', 'health', '--address', '127.0.0.1:7233']) };
services.keycloak = { ...base, image: 'quay.io/keycloak/keycloak:26.3', mem_limit: '768m', command: ['start', '--import-realm'],
    environment: { KC_DB: 'postgres', KC_DB_URL: 'jdbc:postgresql://postgres-keycloak/keycloak', KC_DB_USERNAME: 'keycloak', KC_DB_PASSWORD: variable('KEYCLOAK_DB_PASSWORD'),
        KC_HOSTNAME: 'https://localhost:8443/identity', KC_HTTP_RELATIVE_PATH: '/identity', KC_HTTPS_CERTIFICATE_FILE: '/certs/tls.crt', KC_HTTPS_CERTIFICATE_KEY_FILE: '/certs/tls.key',
        KC_HTTPS_TRUST_STORE_FILE: '/certs/ca.crt', KC_HTTPS_CLIENT_AUTH: 'required', KC_PROXY_HEADERS: 'xforwarded', KC_BOOTSTRAP_ADMIN_USERNAME: 'bootstrap', KC_BOOTSTRAP_ADMIN_PASSWORD: variable('KC_BOOTSTRAP_PASSWORD'), JAVA_OPTS_KC_HEAP: '-Xms128m -Xmx384m' },
    depends_on: { 'postgres-keycloak': { condition: 'service_healthy' } }, volumes: ['./.generated/realm.json:/opt/keycloak/data/import/realm.json:ro', './.certs/keycloak:/certs:ro'] };
const commonEnv = { NODE_ENV: 'production', PORT: '3000', TLS_DIR: '/certs', INTERNAL_API_TOKEN: variable('INTERNAL_API_TOKEN'), KAFKA_BROKERS: 'kafka:9092,kafka2:9092,kafka3:9092',
    KAFKA_TLS_CA: '/certs/ca.crt', KAFKA_TLS_CERT: '/certs/tls.crt', KAFKA_TLS_KEY: '/certs/tls.key', OIDC_ISSUER: 'https://localhost:8443/identity/realms/reservio',
    OIDC_JWKS_URL: 'https://keycloak:8443/identity/realms/reservio/protocol/openid-connect/certs', OIDC_PUBLIC_URL: 'https://localhost:8443/identity', KEYCLOAK_INTERNAL_URL: 'https://keycloak:8443/identity',
    REDIS_URL: 'redis://redis:6379', TEMPORAL_ADDRESS: 'temporal:7233', ...Object.fromEntries(['identity', 'catalogue', 'partners', 'reservations', 'payments', 'notifications'].map(n => [n.toUpperCase() + '_URL', `https://${n}:3000`])) };
services['kafka-init'] = { ...base, restart: 'on-failure', build: { context: '.', dockerfile: 'docker/Event.Dockerfile', args: { SERVICE: 'gateway' } },
    environment: { ...commonEnv, SERVICE_NAME: 'topic-init' }, volumes: ['./.certs/gateway:/certs:ro'], command: ['node', '-e', 'require("./event/shared/bus").initializeTopics().catch(e=>{console.error(e.message);process.exit(1)})'], healthcheck: { disable: true },
    depends_on: Object.fromEntries(['kafka', 'kafka2', 'kafka3'].map(n => [n, { condition: 'service_healthy' }])) };
for (const name of ['gateway', 'identity', 'catalogue', 'partners', 'reservations', 'payments', 'notifications']) {
    const environment = { ...commonEnv, SERVICE_NAME: name };
    const dependencies = { 'kafka-init': { condition: 'service_completed_successfully' } };
    if (['reservations', 'payments'].includes(name)) { environment.DATABASE_URL = `postgresql://${name}:${variable(name.toUpperCase() + '_DB_PASSWORD')}@postgres-${name}/${name}`; dependencies['postgres-' + name] = { condition: 'service_healthy' }; }
    if (['partners', 'notifications'].includes(name)) { environment.MONGODB_URI = `mongodb://${name}:${variable(name.toUpperCase() + '_DB_PASSWORD')}@mongo-${name}:27017/?authSource=admin`; environment.MONGODB_DB_NAME = name; dependencies['mongo-' + name] = { condition: 'service_healthy' }; }
    if (name === 'catalogue') dependencies.elasticsearch = { condition: 'service_healthy' };
    if (name === 'identity') environment.KC_SERVICE_SECRET = variable('KC_SERVICE_SECRET');
    services[name] = { ...base, build: { context: '.', dockerfile: 'docker/Event.Dockerfile', args: { SERVICE: name } }, environment, mem_limit: name === 'reservations' ? '512m' : '192m',
        volumes: [`./.certs/${name}:/certs:ro`], depends_on: dependencies, security_opt: ['no-new-privileges:true'], cap_drop: ['ALL'] };
}
services.frontend = { ...base, build: { context: '../Reservio-front' }, volumes: ['./docker/nginx-events.conf:/etc/nginx/conf.d/default.conf:ro', './.certs/frontend:/certs:ro'], healthcheck: { disable: true }, depends_on: ['gateway', 'keycloak'], mem_limit: '96m' };
services.edge = { ...base, image: 'owasp/modsecurity-crs:nginx', ports: ['127.0.0.1:8443:8443'], mem_limit: '192m', networks: ['private', 'edge'], depends_on: ['frontend'],
    environment: { BACKEND: 'https://frontend:443', PORT: '8080', SSL_PORT: '8443', SSL_CERT_FILE: '/certs/tls.crt', SSL_CERT_KEY_FILE: '/certs/tls.key',
        PROXY_SSL: 'on', PROXY_SSL_VERIFY: 'on', PROXY_SSL_SERVER_NAME: 'on', PROXY_SSL_CA_CERT_FILE: '/certs/ca.crt', PROXY_SSL_CERT_FILE: '/certs/tls.crt', PROXY_SSL_CERT_KEY_FILE: '/certs/tls.key', MODSEC_RULE_ENGINE: 'On', MODSEC_AUDIT_LOG_PARTS: 'AZ', BLOCKING_PARANOIA: '1' }, volumes: ['./.certs/edge:/certs:ro', './docker/waf-proxy.conf.template:/etc/nginx/templates/includes/proxy_backend.conf.template:ro'] };
fs.writeFileSync('compose.yaml', JSON.stringify({ name: 'reservio-v2-events', services, networks: { private: { internal: true }, edge: {} }, volumes }, null, 2) + '\n');
