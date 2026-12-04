import Keycloak from 'keycloak-js';
import { configureTokenProvider } from './session.js';
let initialization;
export function initializeOidc() {
    return initialization ||= (async () => {
        const response = await fetch('/API/V2/auth/config');
        if (response.status === 404) return null; // Previous V2 remains usable.
        if (!response.ok) throw new Error('Connexion au service d’identité indisponible.');
        const config = await response.json();
        if (config.mode !== 'oidc') return null;
        const client = new Keycloak({ url: config.url, realm: config.realm, clientId: config.clientId });
        await client.init({ onLoad: 'check-sso', pkceMethod: 'S256', responseMode: 'query', checkLoginIframe: false });
        configureTokenProvider(client);
        return client;
    })();
}
