if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    const { NodeSDK } = require('@opentelemetry/sdk-node');
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
    const sdk = new NodeSDK({ serviceName: `reservio-${process.env.SERVICE_NAME}`, traceExporter: new OTLPTraceExporter(),
        instrumentations: [
            new (require('@opentelemetry/instrumentation-http').HttpInstrumentation)(),
            new (require('@opentelemetry/instrumentation-express').ExpressInstrumentation)(),
            new (require('@opentelemetry/instrumentation-pg').PgInstrumentation)(),
            new (require('@opentelemetry/instrumentation-kafkajs').KafkaJsInstrumentation)(),
            new (require('@opentelemetry/instrumentation-undici').UndiciInstrumentation)(),
        ] });
    sdk.start(); process.once('SIGTERM', () => sdk.shutdown().catch(() => {}));
}
