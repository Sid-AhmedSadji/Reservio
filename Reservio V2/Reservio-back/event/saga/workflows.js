const { proxyActivities, sleep, continueAsNew, workflowInfo } = require('@temporalio/workflow');
const { tick } = proxyActivities({
    startToCloseTimeout: '10 seconds',
    retry: { initialInterval: '1 second', backoffCoefficient: 2, maximumInterval: '30 seconds' },
});
async function reservationSaga(id) {
    for (let count = 0; count < 300; count++) {
        const result = await tick(id);
        if (result.done) return result;
        await sleep('1 second');
        if (workflowInfo().continueAsNewSuggested) break;
    }
    return continueAsNew(id);
}
module.exports = { reservationSaga };
