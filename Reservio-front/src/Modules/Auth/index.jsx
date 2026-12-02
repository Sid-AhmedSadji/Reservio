import React, { useEffect, useState } from 'react';
import { ShieldCheck, LogIn, LogOut } from 'lucide-react';
import { request } from '../../shared/api.js';
import { roleLabels } from './permissions.js';

export default function AuthPage({ mode, utilisateur, login, logout, onAuthenticated }) {
    const [action, setAction] = useState('connexion');
    const [installation, setInstallation] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let active = true;
        if (mode === 'api') request('auth/installation').then(result => { if (active) setInstallation(result); }).catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [mode]);
    async function run(task) {
        setError(''); setBusy(true);
        try { await task(); } catch (e) { setError(e.message); } finally { setBusy(false); }
    }
    const title = action === 'inscription' ? 'Créer mon compte usager' : action === 'installation' ? 'Créer le premier administrateur' : 'Connexion';
    return <><div className="page-title"><div><p className="eyebrow">UN SEUL ACCÈS À RÉSERVIO</p><h1>{utilisateur ? 'Mon compte' : 'Bienvenue chez Réservio'}</h1><p>Administrateurs, partenaires et usagers : chacun son espace.</p></div></div><section className="panel partner-panel"><ShieldCheck size={36}/>
        {utilisateur ? <><h2>{utilisateur.nom}</h2><p>{utilisateur.email} · {roleLabels[utilisateur.role]}</p><div className="tools"><button className="primary" onClick={() => onAuthenticated(utilisateur)}>Accéder à mon espace</button><button className="secondary" disabled={busy} onClick={() => run(logout)}><LogOut size={18}/>Se déconnecter</button></div></> : mode === 'demo' ? <><h2>Choisir un profil de démonstration</h2><p>Ces profils utilisent uniquement les données locales. Passez en API locale pour vous connecter à votre vrai compte.</p><div className="demo-profiles">{Object.entries(roleLabels).map(([role, label]) => <button className="secondary" disabled={busy} key={role} onClick={() => run(async () => onAuthenticated(await login({ role }))) }>{label}</button>)}</div></> : <>
            <h2>{title}</h2>{action === 'installation' && <p className="notice">Le code d’installation est défini par l’administrateur du serveur dans ADMIN_SETUP_TOKEN. Cette étape n’est disponible qu’avant la création du premier administrateur.</p>}
            <form key={action} onSubmit={event => {
                event.preventDefault(); const input = Object.fromEntries(new FormData(event.currentTarget));
                run(async () => onAuthenticated(await login(input, action)));
            }}><div className="form-grid">{action !== 'connexion' && <label className="wide">Nom<input name="nom" autoComplete="name" maxLength={120} required/></label>}
                <label className="wide">E-mail<input name="email" type="email" autoComplete="username" maxLength={254} required/></label>
                <label className="wide">Mot de passe<input name="motDePasse" type="password" autoComplete={action === 'connexion' ? 'current-password' : 'new-password'} minLength={action === 'connexion' ? undefined : 12} maxLength={256} required/>{action !== 'connexion' && <small>12 caractères minimum.</small>}</label>
                {action === 'installation' && <label className="wide">Code d’installation<input name="codeInstallation" type="password" autoComplete="off" required/></label>}
            </div><button className="primary" disabled={busy}><LogIn size={18}/>{busy ? 'Veuillez patienter…' : title}</button></form>
            <div className="auth-links"><button className="text-button" disabled={busy} onClick={() => { setAction(action === 'inscription' ? 'connexion' : 'inscription'); setError(''); }}>{action === 'inscription' ? 'Déjà inscrit ? Se connecter' : 'Créer un compte usager'}</button>{action !== 'connexion' && <button className="text-button" disabled={busy} onClick={() => setAction('connexion')}>Retour à la connexion</button>}{installation?.necessaire && action !== 'installation' && <button className="text-button" disabled={busy} onClick={() => setAction('installation')}>Première installation : créer l’administrateur</button>}</div>
        </>}{error && <p className="error" role="alert">{error}</p>}</section></>;
}
