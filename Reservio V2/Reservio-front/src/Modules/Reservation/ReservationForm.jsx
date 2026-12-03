import React, { useEffect, useState, useRef } from 'react';
import { Modal } from '../../shared/components.jsx';
import { request } from '../../shared/api.js';
import { canBookCatalogue, slotLabel } from '../Catalogue/planning.js';
import { money } from '../../shared/format.js';

export default function ReservationForm({ data, utilisateur, defaults = {}, onSave, onClose }) {
    const [values, setValues] = useState({ catalogueId: defaults?.catalogueId || '', creneauId: defaults?.creneauId || '', nom: utilisateur.role === 'usager' ? utilisateur.nom : '', numeroTelephone: '', description: '', usagerId: '' });
    const [slots, setSlots] = useState([]);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pending = useRef(false);
    const catalogues = data.catalogue.filter(item => canBookCatalogue(utilisateur, item));
    const offer = catalogues.find(item => item._id === values.catalogueId);
    useEffect(() => {
        let active = true; setSlots([]);
        if (!values.catalogueId) return;
        setLoading(true);
        const load = async () => { try { const planning = await request(`catalogue/${values.catalogueId}/planning`); if (active) setSlots(planning.creneaux); } catch (e) { if (active) setError(e.message); } finally { if (active) setLoading(false); } };
        load(); const timer = setInterval(load, 15000);
        return () => { active = false; clearInterval(timer); };
    }, [values.catalogueId]);
    const selected = slots.find(slot => slot._id === values.creneauId);
    const set = (key, value) => setValues(current => ({ ...current, [key]: value }));
    async function submit(event) {
        event.preventDefault(); if (pending.current) return;
        if (!selected?.disponible || new Date(selected.debut) <= new Date()) { setError('Choisissez un créneau disponible.'); return; }
        pending.current = true; setBusy(true); setError('');
        try {
            const body = { catalogueId: values.catalogueId, creneauId: values.creneauId, nom: values.nom, numeroTelephone: values.numeroTelephone, description: values.description, nombrePersonnes: 1 };
            if (utilisateur.role === 'partenaire' && values.usagerId) body.usagerId = values.usagerId;
            if (utilisateur.role === 'partenaire' && !values.usagerId && values.emailClient) body.emailClient = values.emailClient;
            await onSave(body); onClose();
        } catch (e) {
            setError(e.message);
            if (e.status === 409) {
                set('creneauId', '');
                try { const result = await request(`catalogue/${values.catalogueId}/planning`); setSlots(result.creneaux); } catch { /* Conserver le message de conflit. */ }
            }
        } finally { pending.current = false; setBusy(false); }
    }
    return <Modal title="Réserver un créneau" onClose={() => !pending.current && onClose()}><p className="notice">Réservation pour une seule personne. Le créneau est bloqué pendant 15 minutes en attendant le paiement.</p><form onSubmit={submit}><fieldset className="booking-fields" disabled={busy}><div className="form-grid">
        <label className="wide">Offre<select required value={values.catalogueId} onChange={event => { setValues(current => ({ ...current, catalogueId: event.target.value, creneauId: '' })); setError(''); }}><option value="">Sélectionner une offre…</option>{catalogues.map(item => <option key={item._id} value={item._id}>{item.titre}</option>)}</select></label>
        <label className="wide">Créneau<select required disabled={loading || !offer} value={values.creneauId} onChange={event => set('creneauId', event.target.value)}><option value="">{loading ? 'Chargement…' : 'Sélectionner un créneau…'}</option>{slots.map(slot => <option key={slot._id} value={slot._id} disabled={!slot.disponible || new Date(slot.debut) <= new Date()}>{slotLabel(slot)}{!slot.disponible ? ' · Indisponible' : ''}</option>)}</select></label>
        {offer && !loading && !slots.some(slot => slot.disponible) && <p className="wide notice">Aucun créneau disponible. Consultez une autre offre.</p>}
        {utilisateur.role === 'partenaire' && <label className="wide">Compte usager associé (facultatif)<select value={values.usagerId} onChange={event => { const user = data.usager.find(item => item._id === event.target.value); setValues(current => ({ ...current, usagerId: event.target.value, nom: user?.nom || current.nom })); }}><option value="">Client sans compte associé</option>{data.usager.map(user => <option value={user._id} key={user._id}>{user.nom} · {user.email}</option>)}</select></label>}
        {utilisateur.role === 'partenaire' && !values.usagerId && <label className="wide">E-mail du client pour la confirmation<input type="email" required maxLength={254} value={values.emailClient || ''} onChange={event => set('emailClient', event.target.value)}/></label>}
        <p className="wide notice">Après paiement accepté, une confirmation sera envoyée au client et au partenaire. Pour un client connecté, l’adresse de son compte est utilisée.</p>
        <label>Nom de la personne<input required value={values.nom} onChange={event => set('nom', event.target.value)} maxLength={120}/></label><label>Téléphone<input type="tel" required value={values.numeroTelephone} onChange={event => set('numeroTelephone', event.target.value)}/></label><label className="wide">Notes<textarea rows={2} value={values.description} onChange={event => set('description', event.target.value)}/></label>
    </div></fieldset>{offer && <p className="booking-price">1 personne · <strong>{money(offer.prix)}</strong></p>}{error && <p className="error" role="alert">{error}</p>}<footer className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Annuler</button><button className="primary" disabled={busy || loading || !selected?.disponible}>{busy ? 'Réservation…' : 'Réserver ce créneau'}</button></footer></form></Modal>;
}
