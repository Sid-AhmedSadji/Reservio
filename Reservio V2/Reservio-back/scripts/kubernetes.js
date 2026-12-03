// Application manifests only: provision the data plane and certificates first.
const fs = require('node:fs'); const path = require('node:path');
const dir = path.join(__dirname, '../k8s'); fs.mkdirSync(dir, { recursive: true });
const replicas = { gateway: 3, identity: 2, partners: 2, catalogue: 2, reservations: 3, payments: 2, notifications: 2 };
const resources = [{ apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'reservio' } }];
const config = { NODE_ENV: 'production', PORT: '3000', TLS_DIR: '/certs', KAFKA_BROKERS: 'kafka:9092,kafka2:9092,kafka3:9092',
    KAFKA_TLS_CA: '/certs/ca.crt', KAFKA_TLS_CERT: '/certs/tls.crt', KAFKA_TLS_KEY: '/certs/tls.key',
    OIDC_ISSUER: 'https://reservio.example.invalid/identity/realms/reservio', OIDC_PUBLIC_URL: 'https://reservio.example.invalid/identity',
    OIDC_JWKS_URL: 'https://keycloak:8443/identity/realms/reservio/protocol/openid-connect/certs', KEYCLOAK_INTERNAL_URL: 'https://keycloak:8443/identity',
    TEMPORAL_ADDRESS: 'temporal:7233', REDIS_URL: 'redis://redis:6379', ELASTICSEARCH_URL: 'http://elasticsearch:9200', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://otel-collector:4318',
    ...Object.fromEntries(Object.keys(replicas).filter(n => n !== 'gateway').map(n => [n.toUpperCase() + '_URL', `https://${n}:3000`])) };
resources.push({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'reservio-config', namespace: 'reservio' }, data: config });
for (const [name, count] of Object.entries(replicas)) {
    const labels = { app: name, system: 'reservio' };
    const probe = route => ({ exec: { command: ['node', '-e', `require('./event/shared/tls').tlsFetch('https://${name}:3000/${route}').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`] }, timeoutSeconds: 5, periodSeconds: 10 });
    resources.push({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name, namespace: 'reservio' }, spec: { replicas: count, selector: { matchLabels: labels },
        strategy: { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } }, template: { metadata: { labels }, spec: {
            automountServiceAccountToken: false, terminationGracePeriodSeconds: 30,
            topologySpreadConstraints: [{ maxSkew: 1, topologyKey: 'kubernetes.io/hostname', whenUnsatisfiable: 'ScheduleAnyway', labelSelector: { matchLabels: labels } }],
            securityContext: { runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000 },
            containers: [{ name, image: `registry.example.invalid/reservio/${name}:v2`, ports: [{ containerPort: 3000, name: 'https' }],
                env: [{ name: 'SERVICE_NAME', value: name }], envFrom: [{ configMapRef: { name: 'reservio-config' } }, { secretRef: { name: `reservio-${name}-env` } }],
                securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
                resources: { requests: { cpu: '100m', memory: name === 'reservations' ? '384Mi' : '128Mi' }, limits: { cpu: '1', memory: name === 'reservations' ? '768Mi' : '256Mi' } },
                startupProbe: { ...probe('health'), failureThreshold: 30 }, readinessProbe: probe('health'), livenessProbe: probe('live'),
                volumeMounts: [{ name: 'tls', mountPath: '/certs', readOnly: true }] }],
            volumes: [{ name: 'tls', secret: { secretName: `reservio-${name}-tls`, defaultMode: 288 } }],
        } } } });
    resources.push({ apiVersion: 'v1', kind: 'Service', metadata: { name, namespace: 'reservio' }, spec: { type: 'ClusterIP', selector: labels, ports: [{ name: 'https', port: 3000, targetPort: 'https' }] } });
    resources.push({ apiVersion: 'policy/v1', kind: 'PodDisruptionBudget', metadata: { name, namespace: 'reservio' }, spec: { maxUnavailable: 1, selector: { matchLabels: labels } } });
}
resources.push({ apiVersion: 'autoscaling/v2', kind: 'HorizontalPodAutoscaler', metadata: { name: 'catalogue', namespace: 'reservio' }, spec: {
    scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: 'catalogue' }, minReplicas: 2, maxReplicas: 20,
    metrics: [{ type: 'Resource', resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: 65 } } }], behavior: { scaleDown: { stabilizationWindowSeconds: 300 } } } });
resources.push({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'private-applications', namespace: 'reservio' }, spec: {
    podSelector: { matchLabels: { system: 'reservio' } }, policyTypes: ['Ingress'], ingress: [
        { from: [{ podSelector: { matchLabels: { system: 'reservio' } } }], ports: [{ protocol: 'TCP', port: 3000 }] },
        { from: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'monitoring' } } }], ports: [{ protocol: 'TCP', port: 3000 }] },
    ] } });
fs.writeFileSync(path.join(dir, 'applications.json'), JSON.stringify({ apiVersion: 'v1', kind: 'List', items: resources }, null, 2));
for (const region of ['paris', 'francfort']) {
    fs.mkdirSync(path.join(dir, region), { recursive: true });
    fs.writeFileSync(path.join(dir, region, 'kustomization.yaml'), `resources:\n  - ../applications.json\npatches:\n  - target:\n      kind: Deployment\n    patch: |-\n      - op: add\n        path: /spec/template/spec/nodeSelector\n        value:\n          topology.kubernetes.io/region: ${region}\n`);
}
console.log('Manifests applicatifs générés ; registre, DNS, secrets et infrastructure à configurer avant déploiement.');
