const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const profile = process.argv[2] || 'smoke';
if (!['smoke', 'demo', 'charge', 'presentation'].includes(profile)) {
    console.error('Utilisation : npm run test:load -- smoke|demo|charge|presentation');
    process.exit(1);
}
const image = 'grafana/k6:1.8.3';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.join(root, 'tests/load/results', `${stamp}-${profile}`);
fs.mkdirSync(output, { recursive: true });
const name = `reservio-load-${process.pid}`;
const args = ['run', '--rm', '--name', name, '--network', 'reservio-v2-events_private',
    '--mount', `type=bind,source=${path.join(root, 'tests/load')},target=/tests,readonly`,
    '--mount', `type=bind,source=${output},target=/results`,
    '-e', `PROFILE=${profile}`, '-e', 'BASE_URL=http://gateway:8080',
    '-e', 'K6_WEB_DASHBOARD=true', '-e', 'K6_WEB_DASHBOARD_PORT=-1',
    '-e', 'K6_WEB_DASHBOARD_PERIOD=1s', '-e', 'K6_WEB_DASHBOARD_EXPORT=/results/rapport.html',
    image, 'run', '/tests/catalogue.js'];
const metadata = { profile, startedAt: new Date().toISOString(), image, target: 'http://gateway:8080', scope: 'Consultation du catalogue uniquement ; aucune écriture métier.' };
fs.writeFileSync(path.join(output, 'execution.json'), JSON.stringify(metadata, null, 2));
const log = fs.createWriteStream(path.join(output, 'console.log'));
console.log(`Test ${profile} — résultats : ${output}`);
if (profile === 'presentation') console.log('Présentation : 3 000 requêtes GET, 25 utilisateurs virtuels, aucune écriture. Durée habituelle : environ 1 minute (maximum 5 minutes).');
const child = spawn('docker', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { process.stdout.write(chunk); log.write(chunk); });
process.once('SIGINT', () => spawnSync('docker', ['stop', '--time', '10', name], { stdio: 'ignore' }));
child.on('error', error => console.error(error.message));
child.on('close', code => {
    log.end();
    metadata.exitCode = code;
    metadata.finishedAt = new Date().toISOString();
    const info = spawnSync('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { encoding: 'utf8' });
    if (info.status === 0) metadata.imageId = info.stdout.trim();
    fs.writeFileSync(path.join(output, 'execution.json'), JSON.stringify(metadata, null, 2));
    console.log(`\nRapport : ${path.join(output, 'rapport.html')}`);
    if (code !== 0) console.error('Test non validé : consulter les seuils et les erreurs dans le rapport.');
    process.exitCode = code ?? 1;
});
