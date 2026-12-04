import React, { useEffect, useState } from 'react';
import { Plus, Users, Trash2 } from 'lucide-react';
import { request } from '../../shared/api.js';
import { ResourceForm, Modal } from '../../shared/components.jsx';
import { roleLabels } from '../Auth/permissions.js';
const accountModule = { singular: 'un compte', fields: [{ name: 'nom', label: 'Nom', required: true }, { name: 'email', label: 'E-mail', type: 'email', required: true }, { name: 'motDePasse', label: 'Mot de passe initial (12 caractères minimum)', type: 'password', minLength: 12, required: true }, { name: 'role', label: 'Rôle', options: ['partenaire', 'usager', 'admin'] }] };
export default function Administration() {
    const [accounts, setAccounts] = useState([]);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [query, setQuery] = useState('');
    const [deleting, setDeleting] = useState(null);
    const [deleteError, setDeleteError] = useState('');
    const [notice, setNotice] = useState('');
    async function load() { setAccounts(await request('auth/comptes')); }
    useEffect(() => { let active = true; (async () => { try { const data = await request('auth/comptes'); if (active) setAccounts(data); } catch (e) { if (active) setError(e.message); } })(); return () => { active = false; }; }, []);
    async function toggle(account) {
        setError(''); setBusy(true);
        try { await request('auth/comptes', 'PATCH', { actif: !account.actif }, account._id); await load(); }
        catch (e) { setError(e.message); } finally { setBusy(false); }
    }
    async function remove() {
        setDeleteError(''); setBusy(true);
        try {
            await request('auth/comptes', 'DELETE', undefined, deleting._id);
            setAccounts(rows => rows.filter(account => account._id !== deleting._id));
            setNotice('Compte supprimé.');
            setDeleting(null);
        } catch (e) { setDeleteError(e.message); }
        finally { setBusy(false); }
    }
    return <><div className="page-title"><div><p className="eyebrow">ESPACE ADMINISTRATEUR</p><h1>Gestion des comptes</h1><p>Créez les accès partenaires et accompagnez vos usagers.</p></div><button className="primary" onClick={() => setCreating(true)}><Plus size={18}/>Créer un compte</button></div>
        {error && <p className="error" role="alert">{error}</p>}<section className="panel"><div className="toolbar"><h2><Users size={18}/> {accounts.length} comptes</h2><input className="account-search" aria-label="Rechercher un compte" placeholder="Nom ou e-mail…" value={query} onChange={e => setQuery(e.target.value)}/></div><div className="table-wrap"><table><thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th>État</th><th>Action</th></tr></thead><tbody>{accounts.filter(account => `${account.nom} ${account.email}`.toLowerCase().includes(query.toLowerCase())).map(account => <tr key={account._id}><td>{account.nom}</td><td>{account.email}</td><td>{roleLabels[account.role]}</td><td><span className={`badge ${account.actif ? 'confirmee' : 'annulee'}`}>{account.actif ? 'Actif' : 'Désactivé'}</span></td><td>{account.role !== 'admin' ? <div className="row-actions"><button className="secondary" disabled={busy} onClick={() => toggle(account)}>{account.actif ? 'Désactiver' : 'Réactiver'}</button><button className="icon-button danger" aria-label={`Supprimer le compte de ${account.nom}`} title="Supprimer" disabled={busy} onClick={() => { setDeleting(account); setDeleteError(''); setNotice(''); }}><Trash2 size={16}/></button></div> : 'Compte protégé'}</td></tr>)}</tbody></table></div>{!accounts.length && <p className="empty">Aucun compte à afficher.</p>}</section>
        {notice && <p className="notice" role="status">{notice}</p>}
        {deleting && <Modal title="Supprimer ce compte ?" onClose={() => !busy && setDeleting(null)}>
            <p>Supprimer définitivement le compte de <strong>{deleting.nom}</strong> ({deleting.email}) ?</p>
            <p>Cette personne ne pourra plus se connecter. Ses offres, réservations et paiements resteront dans l’historique.</p>
            {deleteError && <p className="error" role="alert">{deleteError}</p>}
            <footer className="dialog-actions">
                <button className="secondary" disabled={busy} onClick={() => setDeleting(null)}>Annuler</button>
                <button className="danger-button" disabled={busy} onClick={remove}>{busy ? 'Suppression…' : 'Supprimer le compte'}</button>
            </footer>
        </Modal>}
        {creating && <ResourceForm module={accountModule} data={{}} onClose={() => setCreating(false)} onSave={async input => { if (input.motDePasse.length < 12) throw new Error('Le mot de passe doit contenir au moins 12 caractères.'); await request('auth/comptes', 'POST', input); await load(); }}/>}</>;
}
