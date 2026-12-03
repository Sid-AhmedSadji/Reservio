const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs'); const path = require('node:path');
const root = path.join(__dirname, '..'), control = path.join(root, '.generated/fault-control');
fs.mkdirSync(control, { recursive: true });
for (const name of ['stopped', 'restarted']) if (fs.existsSync(path.join(control, name))) fs.unlinkSync(path.join(control, name));
const compose = args => { const r = spawnSync('docker', ['compose', ...args], { cwd: root, stdio: 'inherit' }); if (r.status !== 0) throw Error('Docker fault command failed'); };
const child = spawn('docker', ['run', '--rm', '--network', 'reservio-v2-events_private', '--env-file', '.env', '-e', 'TLS_DIR=/certs', '-e', 'INJECT_FAILURES=1',
    '--mount', `type=bind,source=${path.join(root, 'tests')},target=/app/tests,readonly`, '--mount', `type=bind,source=${control},target=/control,readonly`,
    '--mount', `type=bind,source=${path.join(root, '.certs/gateway')},target=/certs,readonly`, 'reservio-v2-events-gateway', 'node', 'tests/events.integration.cjs'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
let buffer = '';
child.stdout.on('data', chunk => {
    process.stdout.write(chunk); buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
        try {
            if (line === 'FAULT_STOP') { compose(['stop', 'payments', 'notifications']); fs.writeFileSync(path.join(control, 'stopped'), 'ok'); }
            if (line === 'FAULT_RESTART') { compose(['restart', 'reservations']); compose(['stop', 'kafka3']); const restarted = spawnSync('docker', ['start', 'reservio-v2-events-payments-1', 'reservio-v2-events-notifications-1'], { stdio: 'inherit' }); if (restarted.status !== 0) throw Error('Restart failed'); fs.writeFileSync(path.join(control, 'restarted'), 'ok'); }
        } catch (e) { console.error(e.message); child.kill(); }
    }
});
child.on('close', code => { try { compose(['start', 'kafka3', 'payments', 'notifications', 'reservations']); } finally { process.exitCode = Number.isInteger(code) ? code : 1; } });
