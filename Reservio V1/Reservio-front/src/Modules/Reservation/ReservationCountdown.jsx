import React, { useEffect, useState } from 'react';
import { Timer, CircleCheck } from 'lucide-react';
import { reservationCountdown } from './countdown.js';

export default function ReservationCountdown({ reservation, paiements = [] }) {
    const [now, setNow] = useState(Date.now);
    const countdown = reservationCountdown(reservation, now, paiements);
    const active = countdown.seconds !== null && countdown.seconds > 0;
    useEffect(() => {
        setNow(Date.now());
        if (!active) return;
        const tick = () => setNow(Date.now());
        const interval = setInterval(tick, 1000);
        // Recalculer depuis l'échéance réelle après une mise en veille de l'onglet.
        document.addEventListener('visibilitychange', tick);
        return () => { clearInterval(interval); document.removeEventListener('visibilitychange', tick); };
    }, [reservation._id, reservation.expiresAt, active]);
    const Icon = countdown.state === 'paid' ? CircleCheck : Timer;
    const title = countdown.state === 'paid' ? 'Paiement accepté : la réservation n’expire plus.' :
        countdown.state === 'expired' ? 'Le délai de paiement est écoulé. La liste sera actualisée automatiquement.' :
        countdown.seconds === null ? 'Cette réservation ne possède pas d’échéance de paiement exploitable.' :
        'Temps restant pour payer avant l’expiration de la réservation.';
    return <span className={`reservation-countdown ${countdown.state}`} title={title}
        role={active ? 'timer' : undefined} aria-live="off" aria-label={active ? `Temps restant pour payer : ${countdown.label}` : countdown.label}>
        <Icon size={16} aria-hidden="true"/>
        <span>{countdown.label}</span>{active && <small>pour payer</small>}
    </span>;
}
