const { readFileSync } = require('node:fs');
let dispatcher;
function clientOptions() {
    if (!process.env.TLS_DIR) return {};
    const root = process.env.TLS_DIR;
    return { ca: readFileSync(`${root}/ca.crt`), cert: readFileSync(`${root}/tls.crt`), key: readFileSync(`${root}/tls.key`) };
}
function tlsFetch(url, options = {}) {
    if (!process.env.TLS_DIR || !String(url).startsWith('https:')) return fetch(url, options);
    if (!dispatcher) dispatcher = new (require('undici').Agent)({ connect: clientOptions() });
    return fetch(url, { ...options, dispatcher });
}
module.exports = { tlsFetch, clientOptions };
