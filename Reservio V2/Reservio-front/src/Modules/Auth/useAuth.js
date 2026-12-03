import { useEffect, useState } from 'react';
import { request } from '../../shared/api.js';
import { getToken, saveToken, clearToken } from './session.js';
import { initializeOidc } from './oidc.js';

export default function useAuth() {
    const [session, setSession] = useState(null);
    const [restoring, setRestoring] = useState(true);
    const [oidc, setOidc] = useState(null);
    const [authError, setAuthError] = useState('');
    const utilisateur = session?.utilisateur || null;
    useEffect(() => {
        let active = true;
        const ended = () => setSession(null);
        window.addEventListener('reservio-session-ended', ended);
        (async () => {
            try {
                const provider = await initializeOidc();
                if (active) setOidc(provider);
                if (getToken()) {
                    const result = await request('auth/session');
                    if (active) setSession(result);
                }
            } catch (error) { if (active) setAuthError(error.message); }
            finally { if (active) setRestoring(false); }
        })();
        return () => { active = false; window.removeEventListener('reservio-session-ended', ended); };
    }, []);
    useEffect(() => {
        if (!session?.expiresAt || oidc) return;
        const timer = setTimeout(clearToken, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
        return () => clearTimeout(timer);
    }, [session, oidc]);
    async function login(input, action = 'connexion') {
        if (oidc) { await (action === 'inscription' ? oidc.register({ redirectUri: location.origin }) : oidc.login({ redirectUri: location.origin })); return null; }
        const result = await request(`auth/${action}`, 'POST', input);
        saveToken(result.token);
        setSession({ utilisateur: result.utilisateur, expiresAt: result.expiresAt });
        return result.utilisateur;
    }
    async function logout() {
        if (oidc) { await oidc.logout({ redirectUri: location.origin }); return; }
        try { await request('auth/deconnexion', 'POST'); }
        catch (error) { if (![401, 403].includes(error.status)) throw error; }
        clearToken();
        setSession(null);
    }
    return { utilisateur, login, logout, restoring, oidc: !!oidc, authError };
}
