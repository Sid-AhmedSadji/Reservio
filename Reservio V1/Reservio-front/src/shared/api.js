import { getToken, clearToken } from '../Modules/Auth/session.js';
export async function request(resource, method = 'GET', body, id) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
        const token = getToken();
        const response = await fetch(`${import.meta.env?.VITE_API_BASE || '/API/V1'}/${resource}${id ? `/${encodeURIComponent(id)}` : ''}`, {
            method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body ? JSON.stringify(body) : undefined, signal: controller.signal,
        });
        const data = response.status === 204 ? null : await response.json();
        if (!response.ok) {
            if (response.status === 401) clearToken();
            throw Object.assign(new Error(data?.message || (data?.statut === 'refuse' ? 'Le prestataire simulé a refusé la demande. Le refus a été enregistré.' : `Erreur API (${response.status})`)), { status: response.status });
        }
        return data;
    } catch (error) {
        if (error.name === 'AbortError') throw new Error('L’API ne répond pas. Vérifiez le serveur et MongoDB.');
        if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('API inaccessible. Démarrez le backend Reservio et vérifiez la connexion MongoDB.');
        throw error;
    } finally { clearTimeout(timeout); }
}
