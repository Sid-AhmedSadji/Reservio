const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '..');
const result = spawnSync('docker', ['run', '--rm', '--network', 'reservio-v2-events_private', '--env-file', '.env', '-e', 'TLS_DIR=/certs',
    '--mount', `type=bind,source=${path.join(root, 'tests')},target=/app/tests,readonly`,
    '--mount', `type=bind,source=${path.join(root, '.certs/gateway')},target=/certs,readonly`,
    'reservio-v2-events-gateway', 'node', 'tests/events.integration.cjs'], { cwd: root, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
