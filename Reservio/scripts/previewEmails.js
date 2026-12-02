const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { confirmationTemplate } = require('../Modules/Notification/confirmationTemplate');

const directory = path.join(__dirname, '../previews/emails');
mkdirSync(directory, { recursive: true });
const example = {
    reservation: { _id: 'DEMO-RESERVATION-001', nom: 'Camille Martin', montant: 4900,
        dateDebut: '2026-12-18T13:00:00Z', dateFin: '2026-12-18T14:30:00Z' },
    catalogue: { titre: 'Atelier céramique · Initiation au tournage' },
    client: { nom: 'Camille' }, partner: { nom: 'Atelier Terre & Formes' },
};
for (const recipient of ['client', 'partenaire']) {
    writeFileSync(path.join(directory, `${recipient}.html`), confirmationTemplate({ ...example, recipient }), 'utf8');
}
console.log('Aperçus créés dans previews/emails : client.html et partenaire.html. Aucun e-mail envoyé.');
