import React, { useEffect, useRef, useState } from 'react';
import { CreditCard, CircleCheck, LoaderCircle, LockKeyhole } from 'lucide-react';
import { Modal } from '../../shared/components.jsx';
import { money } from '../../shared/format.js';
import ReservationCountdown from '../Reservation/ReservationCountdown.jsx';
import { reservationCountdown } from '../Reservation/countdown.js';
import { TEST_CARDS, formatCardNumber, paymentAmount, buildSimulatedPayment } from './cardSimulation.js';
import { request } from '../../shared/api.js';

const emptyCard = () => ({ holder: '', number: '', expiry: '', cvc: '' });
export default function PaymentModal({ reservationId, data, onPay, onClose }) {
    const [selected, setSelected] = useState(reservationId || '');
    const [card, setCard] = useState(emptyCard);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState(null);
    const [saga, setSaga] = useState(null);
    useEffect(() => {
        if (!receipt?.sagaId) return;
        let active = true, timer;
        const poll = async () => {
            try {
                const result = await request(`reservation/${receipt.sagaId}/saga`);
                if (!active) return;
                setSaga(result);
                if (['CONFIRMED', 'CANCELLED', 'EXPIRED'].includes(result.state)) return;
            } catch (e) { if (active) setError(e.message); }
            if (active) timer = setTimeout(poll, 2000);
        };
        poll(); return () => { active = false; clearTimeout(timer); };
    }, [receipt?.sagaId]);
    const [now, setNow] = useState(Date.now);
    const submitting = useRef(false);
    useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
    const reservation = data.reservation.find(item => item._id === selected);
    const offer = data.catalogue.find(item => item._id === reservation?.catalogueId);
    const eligible = data.reservation.filter(item => item.status !== 'annulee' && !['paid', 'expired', 'processing'].includes(reservationCountdown(item, now, data.paiement).state));
    const amount = paymentAmount(reservation, data.catalogue);
    const payable = reservation && eligible.some(item => item._id === selected) && amount !== null;
    const setField = (field, value) => setCard(current => ({ ...current, [field]: value }));
    async function submit(event) {
        event.preventDefault();
        if (submitting.current) return;
        setError('');
        try {
            const payload = buildSimulatedPayment(reservation, data.catalogue, data.paiement, card);
            submitting.current = true; setBusy(true);
            const result = await onPay(payload);
            setReceipt(result); setCard(emptyCard());
        } catch (e) { setError(e.message); setCard(current => ({ ...current, cvc: '' })); }
        finally { submitting.current = false; setBusy(false); }
    }
    function fillTest(number) {
        const year = String(new Date().getFullYear() + 1).slice(-2);
        setCard({ holder: 'Camille Test', number, expiry: `12/${year}`, cvc: '123' });
        setError('');
    }
    if (receipt?.sagaId) return <Modal title={saga?.state === 'CONFIRMED' ? 'Réservation confirmée' : ['CANCELLED', 'EXPIRED'].includes(saga?.state) ? 'Réservation annulée' : 'Confirmation en cours'} onClose={onClose}><div className="payment-success">{saga?.state === 'CONFIRMED' ? <CircleCheck size={44}/> : <LoaderCircle size={36} className={['CANCELLED', 'EXPIRED'].includes(saga?.state) ? '' : 'spin'}/>}<p>{saga?.state === 'CONFIRMED' ? 'Le paiement simulé et la confirmation du partenaire ont abouti.' : ['CANCELLED', 'EXPIRED'].includes(saga?.state) ? `${saga.reason || 'La réservation a été annulée.'} Le créneau est libéré ; tout débit simulé a été remboursé ou neutralisé.` : 'Votre demande est enregistrée. Nous vérifions le paiement et la confirmation du partenaire. Vous pouvez fermer cette fenêtre et consulter votre réservation.'}</p><p>Aucun débit bancaire réel.</p>{error && <p role="alert">{error}</p>}<button className="primary" onClick={onClose}>Fermer</button></div></Modal>;
    return <Modal title={receipt ? 'Paiement simulé accepté' : 'Payer par carte bancaire'} onClose={() => { if (!submitting.current) onClose(); }}>
        {receipt ? <div className="payment-success"><CircleCheck size={44}/><h3>Votre réservation est payée</h3><strong>{money(receipt.montant / 100)}</strong><p>Le compte à rebours est arrêté. Aucun débit réel n’a été effectué.</p><small>Référence : {receipt.reference || receipt._id}</small><button className="primary" onClick={onClose}>Terminer</button></div> : <form onSubmit={submit} autoComplete="off">
            <p className="notice">Simulation uniquement. Utilisez les cartes de test ci-dessous, jamais une vraie carte. Aucun débit réel.</p>
            {!reservationId && <label className="payment-reservation">Réservation à payer<select required value={selected} disabled={busy} onChange={event => { setSelected(event.target.value); setError(''); }}><option value="">Sélectionner une réservation…</option>{eligible.map(item => <option key={item._id} value={item._id}>{item.nom} · {data.catalogue.find(entry => entry._id === item.catalogueId)?.titre || 'Offre indisponible'} · {item._id.slice(-6)}</option>)}</select></label>}
            {reservation && <div className="payment-summary"><div><strong>{offer?.titre || 'Offre indisponible'}</strong><small>{reservation.nom}</small><ReservationCountdown reservation={reservation} paiements={data.paiement}/></div><strong className="payment-amount">{amount === null ? 'Prix indisponible' : money(amount / 100)}</strong></div>}
            {selected && !payable && <p role="status" className="error">Cette réservation est payée, annulée, expirée ou son prix est indisponible. Actualisez la liste ou contactez un partenaire.</p>}
            {!selected && !eligible.length && <p className="notice">Aucune réservation en attente de paiement.</p>}
            <fieldset className="payment-fields" disabled={busy || !payable}>
                <div className="card-preview" aria-hidden="true"><div><CreditCard size={26}/><span>CARTE DE TEST</span></div><strong>•••• •••• •••• {card.number.replace(/ /g, '').slice(-4).padStart(4, '•')}</strong><small>RÉSERVIO · PAIEMENT SIMULÉ</small></div>
                <div className="form-grid"><label className="wide">Titulaire fictif<input required maxLength={100} value={card.holder} onChange={event => setField('holder', event.target.value)} placeholder="Camille Test" autoComplete="off"/></label>
                    <label className="wide">Numéro de carte de test<input required inputMode="numeric" maxLength={19} value={card.number} onChange={event => setField('number', formatCardNumber(event.target.value))} placeholder="4242 4242 4242 4242" autoComplete="off"/></label>
                    <label>Expiration (MM/AA)<input required inputMode="numeric" maxLength={5} value={card.expiry} onChange={event => { const digits = event.target.value.replace(/\D/g, '').slice(0, 4); setField('expiry', digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits); }} placeholder="12/30" autoComplete="off"/></label>
                    <label>Cryptogramme fictif<input required type="password" inputMode="numeric" maxLength={3} value={card.cvc} onChange={event => setField('cvc', event.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="123" autoComplete="off"/></label>
                </div>
                <details className="test-cards"><summary>Cartes de test : succès, refus ou indisponibilité</summary>{TEST_CARDS.map(item => <button key={item.number} type="button" className="test-card-button" onClick={() => fillTest(item.number)}><span>{item.label}</span><code>{item.number}</code></button>)}</details>
            </fieldset>
            {error && <p className="error" role="alert">{error}</p>}
            <p className="payment-privacy"><LockKeyhole size={15}/>Les champs de carte restent dans cette fenêtre et ne sont ni envoyés ni enregistrés.</p>
            <footer className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Annuler</button><button type="submit" className="primary" disabled={busy || !payable}>{busy ? <><LoaderCircle size={16} className="spin"/>Traitement…</> : `Simuler le paiement${amount !== null ? ` de ${money(amount / 100)}` : ''}`}</button></footer>
        </form>}
    </Modal>;
}
