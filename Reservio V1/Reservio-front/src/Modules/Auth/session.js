// Clé historique conservée pour reprendre les sessions partenaires existantes.
const KEY = 'reservio-partner-token';
export const getToken = () => sessionStorage.getItem(KEY);
export function saveToken(token) { sessionStorage.setItem(KEY, token); }
export function clearToken() {
    sessionStorage.removeItem(KEY);
    window.dispatchEvent(new Event('reservio-session-ended'));
}
