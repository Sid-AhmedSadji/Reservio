import { freshToken, clearToken } from '../Modules/Auth/session.js';
export async function request(resource, method = 'GET', body, id) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
        const token = await freshToken();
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
        if (error.name === 'AbortError') throw new Error('Le service met trop de temps à répondre. Réessayez dans quelques instants.');
        if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('Service temporairement inaccessible. Vérifiez votre connexion puis réessayez.');
        throw error;
    } finally { clearTimeout(timeout); }
}
