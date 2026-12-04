const test = require('node:test');
const assert = require('node:assert/strict');
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/security-unit-tests';
const { publicOffer, searchFilter } = require('../services/catalogue');
const { errorHandler, fail } = require('../shared/http');

test('public catalogue never exposes private or future internal fields', () => {
    const result = publicOffer({ _id: '123', titre: 'Paris', prix: 10, partenaireId: 'owner', emailPartenaire: 'private@example.test', confirmationSimulation: 'refuse', pendingEvents: [], futureSecret: 'secret' });
    assert.deepEqual(result, { _id: '123', titre: 'Paris', prix: 10, partenaireId: 'owner' });
});
test('search rejects operators and bounds input; regex is literal', () => {
    assert.throws(() => searchFilter({ $ne: null }, ''), { status: 400 });
    assert.throws(() => searchFilter('a'.repeat(201), ''), { status: 400 });
    assert.equal(searchFilter('', '.*').zone.$regex, '\\.\\*');
});
test('database, parser and dependency errors do not disclose contents', () => {
    for (const error of [Object.assign(new Error('secret database value'), { code: 11000 }), Object.assign(new Error('secret submitted body'), { status: 400 }), Object.assign(new Error('secret remote URL'), { status: 503 })]) {
        const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
        errorHandler(error, {}, res, () => assert.fail('Unexpected next'));
        assert.ok(!JSON.stringify(res.body).includes('secret'));
        assert.ok(res.code >= 400);
    }
});
test('controlled validation errors remain useful to users', () => {
    let error;
    try { fail(400, 'Prix invalide.'); } catch (e) { error = e; }
    const res = { status() { return this; }, json(body) { assert.equal(body.message, 'Prix invalide.'); } };
    errorHandler(error, {}, res, () => assert.fail());
});
