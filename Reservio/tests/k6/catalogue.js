import { buildReport } from './report.mjs';
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const base = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const profile = __ENV.PROFILE || 'smoke';
const vus = Number(__ENV.VUS || 10);
const p95 = Number(__ENV.P95_MS || 500);
if (!['smoke', 'load'].includes(profile)) throw new Error('PROFILE doit être smoke ou load.');
if (!Number.isInteger(vus) || vus < 1 || !Number.isFinite(p95) || p95 <= 0) throw new Error('VUS et P95_MS doivent être positifs (VUS entier).');
const measurements = {
    catalogue: new Trend('catalogue_ms', true),
    keyword: new Trend('keyword_ms', true),
    keyword_zone: new Trend('keyword_zone_ms', true),
};
const cacheHits = new Rate('cache_hit_rate');
export const options = {
    ...(profile === 'smoke' ? { vus: 1, duration: '5s' } : {
        stages: [{ duration: '15s', target: vus }, { duration: '30s', target: vus }, { duration: '15s', target: 0 }],
    }),
    summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max'],
    thresholds: {
        http_req_failed: ['rate<0.01'],
        checks: ['rate==1'],
        catalogue_ms: [`p(95)<${p95}`],
        keyword_ms: [`p(95)<${p95}`],
        keyword_zone_ms: [`p(95)<${p95}`],
    },
};

export function setup() {
    const response = http.get(`${base}/API/V1/catalogue`, { tags: { name: 'preflight' }, timeout: '10s' });
    let rows;
    try { rows = response.json(); } catch { /* Erreur explicite ci-dessous. */ }
    if (response.status !== 200 || !Array.isArray(rows)) throw new Error('Catalogue inaccessible : démarrer le backend et MongoDB, puis vérifier BASE_URL.');
    if (!rows.length) console.warn('Catalogue vide : les durées ne représentent pas une recherche sur des données.');
    return {
        keyword: __ENV.SEARCH_Q !== undefined ? __ENV.SEARCH_Q : (rows[0]?.titre || 'restaurant'),
        zone: __ENV.SEARCH_ZONE !== undefined ? __ENV.SEARCH_ZONE : (rows[0]?.zone || 'Paris'),
    };
}

export default function (data) {
    const q = encodeURIComponent(data.keyword);
    const zone = encodeURIComponent(data.zone);
    for (const [name, path] of [
        ['catalogue', '/catalogue'],
        ['keyword', `/catalogue?q=${q}`],
        ['keyword_zone', `/catalogue?q=${q}&zone=${zone}`],
    ]) {
        const response = http.get(`${base}/API/V1${path}`, { tags: { name }, timeout: '10s' });
        measurements[name].add(response.timings.duration);
        if (response.headers['X-Cache']) cacheHits.add(response.headers['X-Cache'] === 'HIT');
        let rows;
        try { rows = response.json(); } catch { /* Le check signale une réponse invalide. */ }
        check(response, {
            [`${name} : HTTP 200`]: r => r.status === 200,
            [`${name} : liste JSON`]: () => Array.isArray(rows),
            [`${name} : offres actives`]: () => Array.isArray(rows) && rows.every(row => row.archive !== true),
            [`${name} : mot-clé respecté`]: () => name === 'catalogue' || (Array.isArray(rows) && rows.every(row => ['titre', 'description', 'zone', 'adresse', 'partenaire'].some(field => String(row[field] || '').toLowerCase().includes(data.keyword.trim().toLowerCase())))),
            [`${name} : ville respectée`]: () => name !== 'keyword_zone' || (Array.isArray(rows) && rows.every(row => String(row.zone || '').toLowerCase().includes(data.zone.trim().toLowerCase()))),
        });
        sleep(0.2);
    }
    sleep(0.4);
}

export function handleSummary(data) {
    const report = buildReport(data, { profile, p95, isolated: __ENV.ISOLATED === 'true' });
    const prefix = __ENV.RESULT_PREFIX || 'k6-summary';
    const latest = __ENV.RESULT_LATEST || 'k6-latest';
    return {
        stdout: report.text,
        [`${prefix}.txt`]: report.text,
        [`${prefix}.html`]: report.html,
        [`${prefix}.json`]: JSON.stringify(data, null, 2),
        [`${latest}.txt`]: report.text,
        [`${latest}.html`]: report.html,
    };
}
