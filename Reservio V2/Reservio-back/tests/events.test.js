const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decide } = require('../services/reservations/saga/state');
const { Dependency } = require('../shared/resilience');
const { message, validate } = require('../shared/messages');
const saga = state => ({ state, deadlineAt: new Date(Date.now() + 60000).toISOString() });
test('saga: paiement puis confirmation partenaire obligatoires', () => {
    assert.equal(decide({ ...saga('WAIT_PAYMENT'), paymentRequested: true }).command, 'DebiterClient');
    assert.equal(decide(saga('DEBIT_PENDING'), { type: 'PaiementAccepte' }).command, 'ConfirmerSejour');
    assert.equal(decide(saga('PARTNER_PENDING'), { type: 'SejourConfirmeParPartenaire' }).state, 'CONFIRMED');
});
test('saga: remboursement avant liberation si le partenaire refuse', () => {
    const result = decide(saga('PARTNER_PENDING'), { type: 'SejourRefuseParPartenaire' });
    assert.equal(result.command, 'RembourserClient'); assert.ok(!result.release);
    assert.equal(decide(saga(result.state), { type: 'PaiementRembourse' }).release, true);
    assert.equal(decide(saga(result.state), { type: 'PaiementAccepte' }), null);
});
test('saga: un timeout de debit demande sa neutralisation avant liberation', () => {
    const result = decide({ ...saga('DEBIT_PENDING'), deadlineAt: new Date(0).toISOString() });
    assert.equal(result.command, 'RembourserClient'); assert.ok(!result.release);
    assert.equal(decide({ ...saga('PARTNER_PENDING'), deadlineAt: new Date(0).toISOString() }), null);
});
test('saga: annulation apres confirmation annule le partenaire avant le remboursement', () => {
    assert.equal(decide({ ...saga('CONFIRMED'), cancelRequested: true }).command, 'AnnulerSejour');
    assert.equal(decide(saga('PARTNER_CANCEL_PENDING'), { type: 'SejourAnnuleParPartenaire' }).command, 'RembourserClient');
});
test('saga: expiration sans debit libere directement et les etats terminaux restent stables', () => {
    assert.equal(decide({ ...saga('WAIT_PAYMENT'), deadlineAt: new Date(0).toISOString() }).release, true);
    assert.equal(decide(saga('CANCELLED'), { type: 'PaiementAccepte' }), null);
});
test('resilience: pas de retry aveugle sur une mutation, circuit ouvert puis sonde', async () => {
    let now = 100, calls = 0;
    const dependency = new Dependency({ threshold: 1, cooldown: 10, now: () => now });
    await assert.rejects(dependency.run(async () => { calls++; throw Error('offline'); }));
    await assert.rejects(dependency.run(async () => calls++), { circuitOpen: true });
    assert.equal(calls, 1); now = 111;
    assert.equal(await dependency.run(async () => 'ok'), 'ok');
});
test('resilience: retry exponentiel borne des lectures et cloisonnement', async () => {
    const pauses = []; let calls = 0;
    const dependency = new Dependency({ pause: async ms => pauses.push(ms), retries: 2 });
    assert.equal(await dependency.run(async () => { if (++calls < 3) throw Error('offline'); return 42; }, { idempotent: true }), 42);
    assert.equal(calls, 3); assert.ok(pauses[1] > pauses[0]);
    const limited = new Dependency({ limit: 1 }); let release;
    const running = limited.run(() => new Promise(resolve => { release = resolve; }));
    await assert.rejects(limited.run(async () => 0), { bulkhead: true }); release(); await running;
});
test('messages: enveloppe versionnee et commandes distinctes des evenements', () => {
    const command = message('DebiterClient', 'reservation-1', {});
    assert.match(command.topic, /commands$/); assert.equal(validate(command).id, command.id);
    assert.match(message('PaiementAccepte', 'reservation-1', {}).topic, /events$/);
    assert.throws(() => validate({ ...command, id: '' }));
});
