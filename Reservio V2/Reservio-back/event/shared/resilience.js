const { setTimeout: delay } = require('node:timers/promises');
const { tlsFetch } = require('./tls');

class Dependency {
    constructor({ limit = 16, threshold = 5, cooldown = 10000, timeout = 3000, retries = 2, pause = delay, now = Date.now } = {}) {
        Object.assign(this, { limit, threshold, cooldown, timeout, retries, pause, now });
        this.active = 0; this.failures = 0; this.openUntil = 0; this.probing = false;
    }
    async run(operation, { idempotent = false } = {}) {
        const probe = this.openUntil > 0;
        if (this.openUntil > this.now() || (probe && this.probing)) throw Object.assign(new Error('Circuit ouvert : dépendance indisponible.'), { status: 503, circuitOpen: true });
        if (this.active >= this.limit) throw Object.assign(new Error('Dépendance saturée.'), { status: 503, bulkhead: true });
        this.active++; if (probe) this.probing = true;
        try {
            for (let attempt = 0; ; attempt++) {
                try {
                    const result = await operation(AbortSignal.timeout(this.timeout));
                    this.failures = 0; this.openUntil = 0; return result;
                } catch (error) {
                    const transient = !error.status || [408, 429, 502, 503, 504].includes(error.status) || error.status >= 500;
                    if (!transient) { this.failures = 0; this.openUntil = 0; throw error; }
                    if (++this.failures >= this.threshold) this.openUntil = this.now() + this.cooldown;
                    if (!idempotent || attempt >= this.retries || this.openUntil) throw Object.assign(error, { status: 503 });
                    await this.pause(Math.min(2000, 100 * 2 ** attempt) + Math.floor(Math.random() * 100));
                }
            }
        } finally { this.active--; this.probing = false; }
    }
}
const dependencies = new Map();
async function jsonFetch(url, options = {}) {
    const key = new URL(url).origin;
    if (!dependencies.has(key)) dependencies.set(key, new Dependency());
    return dependencies.get(key).run(async signal => {
        const response = await tlsFetch(url, { ...options, signal });
        const body = await response.text();
        const data = body ? JSON.parse(body) : null;
        if (!response.ok) throw Object.assign(new Error(data?.message || data?.error_description || `Service distant : ${response.status}`), { status: response.status });
        return data;
    }, { idempotent: options.idempotent ?? ['GET', 'HEAD'].includes(options.method || 'GET') });
}
function loop(task, interval = 1000) {
    let stopped = false, timer, active, failures = 0;
    const tick = () => {
        active = Promise.resolve().then(task).then(() => { failures = 0; }).catch(error => {
            failures++; console.error(JSON.stringify({ event: 'worker_retry', message: error.message, failures }));
        }).finally(() => { if (!stopped) timer = setTimeout(tick, Math.min(30000, interval * 2 ** Math.min(failures, 5))); });
    };
    tick(); return async () => { stopped = true; clearTimeout(timer); await active; };
}
module.exports = { Dependency, jsonFetch, loop };
