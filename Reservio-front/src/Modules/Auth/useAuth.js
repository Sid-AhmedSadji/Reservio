import { useEffect, useState } from 'react';
import { request } from '../../shared/api.js';
import { getToken, saveToken, clearToken } from './session.js';

export default function useAuth() {
    const [session, setSession] = useState(null);
    const [restoring, setRestoring] = useState(true);
    const utilisateur = session?.utilisateur || null;
    useEffect(() => {
        let active = true;
        const ended = () => setSession(null);
        window.addEventListener('reservio-session-ended', ended);
        (async () => {
            try {
                if (getToken()) {
                    const result = await request('auth/session');
                    if (active) setSession(result);
                }
            } catch { /* La page de connexion permettra de réessayer. */ }
            finally { if (active) setRestoring(false); }
        })();
        return () => { active = false; window.removeEventListener('reservio-session-ended', ended); };
    }, []);
    useEffect(() => {
        if (!session?.expiresAt) return;
        const timer = setTimeout(clearToken, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
        return () => clearTimeout(timer);
    }, [session]);
    async function login(input, action = 'connexion') {
        const result = await request(`auth/${action}`, 'POST', input);
        saveToken(result.token);
        setSession({ utilisateur: result.utilisateur, expiresAt: result.expiresAt });
        return result.utilisateur;
    }
    async function logout() {
        try { await request('auth/deconnexion', 'POST'); }
        catch (error) { if (![401, 403].includes(error.status)) throw error; }
        clearToken();
        setSession(null);
    }
    return { utilisateur, login, logout, restoring };
}
