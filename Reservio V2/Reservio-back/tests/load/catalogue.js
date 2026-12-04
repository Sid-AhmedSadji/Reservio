import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const base = __ENV.BASE_URL || 'http://gateway:8080';
const profile = __ENV.PROFILE || 'smoke';
const profiles = {
    presentation: { scenarios: { catalogue: { executor: 'shared-iterations', vus: 25, iterations: 1000, maxDuration: '5m' } }, maxRedirects: 0 },
    smoke: { vus: 1, duration: '20s' },
    demo: { stages: [{ duration: '20s', target: 5 }, { duration: '30s', target: 10 }, { duration: '40s', target: 25 }, { duration: '20s', target: 25 }, { duration: '10s', target: 0 }] },
    charge: { stages: [{ duration: '30s', target: 10 }, { duration: '60s', target: 25 }, { duration: '60s', target: 50 }, { duration: '60s', target: 100 }, { duration: '60s', target: 100 }, { duration: '30s', target: 0 }] },
};
if (!profiles[profile]) throw new Error('Profil inconnu : smoke, demo, charge ou presentation.');
const apiDuration = new Trend('catalogue_duration', true);
export const options = {
    ...profiles[profile],
    gracefulStop: '10s',
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
    thresholds: {
        ...(profile === 'presentation' ? { http_reqs: ['count==3000'] } : {}),
        http_req_failed: ['rate<0.01'],
        checks: ['rate>0.99'],
        catalogue_duration: ['p(95)<1500'],
    },
};
function get(path, name) {
    const response = http.get(base + path, { tags: { name }, timeout: '10s' });
    apiDuration.add(response.timings.duration);
    check(response, { [`${name} : HTTP 200`]: r => r.status === 200 });
    return response;
}
function json(response) { try { return response.json(); } catch { return null; } }
export function setup() {
    // Aucun appel de préparation : 1 000 parcours de 3 requêtes = 3 000.
    if (profile === 'presentation') return { ids: [] };
    const response = http.get(base + '/API/V2/catalogue', { timeout: '10s', tags: { name: 'preparation' } });
    const offers = json(response);
    if (response.status !== 200 || !Array.isArray(offers)) throw new Error('Catalogue indisponible : lancer npm run docker:up.');
    console.log(`Profil ${profile} ; ${offers.length} offres visibles au démarrage.`);
    if (!offers.length) console.warn('Catalogue vide : recherche et liste testées, mais aucun détail ni planning. Ajouter des offres depuis le site pour une présentation représentative.');
    return { ids: offers.slice(0, 100).map(o => o._id) };
}
export default function (data) {
    const list = get('/API/V2/catalogue', 'catalogue_liste');
    check(list, { 'Liste JSON valide': r => Array.isArray(json(r)) });
    const terms = ['Paris', 'Lyon', 'stage', ''];
    const term = terms[(__VU + __ITER) % terms.length];
    const search = get('/API/V2/catalogue?q=' + encodeURIComponent(term), 'catalogue_recherche');
    check(search, { 'Recherche JSON valide': r => Array.isArray(json(r)) });
    const zone = get('/API/V2/catalogue?zone=Paris', 'catalogue_zone');
    check(zone, { 'Filtre zone JSON valide': r => Array.isArray(json(r)) });
    if (data.ids.length) {
        const id = data.ids[(__VU + __ITER) % data.ids.length];
        const detail = get('/API/V2/catalogue/' + encodeURIComponent(id), 'catalogue_detail');
        check(detail, { 'Bonne offre retournée': r => json(r)?._id === id });
        const planning = get('/API/V2/catalogue/' + encodeURIComponent(id) + '/planning', 'catalogue_planning');
        check(planning, { 'Planning disponible': r => { const body = json(r); return body?.catalogueId === id && Array.isArray(body.creneaux) && body.degraded === false; } });
    }
    sleep(1);
}
export function handleSummary(data) {
    const requests = data.metrics.http_reqs?.values || {};
    const duration = data.metrics.catalogue_duration?.values || {};
    const errors = data.metrics.http_req_failed?.values?.rate || 0;
    return {
        '/results/summary.json': JSON.stringify(data, null, 2),
        stdout: `\nProfil : ${profile}\nRequêtes : ${requests.count || 0}\nDébit moyen : ${(requests.rate || 0).toFixed(2)} req/s\nLatence API p95 : ${(duration['p(95)'] || 0).toFixed(1)} ms\nErreurs HTTP : ${(errors * 100).toFixed(2)} %\nRapport HTML et résumé JSON enregistrés.\n`,
    };
}
