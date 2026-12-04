const { Worker, NativeConnection } = require('@temporalio/worker');
const { Client, Connection, WorkflowExecutionAlreadyStartedError } = require('@temporalio/client');
const store = require('../shared/store');
const { loop } = require('../shared/resilience');
const activities = require('./activities');
async function startSagaWorker() {
    const address = process.env.TEMPORAL_ADDRESS || 'temporal:7233';
    const connection = await NativeConnection.connect({ address });
    const clientConnection = await Connection.connect({ address });
    const client = new Client({ connection: clientConnection });
    const worker = await Worker.create({ connection, taskQueue: 'reservio-reservations', workflowsPath: require.resolve('./workflows'), activities,
        maxConcurrentActivityTaskExecutions: 8, maxConcurrentWorkflowTaskExecutions: 8 });
    const running = worker.run();
    running.catch(error => { console.error(error.message); process.exit(1); });
    // A DB row is the durable start intent. If Temporal was unavailable after
    // commit, this dispatcher starts the workflow when it becomes reachable.
    const stopDispatch = loop(async () => {
        const rows = await store.all('saga');
        for (const saga of rows.filter(s => !['CANCELLED', 'EXPIRED'].includes(s.state) && (s.state !== 'CONFIRMED' || s.cancelRequested))) {
            const generation = saga.cancelRequested && saga.state === 'CONFIRMED' ? 'cancel' : 'booking';
            try {
                await client.workflow.start('reservationSaga', { taskQueue: 'reservio-reservations', workflowId: `${generation}-${saga._id}`, args: [saga._id],
                    workflowIdReusePolicy: 'ALLOW_DUPLICATE_FAILED_ONLY' });
            } catch (error) { if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error; }
        }
    }, 1000);
    return async () => { await stopDispatch(); worker.shutdown(); await running; await clientConnection.close(); await connection.close(); };
}
module.exports = { startSagaWorker };
