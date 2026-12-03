// Clé historique conservée pour reprendre les sessions partenaires existantes.
const KEY = 'reservio-partner-token';
let provider;
export const configureTokenProvider = value => { provider = value; sessionStorage.removeItem(KEY); };
export const getToken = () => provider ? provider.token : sessionStorage.getItem(KEY);
export async function freshToken() { if (provider?.authenticated) await provider.updateToken(30); return getToken(); }
export function saveToken(token) { sessionStorage.setItem(KEY, token); }
export function clearToken() {
    provider?.clearToken();
    sessionStorage.removeItem(KEY);
    window.dispatchEvent(new Event('reservio-session-ended'));
}
