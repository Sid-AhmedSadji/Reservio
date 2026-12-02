import React, { useEffect, useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { request } from '../../shared/api.js';
import { ResourceForm } from '../../shared/components.jsx';
import { roleLabels } from '../Auth/permissions.js';
import { demoAccounts, createDemoAccount, toggleDemoAccount } from '../Auth/demoAccounts.js';
const accountModule = { singular: 'un compte', fields: [{ name: 'nom', label: 'Nom', required: true }, { name: 'email', label: 'E-mail', type: 'email', required: true }, { name: 'motDePasse', label: 'Mot de passe initial (12 caractères minimum)', type: 'password', minLength: 12, required: true }, { name: 'role', label: 'Rôle', options: ['partenaire', 'usager', 'admin'] }] };
export default function Administration({ mode }) {
    const [accounts, setAccounts] = useState([]);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [query, setQuery] = useState('');
    async function load() { setAccounts(mode === 'demo' ? demoAccounts() : await request('auth/comptes')); }
    useEffect(() => { let active = true; (async () => { try { const data = mode === 'demo' ? demoAccounts() : await request('auth/comptes'); if (active) setAccounts(data); } catch (e) { if (active) setError(e.message); } })(); return () => { active = false; }; }, [mode]);
    async function toggle(account) {
        setError(''); setBusy(true);
        try { if (mode === 'demo') toggleDemoAccount(account); else await request('auth/comptes', 'PATCH', { actif: !account.actif }, account._id); await load(); }
        catch (e) { setError(e.message); } finally { setBusy(false); }
    }
    return <><div className="page-title"><div><p className="eyebrow">ESPACE ADMINISTRATEUR</p><h1>Gestion des comptes</h1><p>Créez les accès partenaires et accompagnez vos usagers.</p></div><button className="primary" onClick={() => setCreating(true)}><Plus size={18}/>Créer un compte</button></div>
        {mode === 'demo' && <p className="notice">Simulation locale : les mots de passe saisis ne sont pas enregistrés.</p>}
        {error && <p className="error" role="alert">{error}</p>}<section className="panel"><div className="toolbar"><h2><Users size={18}/> {accounts.length} comptes</h2><input className="account-search" aria-label="Rechercher un compte" placeholder="Nom ou e-mail…" value={query} onChange={e => setQuery(e.target.value)}/></div><div className="table-wrap"><table><thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th>État</th><th>Action</th></tr></thead><tbody>{accounts.filter(account => `${account.nom} ${account.email}`.toLowerCase().includes(query.toLowerCase())).map(account => <tr key={account._id}><td>{account.nom}</td><td>{account.email}</td><td>{roleLabels[account.role]}</td><td><span className={`badge ${account.actif ? 'confirmee' : 'annulee'}`}>{account.actif ? 'Actif' : 'Désactivé'}</span></td><td>{account.role !== 'admin' ? <button className="secondary" disabled={busy} onClick={() => toggle(account)}>{account.actif ? 'Désactiver' : 'Réactiver'}</button> : 'Compte protégé'}</td></tr>)}</tbody></table></div>{!accounts.length && <p className="empty">Aucun compte à afficher.</p>}</section>
        {creating && <ResourceForm module={accountModule} data={{}} onClose={() => setCreating(false)} onSave={async input => { if (input.motDePasse.length < 12) throw new Error('Le mot de passe doit contenir au moins 12 caractères.'); if (mode === 'demo') createDemoAccount(input); else await request('auth/comptes', 'POST', input); await load(); }}/>}</>;
}
