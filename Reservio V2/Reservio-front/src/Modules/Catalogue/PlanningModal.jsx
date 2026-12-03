import React, { useEffect, useState } from 'react';
import { CalendarDays, Plus, RefreshCw } from 'lucide-react';
import { Modal } from '../../shared/components.jsx';
import { request } from '../../shared/api.js';
import { canBookCatalogue, managesCatalogue, slotLabel } from './planning.js';

export default function PlanningModal({ catalogue, utilisateur, partenaires, onClose, onBook, onChanged }) {
    const [slots, setSlots] = useState([]);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [day, setDay] = useState('');
    const manage = managesCatalogue(utilisateur, catalogue);
    async function load() { const data = await request(`catalogue/${catalogue._id}/planning`); setSlots(data.creneaux); }
    useEffect(() => {
        let active = true;
        const refresh = async () => { try { const data = await request(`catalogue/${catalogue._id}/planning`); if (active) { setSlots(data.creneaux); setError(''); } } catch (e) { if (active) setError(e.message); } finally { if (active) setLoading(false); } };
        refresh(); const timer = setInterval(refresh, 15000);
        return () => { active = false; clearInterval(timer); };
    }, [catalogue._id]);
    async function add(event) {
        event.preventDefault(); const form = event.currentTarget; const input = Object.fromEntries(new FormData(form));
        setBusy(true); setError('');
        try { await request(`catalogue/${catalogue._id}/creneaux`, 'POST', { debut: new Date(input.debut).toISOString(), fin: new Date(input.fin).toISOString() }); form.reset(); await load(); await onChanged(); }
        catch (e) { setError(e.message); } finally { setBusy(false); }
    }
    const localDay = value => { const date = new Date(value); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
    return <Modal title={`Planning · ${catalogue.titre}`} onClose={() => !busy && onClose()}><p className="notice">Une seule personne par créneau. Les horaires sont affichés dans le fuseau de cet appareil ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
        {!catalogue.partenaireId && <p className="notice">Ce catalogue historique doit être attribué à un partenaire par un administrateur avant l’ajout de créneaux.</p>}
        {manage && catalogue.partenaireId && <form className="slot-form" onSubmit={add}><h3><Plus size={18}/>Ajouter un créneau</h3><div className="form-grid"><label>Début<input type="datetime-local" name="debut" required disabled={busy}/></label><label>Fin<input type="datetime-local" name="fin" required disabled={busy}/></label></div><p className="muted">Un créneau publié est fixe. Les créneaux d’une même offre ne peuvent pas se chevaucher.</p><button className="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Publier le créneau'}</button></form>}
        <div className="planning-filter"><label>Filtrer par jour<input type="date" value={day} onChange={event => setDay(event.target.value)}/></label><button className="icon-button" aria-label="Actualiser le planning" onClick={() => load().catch(e => setError(e.message))}><RefreshCw size={18}/></button></div>
        {error && <p className="error" role="alert">{error}</p>}{loading ? <p role="status">Chargement du planning…</p> : <div className="slots-list">{slots.filter(slot => !day || localDay(slot.debut) === day).map(slot => <article className="slot-item" key={slot._id}><CalendarDays size={20}/><div><strong>{slotLabel(slot)}</strong><small>1 personne · {slot.etat === 'inconnu' ? 'Disponibilité inconnue' : slot.etat === 'reserve' ? 'Réservé' : slot.etat === 'passe' ? 'Passé' : 'Disponible'}</small></div>{canBookCatalogue(utilisateur, catalogue) && <button className="secondary" disabled={!slot.disponible || new Date(slot.debut) <= new Date() || busy} onClick={() => onBook(slot)}>Réserver</button>}</article>)}{!slots.some(slot => !day || localDay(slot.debut) === day) && <p className="empty">Aucun créneau pour cette sélection.</p>}</div>}
    </Modal>;
}
