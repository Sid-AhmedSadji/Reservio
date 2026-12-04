const store = require('../../../shared/store');
const { loop } = require('../../../shared/resilience');
const { tick } = require('./activities');

// MongoDB retains the state; restarting resumes unfinished bookings.
function startSagaWorker() {
    return loop(async () => {
        for (const saga of await store.all('saga')) {
            if (['CANCELLED', 'EXPIRED'].includes(saga.state) || (saga.state === 'CONFIRMED' && !saga.cancelRequested)) continue;
            try { await tick(saga._id); }
            catch (error) { console.error('Reservation retry', saga._id, error.message); }
        }
    });
}
module.exports = { startSagaWorker };
