import { useEffect, useState } from 'react';
import { request } from '../../shared/api.js';
import { getToken, saveToken, clearToken } from './session.js';
import { demoAccounts } from './demoAccounts.js';

export default function useAuth(mode) {
    const [session, setSession] = useState(null);
    const [restoring, setRestoring] = useState(true);
    const utilisateur = session?.mode === mode ? session.utilisateur : null;
    useEffect(() => {
        let active = true;
        setSession(null); setRestoring(true);
        const ended = () => setSession(null);
        window.addEventListener('reservio-session-ended', ended);
        (async () => {
            try {
                if (mode === 'api' && getToken()) {
                    const result = await request('auth/session');
                    if (active) setSession({ mode, ...result });
                }
            } catch { /* La page de connexion permettra de réessayer. */ }
            finally { if (active) setRestoring(false); }
        })();
        return () => { active = false; window.removeEventListener('reservio-session-ended', ended); };
    }, [mode]);
    useEffect(() => {
        if (!session?.expiresAt) return;
        const timer = setTimeout(() => { setSession(null); clearToken(); }, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
        return () => clearTimeout(timer);
    }, [session]);
    async function login(input, action = 'connexion') {
        if (mode === 'demo') {
            const user = demoAccounts().find(account => account.role === input.role && account.actif);
            if (!user) throw new Error('Aucun compte actif pour ce rôle de démonstration.');
            setSession({ mode, utilisateur: user });
            return user;
        }
        const result = await request(`auth/${action}`, 'POST', input);
        saveToken(result.token);
        setSession({ mode, utilisateur: result.utilisateur, expiresAt: result.expiresAt });
        return result.utilisateur;
    }
    async function logout() {
        if (mode === 'api') {
            try { await request('auth/deconnexion', 'POST'); }
            catch (error) { if (![401, 403].includes(error.status)) throw error; }
            clearToken();
        }
        setSession(null);
    }
    return { utilisateur, login, logout, restoring };
}
