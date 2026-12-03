const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function confirmationTemplate({ recipient, reservation, catalogue, client, partner }) {
    const isClient = recipient === 'client';
    const name = isClient ? client?.nom || reservation.nom : partner?.nom;
    const title = isClient ? 'Votre prochain rendez-vous est réservé.' : 'Une nouvelle réservation payée.';
    const intro = isClient ? 'Votre paiement a été accepté. Retrouvez tous les détails de votre réservation ci-dessous.' : 'Un client a effectué le paiement de sa réservation. Voici les informations pour préparer son accueil.';
    const date = value => {
        const parsed = value ? new Date(value) : null;
        return parsed && Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(parsed) : 'Non renseigné';
    };
    const amount = reservation.montant ?? reservation.paiementAccepte?.montant;
    const price = Number.isFinite(amount) ? new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(amount / 100) : 'Non renseigné';
    const rows = [
        ['Client', reservation.nom || client?.nom || 'Client'],
        ['Partenaire', partner?.nom || 'Votre partenaire'],
        ['Début', date(reservation.dateDebut)],
        ['Fin', date(reservation.dateFin)],
        ['Participants', '1 personne'],
    ];
    const rowHtml = rows.map(([label, value]) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e5ece8;color:#64776d;font-size:13px;width:32%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:12px 0 12px 12px;border-bottom:1px solid #e5ece8;color:#233c34;font-size:14px;font-weight:600;overflow-wrap:anywhere;">${escapeHtml(value)}</td></tr>`).join('');
    return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Confirmation Réservio</title></head>
<body style="margin:0;padding:0;background-color:#f3f6f3;font-family:Arial,Helvetica,sans-serif;color:#233c34;">
<div style="display:none;font-size:1px;color:#f3f6f3;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(title)} ${escapeHtml(catalogue?.titre || 'Votre réservation')}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f6f3;"><tr><td align="center" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #dfe8e2;border-radius:20px;overflow:hidden;">
<tr><td style="padding:30px 28px;background-color:#174f40;color:#ffffff;">
<p style="margin:0 0 30px;font-size:26px;font-weight:700;letter-spacing:-1px;">réservio<span style="color:#b6d5aa;">.</span></p>
<p style="margin:0 0 14px;color:#d4e6d9;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">${isClient ? 'Votre réservation' : 'Espace partenaire'}</p>
<h1 style="margin:0;color:#ffffff;font-family:Georgia,serif;font-size:32px;line-height:1.2;font-weight:400;">${title}</h1>
</td></tr>
<tr><td style="padding:28px;">
<p style="margin:0 0 12px;font-size:16px;font-weight:600;">Bonjour${name ? ' ' + escapeHtml(name) : ''},</p>
<p style="margin:0 0 26px;color:#52695d;font-size:15px;line-height:1.7;">${intro}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f6f8f4;border:1px solid #e1e9df;border-radius:12px;"><tr><td style="padding:22px;">
<p style="margin:0 0 10px;color:#176d57;font-size:11px;font-weight:700;letter-spacing:1px;">RÉCAPITULATIF</p>
<h2 style="margin:0 0 14px;font-size:21px;line-height:1.4;overflow-wrap:anywhere;">${escapeHtml(catalogue?.titre || 'Réservation')}</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rowHtml}</table>
<p style="margin:14px 0 0;color:#64776d;font-size:11px;line-height:1.5;">Horaires de Paris · Europe/Paris</p>
</td></tr></table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:26px 0 24px;font-size:13px;color:#52695d;">Paiement accepté<br><span style="font-size:11px;">Simulation bancaire</span></td><td align="right" style="padding:26px 0 24px;color:#174f40;font-size:28px;font-weight:700;">${escapeHtml(price)}</td></tr></table>
<p style="margin:0;padding:16px 18px;border-left:3px solid #91b48a;background-color:#edf4ed;color:#365b47;font-size:13px;line-height:1.7;">${isClient ? 'Conservez cet e-mail pour retrouver les détails de votre rendez-vous. Vous pouvez également consulter votre réservation dans votre espace Réservio.' : 'Retrouvez cette réservation dans votre espace partenaire pour consulter son détail et gérer son statut.'}</p>
<p style="margin:24px 0 0;color:#7a8980;font-size:11px;line-height:1.6;overflow-wrap:anywhere;">Référence de réservation<br><span style="font-family:Consolas,monospace;color:#52695d;">${escapeHtml(reservation._id)}</span></p>
</td></tr>
<tr><td style="padding:20px 28px;border-top:1px solid #e5ece8;background-color:#fafbf9;color:#64776d;font-size:11px;line-height:1.7;">Paiement accepté dans le simulateur Réservio. Aucun débit bancaire réel.<br>Message automatique relatif à votre réservation.</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
<p style="margin:20px 0 0;color:#7a8980;font-size:12px;">Réservio · Du temps pour vos envies.</p>
</td></tr></table></body></html>`;
}

module.exports = { confirmationTemplate };
