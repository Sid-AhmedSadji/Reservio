const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const windows = process.platform === 'win32';
const distro = process.env.REDIS_WSL_DISTRO || 'Debian';
const config = path.resolve(__dirname, '../redis.conf');
try {
    const configPath = windows
        ? execFileSync('wsl.exe', ['-d', distro, '--', 'wslpath', '-a', config], { encoding: 'utf8' }).trim()
        : config;
    const child = spawn(windows ? 'wsl.exe' : 'redis-server', windows
        ? ['-d', distro, '--', 'redis-server', configPath] : [configPath], { stdio: 'inherit' });
    child.on('error', error => { console.error(`Impossible de lancer Redis : ${error.message}`); process.exitCode = 1; });
    child.on('exit', code => { process.exitCode = code || 0; });
    // Redis reçoit Ctrl+C depuis le terminal hérité ; attendre sa fermeture.
    process.on('SIGINT', () => {});
} catch (error) {
    console.error(`Impossible de lancer Redis : ${error.message}`);
    process.exitCode = 1;
}
