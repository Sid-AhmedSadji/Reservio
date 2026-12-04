const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.join(__dirname, '..');
const result = spawnSync('docker', ['run', '--rm', '--network', 'reservio-v2-events_private', '--env-file', '.env',
    ...(process.argv.includes('--accounts-only') ? ['-e', 'ACCOUNTS_ONLY=1'] : []),
    '--mount', `type=bind,source=${path.join(root, 'tests')},target=/app/tests,readonly`,
    'reservio-v2-events-identity', 'node', 'tests/events.integration.cjs'], { cwd: root, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
