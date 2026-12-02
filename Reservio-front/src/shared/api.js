import { getToken, clearToken } from '../Modules/Auth/session.js';
import { seed } from './demo.js';
const STORAGE = 'reservio-demo-v1';
export function readDemo() {
    const saved = localStorage.getItem(STORAGE);
    const data = saved ? JSON.parse(saved) : seed();
    data.reservation = data.reservation.filter(row => !row.expiresAt || new Date(row.expiresAt).getTime() > Date.now());
    if (saved) localStorage.setItem(STORAGE, JSON.stringify(data));
    return data;
}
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
        if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('API inaccessible. Démarrez Reservio ou activez le mode démonstration.');
        throw error;
    } finally { clearTimeout(timeout); }
}
export function mutateDemo(resource, method, body, id, utilisateur) {
    if (resource === 'reservation' && (method === 'POST' || (method === 'PATCH' && Object.hasOwn(body || {}, 'status'))) && utilisateur?.role !== 'partenaire') throw new Error('Connectez-vous comme partenaire pour créer une réservation ou modifier son statut.');
    if (!utilisateur) throw new Error('Connexion obligatoire.');
    const data = readDemo();
    if (utilisateur.role === 'usager') {
        if (resource !== 'paiement' || method !== 'POST') throw new Error('Action non autorisée pour un usager.');
        const owned = data.reservation.find(row => row._id === body?.reservationId && row.usagerId === utilisateur._id);
        if (!owned) throw new Error('Réservation introuvable.');
    }
    if (body?.scenario === 'indisponible') throw new Error('Le prestataire simulé est indisponible.');
    if (resource === 'paiement' && body?.reservationId && !data.reservation.some(row => row._id === body.reservationId)) throw new Error('La réservation a expiré ou a été supprimée.');
    let row;
    if (method === 'DELETE') data[resource] = data[resource].filter(item => item._id !== id);
    else {
        row = { ...body, _id: id || Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('') };
        if (resource === 'paiement' || resource === 'notification') {
            row.statut = body.scenario || (resource === 'paiement' ? 'accepte' : 'envoye');
            delete row.scenario;
        }
        if (resource === 'reservation' && method === 'POST') {
            row.partenaireId = utilisateur._id; row.status = body.status || 'en_attente';
            row.createdAt = new Date().toISOString(); row.expiresAt = new Date(new Date(row.createdAt).getTime() + 15 * 60 * 1000).toISOString();
        }
        if (resource === 'paiement' && body.reservationId) row.usagerId = data.reservation.find(item => item._id === body.reservationId)?.usagerId;
        if (resource === 'paiement' && row.statut === 'accepte' && body.reservationId) {
            const reservation = data.reservation.find(item => item._id === body.reservationId);
            delete reservation.expiresAt; reservation.paidAt = new Date().toISOString();
        }
        if (method === 'PATCH') data[resource] = data[resource].map(item => item._id === id ? { ...item, ...row } : item);
        else data[resource].push(row);
    }
    localStorage.setItem(STORAGE, JSON.stringify(data));
    if (row?.statut === 'refuse') throw new Error('Demande refusée par le prestataire simulé. Le refus a été enregistré.');
    return row;
}
