const { Kafka, logLevel } = require('kafkajs');
const { validate, topics } = require('./messages');
const { readFileSync } = require('node:fs');
const kafka = new Kafka({
    clientId: `reservio-${process.env.SERVICE_NAME}`,
    brokers: (process.env.KAFKA_BROKERS || 'kafka:9092').split(','),
    logLevel: logLevel.ERROR, connectionTimeout: 3000, requestTimeout: 5000,
    retry: { initialRetryTime: 300, retries: 8, maxRetryTime: 10000, restartOnFailure: async () => true },
    ...(process.env.KAFKA_TLS_CA ? { ssl: { ca: [readFileSync(process.env.KAFKA_TLS_CA, 'utf8')],
        cert: readFileSync(process.env.KAFKA_TLS_CERT, 'utf8'), key: readFileSync(process.env.KAFKA_TLS_KEY, 'utf8') } } : {}),
});
async function connectBus(service, subscriptions, handler) {
    const producer = kafka.producer({ idempotent: true, maxInFlightRequests: 1 });
    await producer.connect();
    const send = async value => {
        validate(value);
        await producer.send({ topic: value.topic, acks: -1, messages: [{ key: value.aggregateId, value: JSON.stringify(value), headers: { correlationId: value.correlationId } }] });
    };
    let consumer;
    if (subscriptions.length) {
        consumer = kafka.consumer({ groupId: `reservio-${service}-v1`, sessionTimeout: 30000 });
        await consumer.connect();
        await consumer.subscribe({ topics: subscriptions, fromBeginning: true });
        await consumer.run({ eachMessage: async ({ message: record, topic }) => {
            let value;
            try { value = validate(JSON.parse(record.value.toString())); if (value.topic !== topic) throw new Error('Topic incohérent.'); }
            catch (error) {
                await producer.send({ topic: 'reservio.dead-letter', acks: -1, messages: [{ key: record.key, value: JSON.stringify({ topic, reason: error.message, raw: record.value.toString() }) }] });
                return;
            }
            await handler(value);
        } });
    }
    return { send, close: async () => { await consumer?.disconnect(); await producer.disconnect(); } };
}
async function initializeTopics() {
    const admin = kafka.admin(); await admin.connect();
    try { await admin.createTopics({ waitForLeaders: true, topics: [...topics, 'reservio.dead-letter'].map(topic => ({ topic, numPartitions: 24, replicationFactor: Number(process.env.KAFKA_REPLICATION_FACTOR || 3), configEntries: [{ name: 'min.insync.replicas', value: process.env.KAFKA_MIN_ISR || '2' }] })) }); }
    finally { await admin.disconnect(); }
}
module.exports = { connectBus, initializeTopics };
