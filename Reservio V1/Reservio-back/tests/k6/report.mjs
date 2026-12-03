const endpoints = [
    ['catalogue_ms', 'Catalogue complet'],
    ['keyword_ms', 'Recherche par mot-clé'],
    ['keyword_zone_ms', 'Recherche + ville'],
];
const number = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits).replace('.', ',') : '—';
const percent = value => Number.isFinite(value) ? `${number(value * 100)} %` : 'Non mesuré';
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function buildReport(data, { profile, p95, isolated = false }) {
    const metrics = data.metrics || {};
    const rows = endpoints.map(([key, label]) => {
        const values = metrics[key]?.values || {};
        const measured = Number.isFinite(values['p(95)']);
        return { label, values, status: measured ? (values['p(95)'] < p95 ? 'OK' : 'LENT') : 'NON MESURÉ' };
    });
    const failed = Object.entries(metrics).flatMap(([name, metric]) => Object.entries(metric.thresholds || {})
        .filter(([, result]) => !result.ok).map(([threshold]) => `${endpoints.find(([key]) => key === name)?.[1] || name} : ${threshold}`));
    const complete = rows.every(row => row.status !== 'NON MESURÉ') && Number.isFinite(metrics.checks?.values.rate);
    const success = complete && !failed.length && rows.every(row => row.status === 'OK')
        && metrics.checks.values.rate === 1 && metrics.http_req_failed?.values.rate < 0.01;
    const verdict = !complete ? 'TEST INCOMPLET' : success ? 'TEST RÉUSSI' : 'OBJECTIFS NON ATTEINTS';
    const subtitle = !complete ? 'Certaines requêtes n’ont pas été mesurées. Vérifier les erreurs de lancement.'
        : success ? 'Les réponses sont valides et tous les objectifs sont respectés.'
            : 'Vérifier les erreurs et les requêtes lentes ci-dessous.';
    const profileLabel = isolated ? 'Test isolé · 1 000 offres fictives' : profile === 'load' ? 'Montée en charge' : 'Test court';
    const date = new Date().toISOString();
    const stats = [
        ['Requêtes HTTP', number(metrics.http_reqs?.values.count, 0)],
        ['Débit', `${number(metrics.http_reqs?.values.rate)} req/s`],
        ['Erreurs HTTP', percent(metrics.http_req_failed?.values.rate)],
        ['Servies par Redis', percent(metrics.cache_hit_rate?.values.rate)],
    ];
    const checks = percent(metrics.checks?.values.rate);
    const header = ['Requête', 'Moyenne', '95 % sous', 'Maximum', 'Bilan'];
    const cells = rows.map(row => [row.label, ...['avg', 'p(95)', 'max'].map(key => Number.isFinite(row.values[key]) ? `${number(row.values[key])} ms` : '—'), row.status]);
    const widths = header.map((title, i) => Math.max(title.length, ...cells.map(row => row[i].length)));
    const line = row => row.map((cell, i) => i > 0 && i < 4 ? cell.padStart(widths[i]) : cell.padEnd(widths[i])).join('  ');
    const text = [
        '', 'RÉSERVIO · RAPPORT DE PERFORMANCE', '='.repeat(74),
        verdict, subtitle, `${profileLabel} | ${number(data.state?.testRunDurationMs / 1000)} s`, '',
        ...stats.map(([label, value]) => `${label.padEnd(22)} ${value}`),
        `Vérifications valides  ${checks}`, '',
        `TEMPS DE RÉPONSE — objectif : 95 % des réponses en moins de ${p95} ms`,
        line(header), '-'.repeat(74), ...cells.map(line), '',
        '« 95 % sous » = p95 : 95 % des réponses sont plus rapides que ce temps.',
        'Redis : part des réponses en cache ; 0 % peut aussi indiquer un cache désactivé.',
        ...(failed.length ? ['', 'OBJECTIFS NON RESPECTÉS', ...failed.map(item => `  - ${item}`)] : []),
        '', 'Test court : résultat indicatif. Utiliser la montée en charge pour comparer.',
        'Durées HTTP (API + base/cache), hors affichage du navigateur.', '',
    ].join('\n');
    const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Réservio — rapport k6</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#182538;font:16px/1.5 system-ui,sans-serif}main{max-width:1080px;margin:48px auto;padding:0 24px}header{margin-bottom:26px}.eyebrow{font-size:12px;letter-spacing:2px;color:#526174;font-weight:700}h1{font-size:32px;line-height:1.2;margin:12px 0}h2{font-size:20px;margin:0 0 8px}p{margin:8px 0}.muted{color:#5d6878;font-size:14px}.verdict{border-left:5px solid ${success ? '#18704e' : '#b14d19'};background:${success ? '#e5f4ed' : '#fff1df'};padding:22px;border-radius:10px;margin:24px 0}.verdict strong{font-size:22px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:24px 0}.card,section{background:white;border:1px solid #dfe5ec;border-radius:12px;padding:22px}.card span{display:block;color:#526174;font-size:14px}.card strong{display:block;font-size:28px;margin-top:8px;font-variant-numeric:tabular-nums}.table{overflow-x:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;margin:20px 0}th,td{text-align:right;padding:15px 12px;border-bottom:1px solid #e6eaf0;font-variant-numeric:tabular-nums}th{font-size:13px;color:#526174}th:first-child,td:first-child{text-align:left;padding-left:0}.p95{font-weight:750;background:#f4f7fb}.ok{color:#18704e;font-weight:700}.bad{color:#a44015;font-weight:700}details{margin-top:24px}summary{cursor:pointer;font-weight:650}footer{margin:24px 0;color:#5d6878;font-size:13px}@media(max-width:700px){main{margin:24px auto;padding:0 16px}.stats{grid-template-columns:repeat(2,1fr)}h1{font-size:26px}.card{padding:16px}.card strong{font-size:24px}}@media print{body{background:white}main{margin:0}.stats{grid-template-columns:repeat(4,1fr)}details{display:none}}
</style></head><body><main>
<header><div class="eyebrow">RÉSERVIO / K6</div><h1>Les performances, en un regard.</h1><p class="muted">${escape(profileLabel)} · Durée : ${number(data.state?.testRunDurationMs / 1000)} s · ${escape(date)} (UTC)</p></header>
<div class="verdict"><strong>${escape(verdict)}</strong><p>${escape(subtitle)}</p></div>
<div class="stats">${stats.map(([label, value]) => `<div class="card"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`).join('')}</div>
<section><h2>Temps de réponse</h2><p class="muted">Objectif : 95 % des réponses en moins de <strong>${p95} ms</strong>.</p>
<div class="table"><table><thead><tr>${header.map((title, i) => `<th${i === 2 ? ' class="p95"' : ''}>${escape(title)}</th>`).join('')}</tr></thead><tbody>${cells.map((row, index) => `<tr>${row.map((cell, i) => `<td class="${i === 2 ? 'p95' : i === 4 ? rows[index].status === 'OK' ? 'ok' : 'bad' : ''}">${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p><strong>Comment lire « 95 % sous » ?</strong> Si la valeur est 80 ms, 95 % des réponses arrivent en 80 ms ou moins.</p>
<p class="muted">Vérifications fonctionnelles valides : ${escape(checks)}. Erreurs HTTP attendues : moins de 1 %.</p>
${failed.length ? `<h2>Objectifs non respectés</h2><ul>${failed.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : ''}
<details><summary>Détails supplémentaires : médiane et p99</summary><div class="table"><table><thead><tr><th>Requête</th><th>Médiane</th><th>p99</th></tr></thead><tbody>${rows.map(row => `<tr><td>${escape(row.label)}</td><td>${number(row.values.med)} ms</td><td>${number(row.values['p(99)'])} ms</td></tr>`).join('')}</tbody></table></div></details></section>
<footer><p>Durées HTTP : API + MongoDB ou Redis, hors affichage du navigateur. Le total inclut la vérification initiale.</p><p>Redis indique la part des réponses en cache ; 0 % peut aussi indiquer que le cache est indisponible ou désactivé.</p><p>Un test court donne une indication. Utiliser une montée en charge et les mêmes données pour comparer les performances.</p></footer>
</main></body></html>`;
    return { text, html };
}
