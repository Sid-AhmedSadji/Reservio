# Tests ciblés du backend

Depuis le dossier `Reservio` :

```powershell
npm run test:reservation-concurrente
```

`reservation.concurrent.test.js` lance 16 requêtes HTTP simultanées provenant de 16 usagers différents sur le même catalogue et créneau. Il attend exactement une réponse 201, quinze réponses 409 et un seul document enregistré. Il utilise un vrai MongoDB temporaire, sans modifier la base du `.env`.

Pour envoyer un vrai e-mail avec les paramètres SMTP de `Reservio/.env` :

```powershell
$env:SMTP_TEST_TO = "ton-adresse@example.com"
npm run test:email
Remove-Item Env:SMTP_TEST_TO
```

`email.smtp.test.js` envoie un seul message clairement marqué TEST à l’adresse choisie, avec le modèle HTML et une version texte. Aucune réservation ni aucun paiement ne sont créés. Sans `SMTP_TEST_TO`, le test est ignoré et aucun message n’est envoyé. Il est séparé de `npm test` et de `npm run test:integration` pour éviter les envois réels automatiques.

Une réussite indique l’acceptation par le serveur SMTP ; vérifier ensuite la boîte de réception et les spams. Le test d’intégration `email.integration.test.js` vérifie séparément les confirmations client/partenaire et les reprises après erreur, avec un faux transport sans envoi réel.
