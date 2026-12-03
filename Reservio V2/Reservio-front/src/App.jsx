import React, { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, CalendarDays, Layers, Search, Wallet, Bell, Menu, X, RefreshCw, Leaf, CheckCircle2, ShieldCheck, Users, UserRound } from 'lucide-react';
import { modules } from './Modules/index.js';
import Dashboard from './Modules/Dashboard.jsx';
import ResourcePage from './Modules/ResourcePage.jsx';
import AuthPage from './Modules/Auth/index.jsx';
import useAuth from './Modules/Auth/useAuth.js';
import { homeFor, pagesFor, moduleFor, roleLabels } from './Modules/Auth/permissions.js';
import Administration from './Modules/Administration/index.jsx';
import Usager from './Modules/Usager/index.jsx';
import ReservationForm from './Modules/Reservation/ReservationForm.jsx';
import PlanningModal from './Modules/Catalogue/PlanningModal.jsx';
import { canBookCatalogue } from './Modules/Catalogue/planning.js';
import { request } from './shared/api.js';

const icons = { dashboard: LayoutDashboard, catalogue: Layers, reservation: CalendarDays, recherche: Search, paiement: Wallet, notification: Bell, connexion: ShieldCheck, administration: Users, 'espace-usager': UserRound };
const empty = () => ({ ...Object.fromEntries(modules.map(module => [module.key, []])), usager: [], partenaire: [] });
export default function App() {
    const [page, setPage] = useState(location.hash.slice(1) || 'connexion');
    const { utilisateur, login, logout, restoring, oidc, authError } = useAuth();
    const [data, setData] = useState(empty);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [toast, setToast] = useState('');
    const [menu, setMenu] = useState(false);
    const [planning, setPlanning] = useState(null);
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
            const visible = modules.filter(module => allowed.includes(module.key));
            const queries = visible.map(module => [module.key, module.key]);
            if (utilisateur.role !== 'usager') queries.push(['usager', 'auth/usagers']);
            if (utilisateur.role === 'admin') queries.push(['partenaire', 'auth/partenaires']);
            const results = await Promise.allSettled(queries.map(([, route]) => request(route)));
            if (seq === sequence.current) {
                setData(previous => ({ ...previous, ...Object.fromEntries(results.flatMap((result, index) => result.status === 'fulfilled' ? [[queries[index][0], result.value]] : [])) }));
                const unavailable = results.flatMap((result, index) => result.status === 'rejected' ? [queries[index][0]] : []);
                if (unavailable.length) setError(`Services indisponibles : ${unavailable.join(', ')}. Les autres restent accessibles ; certaines listes peuvent dater du dernier chargement.`);
            }
        } catch (e) { if (seq === sequence.current) setError(e.message); }
        finally { if (seq === sequence.current && background !== true) setLoading(false); }
    }
    useEffect(() => {
        setData(empty()); setError(''); setReservation(undefined); setPlanning(null); setExplore(null);
        if (!utilisateur) { setLoading(false); return; }
        reload(); const interval = setInterval(() => reload(true), 15000);
        return () => { clearInterval(interval); sequence.current++; };
    }, [utilisateur?._id]);
    useEffect(() => { if (!restoring) navigate(homeFor(utilisateur?.role)); }, [utilisateur?._id, restoring]);
    useEffect(() => { if (!restoring && !allowed.includes(page)) navigate(homeFor(utilisateur?.role)); }, [page, utilisateur?.role, restoring]);
    useEffect(() => {
        const handler = () => { setPage(location.hash.slice(1) || 'connexion'); setMenu(false); };
        window.addEventListener('hashchange', handler);
        return () => { window.removeEventListener('hashchange', handler); clearTimeout(timer.current); };
    }, []);
    async function mutate(key, method, body, id) {
        try { return await request(key, method, body, id); }
        finally { await reload(true); }
    }
    function reserve(offer, slot) {
        if (!['partenaire', 'usager'].includes(utilisateur?.role)) return;
        if (offer && !canBookCatalogue(utilisateur, offer)) return;
        setPlanning(null);
        setReservation({ ...(offer ? { catalogueId: offer._id, creneauId: slot?._id } : {}), ...(utilisateur.role === 'usager' ? { nom: utilisateur.nom } : {}) });
    }
    const current = moduleFor(modules.find(module => module.key === page), utilisateur);
    const navigation = [{ key: 'administration', label: 'Administration' }, { key: 'espace-usager', label: 'Mon espace' }, { key: 'dashboard', label: 'Vue d’ensemble' }, ...modules.map(module => moduleFor(module, utilisateur)), { key: 'connexion', label: utilisateur ? 'Mon compte' : 'Connexion' }].filter(item => allowed.includes(item.key));
    const title = navigation.find(item => item.key === page)?.label || 'Connexion';
    let content;
    if (restoring) content = <div className="empty" role="status">Restauration de votre session…</div>;
    else if (authError) content = <section className="panel empty"><p role="alert">{authError}</p><button className="primary" onClick={() => location.reload()}>Réessayer la connexion</button></section>;
    else if (!utilisateur || page === 'connexion') content = <AuthPage utilisateur={utilisateur} login={login} logout={logout} oidc={oidc} onAuthenticated={user => user && navigate(homeFor(user.role))}/>;
    else if (!allowed.includes(page)) content = null;
    else if (page === 'administration') content = <Administration/>;

    else if (loading) content = <section className="panel empty" aria-live="polite"><RefreshCw className="spin"/><p>Chargement de votre espace…</p></section>;
    else if (page === 'espace-usager') content = <Usager utilisateur={utilisateur} data={data} navigate={navigate}/>;
    else if (page === 'dashboard') content = <Dashboard data={data} navigate={navigate} create={() => reserve()} canReserve={utilisateur.role === 'partenaire'}/>;
    else if (current) content = <>{explore && page === 'catalogue' && <p className="notice">Recherche : {explore.titre} · {explore.zone || 'Toutes les villes'}</p>}<ResourcePage key={`${page}-${utilisateur._id}-${explore?.titre || ''}-${explore?.zone || ''}`} utilisateur={utilisateur} onPlanning={offer => setPlanning(offer._id)} module={current} initialQuery={explore?.titre || ''} initialZone={explore?.zone || ''} data={data} mutate={mutate} notify={notify} onReserve={['partenaire', 'usager'].includes(utilisateur.role) ? reserve : undefined} onExplore={row => { navigate('catalogue'); setExplore(row); }}/></>;
    return <div className="app"><aside className={`sidebar ${menu ? 'open' : ''}`}><a className="brand" href={`#${homeFor(utilisateur?.role)}`}><span className="brand-icon"><Leaf size={24}/></span>réservio<span className="brand-dot">.</span></a><button className="mobile-close icon-button" aria-label="Fermer le menu" onClick={() => setMenu(false)}><X/></button><div className="workspace"><span className="workspace-icon">R</span><div><strong>{roleLabels[utilisateur?.role] || 'Bienvenue'}</strong><small>Gestion des expériences</small></div></div><p className="nav-label">ESPACE DE TRAVAIL</p><nav>{navigation.map(item => { const Icon = icons[item.key]; return <a key={item.key} href={`#${item.key}`} onClick={() => { setMenu(false); setExplore(null); }} aria-current={page === item.key ? 'page' : undefined} className={page === item.key ? 'active' : ''}><Icon size={20}/>{item.label}</a>; })}</nav><div className="sidebar-bottom"><div className="tip"><span>Tout est à sa place.</span><p>Une gestion plus simple,<br/>des clients plus heureux.</p><Leaf size={30}/></div><div className="profile"><span className="avatar">{utilisateur?.nom?.slice(0, 2).toUpperCase() || 'R'}</span><div><strong>{utilisateur?.nom || 'Visiteur'}</strong><small>{roleLabels[utilisateur?.role] || 'Connectez-vous'}</small></div></div></div></aside>{menu && <div className="scrim" onClick={() => setMenu(false)}/>}
        <div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Ouvrir le menu" onClick={() => setMenu(true)}><Menu/></button><span>Espace de travail</span><span>/</span><strong>{title}</strong></div><div className="top-actions">{utilisateur && <button className="icon-button" aria-label="Actualiser" disabled={loading} onClick={() => reload()}><RefreshCw size={18} className={loading ? 'spin' : ''}/></button>}<button className="icon-button" aria-label="Mon compte" onClick={() => navigate('connexion')}><UserRound size={20}/></button></div></header><main><div className="context-line"><span>RÉSERVIO</span><span>{new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(new Date())}</span></div>{error && <p className="notice" role="alert">{error}</p>}{content}<footer className="main-footer"><span>réservio · Chaque expérience compte.</span><span>Votre espace de gestion</span></footer></main></div>
        {reservation !== undefined && ['partenaire', 'usager'].includes(utilisateur?.role) && <ReservationForm utilisateur={utilisateur} defaults={reservation} data={data} onClose={() => setReservation(undefined)} onSave={async body => { await mutate('reservation', 'POST', body); notify('Réservation créée.'); if (utilisateur.role === 'usager') navigate('reservation'); }}/ >}
        {planning && utilisateur && data.catalogue.some(item => item._id === planning) && <PlanningModal catalogue={data.catalogue.find(item => item._id === planning)} utilisateur={utilisateur} onClose={() => setPlanning(null)} onChanged={() => reload(true)} onBook={slot => reserve(data.catalogue.find(item => item._id === planning), slot)}/>}
        {toast && <div className="toast" role="status"><CheckCircle2 size={18}/>{toast}</div>}
    </div>;
}
