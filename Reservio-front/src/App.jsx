import React, { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, CalendarDays, Layers, Search, Wallet, Bell, Menu, X, RefreshCw, Leaf, CheckCircle2, ShieldCheck, Users, UserRound } from 'lucide-react';
import { modules } from './Modules/index.js';
import Dashboard from './Modules/Dashboard.jsx';
import ResourcePage from './Modules/ResourcePage.jsx';
import AuthPage from './Modules/Auth/index.jsx';
import useAuth from './Modules/Auth/useAuth.js';
import { homeFor, pagesFor, moduleFor, roleLabels } from './Modules/Auth/permissions.js';
import { demoAccounts } from './Modules/Auth/demoAccounts.js';
import Administration from './Modules/Administration/index.jsx';
import Usager from './Modules/Usager/index.jsx';
import { ResourceForm } from './shared/components.jsx';
import { request, readDemo, mutateDemo } from './shared/api.js';

const icons = { dashboard: LayoutDashboard, catalogue: Layers, reservation: CalendarDays, recherche: Search, paiement: Wallet, notification: Bell, connexion: ShieldCheck, administration: Users, 'espace-usager': UserRound };
const empty = () => ({ ...Object.fromEntries(modules.map(module => [module.key, []])), usager: [] });
export default function App() {
    const [page, setPage] = useState(location.hash.slice(1) || 'connexion');
    const [mode, setMode] = useState(() => localStorage.getItem('reservio-mode') === 'api' ? 'api' : 'demo');
    const { utilisateur, login, logout, restoring } = useAuth(mode);
    const [data, setData] = useState(empty);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [toast, setToast] = useState('');
    const [menu, setMenu] = useState(false);
    const [reservation, setReservation] = useState(undefined);
    const [explore, setExplore] = useState(null);
    const sequence = useRef(0);
    const timer = useRef();
    const allowed = pagesFor(utilisateur?.role);
    function navigate(key) { location.hash = key; setPage(key); setMenu(false); }
    function notify(text) { clearTimeout(timer.current); setToast(text); timer.current = setTimeout(() => setToast(''), 4000); }
    async function reload(background = false) {
        if (!utilisateur) return;
        const seq = ++sequence.current;
        if (background !== true) setLoading(true);
        setError('');
        try {
            let next;
            if (mode === 'demo') {
                next = { ...readDemo(), usager: demoAccounts().filter(account => account.role === 'usager' && account.actif) };
                if (utilisateur.role === 'usager') {
                    next.reservation = next.reservation.filter(row => row.usagerId === utilisateur._id);
                    next.paiement = next.paiement.filter(row => row.usagerId === utilisateur._id);
                    next.notification = []; next.recherche = []; next.usager = [];
                }
            } else {
                const visible = modules.filter(module => allowed.includes(module.key));
                next = { ...empty(), ...Object.fromEntries(await Promise.all(visible.map(async module => [module.key, await request(module.key)]))) };
                if (utilisateur.role !== 'usager') next.usager = await request('auth/usagers');
            }
            if (seq === sequence.current) setData(next);
        } catch (e) { if (seq === sequence.current) setError(e.message); }
        finally { if (seq === sequence.current && background !== true) setLoading(false); }
    }
    useEffect(() => {
        setData(empty()); setError(''); setReservation(undefined); setExplore(null);
        if (!utilisateur) { setLoading(false); return; }
        reload(); const interval = setInterval(() => reload(true), 15000);
        return () => { clearInterval(interval); sequence.current++; };
    }, [mode, utilisateur?._id]);
    useEffect(() => { if (!restoring) navigate(homeFor(utilisateur?.role)); }, [utilisateur?._id, restoring]);
    useEffect(() => { if (!restoring && !allowed.includes(page)) navigate(homeFor(utilisateur?.role)); }, [page, utilisateur?.role, restoring]);
    useEffect(() => {
        const handler = () => { setPage(location.hash.slice(1) || 'connexion'); setMenu(false); };
        window.addEventListener('hashchange', handler);
        return () => { window.removeEventListener('hashchange', handler); clearTimeout(timer.current); };
    }, []);
    async function mutate(key, method, body, id) {
        try { return mode === 'demo' ? mutateDemo(key, method, body, id, utilisateur) : await request(key, method, body, id); }
        finally { await reload(true); }
    }
    function reserve(offer) {
        if (utilisateur?.role !== 'partenaire') { notify('Contactez un partenaire pour créer une réservation.'); return; }
        setReservation(offer ? { catalogueId: offer._id } : null);
    }
    const current = moduleFor(modules.find(module => module.key === page), utilisateur);
    const navigation = [{ key: 'administration', label: 'Administration' }, { key: 'espace-usager', label: 'Mon espace' }, { key: 'dashboard', label: 'Vue d’ensemble' }, ...modules.map(module => moduleFor(module, utilisateur)), { key: 'connexion', label: utilisateur ? 'Mon compte' : 'Connexion' }].filter(item => allowed.includes(item.key));
    const title = navigation.find(item => item.key === page)?.label || 'Connexion';
    let content;
    if (restoring) content = <div className="empty" role="status">Restauration de votre session…</div>;
    else if (!utilisateur || page === 'connexion') content = <AuthPage key={mode} mode={mode} utilisateur={utilisateur} login={login} logout={logout} onAuthenticated={user => navigate(homeFor(user.role))}/>;
    else if (!allowed.includes(page)) content = null;
    else if (page === 'administration') content = <Administration key={mode} mode={mode}/>;
    else if (error) content = <section className="panel empty"><h2>Chargement indisponible</h2><p role="alert">{error}</p><button className="primary" onClick={() => reload()}>Réessayer</button></section>;
    else if (loading) content = <section className="panel empty" aria-live="polite"><RefreshCw className="spin"/><p>Chargement de votre espace…</p></section>;
    else if (page === 'espace-usager') content = <Usager utilisateur={utilisateur} data={data} navigate={navigate}/>;
    else if (page === 'dashboard') content = <Dashboard data={data} navigate={navigate} create={() => reserve()} canReserve={utilisateur.role === 'partenaire'}/>;
    else if (current) content = <>{explore && page === 'catalogue' && <p className="notice">Recherche : {explore.titre} · {explore.zone || 'Toutes les villes'}</p>}<ResourcePage key={`${page}-${mode}-${utilisateur._id}-${explore?.titre || ''}`} module={current} initialQuery={explore?.titre || ''} data={data} mutate={mutate} notify={notify} onReserve={utilisateur.role === 'partenaire' ? reserve : undefined} onExplore={row => { navigate('catalogue'); setExplore(row); }}/></>;
    return <div className="app"><aside className={`sidebar ${menu ? 'open' : ''}`}><a className="brand" href={`#${homeFor(utilisateur?.role)}`}><span className="brand-icon"><Leaf size={24}/></span>réservio<span className="brand-dot">.</span></a><button className="mobile-close icon-button" aria-label="Fermer le menu" onClick={() => setMenu(false)}><X/></button><div className="workspace"><span className="workspace-icon">R</span><div><strong>{roleLabels[utilisateur?.role] || 'Bienvenue'}</strong><small>Gestion des expériences</small></div></div><p className="nav-label">ESPACE DE TRAVAIL</p><nav>{navigation.map(item => { const Icon = icons[item.key]; return <a key={item.key} href={`#${item.key}`} onClick={() => { setMenu(false); setExplore(null); }} aria-current={page === item.key ? 'page' : undefined} className={page === item.key ? 'active' : ''}><Icon size={20}/>{item.label}</a>; })}</nav><div className="sidebar-bottom"><div className="tip"><span>Tout est à sa place.</span><p>Une gestion plus simple,<br/>des clients plus heureux.</p><Leaf size={30}/></div><div className="profile"><span className="avatar">{utilisateur?.nom?.slice(0, 2).toUpperCase() || 'R'}</span><div><strong>{utilisateur?.nom || 'Visiteur'}</strong><small>{roleLabels[utilisateur?.role] || 'Connectez-vous'}</small></div></div></div></aside>{menu && <div className="scrim" onClick={() => setMenu(false)}/>}
        <div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Ouvrir le menu" onClick={() => setMenu(true)}><Menu/></button><span>Espace de travail</span><span>/</span><strong>{title}</strong></div><div className="top-actions"><label className="mode-label"><span className={`connection ${mode}`}/><select aria-label="Source des données" value={mode} onChange={event => { localStorage.setItem('reservio-mode', event.target.value); setMode(event.target.value); }}><option value="demo">Démonstration</option><option value="api">API locale</option></select></label>{utilisateur && <button className="icon-button" aria-label="Actualiser" disabled={loading} onClick={() => reload()}><RefreshCw size={18} className={loading ? 'spin' : ''}/></button>}<button className="icon-button" aria-label="Mon compte" onClick={() => navigate('connexion')}><UserRound size={20}/></button></div></header><main><div className="context-line"><span>{mode === 'demo' ? 'DÉMONSTRATION · DONNÉES LOCALES' : 'API RESERVIO'}</span><span>{new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(new Date())}</span></div>{content}<footer className="main-footer"><span>réservio · Chaque expérience compte.</span><span>Votre espace de gestion</span></footer></main></div>
        {reservation !== undefined && utilisateur?.role === 'partenaire' && <ResourceForm module={modules.find(module => module.key === 'reservation')} defaults={reservation} data={data} onClose={() => setReservation(undefined)} onSave={async body => { await mutate('reservation', 'POST', body); notify('Réservation créée.'); }}/ >}
        {toast && <div className="toast" role="status"><CheckCircle2 size={18}/>{toast}</div>}
    </div>;
}
